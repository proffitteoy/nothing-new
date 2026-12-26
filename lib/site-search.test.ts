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
  assert.deepEqual(searchSite(prepareDirectory([project], [], true), [], [], "Lu").matches, [])
})
