# JsonRoundtrip

[**Live demo · 在线试用 →**](https://wjdjwh.github.io/jsonroundtrip/) · [CLI](#command-line) · [中文说明](#中文使用说明)

Start with the sample order. The page loads from GitHub Pages and processes JSON in your browser. Use the offline copy for private data.

**Find duplicate keys and numbers that change when JavaScript reads and writes JSON.** Check an API response, config file or test fixture and jump to the original line and column.

| Input | After `JSON.stringify(JSON.parse(text))` | What happened |
| --- | --- | --- |
| `{"role":"reader","\u0072ole":"editor"}` | `{"role":"editor"}` | The escaped key overwrote the first value. |
| `9007199254740993` | `9007199254740992` | The order ID changed by one. |
| `9007199254740994` | `9007199254740994` | Outside the safe integer range, but exactly representable. |
| `14.00` | `14` | Only the spelling changed. |

**Try it offline** · Open [index.html](index.html) on GitHub, choose **Download raw file**, then open the saved HTML in your browser. The Chinese interface starts with a clickable example. [中文使用说明](#中文使用说明)

**Node.js CLI** · Run `node cli.cjs example/order.json` with Node.js 22+. The example exits with 1 because it contains changes. [CLI options and exit codes](#command-line)

No third-party packages are needed. Reports include positions and categories while omitting file paths, keys and values. [MIT](LICENSE)

![An example order with a repeated property and numerical changes](docs/preview.png)

## Why check before parsing?

The [ECMAScript parsing rules](https://tc39.es/ecma262/multipage/structured-data.html#sec-json.parse) retain the last value for a repeated key. A parsed object has already lost the earlier occurrence. Large numeric identifiers can also change in transit, as illustrated by [a Cypress API test case](https://github.com/cypress-io/cypress/issues/8154).

JsonRoundtrip preserves each source location, compares intact number tokens with their actual JavaScript output and produces a report without copying identifiers into logs. For other workflows, [ESLint's JSON rule](https://github.com/eslint/json/blob/main/docs/rules/no-duplicate-keys.md) checks duplicate keys in a linter and [lossless-json](https://github.com/josdejong/lossless-json) supports custom number handling in an application.

## Quick start

Double-click **index.html** in a modern browser. The Chinese interface starts with a synthetic order. The four counters show one duplicate, three changed numbers, one lost negative sign on zero and one unchanged integer beyond the safe range. The price also changes spelling. Click a location to select the original token.

Choose **清空** to clear the demo and paste your JSON, then **检查 JSON** to scan. **选择文件** loads a UTF-8 file. **显示键与数字** reveals key and number previews in the results only. It starts off for your own inputs. The source editor remains visible. **导出位置报告** exports all findings across filters and pages.

### Command line

Use Node.js 22 or later. No packages are needed.

```sh
node cli.cjs --help
node cli.cjs example/order.json
node cli.cjs --json example/order.json
node cli.cjs --json - < example/order.json
```

The final command uses POSIX shell redirection. Use `-` for UTF-8 stdin or specify a regular local file. Use `--` before paths that begin with a dash. The example exits with 1.

| Exit | Meaning |
| --- | --- |
| 0 | No overwritten property, changed number or lost negative zero. Advisory findings can still appear. |
| 1 | At least one of these changes. |
| 2 | Invalid JSON, unsupported size, read error or incorrect arguments. |

Plain text and JSON reports include counts, finding categories and one-based line and column positions. Columns count UTF-16 units. CRLF advances one line. Reports omit paths, keys, input values and output tokens. Locations and categories can still reveal metadata. Neither the browser tool nor the CLI sends or stores inputs. Your environment controls terminal history, extensions and files you save.

## How to read a result

| Original token | Written token | Category |
| --- | --- | --- |
| `9007199254740993` | `9007199254740992` | Integer value changes |
| `9007199254740994` | same | Outside the safe range, exactly representable |
| `1000000000000000100` | same | Internal integer is 1000000000000000128 |
| `1000000000000000128` | `1000000000000000100` | Integer value changes on serialization |
| `0.1234567890123456789` | `0.12345678901234568` | Decimal value changes |
| `-0` | `0` | Negative sign lost |
| `1e400` | `null` | Overflow |
| `1e-400` | `0` | Underflow |
| `14.00` | `14` | Spelling only |

The scanner compares decoded keys within each object, preserving case and Unicode composition. In `{"a":1,"\u0061":2}` the second spelling overwrites the first. Each repetition points to the preceding occurrence. Numeric tokens in discarded subtrees are marked separately and excluded from numerical changes. Nested duplicate events still count.

Numeric comparisons use sign, significant decimal digits and an integer power of ten. The input exponent is never expanded. A finite unchanged integer beyond ±9,007,199,254,740,991 gets an additional exactness check against the integer stored by JavaScript. An unchanged decimal such as 0.1 can still be inexact in binary arithmetic. See [RFC 8259 on numeric interoperability](https://www.rfc-editor.org/rfc/rfc8259#section-6).

The scope is one strict JSON document. No JSON5, comments, BOM, trailing commas or concatenated documents. The scanner does not compare field order, string escapes or layout. The page may shorten long previews and escape directional controls. Use the position buttons to inspect the source.

## 中文使用说明

双击打开 **index.html**，示例中第 4 行的键经转义还原后与第 3 行相同。第 6 行订单号末位改变，第 7 行小数被舍入，第 8 行数字溢出写成 null。第 9 行负零失去负号，单独计数。示例共 7 条提示。

清空后粘贴自己的内容，点击 **检查 JSON**，或直接选择 UTF-8 文件。点击位置按钮选中原文。重复键会同时提供上一次出现的位置。勾选 **显示键与数字** 可查看页面预览。位置报告始终省略文件名、原文、键名和数值，包含所有提示，不受筛选或分页影响。

超出安全整数范围的值即使本次写回未变，仍需核对后续计算。小数仅写法变化也会单独标记。被重复键覆盖的旧值不计入写回数值变化。行列从 1 开始，列按 UTF-16 码元计。

## Limits and development

Files and stdin are limited to 1 MiB of UTF-8. Text accepts at most 1,048,576 UTF-16 units, 60,000 JSON values including containers, 96 levels of containers and 2,048 characters per number. Over-limit input fails as a whole.

Edit `src/`, rebuild the standalone page and run the tests.

```sh
node build.cjs
node build.cjs --check
node --test
```
