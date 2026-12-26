import assert from "node:assert/strict"
import { test } from "node:test"
import { buildPaperLibrary, type LibraryPaper, type ZoteroPaper } from "@/lib/paper-library"
import { buildPaperFolderData, papersByFolder } from "./data"
import { buildScene, defaultFilters, applyFilters } from "./scene"
import { computeMindmapLayout } from "./mindmap"
import { createPlayback } from "./playback"
import { fitLabel } from "./geometry"

test("truncation preserves graphemes, reserves ellipsis width and avoids scanning long titles", () => {
  let calls = 0
  const context = {
    measureText(text: string) {
      calls++
      return { width: text.length }
    },
  } as CanvasRenderingContext2D
  for (const cluster of ["𝒞", "e\u0301", "👩‍🔬", "🇨🇳"]) {
    assert.equal(fitLabel(context, cluster + "论文", cluster.length), "…")
    assert.equal(fitLabel(context, cluster + "论文", cluster.length + 1), cluster + "…")
  }
  assert.equal(fitLabel(context, "论文", 0), "")
  calls = 0
  assert.equal(fitLabel(context, "a".repeat(1024), 4), "aaa…")
  assert.ok(calls < 20)
})

const collections: ZoteroPaper["collections"] = [
  { id: "a", name: "Root A", parentId: null },
  { id: "b", name: "Child", parentId: "a" },
  { id: "c", name: "Grandchild", parentId: "b" },
  { id: "d", name: "Root B", parentId: null },
]
function paper(id: string, memberships: string[]): LibraryPaper {
  return {
    id,
    aliases: [],
    title: id,
    authors: ["Author"],
    year: "2026",
    doi: null,
    arxiv: null,
    url: null,
    abstract: "",
    collections: collections.filter((collection) => memberships.includes(collection.id)),
    readingStatus: "read",
    updatedAt: "",
    refs: [],
    notes: [],
    reports: [],
  }
}

test("folder selection includes every descendant and counts each paper once across multiple memberships", () => {
  const nested = [paper("one", ["b", "c"]), paper("two", ["c"]), paper("three", ["d"])]
  const folders = papersByFolder(nested, [...collections].reverse())
  assert.deepEqual(folders.get("a"), nested.slice(0, 2))
  assert.deepEqual(folders.get("b"), nested.slice(0, 2))
  assert.deepEqual(folders.get("c"), nested.slice(0, 2))
  const data = buildPaperFolderData([paper("one", ["b", "c"]), paper("two", ["d"])], collections)
  assert.equal(data.nodes.find((node) => node.id === "c:a")?.value, 1)
  assert.equal(data.nodes.find((node) => node.id === "c:b")?.value, 1)
  assert.equal(data.nodes.filter((node) => node.tier === "post").length, 2)
})

test("unfiled papers remain visible, missing parents are roots and duplicate edges are ignored", () => {
  const orphan = { ...collections[1], parentId: "missing" }
  const shared = paper("shared", ["b"])
  shared.collections.push(orphan)
  const graph = buildPaperFolderData([shared, paper("unfiled", [])], [orphan, collections[2]])
  assert.deepEqual(
    graph.links.map((link) => link.kind),
    ["category-tag", "category-post"],
  )
  const scene = buildScene(graph)
  applyFilters(scene, defaultFilters(scene))
  assert.ok(scene.byTier.post.every((node) => node.filtered))
  const cycle = [{ ...orphan, parentId: "c" }, collections[2]]
  assert.deepEqual(papersByFolder([shared], cycle).get("c"), [shared])
})

test("the graph keeps real nested folder and shared paper relationships without inventing paper-to-paper links", () => {
  const data = buildPaperFolderData([paper("shared", ["c", "d"])], collections)
  assert.ok(data.links.some((link) => link.source === "c:b" && link.target === "c:c"))
  assert.ok(data.links.some((link) => link.source === "c:c" && link.target === "p:shared"))
  assert.ok(data.links.some((link) => link.source === "c:d" && link.target === "p:shared"))
  assert.ok(data.links.every((link) => !link.source.startsWith("p:")))
  const scene = buildScene(data)
  assert.ok(scene.nodeMap.get("c:c")?.parents.has("c:b"))
  const filters = { ...defaultFilters(scene), minPosts: 0, showCooccurrence: true, query: "Author" }
  applyFilters(scene, filters)
  assert.equal(scene.nodeMap.get("p:shared")?.matched, true)
  assert.equal(
    scene.links.every((link) => link.visible),
    true,
  )
})

