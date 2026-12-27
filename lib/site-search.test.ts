import assert from "node:assert/strict"
import test from "node:test"
import { prepareNoteSearch } from "./notes/search"
import { loadDirectory, prepareDirectory, searchSite, type DirectoryItem } from "./site-search"

const paper: DirectoryItem = {
  label: "论文",
  title: "Linear systems",
  info: "Lu Li · Li Wen　2024",
  href: "/papers#paper=first",
  refs: ["arxiv:2401.1234"],
  citation: "Lu Li, Li Wen (2024). Linear systems.",
}

test("only public directory routes and references enter the shared cache", async (t) => {
  const rows = [
    null,
    { ...paper, label: "番剧" },
    { ...paper, href: "/friends#friend-other" },
    { ...paper, refs: ["zotero:personal:ABCDEFGH"] },
    { ...paper, href: "/papers#paper=" },
    paper,
  ]
  t.mock.method(globalThis, "fetch", async () => Response.json([rows.shift()]))
  for (let i = 0; i < 5; i++) await assert.rejects(loadDirectory(), /Invalid index/)
  const request = loadDirectory()
  assert.equal(loadDirectory(), request)
  assert.deepEqual(await request, [paper])
  assert.deepEqual(rows, [])
})

test("pasted citations resolve to the catalogue entry and never to the pasted URL", () => {
  const other: DirectoryItem = {
    ...paper,
    title: "A survey",
    info: "Lu Li",
    refs: [],
    href: "/papers#paper=second",
    citation: "Lu Li. A survey.",
  }
  const directory = prepareDirectory([paper, other], [], false)
  const find = (query: string) =>
    searchSite(directory, [], [], query).matches.map((hit) => hit.href)
  assert.deepEqual(find("Lu Li (2024). Linear systems. https://arxiv.org/abs/2401.1234"), [
    paper.href,
  ])
  assert.deepEqual(find("Lu Li (2024). Linear systems. https://arxiv.org/abs/2401.12345"), [])
  assert.deepEqual(find("Lu Li, Li Wen (2024). Linear systems."), [paper.href])
  assert.deepEqual(
    find("Lu Li, Li Wen (2024). Linear systems. https://arxiv.org/abs/2401.12345"),
    [],
  )
  assert.deepEqual(
    find("First. https://arxiv.org/abs/2401.12345 Other. https://arxiv.org/abs/2401.1234"),
    [],
  )
  assert.deepEqual(find("Lu Li. A survey. https://example.org/abstract"), [other.href])
  assert.deepEqual(find("Wrong author. A survey. https://example.org/abstract"), [])
})

test("a single author's copied byline matches the same year in site search", () => {
  const directory = prepareDirectory([{ ...paper, info: "Ulrich Bauer　2021" }], [], false)
  const count = (query: string) => searchSite(directory, [], [], query).matches.length
  assert.equal(count("Ulrich Bauer · 2021"), 1)
  assert.equal(count("“Bauer 2021”"), 0)
  assert.equal(count("“Ulrich Bauer” 2021"), 1)
  assert.equal(count("Ulrich Bauer · 2020"), 0)
  assert.equal(count("Ulrich ·"), 0)
})

test("a multi-author search shows both matches even with a long intervening byline", () => {
  const info = "Henry Adams · Tegan Emerson · Michael Kirby · Lori Ziegelmeier　2017"
  const directory = prepareDirectory([{ ...paper, info }], [], false)
  const find = (query: string) => searchSite(directory, [], [], query).matches[0]?.info
  assert.equal(find("Henry Adams Ziegelmeier"), "Henry Adams · Lori Ziegelmeier")
  assert.equal(
    find("“Henry Adams” “Lori Ziegelmeier” 2017"),
    "Henry Adams · Lori Ziegelmeier · 2017",
  )
  assert.equal(find("Henry Adams"), info)
  assert.equal(find("Linear systems"), info)
})

test("anime names in either language rank above tag-only matches", () => {
  const common = { status: "watched" as const, cover: null }
  const directory = prepareDirectory(
    [],
    [
      { ...common, id: 1, name: "Sunny", tags: ["冬日", "Galaxy"] },
      { ...common, id: 2, name: "Galaxy Journey", nameCn: "冬日旅行" },
      { ...common, id: 3, name: "Galaxy", nameCn: "银河" },
    ],
    false,
  )
  const find = (term: string) => searchSite(directory, [], [], term).matches.map((row) => row.title)
  assert.deepEqual(find("Galaxy"), ["银河", "冬日旅行", "Sunny"])
  assert.deepEqual(find("冬日"), ["冬日旅行", "Sunny"])
  assert.deepEqual(find("Galaxy 冬日"), ["冬日旅行", "Sunny"])
  assert.deepEqual(find("#Galaxy #冬日"), ["Sunny"])
  assert.deepEqual(find("#Gal"), [])
})

test("search ranks exact names before substrings and only accepts indexed destinations", () => {
  const project: DirectoryItem = {
    label: "项目",
    title: "Lu linear",
    info: "Lu",
    href: "/projects#project=one",
  }
  const anime = [{ id: 42, name: "Lu Li", nameCn: "星空", status: "watched" as const, cover: null }]
  const blog = prepareNoteSearch([
    { slug: "a", section: "blog", route: "/blog/条目", title: "文章", text: "Lu Li", tags: [] },
  ])
  const directory = prepareDirectory([project, paper], anime, false)
  const find = (query: string) => searchSite(directory, blog, [], query).matches
  assert.deepEqual(
    find("lu li").map((hit) => hit.label),
    ["论文", "番剧", "项目", "笔记"],
  )
  assert.equal(find("lu li").at(-1)?.bodyTerm, "lu li")
  assert.deepEqual(
    find("arXiv:2401.1234v2").map((hit) => hit.href),
    [paper.href],
  )
  assert.deepEqual(
    find("/anime#subject=0042").map((hit) => hit.href),
    ["/anime#subject=42"],
  )
  assert.deepEqual(
    find("/blog/条目#章节").map((hit) => hit.href),
    [encodeURI("/blog/条目#章节")],
  )
  assert.deepEqual(find("/projects#project=two"), [])
  assert.deepEqual(
    find("[条目](/blog/条目#章节)").map((row) => row.href),
    [encodeURI("/blog/条目#章节")],
  )
  assert.deepEqual(
    find("[文献](https://arxiv.org/abs/2401.1234)").map((row) => row.href),
    [paper.href],
  )
  assert.deepEqual(
    find("<https://bgm.tv/subject/42>").map((row) => row.href),
    ["/anime#subject=42"],
  )
  assert.deepEqual(searchSite(prepareDirectory([project], [], true), [], [], "Lu").matches, [])
})
