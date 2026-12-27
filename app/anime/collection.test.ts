import assert from "node:assert"
import { describe, test } from "node:test"
import { groupAnimeByScore, sortAnimeByScore, searchAnime } from "./collection"

type Fixture = {
  id: number
  score?: number
}

describe("anime collection helpers", () => {
  const works = [
    { id: 42, name: "みずの空", nameCn: "水之空", airDate: "2024-10-01", tags: ["冒险", "Café"] },
    { id: 420, name: "みすの空" },
  ]

  test("combines title, original name, year and tags without losing voicing marks", () => {
    assert.deepStrictEqual(searchAnime(works, "みず 水之 冒险 CＡＦＥ ２０２４"), [works[0]])
    assert.deepStrictEqual(searchAnime(works, "水之 #冒险 #cafe"), [works[0]])
    assert.deepStrictEqual(searchAnime(works, "#冒"), [])
    assert.deepStrictEqual(searchAnime(works, "みす"), [works[1]])
    assert.deepStrictEqual(searchAnime(works, "  "), works)
  })
  test("each hashtag matches a complete tag even when one prefixes another", () => {
    const shows = [
      { id: 1, name: "A", tags: ["运动会"] },
      { id: 2, name: "B", tags: ["运动会", "运动"] },
    ]
    assert.deepEqual(searchAnime(shows, "#运动 #运动会"), [shows[1]])
    assert.deepEqual(searchAnime(shows, "#运动会 #运动"), [shows[1]])
    assert.deepEqual(searchAnime(shows, "#运 #运动会"), [])
    assert.deepEqual(searchAnime(shows, "运动 #运动会"), shows)
  })
  test("finds exact subject links and explicit IDs, leaving years searchable", () => {
    for (const query of [
      "#42",
      "https://bgm.tv/subject/42?x=3",
      "bangumi.tv/subject/42/",
      "/anime#subject=42",
      "https://nothing-new.cn/anime#subject=42",
      "https://chii.in/subject/42#info",
      "https://bgm.tv/subject/42/ep",
      "bangumi.tv/subject/42/characters?sort=hot",
      "https://chii.in/subject/42/persons/",
      "[长评](https://bgm.tv/subject/42/reviews)",
      "https://bgm.tv/subject/42/comments?page=3",
      "<https://bgm.tv/subject/42/board#top>",
      "[水之空 第 1 季](https://bgm.tv/subject/42)",
      "<https://bangumi.tv/subject/42>",
      "[水之空](</anime#subject=42>)",
      "[水之空](https://bangumi.tv/subject/42 (条目详情))",
    ]) {
      assert.deepStrictEqual(searchAnime(works, query), [works[0]])
    }
    assert.deepStrictEqual(searchAnime(works, "other.bgm.tv/subject/42"), [])
    for (const invalid of [
      "#42/ep",
      "https://bgm.tv/ep/42",
      "https://bgm.tv/subject/42/ep/420",
      "https://other.bgm.tv/subject/42/ep",
      "https://bgm.tv/subject/42/unknown",
    ])
      assert.deepStrictEqual(searchAnime(works, invalid), [])
    assert.deepStrictEqual(searchAnime(works, "[水之空](https://other.bgm.tv/subject/42)"), [])
    assert.deepStrictEqual(searchAnime(works, "https://other.example/anime#subject=42"), [])
    assert.deepStrictEqual(searchAnime(works, "2024"), [works[0]])
  })
  test("a phrase matches one name or tag without crossing a field boundary", () => {
    const items = [
      { id: 1, name: "Star Journey", nameCn: "星之旅", tags: ["校园", "日常"] },
      { id: 2, name: "Journey to a Star" },
    ]
    assert.deepStrictEqual(searchAnime(items, "star journey"), items)
    assert.deepStrictEqual(searchAnime(items, "“Star Journey” 校园"), [items[0]])
    assert.deepStrictEqual(searchAnime(items, '"Journey 星之旅"'), [])
    assert.deepStrictEqual(searchAnime(items, '"校园 日常"'), [])
  })
  test("repeated searches pick up changed tags and titles on the same object", () => {
    const item = { id: 7, name: "First", tags: ["Café"] }
    const list = [item, { id: 8, name: "Other", tags: [] }]
    assert.equal(searchAnime(list, "first cafe").length, 1)
    item.tags[0] = "Travel"
    assert.equal(searchAnime(list, "cafe").length, 0)
    item.name = "Second"
    assert.deepStrictEqual(searchAnime(list, "Second Travel"), [item])
    list.reverse()
    assert.deepStrictEqual(searchAnime(list, "Travel"), [item])
    list.pop()
    assert.deepStrictEqual(searchAnime(list, "Travel"), [])
  })
  test("keeps fractional ratings, treats invalid scores as unrated and loses no items", () => {
    const works = [0, NaN, 8.5, 8, 11, 10].map((score) => ({ score }))
    const groups = groupAnimeByScore(sortAnimeByScore(works))
    assert.deepStrictEqual(
      groups.map((group) => group.score),
      [10, 8.5, 8, null],
    )
    assert.deepStrictEqual(
      groups.flatMap((g) => g.items.map((i) => i.score)),
      [10, 8.5, 8, 0, NaN, 11],
    )
  })

  test("sorts scores from high to low while preserving equal-score order", () => {
    const fixtures: Fixture[] = [
      { id: 1, score: 8 },
      { id: 2 },
      { id: 3, score: 10 },
      { id: 4, score: 8 },
    ]

    assert.deepStrictEqual(
      sortAnimeByScore(fixtures).map((anime) => anime.id),
      [3, 1, 4, 2],
    )
  })

  test("groups exact scores in descending order and puts unrated last", () => {
    const fixtures: Fixture[] = [
      { id: 1, score: 7 },
      { id: 2 },
      { id: 3, score: 10 },
      { id: 4, score: 7 },
    ]

    assert.deepStrictEqual(
      groupAnimeByScore(fixtures).map((group) => ({
        score: group.score,
        ids: group.items.map((anime) => anime.id),
      })),
      [
        { score: 10, ids: [3] },
        { score: 7, ids: [1, 4] },
        { score: null, ids: [2] },
      ],
    )
  })
})