test("folder order survives weight sorting and interrupted playback restores node positions", () => {
  const scene = buildScene(buildPaperFolderData([paper("one", ["d"])], collections))
  assert.deepEqual(scene.categoryIds, ["c:a", "c:d"])
  assert.equal(scene.byTier.category[0].data.id, "c:d")
  scene.nodes.forEach((node, i) => {
    node.x = i * 15
    node.y = i * 10
  })
  const positions = () => scene.nodes.map(({ x, y }) => [x, y])
  const before = positions()
  const playback = createPlayback(scene, () => {})
  playback.restart()
  assert.ok(scene.blooming)
  playback.tick(200)
  playback.toggle()
  assert.equal(scene.blooming, false)
  assert.deepEqual(positions(), before)
  playback.toggle()
  playback.tick(1600)
  assert.equal(playback.tick(16), false)
  assert.deepEqual(positions(), before)
})

test("paper highlights accept publication links, versioned preprints and words across fields", () => {
  const papers = buildPaperLibrary(
    [
      {
        ...paper("Thin position", ["c"]),
        authors: ["Éva Johnson"],
        doi: "10.1234/Paper",
        arxiv: "1206.0771",
      },
      { ...paper("Elsewhere", ["a"]), arxiv: "1206.07712" },
    ],
    [],
  )
  const scene = buildScene(buildPaperFolderData(papers, collections))
  for (const query of [
    "https://arxiv.org/pdf/1206.0771v2.pdf#page=3",
    "arXiv: 1206.0771v3",
    "1206.0771v2",
    "https://doi.org/10.48550/arXiv.1206.0771",
    "https://doi.org/10.1234/PAPER?ref=journal",
    "DOI: 10.1234/paper",
    "johnson  THIN  2026",
    "Éva Johnson (2026). Thin position.",
    "eva grandchild",
  ]) {
    applyFilters(scene, { ...defaultFilters(scene), query })
    assert.deepEqual(
      scene.byTier.post.filter((node) => node.matched).map((node) => node.data.name),
      ["Thin position"],
      query,
    )
  }
  for (const query of ["   ", "thin 2024", "https://doi.org/%ZZ"]) {
    applyFilters(scene, { ...defaultFilters(scene), query })
    assert.ok(!scene.nodes.some((node) => node.matched), query)
  }
})

test("a dense folder keeps separate paper rows in the mindmap instead of squeezing them into the viewport", () => {
  const scene = buildScene(
    buildPaperFolderData(
      Array.from({ length: 80 }, (_, i) => paper(`paper-${i}`, ["c"])),
      collections,
    ),
  )
  scene.width = 800
  scene.height = 500
  const positions = computeMindmapLayout(scene)
  const rows = scene.byTier.post.map((node) => positions.get(node.data.id)!.y).sort((a, b) => a - b)
  assert.ok(rows.slice(1).every((y, index) => y - rows[index] >= 24))
})

test("hidden posts do not consume mindmap rows or expand the next folder's band", () => {
  const papers = Array.from({ length: 40 }, (_, n) => paper("hidden-" + n, ["a"]))
  const scene = buildScene(buildPaperFolderData([...papers, paper("visible", ["d"])], collections))
  scene.width = 800
  scene.height = 512
  for (const post of scene.byTier.post) post.filtered = post.data.id === "p:visible"
  const positions = computeMindmapLayout(scene)
  assert.ok(!positions.has("p:hidden-1"))
  assert.equal(positions.get("c:d")?.y, 356)
  assert.equal(positions.get("p:visible")?.y, 356)
})
