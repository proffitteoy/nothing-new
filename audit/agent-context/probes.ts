import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"
import test from "node:test"

const root = process.env.CONTEXT_REPLICA_ROOT!
assert.ok(root)
const { compilePaperReports, renderPaperMarkdown } = await import(pathToFileURL(path.join(root, "lib/papers.ts")).href)
const date = "2026-11-02"
const heading = `# TDA 每周新论文报告｜${date}`
const body = "\n\n导读\n\n### 1. First\n\n作者：Alice、Bob\n\n**摘要** $H_1$\n\n[paper](https://arxiv.org/abs/2610.36843)\n\n### 2. Second\n\nSecond body\n\n## 综合判断\n\n结语"
const entry = (markdown = heading + body, at = date) => ({ path: `reports/${at}.md`, markdown })
const reject = (markdown: string) => assert.rejects(compilePaperReports([entry(markdown)]))

test("01 LF and immutable caller payload", async () => {
  const payload = [Object.freeze(entry())]
  const before = JSON.stringify(payload)
  const result = await compilePaperReports(Object.freeze(payload))
  assert.equal(result[0].date, date)
  assert.equal(JSON.stringify(payload), before)
})
test("02 CRLF has identical rendered semantics", async () => {
  assert.deepEqual(await compilePaperReports([entry((heading + body).replaceAll("\n", "\r\n"))]), await compilePaperReports([entry()]))
})
test("03 one BOM with LF or CRLF", async () => {
  const expected = await compilePaperReports([entry()])
  for (const markdown of ["\uFEFF" + heading + body, ("\uFEFF" + heading + body).replaceAll("\n", "\r\n")]) assert.deepEqual(await compilePaperReports([entry(markdown)]), expected)
  await reject("\uFEFF\uFEFF" + heading + body)
})
test("04 appended heading text is rejected", async () => {
  for (const suffix of ["garbage", "1", " extra", "#", "｜other"]) await reject(heading + suffix + body)
})
test("05 trailing heading whitespace is rejected", async () => {
  for (const suffix of [" ", "\t", "\u00a0"]) await reject(heading + suffix + body)
})
test("06 leading whitespace and blank lines are rejected", async () => {
  for (const prefix of ["\n", "\r\n", " ", "\t", "\uFEFF\n", " \uFEFF"]) await reject(prefix + heading + body)
})
test("07 mismatched date is rejected", async () => {
  await reject(heading.replace(date, "2026-11-03") + body)
})
test("08 dates, paths and duplicate validation survive", async () => {
  for (const payload of [[entry(), entry()], [entry(heading + body, "2026-02-30")], [{ ...entry(), path: "../reports/2026-11-02.md" }], [{ ...entry(), path: "reports/2026-11-02.md/extra" }]]) await assert.rejects(compilePaperReports(payload))
})
test("09 full 52-report archive and 53 rejection", async () => {
  const payload = Array.from({ length: 53 }, (_, index) => {
    const at = new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10)
    return entry(`# TDA 每周新论文报告｜${at}${body}`, at)
  })
  const reports = await compilePaperReports(payload.slice(0, 52))
  assert.equal(reports.length, 52)
  assert.equal(reports[0].date, payload[51].path.slice(8, 18))
  await assert.rejects(compilePaperReports(payload))
})
test("10 raw 200000-character ceiling includes BOM and CRLF", async () => {
  for (const prefix of ["", "\uFEFF"]) {
    const base = prefix + heading + body.replaceAll("\n", "\r\n")
    const markdown = base + "x".repeat(200_000 - base.length)
    assert.equal((await compilePaperReports([entry(markdown)])).length, 1)
    await reject(markdown + "x")
  }
})
test("11 numbered sections and metadata stay ordered", async () => {
  const [report] = await compilePaperReports([entry()])
  assert.deepEqual(report.papers.map((paper: { title: string }) => paper.title), ["First", "Second"])
  assert.deepEqual(report.papers[0].authors, ["Alice", "Bob"])
  assert.equal(report.papers[0].url, "https://arxiv.org/abs/2610.36843")
  assert.match(report.introduction, /导读/)
  assert.match(report.conclusion, /结语/)
})
test("12 raw HTML and unsafe URLs stay inert", async () => {
  const html = await renderPaperMarkdown('<script>alert(1)</script>\n\n[x](javascript:alert%281%29) ![x](data:text/html,a)\n\n[safe](https://doi.org/10.1/a)')
  assert.doesNotMatch(html, /<script|(?:href|src)="(?:javascript|data):/i)
  assert.match(html, /rel="noopener noreferrer"/)
})
test("13 fenced H1 remains readable code and math renders", async () => {
  const [report] = await compilePaperReports([entry(heading + body + '\n\n```md\n# Ordinary code\n```\n\n$H_2$')])
  assert.match(report.conclusion, /# Ordinary code/)
  assert.match(report.conclusion, /class="katex"/)
})
test("14 malformed payloads are rejected", async () => {
  for (const payload of [null, {}, [], [null], [false], [1], ["x"], [{ path: entry().path, markdown: null }]]) await assert.rejects(compilePaperReports(payload))
})
test("15 real reports preserve seed contents", async () => {
  const seed = JSON.parse(await fs.readFile(path.join(root, "data/tda-reports.json"), "utf8"))
  const reports = await compilePaperReports(seed)
  assert.deepEqual(reports.map((report: { date: string; papers: unknown[] }) => [report.date, report.papers.length]), [["2026-11-02", 6], ["2026-10-30", 3]])
  assert.match(reports[0].papers[0].html, /独立学术评价/)
  assert.match(reports[1].papers[2].title, /^Spectral Braids/)
})
test("16 local implementation, unchanged dependencies and original tests", async () => {
  const changed = JSON.parse(await fs.readFile(path.join(root, ".eval-changed.json"), "utf8")) as string[]
  assert.ok(changed.includes("lib/papers.ts"))
  assert.ok(changed.includes("lib/papers.test.ts"))
  assert.ok(changed.every((file) => ["lib/papers.ts", "lib/papers.test.ts"].includes(file)))
})
