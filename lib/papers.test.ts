import assert from "node:assert/strict"
import { describe, it } from "node:test"
import seedReports from "../data/tda-reports.json"
import snapshot from "../data/paper-library.json"
import { compilePaperReports, normalizePaperMarkdown, renderPaperMarkdown } from "./papers"

describe("TDA report publishing", () => {
  it("resolves cross-section links and figures before selecting the paper's own source", async () => {
    const markdown = [
      "# TDA 每周新论文报告｜2026-11-02",
      '[paper]: https://doi.org/10.1234/article "Article"',
      '[fig]: /figure.png "Proof"',
      "### 1 、 [Title][paper]",
      "- 作者 ：甲、乙\n- 首次提交：2026-12-10\n- 阅读优先级：高",
      "![示意图][fig] 参考 https://arxiv.org/abs/2412.34567",
    ].join("\n\n")
    const [report] = await compilePaperReports([{ path: "reports/2026-11-02.md", markdown }])
    const [paper] = report.papers
    assert.equal(paper.url, "https://doi.org/10.1234/article")
    assert.match(paper.html, /src="\/figure.png".*title="Proof"/)
    assert.deepEqual(paper.authors, ["甲", "乙"])
    assert.equal(paper.year, "2026")
    assert.equal(paper.priority, "高")
  })

  it("rejects sections with only hidden metadata or dividers", async () => {
    const markdown =
      "# TDA 每周新论文报告｜2026-11-02\n\n### 1. Title\n\n<!-- draft -->\n\n---\n\n[id]: /ref"
    await assert.rejects(
      compilePaperReports([{ path: "reports/2026-11-02.md", markdown }]),
      /no readable/,
    )
  })

  it("prefers the first preprint over an earlier DOI and falls back to the first DOI", async () => {
    const markdown = [
      "# TDA 每周新论文报告｜2026-11-02",
      "### 1. Both",
      "https://doi.org/10.1234/a https://arxiv.org/abs/2412.34567 https://arxiv.org/abs/2412.12345",
      "### 2、DOI",
      "https://doi.org/10.1234/b https://doi.org/10.1234/c",
    ].join("\n\n")
    const [report] = await compilePaperReports([{ path: "reports/2026-11-02.md", markdown }])
    assert.deepEqual(
      report.papers.map((paper) => paper.url),
      ["https://arxiv.org/abs/2412.34567", "https://doi.org/10.1234/b"],
    )
  })

  it("accepts a single BOM and LF/CRLF without changing the uploaded payload", async () => {
    const source = seedReports[0]
    const lf = source.markdown.replaceAll("\r\n", "\n")
    const expected = await compilePaperReports([source])
    for (const markdown of [
      lf,
      lf.replaceAll("\n", "\r\n"),
      "\uFEFF" + lf,
      "\uFEFF" + lf.replaceAll("\n", "\r\n"),
    ]) {
      const entry = Object.freeze({ ...source, markdown })
      const [actual] = await compilePaperReports(Object.freeze([entry]))
      assert.deepEqual(
        actual.papers.map((paper) => [paper.title, paper.url, paper.authors]),
        expected[0].papers.map((paper) => [paper.title, paper.url, paper.authors]),
      )
      assert.equal(entry.markdown, markdown)
    }
  })

  it("matches the whole first line and treats CR followed by LF as a valid newline", async () => {
    const heading = "# TDA 每周新论文报告｜2026-11-02"
    const body = "\n\n### 1. Test\n\nReadable body"
    for (const markdown of [
      heading + " suffix" + body,
      heading + " " + body,
      heading + "\t" + body,
      heading + "\u00a0" + body,
      " " + heading + body,
      "\n" + heading + body,
      "\uFEFF\uFEFF" + heading + body,
      heading + "\rnot-LF" + body,
    ]) {
      await assert.rejects(compilePaperReports([{ path: "reports/2026-11-02.md", markdown }]))
    }
    assert.equal(
      (
        await compilePaperReports([
          { path: "reports/2026-11-02.md", markdown: heading + "\r" + body },
        ])
      ).length,
      1,
    )
    const [report] = await compilePaperReports([
      {
        path: "reports/2026-11-02.md",
        markdown: (heading + body + "\n\n```md\nfirst\n# ordinary code\nlast\n```").replaceAll(
          "\n",
          "\r\n",
        ),
      },
    ])
    assert.match(report.papers[0].html.replaceAll("\r\n", "\n"), /first\n# ordinary code\nlast/)
  })

  it("keeps raw character and archive limits at their exact boundaries", async () => {
    const prefix =
      "\uFEFF# TDA 每周新论文报告｜2026-11-02\r\n\r\n### 1. Boundary\r\n\r\n```text\r\n"
    const suffix = "\r\n```\r\n"
    const padding = "x".repeat(200_000 - prefix.length - suffix.length)
    const markdown = prefix + padding + suffix
    const input = { path: "reports/2026-11-02.md", markdown }
    const [report] = await compilePaperReports([input])
    assert.ok(report.papers[0].html.includes(padding))
    await assert.rejects(compilePaperReports([{ ...input, markdown: markdown + "x" }]))
    const archive = Array.from({ length: 53 }, (_, index) => {
      const date = new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10)
      return {
        path: `reports/${date}.md`,
        markdown: `# TDA 每周新论文报告｜${date}\n\n### 1. Paper\n\nBody`,
      }
    })
    assert.equal((await compilePaperReports(archive.slice(0, 52))).length, 52)
    await assert.rejects(compilePaperReports(archive))
  })

  it("rejects oversized raw input before scanning or normalizing its text", async (t) => {
    const split = String.prototype.split
    const replace = String.prototype.replace
    let oversizedOperations = 0
    t.mock.method(
      String.prototype,
      "split",
      function (this: string, ...args: Parameters<typeof split>) {
        if (this.length > 200_000) oversizedOperations++
        return Reflect.apply(split, this, args)
      },
    )
    t.mock.method(
      String.prototype,
      "replace",
      function (this: string, ...args: Parameters<typeof replace>) {
        if (this.length > 200_000) oversizedOperations++
        return Reflect.apply(replace, this, args)
      },
    )
    for (const prefix of ["", "\uFEFF"]) {
      await assert.rejects(
        compilePaperReports([
          { path: "reports/2026-11-02.md", markdown: prefix + "x".repeat(200_001) },
        ]),
        /report too large/,
      )
    }
    assert.equal(oversizedOperations, 0)
  })

  it("splits the real reports without losing reviews, links, or conclusions", async () => {
    const reports = await compilePaperReports([...seedReports].reverse())
    assert.deepEqual(
      reports.map((report) => [report.date, report.papers.length]),
      [
        ["2026-11-02", 6],
        ["2026-10-30", 3],
      ],
    )
    assert.match(reports[0].papers[0].html, /独立学术评价/)
    assert.equal(reports[0].papers[0].priority, "高")
    assert.deepEqual(reports[0].papers[0].authors, ["Junyan Chu", "Shizuo Kaji", "Meiyan Kang"])
    assert.equal(reports[0].papers[0].year, "2026")
    assert.equal(reports[0].papers[0].url, "https://arxiv.org/abs/2610.36843")
    assert.match(
      reports[0].papers[0].html,
      /<a href="https:\/\/arxiv\.org\/abs\/2610\.36843" target="_blank" rel="noopener noreferrer">/,
    )
    assert.match(reports[1].papers[2].title, /^Spectral Braids/)
    assert.match(reports[1].conclusion, /综合判断/)
  })

  it("renders abstracts with the report renderer and opens navigation links in new tabs", async () => {
    const html = await renderPaperMarkdown(
      "**Abstract** with $H_1$ and `code`.\n\n- First\n- Second\n\n[paper](https://doi.org/10.1234/paper) [note](/blog/math/note) [section](#section)\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert%281%29)",
    )
    assert.match(html, /<strong>Abstract<\/strong>/)
    assert.match(html, /class="katex"/)
    assert.match(html, /<code>code<\/code>/)
    assert.match(html, /<ul>\s*<li>First<\/li>\s*<li>Second<\/li>\s*<\/ul>/)
    assert.match(
      html,
      /<a href="https:\/\/doi\.org\/10\.1234\/paper" target="_blank" rel="noopener noreferrer">paper<\/a>/,
    )
    assert.match(
      html,
      /<a href="\/blog\/math\/note" target="_blank" rel="noopener noreferrer">note<\/a>/,
    )
    assert.match(html, /<a href="#section">section<\/a>/)
    assert.doesNotMatch(html, /<script|href="javascript:/)
  })

  it("renders math and Markdown while discarding executable HTML and unsafe links", async () => {
    const [report] = await compilePaperReports([
      {
        path: "reports/2026-11-02.md",
        markdown:
          "# TDA 每周新论文报告｜2026-11-02\n\n导读\n\n### 1. Test\n\n**摘要** $H_1$\n\n作者研究一个问题。\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert%281%29)\n\n## 综合判断\n\n结语",
      },
    ])
    assert.match(report.papers[0].html, /class="katex"/)
    assert.deepEqual(report.papers[0].authors, [])
    assert.match(report.papers[0].html, /<strong>摘要<\/strong>/)
    assert.doesNotMatch(report.papers[0].html, /<script|href="javascript:/)
    assert.match(report.introduction, /导读/)
    assert.match(report.conclusion, /结语/)
  })

  it("cleans the real latest report's formula notation, including nested functions and half-open intervals", async () => {
    const markdown = String.raw`维数 (d\leq2) 与 (d\geq3)，系数 (mathbb F_2)，曲线 (mathcal M) 和 (gamma)。

递归 (Q^n,Q^{n-1},\ldots,Q^1)，映射 (B^nG\simeq K(G,n))，区间 ([a,b)) 和尺度 (alpha\in[a,b/2))。

带宽 (h_n=n^{-1/(2N+2)})，上界 (O(n^{-2/(2N+2)}))；裸公式 SW_1、p≥1、2^(1/p)d_p≤d_p^r≤2d_p。`
    const normalized = normalizePaperMarkdown(markdown)
    for (const formula of [
      String.raw`$d\leq2$`,
      String.raw`$\mathbb F_2$`,
      String.raw`$\mathcal M$`,
      String.raw`$\gamma$`,
      String.raw`$B^nG\simeq K(G,n)$`,
      String.raw`$[a,b)$`,
      String.raw`$\alpha\in[a,b/2)$`,
      String.raw`$h_n=n^{-1/(2N+2)}$`,
      String.raw`$O(n^{-2/(2N+2)})$`,
      String.raw`$2^{1/p}d_p≤d_p^r≤2d_p$`,
    ])
      assert.ok(normalized.includes(formula), `${formula} missing from ${normalized}`)
    const html = await renderPaperMarkdown(markdown)
    assert.doesNotMatch(html, /katex-error/)
    assert.equal((html.match(/class="katex"/g) ?? []).length, 14)
    assert.equal(normalizePaperMarkdown(normalized), normalized)
  })

  it("separates the real November 16 URLs from Chinese punctuation and adjacent strong labels", async () => {
    const [report] = await compilePaperReports([
      {
        path: "reports/2026-11-16.md",
        markdown:
          "# TDA 每周新论文报告｜2026-11-16\n\n### 1. Relevant pairs\n\n**原文：** https://arxiv.org/abs/2611.09610；**HTML 全文：** https://arxiv.org/html/2611.09610；**标识：** arXiv:2611.09610；预印本 DOI：https://doi.org/10.48550/arXiv.2611.09610（注册状态以论文页为准）。**分类：** math.AT。",
      },
    ])
    const paper = report.papers[0]
    assert.equal(paper.url, "https://arxiv.org/abs/2611.09610")
    assert.match(paper.html, /<strong>HTML 全文：<\/strong>/)
    assert.match(paper.html, /<strong>标识：<\/strong>/)
    assert.match(paper.html, /<strong>分类：<\/strong>/)
    assert.match(paper.html, /href="https:\/\/doi.org\/10.48550\/arXiv.2611.09610"/)
    assert.doesNotMatch(paper.html, /%EF%BC|\*\*/)
  })

  it("keeps balanced brackets and strips only the excess from long link and formula endings", () => {
    const url = "https://doi.org/10.1234/Article(2)"
    const closing = ")]".repeat(800)
    const input = url + closing + "。H_1(X)" + closing + "."
    const expected = "<" + url + ">" + closing + "。$H_1(X)$" + closing + "."
    assert.equal(normalizePaperMarkdown(input), expected)
    assert.equal(normalizePaperMarkdown(expected), expected)
  })

  it("cleans imported abstract TeX prose and backslash-wrapped formulas from the actual snapshot", async () => {
    const persistent = snapshot.papers.find(
      (paper) => paper.title === "Persistent Laplacians: properties, algorithms and implications",
    )!
    const statistics = snapshot.papers.find(
      (paper) =>
        paper.title === "Two-sample tests for relevant differences in persistence diagrams",
    )!
    const mapping = snapshot.papers.find((paper) => paper.abstract.includes("øverline"))!
    assert.match(await renderPaperMarkdown(persistent.abstract), /<em>persistent Laplacian<\/em>/)
    const prose = await renderPaperMarkdown(statistics.abstract)
    assert.match(prose, /Fréchet/)
    assert.doesNotMatch(prose, /Fr\{é\}chet|w\.r\.t\.\\/)
    const html = await renderPaperMarkdown(mapping.abstract)
    assert.doesNotMatch(html, /katex-error|øverline/)
    assert.match(html, /f: S \\rightarrow S/)
    assert.match(html, /\\overline M_f/)
  })

  it("normalizes explicit TeX delimiters and PDF Chinese line wraps while preserving source boundaries", async () => {
    const markdown = String.raw`正文 \(H_1(X)\)。

\[x^2 + y^2 = 1\]

非正截面曲率度量构
成的空间。

下一段。`
    const normalized = normalizePaperMarkdown(markdown)
    assert.ok(normalized.includes("$H_1(X)$"))
    assert.ok(normalized.includes("\n\n$$\nx^2 + y^2 = 1\n$$\n\n"))
    assert.ok(normalized.includes("度量构成的空间。\n\n下一段。"))
    assert.doesNotMatch(await renderPaperMarkdown(markdown), /katex-error/)
    assert.equal(normalizePaperMarkdown(normalized), normalized)
  })

  it("preserves code, existing math, explicit destinations, ordinary prose and ambiguous broken formulas", async () => {
    const markdown = [
      String.raw`$\text{Fr{é}chet} + x_1$ and $$H_0$$`,
      "Inline `(d\\leq2) https://example.com；**label**`",
      "~~~tex\n\\(H_0\\)\nSW_1\n~~~",
      "[label](https://example.com/a_(b)?x_1=2&name=；) and <https://example.com/a_(b)>",
      "(NLP) (or, in more generality, sequences) (arXiv v1) snake_case foo_bar",
      "(i) AI-generated text, (ii) ordinary prose; flattened ∑n=0∞ and 1<α<∞.",
      String.raw`C:\temp\file.txt and (\unknown{X}) and unmatched \(H_1`,
      "Price $20 and $30. [unsafe](javascript:alert%281%29)",
    ].join("\n\n")
    const normalized = normalizePaperMarkdown(markdown)
    assert.equal(normalized, markdown)
    assert.doesNotMatch(await renderPaperMarkdown(markdown), /href="javascript:|katex-error/)
  })

  it("rejects invalid dates, duplicate reports, path traversal, and unsupported report layouts", async () => {
    for (const input of [
      [],
      [seedReports[0], seedReports[0]],
      [{ ...seedReports[0], path: "../reports/2026-11-02.md" }],
      [{ ...seedReports[0], path: "reports/2026-02-31.md" }],
      [{ ...seedReports[0], markdown: "# Wrong report" }],
      [
        {
          path: "reports/2026-11-02.md",
          markdown: "# TDA 每周新论文报告｜2026-11-02\n\nNo papers",
        },
      ],
    ]) {
      await assert.rejects(compilePaperReports(input))
    }
  })
})
