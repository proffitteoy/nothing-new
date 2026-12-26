import assert from "node:assert/strict"
import test from "node:test"
import { loadNoteSearch, prepareNoteSearch, searchNotes, readingTrail, saveTrail } from "./search"
import type { NoteSearchRecord } from "./types"
import { highlightRanges, matchingDetails } from "../search"
import { requestTimeout } from "../request-timeout"

test("mobile browsers without AbortSignal.timeout still cancel stalled requests", async () => {
  const original = Object.getOwnPropertyDescriptor(AbortSignal, "timeout")!
  try {
    Object.defineProperty(AbortSignal, "timeout", { value: undefined, configurable: true })
    const signal = requestTimeout(5)
    assert.equal(signal.aborted, false)
    await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }))
    assert.equal(signal.aborted, true)
  } finally {
    Object.defineProperty(AbortSignal, "timeout", original)
  }
})

test("highlights preserve source spelling across expansions, accents and emoji", () => {
  const title = "📖 Café Cafe\u0301 and oﬃce ＣＡＦＥ"
  assert.deepEqual(
    highlightRanges(title, /cafe|office/giu).map(([a, b]) => title.slice(a, b)),
    ["Café", "Cafe\u0301", "oﬃce", "ＣＡＦＥ"],
  )
  assert.deepEqual(highlightRanges("ﬃ", /f/gu), [[0, 1]])
  assert.deepEqual(highlightRanges("みず", /す/gu), [])
  for (const text of ["ｶﾞｰﾃﾞﾝ！abc", "한글 abc"]) {
    assert.deepEqual(highlightRanges(text, /abc/gu), [[text.length - 3, text.length]])
  }
})

test("matching details show only otherwise hidden fields", () => {
  assert.equal(matchingDetails(["旅行", "cafe"], "星海旅行记", ["日常", "旅行", "Café"]), "Café")
  assert.equal(matchingDetails(["旅行"], "旅行", ["旅行", undefined]), "")
  assert.equal(matchingDetails(["みす"], "外文", ["みず", "みす"]), "みす")
})

function note(title: string, text = "", tags: string[] = []): NoteSearchRecord {
  return { slug: title, route: "/blog/" + title, section: "blog", title, text, tags }
}

test("note search finds internal Chinese phrases and ranks exact title, title, tag, body", () => {
  const notes = prepareNoteSearch([
    note("正文", "一个长期迭代的系统化工程"),
    note("标签", "", ["系统化"]),
    note("系统化工程"),
    note("系统化"),
  ])
  assert.deepEqual(
    searchNotes(notes, "系统化").map((n) => n.title),
    ["系统化", "系统化工程", "标签", "正文"],
  )
  assert.equal(searchNotes(notes, "系统化工程").length, 2)
  assert.deepEqual(searchNotes(notes, "  "), [])
})

test("terms can span title, tags and body without losing diacritics in the result", () => {
  const notes = prepareNoteSearch([note("Calderón–Zygmund 定理", "卷积算子", ["分析"])])
  assert.equal(
    searchNotes(notes, " ＣＡＬＤＥＲＯＮ  分析 算子 ")[0].title,
    "Calderón–Zygmund 定理",
  )
  assert.equal(searchNotes(notes, "分析 数论").length, 0)
})

test("plain-text matches expose a short readable context and all results beyond ten", () => {
  const expanded = prepareNoteSearch([note("试验", "ﬃ".repeat(50) + " 关键词")])
  assert.ok(searchNotes(expanded, "关键词")[0].excerpt.includes("关键词"))
  const items = Array.from({ length: 14 }, (_, i) =>
    note(String(i), "开头".repeat(90) + "  1&lt;p  有界\n  算子 " + "后文".repeat(90)),
  )
  const results = searchNotes(prepareNoteSearch(items), "有界")
  assert.equal(results.length, 14)
  assert.ok(results[0].excerpt.includes("1<p 有界 算子"))
  assert.ok(results[0].excerpt.length < 110)
})

test("excerpts keep the match and both halves of characters at the slice boundaries", () => {
  for (const body of [
    "ﬃ".repeat(40) + "关键词" + "e\u0301".repeat(80),
    "e\u0301".repeat(80) + "关键词" + "ﬃ".repeat(40),
    "📖" + "前".repeat(23) + "关键词" + "后".repeat(56) + "📖",
  ]) {
    const [hit] = searchNotes(prepareNoteSearch([note("标题", body, ["标签"])]), "关键词 标签")
    assert.equal(hit.rank, 3)
    assert.ok(hit.excerpt.includes("关键词"))
    assert.doesNotMatch(hit.excerpt, /[\uD800-\uDFFF]/u)
  }
})

test("section loads coalesce, reject malformed records, and retry after failure", async (t) => {
  let calls = 0
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.ok(options.signal)
    calls++
    if (calls === 1) return Response.json([{ title: "missing fields" }])
    if (calls === 2) return Response.json([{ ...note("invalid"), route: "/blog/" }])
    if (calls === 3) return Response.json([note("\ud800")])
    if (url.endsWith("chatter.json")) return Response.json([note("wrong section")])
    return Response.json([note("公开笔记")])
  })
  const first = loadNoteSearch("blog")
  assert.equal(first, loadNoteSearch("blog"))
  await assert.rejects(first)
  await assert.rejects(loadNoteSearch("blog"), /Invalid note search data/)
  await assert.rejects(loadNoteSearch("blog"), /Invalid note search data/)
  const again = await loadNoteSearch("blog")
  assert.equal(await loadNoteSearch("blog"), again)
  await assert.rejects(loadNoteSearch("chatter"))
  assert.equal(calls, 5)
})

test("session trail keeps the newest six distinct routes, updates a heading and clears", () => {
  const key = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")
  let stored = "invalid"
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_key: string, content: string) => {
        stored = content
      },
    },
  })
  try {
    assert.deepEqual(readingTrail(), [])
    stored = JSON.stringify([
      { route: "/blog/broken", anchor: "\ud800", heading: "" },
      { route: "/blog/valid", anchor: "📖", heading: "" },
    ])
    assert.deepEqual(
      readingTrail().map((entry) => entry.anchor),
      ["📖"],
    )
    for (let i = 0; i < 9; i++) saveTrail("/blog/" + i, "a", "标题")
    saveTrail("/blog/5", "b", "第 2 节")
    assert.deepEqual(
      readingTrail().map((row) => row.route),
      ["/blog/5", "/blog/8", "/blog/7", "/blog/6", "/blog/4", "/blog/3"],
    )
    assert.equal(readingTrail()[0].anchor, "b")
    saveTrail("", "", "")
    assert.deepEqual(readingTrail(), [])
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      get: () => {
        throw Error("blocked")
      },
    })
    saveTrail("/blog/1", "a", "标题")
    assert.deepEqual(readingTrail(), [])
  } finally {
    if (key) Object.defineProperty(globalThis, "sessionStorage", key)
    else Reflect.deleteProperty(globalThis, "sessionStorage")
  }
})
