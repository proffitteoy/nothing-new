import assert from "node:assert"
import { describe, test } from "node:test"
import { Element } from "hast"
import rehypeSlug from "rehype-slug"
import { unified } from "unified"
import remarkParse from "remark-parse"
import remarkMath from "remark-math"
import remarkRehype from "remark-rehype"
import rehypeStringify from "rehype-stringify"
import { VFile } from "vfile"
import type { BuildCtx } from "../../util/ctx"
import type { FullSlug } from "../../util/path"
import { attachBlockReference } from "./blockReferences"
import { FrontMatter } from "./frontmatter"
import { ObsidianFlavoredMarkdown } from "./ofm"

async function renderObsidianMarkdown(source: string) {
  const ctx = { allSlugs: [] } as unknown as BuildCtx
  const plugin = ObsidianFlavoredMarkdown()
  const file = new VFile({
    value: plugin.textTransform!(ctx, source),
    data: { slug: "misc/test" as FullSlug },
  })
  return String(
    await unified()
      .use(remarkParse)
      .use(remarkMath)
      .use(plugin.markdownPlugins!(ctx))
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(plugin.htmlPlugins!(ctx))
      .use(rehypeStringify)
      .process(file),
  )
}

describe("Next static content capabilities", () => {
  test("aliases with and without a Markdown extension resolve to the same slug", async () => {
    const file = new VFile({ value: "---\naliases: [旧名.md, 旧名]\n---\n正文" })
    const ctx = { allSlugs: [] } as unknown as BuildCtx
    const processor = unified().use(remarkParse).use(FrontMatter().markdownPlugins!(ctx))
    await processor.run(processor.parse(file), file)
    assert.deepEqual([...new Set(file.data.aliases)], ["旧名"])
    assert.equal(file.data.frontmatter?.title, "无题")
  })

  test("keeps Mermaid source readable without expansion controls or dialogs", async () => {
    const html = await renderObsidianMarkdown("```mermaid\ngraph TD; A-->B\n```")
    assert.match(html, /graph TD; A(?:-->|--&#x3E;|--&gt;)B/)
    assert.match(html, /<pre><code class="language-mermaid"/)
    assert.doesNotMatch(html, /<button|<dialog|expand-button|data-clipboard/)
  })
  test("renders both folded callout markers as expanded, readable content", async () => {
    for (const marker of ["+", "-"]) {
      const html = await renderObsidianMarkdown(`> [!note]${marker} 标题\n> 正文\n>\n> 第二段`)
      assert.match(html, /callout-title/)
      assert.match(html, /正文/)
      assert.match(html, /第二段/)
      assert.doesNotMatch(
        html,
        /is-collapsed|is-collapsible|fold-callout-icon|data-callout-fold|<button/,
      )
    }
  })
})

describe("Obsidian reading line breaks", () => {
  test("parses a math heading or label inside one internal link", async () => {
    const html = await renderObsidianMarkdown("[[Note#2. $r_n$]] 以及 [[Other|令 $x=1$]]")
    assert.match(html, /<a href="Note#2-r_n">2\. <code[^>]*>r_n<\/code><\/a>/)
    assert.match(html, /<a href="Other">令 <code[^>]*>x=1<\/code><\/a>/)
    assert.doesNotMatch(html, /\[\[|\]\]/)
  })

  test("renders soft newlines, but keeps blank lines as paragraph boundaries", async () => {
    const html = await renderObsidianMarkdown("第一行\n第二行\n\n新段落\n\n\n末段")
    assert.equal(html, "<p>第一行<br>\n第二行</p>\n<p>新段落</p>\n<p>末段</p>")
  })

  test("keeps explicit breaks and inline formatting without duplicate breaks", async () => {
    const html = await renderObsidianMarkdown("**粗体**\n*斜体*  \n尾行\\\n最后")
    assert.equal((html.match(/<br>/g) ?? []).length, 3)
    assert.match(html, /<strong>粗体<\/strong><br>/)
    assert.match(html, /<em>斜体<\/em><br>/)
  })

  test("retains callout titles and breaks within their body", async () => {
    const html = await renderObsidianMarkdown("> [!note] 标题\n> 第一行\n> 第二行")
    assert.match(html, /data-callout="note"/)
    assert.match(html, /callout-title-inner.*标题/)
    assert.match(html, /第一行<br>\n第二行/)
  })

  test("keeps numbered Chinese callout names intact and leaves the proof in the body", async () => {
    const html = await renderObsidianMarkdown("> [!命题2.1]\n> 令 $x>0$，则…\n\n>[!定义]\n> 第二段")
    assert.match(html, /data-callout="命题2\.1"/)
    assert.match(html, /callout-title-inner[^>]*><p>命题2\.1<\/p>/)
    assert.match(html, /data-callout="定义"/)
    assert.match(html, /class="callout-content"[\s\S]*?令 /)
    assert.doesNotMatch(html, /\[!/)
  })

  test("keeps list nesting, ordinary spaces, and non-breaking spaces", async () => {
    const html = await renderObsidianMarkdown("- 外层\n  续行\n  - 内层\n\nA  B&nbsp;C")
    assert.match(html, /<li>外层<br>\n续行\n<ul>/)
    assert.match(html, /<li>内层<\/li>/)
    assert.match(html, /A  B(?:&#xA0;|\u00a0)C/)
  })

  test("does not insert breaks into code, math, or raw HTML", async () => {
    const html = await renderObsidianMarkdown(
      "```text\n  a\n    b\n```\n\n`a  b`\n\n$$\na +\nb\n$$\n\n<div>raw\ntext</div>",
    )
    assert.doesNotMatch(html, /<br>/)
    assert.match(html, /<code class="language-text">  a\n    b\n<\/code>/)
    assert.match(html, /<code>a  b<\/code>/)
    assert.match(html, /a \+\nb/)
    assert.match(html, /<div>raw\ntext<\/div>/)
  })
})

describe("Obsidian block references", () => {
  test("preserves a heading slug while adding a block anchor", async () => {
    const heading: Element = {
      type: "element",
      tagName: "h3",
      properties: {},
      children: [{ type: "text", value: "1. 群上的第一同构定理" }],
    }
    const tree = { type: "root" as const, children: [heading] }

    attachBlockReference(heading, "14f179")
    await unified().use(rehypeSlug).run(tree)

    assert.strictEqual(heading.properties.id, "1-群上的第一同构定理")
    assert.deepStrictEqual(heading.children[0], {
      type: "element",
      tagName: "span",
      properties: {
        id: "14f179",
        ariaHidden: "true",
      },
      children: [],
    })
  })

  test("keeps block references on non-heading elements unchanged", () => {
    const paragraph: Element = {
      type: "element",
      tagName: "p",
      properties: {},
      children: [{ type: "text", value: "正文" }],
    }

    attachBlockReference(paragraph, "d22522")

    assert.strictEqual(paragraph.properties.id, "d22522")
    assert.strictEqual(paragraph.children.length, 1)
  })
})
