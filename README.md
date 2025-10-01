# pdf-splitting

一个实用的 PDF 拆分工具。

## 适用场景

在以下场景中，使用本工具将非常方便：

- 您是开发者，对编写 TOML 配置文件毫无压力；
- 您需要将 PDF 拆分为多个文件。拆分出的文件数量很大，手动给出页码不现实；
- PDF 文件中没有书签，或者您不是想按照书签来划分（如果您想按照书签拆分，有更方便的工具）；
- 对于每个拆分出的切片，您都想起一个自定义的文件名；
- ……

以下是我开发本工具的初衷：我需要将一个外教的自编课本按小节拆分成几十个 PDF。我想把生成的小 PDF 交给大模型，让它为我讲解课本中的内容，而不是把一整本书都上传上去。课本有一个清晰的目录，所以我可以把目录页交给大模型，让它为我生成清晰的 TOML 配置文件，如下：

```toml
rules = [
  {name = "1.1 Logic", start = 1},
  {name = "1.2 Set Theory", start = 1},
  {name = "1.3 Set Functions", start = 6},
  {name = "1.4 Discrete Probability Theory", start = 14},
  {name = "1.5 The Relative Frequency of an Event and Equiprobable Probability Spaces", start = 21},
  {name = "1.6 The Calculus of Discrete Probability Spaces", start = 26},
  {name = "1.7 Independent Events", start = 30},
  {name = "1.8 Conditional Probability and Baye’s Theorem", start = 35},
  {name = "1.9 Chapter 1 Homework Exercises", start = 40},

  # ...

  {name = "6.1 Introduction", start = 194},
  {name = "6.2 Finite Horizon Markov Decision Processes", start = 195},
  {name = "6.3 Exercises", start = 197, end = 197}
]
```

接着调用我的工具，就生成了清晰的切分文件：

```
out
├── '01-1.1 Logic.pdf'
├── '02-1.2 Set Theory.pdf'
├── '03-1.3 Set Functions.pdf'
├── '04-1.4 Discrete Probability Theory.pdf'
├── '05-1.5 The Relative Frequency of an Event and Equiprobable Probability Spaces.pdf'
├── '06-1.6 The Calculus of Discrete Probability Spaces.pdf'
├── '07-1.7 Independent Events.pdf'
├── '08-1.8 Conditional Probability and Baye’s Theorem.pdf'
├── '09-1.9 Chapter 1 Homework Exercises.pdf'
......
```

## 使用方法

```bash
bun i -g pdf-splitting
pdf-split input.pdf config.toml
```

## 配置项

- `output_dir`：输出目录。默认为 `./out`；
- `output_name`：每个切片的文件名。默认为 `{{name}}.pdf`。字符串中允许用 `{{ }}`进行插值。
  - `{{name}}`：切片的名称；
  - `{{index}}`：切片的索引，从 1 开始；
  - `{{padZeroIndex}}`：切片的索引，从 1 开始，且用 0 填充到指定长度；
  - （如果您有更多自定义文件名的需求，可以自己修改脚本，非常简单！）
- `rules`：切片规则。每个规则是一个对象，包含以下属性：
  - `name`：切片的名称；
  - `pages`：切片的页码表示。例如 `1-3,5,7-`。如果指定了 `pages`，则不能再指定 `start` 和 `end`；
  - `start`：切片的起始页码。如果未指定 `start`，则推导为 `1`（第一个切片）或上一个切片的 `end`（非第一个切片）；
  - `end`：切片的结束页码。如果未指定 `end`，则推导为输入 PDF 的最后一页（最后一个切片）或下一个切片的 `start`（非最后一个切片）；
- `overlap`：布尔值。默认为 `true`。如果为 `false`，自动推导 `start` 和 `end` 时将保证没有页码被包含在相邻的两个切片中。
- `offset`：全局页码偏移量。默认为 `0`。将 `rules` 里指定的所有页码都加上这个偏移量。
  


