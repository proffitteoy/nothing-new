import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { buildChatterItems, searchChatter } from "./chatter"
import type { NoteArtifact, NoteSection, NoteTreeNode } from "./types"

function note(route: string, section: NoteSection, modified?: string): NoteArtifact {
  return {
    version: 1,
    slug: route,
    section,
    route,
    sourcePath: `${route}.md`,
    title: route.split("/").at(-1)!,
    description: "",
    dates: { modified },
    tags: [],
    toc: [],
    backlinks: [],
    html: "",
    textLength: 0,
    assets: [],
  }
}

describe("chatter items", () => {
  it("orders project notes by instant, falls back to published dates and keeps undated notes stable", () => {
    const entries = ["A", "B", "Z", "C"].map((name) => note("/chatter/ai/" + name, "chatter"))
    entries[0].dates.modified = "2026-06-02T00:00:00+08:00"
    entries[0].cover = "/a.jpg"
    entries[1].dates = { modified: "unknown", published: "2026-06-01T19:00:00Z" }
    entries[1].assets = ["/x?q=test.jpg", "/b.webp?v=2"]
    const [folder] = buildChatterItems(
      entries,
      [{ type: "folder", name: "ai", title: "AI", path: "/chatter/ai" }],
      "",
    )
    assert.ok(folder.kind === "folder")
    assert.equal(folder.cover, "/b.webp?v=2")
    assert.deepEqual(
      folder.notes.map((n) => n.title),
      ["B", "A", "Z", "C"],
    )
  })

  it("ignores empty folders and stops reading assets after the first project cover", () => {
    const first = note("/chatter/a/first", "chatter", "2026-01-02")
    first.assets = ["/notes.txt", "/first.webp"]
    const second = note("/chatter/a/second", "chatter", "2026-01-01")
    Object.defineProperty(second, "assets", { get: () => assert.fail("unused assets") })
    const tree = ["a", "ab"].map((name) => ({
      name,
      title: name,
      path: "/chatter/" + name,
      type: "folder" as const,
    }))
    const items = buildChatterItems([second, first], tree, "/default.jpg")
    assert.deepEqual(
      items.map((item) => item.cover),
      ["/first.webp"],
    )
    assert.deepEqual(searchChatter(items, ""), [{ item: items[0], matches: [] }])
  })

  it("searches beyond the three project teasers and links directly to matching public notes", () => {
    const notes = ["一", "二", "三", "入口验证"].map((title) =>
      note("/chatter/ai/sub/" + title, "chatter"),
    )
    const items = buildChatterItems(
      notes,
      [{ type: "folder", title: "AI", name: "ai", path: "/chatter/ai" }],
      "",
    )
    assert.ok(!items[0].excerpt?.includes("入口验证"))
    const hits = searchChatter(items, " ＡＩ  验证 ")
    assert.equal(hits.length, 1)
    assert.deepEqual(hits[0].matches, [{ title: "入口验证", route: "/chatter/ai/sub/入口验证" }])
    assert.deepEqual(searchChatter(items, "AI")[0].matches, [])
    assert.equal(searchChatter(items, "验证 二").length, 0)
    assert.equal(searchChatter(items, "   ").length, 1)
  })

  it("mixes misc notes with non-math project folders by latest modification time", () => {
    const chatterNotes = [
      note("/chatter/随想", "chatter", "2026-02-01T00:00:00.000Z"),
      note("/chatter/ai/项目/进展", "chatter", "2026-04-01T00:00:00.000Z"),
      note("/chatter/script/工具", "chatter", "2026-01-01T00:00:00.000Z"),
    ]
    chatterNotes[0].sourcePath = "misc/随想.md"
    chatterNotes[0].description = "  学习札记。 "
    chatterNotes[1].sourcePath = "ai/项目/进展.md"
    chatterNotes[1].assets = ["/ai-cover.png"]
    chatterNotes[2].sourcePath = "script/工具.md"
    const tree: NoteTreeNode[] = [
      { name: "reverse", title: "reverse", path: "/chatter/reverse", type: "folder", children: [] },
      {
        name: "script",
        title: "script",
        path: "/chatter/script",
        type: "folder",
        children: [],
      },
      { name: "ai", title: "ai", path: "/chatter/ai", type: "folder", children: [] },
    ]

    const items = buildChatterItems(chatterNotes, tree, "/default.jpg")

    assert.deepEqual(
      items.map((item) => item.excerpt),
      ["进展", "学习札记。", "工具"],
    )
    assert.deepEqual(
      items.map((item) => [item.kind, item.route]),
      [
        ["folder", "/chatter/ai"],
        ["note", "/chatter/随想"],
        ["folder", "/chatter/script"],
      ],
    )
    assert.equal(
      items.find((item) => item.route === "/chatter/ai" && item.kind === "folder")?.cover,
      "/ai-cover.png",
    )
    assert.equal(
      items.find((item) => item.route === "/chatter/script" && item.kind === "folder")?.cover,
      "/default.jpg",
    )
    assert.equal(
      items.some((item) => item.route === "/chatter/reverse"),
      false,
    )
  })

  it("uses the rendered opening paragraph when Quartz has one", () => {
    const article = note("/chatter/随想", "chatter")
    article.sourcePath = "misc/随想.md"
    article.description = "1."
    article.descriptionHtml = "<p>正文第一段。</p>"
    const [item] = buildChatterItems([article], [], "/default.jpg")
    assert.equal(item.kind, "note")
    assert.equal(item.excerptHtml, article.descriptionHtml)
    assert.equal(item.excerpt, undefined)
  })

  it("keeps chatter cover precedence unchanged", () => {
    const covered = note("/chatter/有封面", "chatter", "2026-01-01T00:00:00.000Z")
    covered.cover = "/cover.jpg"
    covered.assets = ["/body.png"]
    covered.sourcePath = "misc/有封面.md"
    const assetOnly = note("/chatter/正文图", "chatter", "2026-01-01T00:00:00.000Z")
    assetOnly.assets = ["/body.png"]
    assetOnly.sourcePath = "misc/正文图.md"

    const items = buildChatterItems([covered, assetOnly], [], "/default.jpg")

    assert.equal(
      items.find((item) => item.route === covered.route && item.kind === "note")?.cover,
      "/cover.jpg",
    )
    assert.equal(
      items.find((item) => item.route === assetOnly.route && item.kind === "note")?.cover,
      "/body.png",
    )
  })
})
