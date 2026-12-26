import assert from "node:assert/strict"
import test from "node:test"
import { loadNoteSearch, prepareNoteSearch, searchNotes } from "./search"
import { readingTrail, saveTrail } from "./reading"
import type { NoteSearchRecord } from "./types"
import {
  searchPattern,
  highlightRanges,
  matchingDetails,
  searchTerms,
  siteSearchLink,
} from "../search"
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

test("result and article highlighting agree on phrase whitespace and literal punctuation", () => {
  const text = "A+B  \nC"
  assert.deepEqual(highlightRanges(text, searchPattern(["a+b c"])!), [[0, text.length]])
  assert.equal(searchPattern([""]), null)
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

test("quoted phrases stay together alongside ordinary terms, code and unmatched quotes", () => {
  assert.deepEqual(searchTerms(' “Lu  Li”   2021 "Persistent Homology" '), [
    "lu li",
    "2021",
    "persistent homology",
  ])
  assert.deepEqual(searchTerms('print("Hello") "open source'), [
    'print("hello")',
    '"open',
    "source",
  ])
  const notes = prepareNoteSearch([
    note("First", "Persistent\nhomology and cycles"),
    note("Second", "persistent cycles in homology"),
  ])
  assert.equal(searchNotes(notes, "persistent homology cycles").length, 2)
  const found = searchNotes(notes, '"persistent homology" cycles')
  assert.deepEqual(
    found.map((item) => item.title),
    ["First"],
  )
  assert.equal(found[0].bodyTerm, "persistent homology")
})

test("terms can span title, tags and body without losing diacritics in the result", () => {
  const notes = prepareNoteSearch([note("Calderón–Zygmund 定理", "卷积算子", ["分析"])])
  assert.equal(
    searchNotes(notes, " ＣＡＬＤＥＲＯＮ  分析 算子 ")[0].title,
    "Calderón–Zygmund 定理",
  )
  assert.equal(searchNotes(notes, "分析 数论").length, 0)
})

test("multiword previews lead to the phrase or the most specific missing term", () => {
  const records = prepareNoteSearch([
    note("定理", "讨论收敛。" + "正文".repeat(65) + "单调收敛定理"),
    note("历史", "a long history of persistent   homology"),
  ])
  const result = searchNotes(records, "收敛 单调收敛定理")[0]
  assert.ok(result.excerpt.includes("单调收敛定理"))
  assert.equal(result.bodyTerm, "单调收敛定理")
  assert.equal(searchNotes(records, "定理 单调 收敛")[0].bodyTerm, "单调收敛")
  assert.equal(searchNotes(records, "persistent homology")[0].bodyTerm, "persistent homology")
  assert.equal(searchNotes(records, "homology history")[0].bodyTerm, "homology")
})

test("search decodes Quartz quotes once and preserves literal source entities", () => {
  const records = prepareNoteSearch([note("代码", "print(&quot;hello&quot;) x&#039; &amp;quot;")])
  assert.equal(searchNotes(records, '"hello"')[0].bodyTerm, '"hello"')
  assert.equal(searchNotes(records, "x'")[0].excerpt, `print("hello") x' &quot;`)
})

test("copied chapter links resolve only to an indexed route and keep the fragment", () => {
  const notes = prepareNoteSearch([
    { ...note("定理"), chapters: { 第三节: "第三节 · 一致收敛", "第三节-1": "第三节 · 证明" } },
    note("定理二", "系数/2"),
  ])
  const path = encodeURI("/blog/定理#第三节")
  for (const query of [
    path,
    "https://nothing-new.cn" + path,
    "[第三节](" + path + ")",
    "<https://nothing-new.cn" + path + ">",
    "[原文](<" + path + ">)",
  ]) {
    const hits = searchNotes(notes, query)
    assert.equal(hits.length, 1)
    assert.equal(hits[0].title, "定理")
    assert.equal(decodeURIComponent(hits[0].hash), "#第三节")
    assert.equal(hits[0].excerpt, "第三节 · 一致收敛")
  }
  assert.equal(searchNotes(notes, "[自定义名称](/blog/定理#第三节-1)")[0].excerpt, "第三节 · 证明")
  for (const path of [
    "/blog/定理#%zz",
    "/blog/定理#unknown",
    "/blog/定理#constructor",
    "/blog/定理二#第三节",
  ]) {
    assert.equal(searchNotes(notes, path)[0].excerpt, "")
  }
  assert.equal(searchNotes(notes, "/blog/未知").length, 0)
  assert.equal(searchNotes(notes, "/2").length, 1)
  for (const query of [
    "//other.example" + path,
    "https://other.example" + path,
    "https://name@nothing-new.cn" + path,
    "[第三节](https://other.example" + path + ")",
    "[第三节](//nothing-new.cn" + path + ")",
    "[第一篇](" + path + ")[第二篇](" + path + ")",
    "见 [第三节](" + path + ")",
    "![插图](" + path + ")",
    "/blog/%zz",
  ])
    assert.equal(siteSearchLink(query), null)
})

test("readable math labels jump to the original heading without changing text or TeX hits", () => {
  const records = prepareNoteSearch([
    {
      ...note("Fubini", "反例 \\sigma\\text{-finite} 条件缺失。一个可测函数。", ["分析"]),
      chapters: {
        "反例-sigmatext-finite": "反例 σ-finite 条件缺失",
        other: "Γ函数",
        "\ud800": "损坏",
      },
    },
  ])
  for (const value of ["Fubini σ-finite", "分析 “σ-finite 条件缺失”", "反例 σ-finite"]) {
    const [hit] = searchNotes(records, value)
    assert.equal(decodeURIComponent(hit.hash), "#反例-sigmatext-finite")
    assert.equal(hit.bodyTerm, "")
    assert.equal(hit.excerpt, "反例 σ-finite 条件缺失")
  }
  assert.equal(searchNotes(records, "\\sigma")[0].bodyTerm, "\\sigma")
  assert.equal(searchNotes(records, "可测")[0].bodyTerm, "可测")
  assert.deepEqual(searchNotes(records, "σ-finite Γ函数"), [])
  assert.deepEqual(searchNotes(records, "损坏"), [])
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
  assert.equal(results[0].bodyTerm, "有界")
  assert.equal(searchNotes(prepareNoteSearch([note("有界", "有界算子")]), "有界")[0].bodyTerm, "")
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
    const position = { block: 32, fraction: 0.37, percent: 62 }
    saveTrail("/blog/valid", "test", "标题", position)
    assert.deepEqual(readingTrail()[0].position, position)
    saveTrail("/blog/valid", "test", "标题", { ...position, fraction: 1.5 })
    assert.equal(readingTrail()[0].position, undefined)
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
