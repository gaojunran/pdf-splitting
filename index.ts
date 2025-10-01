#!/usr/bin/env bun

import fs from "fs";
import path from "path";
import { PDFDocument } from "pdf-lib";
import * as toml from "@iarna/toml";

type Rule = {
  name: string;
  pages?: string; // e.g. "1-5,8,10-"
  start?: number;
  end?: number;
};

type Config = {
  output_dir?: string;
  output_name?: string;
  overlap?: boolean;
  offset?: number;      // 全局页码偏移
  rules: Rule[];
};

type NormalizedRule = {
  name: string;
  ranges: [number, number][];
};

function abort(msg: string): never {
  console.error("Error:", msg);
  process.exit(1);
}

function clampPage(n: number, totalPages: number) {
  if (n < 1) return 1;
  if (n > totalPages) return totalPages;
  return n;
}

function formatOutputName(
  template: string,
  name: string,
  index: number,
  padZeroIndex: string
) {
  return template
    .replace(/{{\s*name\s*}}/g, name)
    .replace(/{{\s*index\s*}}/g, String(index))
    .replace(/{{\s*padZeroIndex\s*}}/g, padZeroIndex);
}

function parsePagesSpec(spec: string, totalPages: number, offset: number): [number, number][] {
  const parts = spec.split(",");
  const ranges: [number, number][] = [];
  for (let raw of parts) {
    const s = raw.trim();
    if (!s) continue;
    if (s.includes("-")) {
      const [a, b] = s.split("-", 2).map(x => x.trim());
      let start = a === "" ? 1 : parseInt(a!, 10);
      let end = b === "" ? totalPages : parseInt(b!, 10);
      if (Number.isNaN(start) || Number.isNaN(end)) abort(`Invalid pages spec segment: "${raw}"`);
      start += offset;
      end += offset;
      ranges.push([start, end]);
    } else {
      let p = parseInt(s, 10);
      if (Number.isNaN(p)) abort(`Invalid page number: "${s}"`);
      p += offset;
      ranges.push([p, p]);
    }
  }
  return ranges;
}

/**
 * 双向推导 start/end
 */
function normalizeRules(
  rules: Rule[],
  totalPages: number,
  overlap: boolean,
  offset: number
): NormalizedRule[] {
  const normalized: (Rule & { _start?: number; _end?: number })[] = rules.map(r => ({ ...r }));

  // forward pass: 补 start
  let prevEnd = 0;
  for (let i = 0; i < normalized.length; i++) {
    const r = normalized[i]!;
    if (r.pages) continue;
    if (r.start === undefined) {
      r._start = (i === 0 ? 1 : (overlap ? prevEnd : prevEnd + 1)) + offset;
    } else {
      r._start = r.start + offset;
    }
    r._end = r.end !== undefined ? r.end + offset : undefined;
    prevEnd = r._end ?? prevEnd;
  }

  // backward pass: 补 end
  let nextStart = totalPages + 1 + offset;
  for (let i = normalized.length - 1; i >= 0; i--) {
    const r = normalized[i]!;
    if (r.pages) continue;
    if (r._end === undefined) {
      if (i === normalized.length - 1) {
        r._end = totalPages + offset;
      } else {
        r._end = overlap ? nextStart : nextStart - 1;
      }
    }
    nextStart = r._start ?? nextStart;
  }

  // clamp + 校验
  const out: NormalizedRule[] = [];
  for (let i = 0; i < normalized.length; i++) {
    const r = normalized[i]!;
    if (r.pages) {
      const ranges = parsePagesSpec(r.pages, totalPages, offset).map(([s, e]) => [
        clampPage(s, totalPages),
        clampPage(e, totalPages),
      ]) as [number, number][];
      out.push({ name: r.name, ranges });
    } else {
      const s = clampPage(r._start!, totalPages);
      const e = clampPage(r._end!, totalPages);
      if (e < s) abort(`Rule #${i + 1} (${r.name}): end (${e}) < start (${s}).`);
      out.push({ name: r.name, ranges: [[s, e]] });
    }
  }

  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length < 2) {
    console.log("Usage: pdf-split input.pdf config.toml");
    process.exit(1);
  }
  const inputPdfPath = argv[0]!;
  const configPath = argv[1]!;
  if (!fs.existsSync(inputPdfPath)) abort(`input PDF not found: ${inputPdfPath}`);
  if (!fs.existsSync(configPath)) abort(`config not found: ${configPath}`);

  const cfgRaw = fs.readFileSync(configPath, "utf8");
  let cfgObj: any;
  try {
    cfgObj = toml.parse(cfgRaw);
  } catch (err) {
    abort("Failed to parse TOML config: " + String(err));
  }

  const config: Config = {
    output_dir: cfgObj.output_dir ?? "./out",
    output_name: cfgObj.output_name ?? "{{name}}.pdf",
    overlap: cfgObj.overlap ?? true,
    offset: cfgObj.offset ?? 0,
    rules: cfgObj.rules ?? [],
  };

  if (!Array.isArray(config.rules) || config.rules.length === 0) {
    abort("No rules provided in config (rules array required).");
  }

  fs.mkdirSync(config.output_dir!, { recursive: true });

  const inputBytes = fs.readFileSync(inputPdfPath);
  const srcDoc = await PDFDocument.load(inputBytes);
  const totalPages = srcDoc.getPageCount();

  const normalized = normalizeRules(config.rules, totalPages, config.overlap!, config.offset!);

  // prepare pad width for padZeroIndex
  const totalRules = normalized.length;
  const padWidth = String(totalRules).length;

  for (let i = 0; i < normalized.length; ++i) {
    const rule = normalized[i]!;
    const ruleIndex = i + 1;

    const outPdf = await PDFDocument.create();
    const pagesToCopyIndices: number[] = [];
    for (const [s, e] of rule.ranges) {
      for (let p = s; p <= e; ++p) {
        pagesToCopyIndices.push(p - 1); // pdf-lib uses 0-based
      }
    }

    if (pagesToCopyIndices.length === 0) {
      console.warn(`Rule #${ruleIndex} (${rule.name}) produced no pages; skipping.`);
      continue;
    }

    const copiedPages = await outPdf.copyPages(srcDoc, pagesToCopyIndices);
    for (const pg of copiedPages) {
      outPdf.addPage(pg);
    }

    const outBytes = await outPdf.save();
    const padZeroIndex = String(ruleIndex).padStart(padWidth, "0");
    const filename = formatOutputName(
      config.output_name!,
      rule.name,
      ruleIndex,
      padZeroIndex
    );
    const outPath = path.join(config.output_dir!, filename);

    fs.writeFileSync(outPath, Buffer.from(outBytes));
    console.log(
      `Wrote ${outPath}  (pages: ${rule.ranges.map((r) => r.join("-")).join(",")})`
    );
  }

  console.log("Done.");
}

main().catch((err) => {
  console.error("Unhandled error:", err);
  process.exit(1);
});
