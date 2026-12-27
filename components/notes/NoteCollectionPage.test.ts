import assert from "node:assert/strict"
import { test } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import type { NoteArtifact } from "../../lib/notes/types"
import NoteCollectionPage from "./NoteCollectionPage"

const note: NoteArtifact = {
  version: 1,
  slug: "math/example",
  section: "blog",
  route: "/blog/math/example",
  sourcePath: "math/example.md",
  title: "原始标题",
  description: "作者摘要 <em>原文</em> $x^2$",
  dates: {},
  tags: [],
  toc: [],
  backlinks: [],
  html: "",
  textLength: 0,
  assets: [],
}

test("the reading transition leaves the initial markup visible without consulting media preferences", () => {
  const html = renderToStaticMarkup(
    createElement(NoteCollectionPage, { section: "blog", title: "目录", notes: [note] }),
  )
  assert.doesNotMatch(html, /opacity:0.85|translateY\(6px\)/)
})

test("collections link to their parent and direct children, with stable machine-readable dates", () => {
  const html = renderToStaticMarkup(
    createElement(NoteCollectionPage, {
      section: "chatter",
      title: "研究",
      folderRoute: "/chatter/专题/研究",
      folders: [
        "/chatter/专题/研究/进展",
        "/chatter/专题/研究/进展/详情",
        "/chatter/专题/研究其他",
      ],
      notes: [{ ...note, dates: { modified: "2026-12-01T23:43:00.000Z" } }],
    }),
  )
  assert.ok(html.includes('href="/chatter/专题"'))
  assert.ok(html.includes('data-list-field="parent-folder"'))
  assert.ok(html.includes('href="/chatter/专题/研究/进展"'))
  assert.ok(html.includes('data-list-field="/chatter/专题/研究/进展"'))
  assert.doesNotMatch(html, /详情|研究其他/)
  assert.match(html, /dateTime="2026-12-01T23:43:00.000Z"/i)
})

test("a missing or malformed edit date does not prevent rendering the collection", () => {
  const html = renderToStaticMarkup(
    createElement(NoteCollectionPage, {
      section: "blog",
      title: "目录",
      notes: [{ ...note, dates: { modified: "bad", created: "2026-11-04" } }],
    }),
  )
  assert.ok(html.includes("2026-11-04"))
})

test("legacy artifacts keep their original plain-text summary and link", () => {
  const html = renderToStaticMarkup(
    createElement(NoteCollectionPage, {
      section: "blog",
      title: "目录",
      notes: [note],
    }),
  )
  assert.ok(html.includes('href="/blog/math/example"'))
  assert.ok(html.includes("作者摘要 &lt;em&gt;原文&lt;/em&gt; $x^2$"))
  assert.ok(!html.includes('class="note-card-excerpt'))
})

test("generated excerpts render their math markup without replacing source descriptions", () => {
  const html = renderToStaticMarkup(
    createElement(NoteCollectionPage, {
      section: "blog",
      title: "目录",
      notes: [{ ...note, descriptionHtml: '<p>定义为 <span class="katex">完整公式</span></p>' }],
    }),
  )
  assert.ok(html.includes('<span class="katex">完整公式</span>'))
  assert.ok(html.includes("原始标题"))
  assert.equal(note.description, "作者摘要 <em>原文</em> $x^2$")
})
