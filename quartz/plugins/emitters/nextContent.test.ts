import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, it } from "node:test"
import type { Root } from "hast"
import { unified } from "unified"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { toHtml } from "hast-util-to-html"
import { VFile } from "vfile"
import sharp from "sharp"

import nextConfig from "../../../next.config"
import type { BuildCtx } from "../../util/ctx"
import type { FilePath, FullSlug, SimpleSlug } from "../../util/path"
import type { NoteArtifact } from "../../../lib/notes/types"
import type { ProcessedContent } from "../vfile"
import { Latex } from "../transformers/latex"
import { Description } from "../transformers/description"
import { GitHubFlavoredMarkdown } from "../transformers/gfm"
import {
  NextContentArtifacts,
  buildNextImageUrl,
  buildRss,
  getLegacyBlogAliases,
  getDescriptionHtml,
  getNoteRoute,
  getNoteToc,
  getNoteSection,
  getResponsiveImageAttributes,
  isOptimizableSiteImage,
  resolveNoteCover,
} from "./nextContent"

it("emits one public search index and resolves aliases, backlinks and paper links from the same notes", async () => {
  const cwd = process.cwd()
  const root = await mkdtemp(path.join(tmpdir(), "notes-emit-"))
  try {
    process.chdir(root)
    await mkdir("content")
    const ctx = {
      argv: { directory: "content" },
      cfg: { configuration: { ignorePatterns: [] } },
    } as unknown as BuildCtx
    const note = (slug: string): ProcessedContent => [
      { type: "root", children: [] },
      new VFile({
        data: {
          slug: slug as FullSlug,
          relativePath: `${slug}.md` as FilePath,
          text: " 搜索正文 ",
        },
      }),
    ]
    const target = note("math/原文")
    target[0].children.push({
      type: "element",
      tagName: "h2",
      properties: { id: "标题" },
      children: [],
    })
    target[1].data.aliases = ["旧名" as FullSlug]
    target[1].data.toc = [
      { depth: 0, text: "标题", slug: "标题" },
      { depth: 1, text: "例子", slug: "例子" },
      { depth: 0, text: "补充", slug: "补充" },
      { depth: 1, text: "例子", slug: "例子-1" },
    ]
    const source = note("misc/随想")
    await mkdir("public/chatter-covers", { recursive: true })
    const cover = "/chatter-covers/插画 + 封面.jpg"
    await sharp({ create: { width: 2160, height: 1080, channels: 3, background: "#557baa" } })
      .jpeg()
      .toFile(path.join("public", cover))
    source[1].data.frontmatter = { title: "随想", socialImage: cover }
    source[1].data.links = ["旧名", "math/原文"] as SimpleSlug[]
    source[0].children.push({
      type: "element",
      tagName: "a",
      properties: { "data-slug": "旧名", href: "../旧名#标题" },
      children: [{ type: "text", value: "doi:10.1234/ABC" }],
    })
    for (const [slug, label] of [
      ["旧名", "章节已改名"],
      ["math", "目录链接"],
      ["未发布", "引用文字"],
      ["F:/example/file.py", "file.py"],
    ]) {
      source[0].children.push({
        type: "element",
        tagName: "a",
        properties: { "data-slug": slug, href: "../" + slug + "#失效" },
        children: [{ type: "text", value: label }],
      })
    }
    source[0].children.push(
      { type: "element", tagName: "table", properties: {}, children: [] },
      { type: "element", tagName: "img", properties: { src: "../图片/图.png" }, children: [] },
    )
    const pipeline = mathPipeline()
    const equations = await pipeline.run(pipeline.parse("$$\nx^2\n$$\n\n$$\nx^2\n$$"))
    source[0].children.push(...equations.children)
    const emit = async () => {
      const paths: string[] = []
      for await (const file of await NextContentArtifacts().emit(ctx, [source, target]))
        paths.push(file)
      return paths
    }
    const paths = await emit()
    const read = async (file: string) => JSON.parse(await readFile(file, "utf8"))
    const manifest = await read(".quartz-cache/next/manifest.json")
    const article = manifest.artifacts["/chatter/随想"]
    const original = manifest.artifacts["/blog/math/原文"]
    assert.equal(manifest.aliases["/blog/旧名"], "/blog/math/原文")
    const rss = await readFile("public/rss.xml", "utf8")
    assert.ok(paths.includes(path.join("public", "rss.xml")))
    assert.equal(rss.match(/<item>/g)?.length, 2)
    for (const route of Object.keys(manifest.artifacts)) {
      const url = new URL(route, "https://nothing-new.cn").href
      assert.ok(rss.includes(`<link>${url}</link>`))
      assert.ok(rss.includes(`<guid isPermaLink="true">${url}</guid>`))
    }
    assert.doesNotMatch(rss, /旧名|搜索正文|paperRefs|<pubDate>|Invalid Date/)
    assert.equal(article.hasPaperRefs, true)
    assert.equal(original.hasPaperRefs, false)
    const body = await read(path.join(".quartz-cache/next", article.file))
    assert.match(body.cover, /^\/quartz-assets\/covers\/[a-f0-9]{20}\.webp$/)
    const preview = await sharp(await readFile(path.join("public", body.cover))).metadata()
    assert.deepEqual([preview.format, preview.width, preview.height], ["webp", 1080, 540])
    assert.equal((await sharp(await readFile(path.join("public", cover))).metadata()).width, 2160)
    assert.deepEqual(body.paperRefs, ["doi:10.1234/abc"])
    assert.match(body.html, /href="\/blog\/math\/原文#标题"/)
    assert.match(body.html, /href="\/blog\/math\/原文">章节已改名/)
    assert.match(body.html, /href="\/blog\/math">目录链接/)
    assert.match(body.html, /<span>引用文字<\/span><span>file\.py<\/span>/)
    assert.doesNotMatch(body.html, /失效|未发布|F:\/example/)
    assert.match(body.html, /<div class="table-container"><table><\/table><\/div>/)
    assert.match(body.html, /data-original="\/quartz-assets\/content\/图片\/图.png"/)
    assert.match(body.html, /id="fig-[a-f0-9]{12}"/)
    const ids = (html: string) => Array.from(html.matchAll(/id="(eq-[^"]+)"/g), (m) => m[1])
    const [first, second] = ids(body.html)
    assert.match(first, /^eq-[a-f0-9]{12}$/)
    assert.equal(second, first + "-2")
    source[0].children.unshift(...(await pipeline.run(pipeline.parse("$$\ny^2\n$$"))).children)
    await emit()
    const edited = await read(path.join(".quartz-cache/next", article.file))
    assert.deepEqual(ids(edited.html).slice(1), [first, second])
    assert.equal(body.textLength, 4)
    const { backlinks, toc }: NoteArtifact = await read(
      path.join(".quartz-cache/next", original.file),
    )
    assert.deepEqual(
      toc.map((entry) => entry.parent),
      [undefined, "标题", undefined, "补充"],
    )
    assert.deepEqual(
      backlinks.map((ref) => ref.route),
      ["/chatter/随想"],
    )
    assert.ok(paths.includes(path.join("public", "quartz-assets", "search", "blog.json")))
    const [record] = await read("public/quartz-assets/search/blog.json")
    assert.equal(record.text, " 搜索正文 ")
    assert.deepEqual(record.chapters, {
      标题: "标题",
      例子: "例子",
      补充: "补充",
      "例子-1": "例子",
    })
    assert.deepEqual(record.chapterParents, { 例子: "标题", "例子-1": "补充" })
    await assert.rejects(read(".quartz-cache/next/search/blog.json"), { code: "ENOENT" })
    // A damaged JPEG can have a readable header but fail full decoding.
    const bytes = await readFile(path.join("public", cover))
    const damaged = "/chatter-covers/damaged.jpg"
    await writeFile(path.join("public", damaged), bytes.subarray(0, Math.floor(bytes.length * 0.8)))
    source[1].data.frontmatter = { title: "随想", socialImage: damaged }
    await emit()
    const fallback = await read(path.join(".quartz-cache/next", article.file))
    assert.equal(fallback.cover, damaged)
    assert.equal(fallback.html, edited.html)
    assert.equal(
      (await read(path.join(".quartz-cache/next", original.file))).route,
      "/blog/math/原文",
    )
    source[1].data.aliases = ["旧名" as FullSlug]
    await assert.rejects(emit(), /Ambiguous note alias/)
  } finally {
    process.chdir(cwd)
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})

it("RSS preserves plain text in HTML readers, explicit publication dates and entire update batches", () => {
  const note = {
    section: "blog" as const,
    route: "/blog/math/新文章",
    title: "A & B < C 📝\u0000",
    description: "x<y & <b>原文</b> ]]>",
    dates: { published: "2026-01-01T00:00:00.000Z", modified: "2026-01-03T00:00:00.000Z" },
  }
  const batch = Array.from({ length: 30 }, (_, i) => ({
    ...note,
    route: "/chatter/" + i,
    section: "chatter" as const,
    title: "同批更新 " + i,
    dates: { modified: "2026-01-02T00:00:00.000Z" },
  }))
  const older = { ...note, route: "/blog/old", dates: { created: "2025-01-01T00:00:00.000Z" } }
  const rss = buildRss([older, ...batch, note])
  assert.equal(rss, buildRss([note, ...batch.reverse(), older]))
  assert.ok(
    rss.includes(
      '<atom:link href="https://nothing-new.cn/rss.xml" rel="self" type="application/rss+xml" />',
    ),
  )
  assert.ok(rss.includes("<lastBuildDate>Sat, 03 Jan 2026 00:00:00 GMT</lastBuildDate>"))
  const items = rss.split("<item>").slice(1)
  assert.equal(items.length, 31)
  assert.ok(items[0].includes("<title>A &amp; B &lt; C 📝</title>"))
  assert.ok(items[0].includes("<pubDate>Thu, 01 Jan 2026 00:00:00 GMT</pubDate>"))
  assert.ok(items[0].includes("<![CDATA[x&lt;y &amp; &lt;b&gt;原文&lt;/b&gt; ]]&gt;]]>"))
  assert.ok(items[0].includes("<category>笔记</category>"))
  assert.ok(items[1].includes("<category>杂谈</category>"))
  assert.doesNotMatch(rss, /\/blog\/old/)
  assert.doesNotMatch(buildRss([]), /<item>|<lastBuildDate>|Invalid Date/)
})

function mathPipeline() {
  return unified()
    .use(remarkParse)
    .use(Latex().markdownPlugins!({} as BuildCtx))
    .use(remarkRehype)
    .use(Latex().htmlPlugins!({} as BuildCtx))
}

it("keeps semantic math and a single TeX source for inline and display expressions", async () => {
  const pipeline = mathPipeline()
  const source = "令 $x<y$，则\n\n$$\n\\frac{x}{y} < 1\n$$"
  const html = toHtml(await pipeline.run(pipeline.parse(source)))
  assert.equal(html.match(/<math\b/g)?.length, 2)
  assert.equal(html.match(/<annotation encoding="application\/x-tex">/g)?.length, 2)
  assert.match(html, /<mfrac>/)
  assert.match(html, /\\frac\{x\}\{y\} (?:&#x3C;|&lt;) 1<\/annotation>/)
  assert.equal(html.match(/class="katex-html" aria-hidden="true"/g)?.length, 2)
})

it("keeps TeX on opening fences, including in quotes, and skips empty displays", async () => {
  const pipeline = mathPipeline()
  const source = "$$a=b\n$$\n\n> $$\\alpha +\n> \\beta\n> $$\n\n$$\n\n$$\n\n末行"
  const html = toHtml(await pipeline.run(pipeline.parse(source)))
  assert.equal(html.match(/class="katex-display"/g)?.length, 2)
  assert.match(html, />a=b<\/annotation>/)
  assert.match(html, />\\alpha \+\n\\beta<\/annotation>/)
  assert.match(html, /<p>末行<\/p>/)
})

it("keeps numbered Chinese headings, sentence boundaries and unescaped symbols in metadata", async () => {
  const desc = Description({ descriptionLength: 23 })
  const processor = unified()
    .use(remarkParse)
    .use(remarkRehype)
    .use(desc.htmlPlugins!({} as BuildCtx))
  const file = new VFile("## 1. 定理\n\n令 $x<y$，则成立。这一段比摘要的字数限制更长。")
  await processor.run(processor.parse(file), file)
  assert.equal(file.data.description, "1. 定理 令 $x<y$，则成立。")
  assert.match(file.data.text ?? "", /x&lt;y/)
  file.data.frontmatter = { title: "标题", tags: [], description: "指定的摘要" }
  await processor.run(processor.parse(file), file)
  assert.equal(file.data.description, "指定的摘要")
})

it("gives the heading link an accessible name and native keyboard focus", async () => {
  const parser = unified()
    .use(remarkParse)
    .use(remarkRehype)
    .use(GitHubFlavoredMarkdown().htmlPlugins!({} as BuildCtx))
  const html = toHtml(await parser.run(parser.parse("### 定理及证明")))
  assert.match(html, /aria-label="定位到「定理及证明」"/)
  assert.match(html, /href="#定理及证明"/)
  assert.doesNotMatch(html, /role="anchor"|tabindex="-1"|<a[^>]*aria-hidden/)
})

it("keeps the original TOC anchors and renders heading math without nested links", async () => {
  const pipeline = mathPipeline()
  const tree = await pipeline.run(pipeline.parse("### [条件](/ref) $\\sigma\\text{-finite}$"))
  const heading = tree.children[0]
  assert.ok(heading.type === "element")
  heading.properties.id = "condition"
  const entries = [
    { slug: "condition", text: "条件 \\sigma\\text{-finite}", depth: 1 },
    { slug: "plain", text: "结论", depth: 0 },
  ]
  const result = getNoteToc(tree, entries)
  assert.equal(result[0].slug, "condition")
  assert.equal(result[0].text, "条件 σ-finite")
  assert.match(result[0].mathHtml!, /条件 .*class="katex"/)
  assert.match(result[0].mathHtml!, /σ/)
  assert.doesNotMatch(result[0].mathHtml!, /<a\b/)
  assert.deepEqual(result[1], entries[1])
})

it("plain chapter labels keep scripts grouped and fall back to TeX for stacked math", async () => {
  const pipeline = mathPipeline()
  for (const [tex, expected] of [
    ["r_c\\geq r_a", "r_c≥r_a"],
    ["1/q^{2+\\epsilon}", "1/q^(2+ϵ)"],
    ["\\sin(\\pi z)", "sin(πz)"],
    ["\\frac{1}{x}", "\\frac{1}{x}"],
    ["\\sqrt{x}", "\\sqrt{x}"],
  ]) {
    const tree = await pipeline.run(pipeline.parse("### 条件 $" + tex + "$"))
    const heading = tree.children[0]
    assert.ok(heading.type === "element")
    heading.properties.id = "formula"
    const [entry] = getNoteToc(tree, [{ slug: "formula", text: "条件 " + tex, depth: 1 }])
    assert.equal(entry.text, "条件 " + expected)
    assert.equal(entry.slug, "formula")
  }
})

describe("Next content artifact routes", () => {
  it("maps ordinary notes to readable blog routes", () => {
    assert.equal(getNoteSection("math/Fubini-Tonelli定理"), "blog")
    assert.equal(getNoteRoute("math/Fubini-Tonelli定理"), "/blog/math/Fubini-Tonelli定理")
  })

  it("maps non-math project folders to chatter routes", () => {
    assert.equal(getNoteSection("数学建模/聚类"), "chatter")
    assert.equal(getNoteRoute("数学建模/聚类"), "/chatter/数学建模/聚类")
    assert.equal(getNoteRoute("ai/ManiMind/阶段一/总目标"), "/chatter/ai/ManiMind/阶段一/总目标")
  })

  it("removes the misc prefix from chatter routes", () => {
    assert.equal(getNoteSection("misc/随笔/九月"), "chatter")
    assert.equal(getNoteRoute("misc/随笔/九月"), "/chatter/随笔/九月")
    assert.equal(getNoteRoute("misc/index"), "/chatter")
  })

  it("keeps aliases in the target section when they have no misc prefix", () => {
    assert.equal(getNoteRoute("旧标题", "chatter"), "/chatter/旧标题")
    assert.equal(getNoteRoute("旧标题", "blog"), "/blog/旧标题")
  })

  it("keeps old blog links as aliases for moved project notes and folders", () => {
    assert.deepEqual(getLegacyBlogAliases("ai/ManiMind/阶段一/总目标"), [
      ["/blog/ai", "/chatter/ai"],
      ["/blog/ai/ManiMind", "/chatter/ai/ManiMind"],
      ["/blog/ai/ManiMind/阶段一", "/chatter/ai/ManiMind/阶段一"],
      ["/blog/ai/ManiMind/阶段一/总目标", "/chatter/ai/ManiMind/阶段一/总目标"],
    ])
    assert.deepEqual(getLegacyBlogAliases("misc/随笔/九月"), [])
  })

  it("keeps remote covers and rewrites note-local covers to public assets", () => {
    assert.equal(
      resolveNoteCover("misc/随笔/九月", "https://images.example/cover.webp"),
      "https://images.example/cover.webp",
    )
    assert.equal(
      resolveNoteCover("misc/随笔/九月", "./images/cover.webp"),
      "/quartz-assets/content/misc/随笔/images/cover.webp",
    )
  })

  it("encodes Chinese and spaces once in responsive image URLs", () => {
    const src = resolveNoteCover("math/example", "../图片/x^p+a@b.png")!
    assert.equal(src, "/quartz-assets/content/图片/x^p%2Ba%40b.png")
    assert.equal(resolveNoteCover("math/example", "../图片/x%5Ep%2Ba%40b.png"), src)
    const url = new URL(buildNextImageUrl(src, 640), "https://notes.invalid")
    assert.equal(url.searchParams.get("url"), src)
    assert.equal(decodeURIComponent(src), "/quartz-assets/content/图片/x^p+a@b.png")
    assert.equal(
      buildNextImageUrl("/quartz-assets/content/图片/表 一.png", 640),
      "/_next/image?url=%2Fquartz-assets%2Fcontent%2F%E5%9B%BE%E7%89%87%2F%E8%A1%A8%20%E4%B8%80.png&w=640&q=75",
    )
  })

  it("keeps external, animated, and dimensionless images on their original URL", () => {
    assert.equal(isOptimizableSiteImage("https://images.example/cover.jpg"), false)
    assert.equal(isOptimizableSiteImage("/quartz-assets/content/demo.gif"), false)
    assert.deepEqual(getResponsiveImageAttributes("/quartz-assets/content/demo.png"), {
      src: "/quartz-assets/content/demo.png",
    })
  })

  it("builds a bounded same-origin srcset when dimensions are known", () => {
    const attributes = getResponsiveImageAttributes("/chatter-covers/large image.jpg", {
      width: 1000,
      height: 600,
    })
    assert.match(attributes.src, /w=1200&q=75$/)
    assert.match(attributes.srcSet ?? "", /w=640&q=75 640w/)
    assert.ok(attributes.sizes)
  })

  it("only generates Next-allowed src and srcset candidates across image size boundaries", () => {
    const allowedWidths = new Set([
      ...nextConfig.images!.deviceSizes!,
      ...nextConfig.images!.imageSizes!,
    ])
    const src = "/quartz-assets/content/图片/表 一.png"

    for (const width of [
      128, 384, 385, 640, 641, 750, 828, 829, 1000, 1080, 1200, 1440, 1920, 2400,
    ]) {
      const attributes = getResponsiveImageAttributes(src, { width, height: 600 })
      const candidates = (attributes.srcSet ?? "").split(", ").map((candidate) => {
        const [url, descriptor] = candidate.split(" ")
        const params = new URL(url, "https://notes.invalid").searchParams
        assert.equal(descriptor, `${params.get("w")}w`)
        return url
      })
      assert.ok(candidates.length > 0)
      assert.equal(new Set(candidates).size, candidates.length)
      assert.equal(attributes.src, candidates.at(-1))

      for (const candidate of [attributes.src, ...candidates]) {
        const params = new URL(candidate, "https://notes.invalid").searchParams
        assert.ok(allowedWidths.has(Number(params.get("w"))), `${width}px image: ${candidate}`)
        assert.ok(nextConfig.images!.qualities!.includes(Number(params.get("q"))))
        assert.equal(params.get("url"), src, "Chinese and spaces must survive URL encoding")
      }
    }
  })
})

describe("Rendered collection excerpts", () => {
  async function rendered(markdown: string) {
    const processor = mathPipeline()
    return (await processor.run(processor.parse(markdown))) as Root
  }

  it("keeps the first paragraph's original words and formatting", async () => {
    const tree = await rendered("# 标题\n\n第一段 **原文**。\n\n第二段不作为摘要。")
    assert.equal(getDescriptionHtml(tree), "<p>第一段 <strong>原文</strong>。</p>")
  })

  it("keeps an adjacent display formula complete without mutating article HTML", async () => {
    const tree = await rendered(
      "定义为\n\n$$\n\\Lambda(\\theta)=-\\int_0^\\theta\\log|2\\sin t|\\,dt\n$$\n\n后续正文。",
    )
    const original = structuredClone(tree)
    const html = getDescriptionHtml(tree)!
    assert.match(html, /定义为/)
    assert.match(html, /katex-display/)
    assert.match(html, /\\Lambda\(\\theta\)=-\\int_0\^\\theta/)
    assert.ok(!html.includes("后续正文"))
    assert.deepEqual(tree, original)
  })

  it("preserves inline math and link text without nesting links inside cards", async () => {
    const html = getDescriptionHtml(
      await rendered("令 $x^2$ 为 [原文链接](https://example.com)。"),
    )!
    assert.match(html, /class="katex"/)
    assert.match(html, /原文链接/)
    assert.doesNotMatch(html, /<a[ >]/)
  })

  it("leaves an explicit author's description to the existing plain-text path", async () => {
    const tree = await rendered("正文不取代作者摘要。")
    assert.equal(getDescriptionHtml(tree, "作者自己的摘要 $x^2$"), undefined)
  })

  it("skips callout titles and removes duplicate IDs and interactive controls", () => {
    const tree: Root = {
      type: "root",
      children: [
        {
          type: "element",
          tagName: "blockquote",
          properties: {},
          children: [
            {
              type: "element",
              tagName: "div",
              properties: { className: ["callout-title"] },
              children: [
                {
                  type: "element",
                  tagName: "p",
                  properties: {},
                  children: [{ type: "text", value: "提示标题" }],
                },
              ],
            },
            {
              type: "element",
              tagName: "p",
              properties: { id: "original", onClick: "alert(1)" },
              children: [
                { type: "text", value: "实际正文。" },
                {
                  type: "element",
                  tagName: "button",
                  properties: {},
                  children: [{ type: "text", value: "操作" }],
                },
              ],
            },
          ],
        },
      ],
    }
    assert.equal(getDescriptionHtml(tree), "<p>实际正文。</p>")
  })

  it("omits HTML for heading-only notes so legacy text remains the fallback", async () => {
    assert.equal(getDescriptionHtml(await rendered("# 只有标题")), undefined)
  })
})
