import assert from "node:assert"
import { describe, test } from "node:test"
import { normalizeAnimeScore, normalizeBangumiCollection } from "./normalize"

describe("Bangumi normalization", () => {
  test("normalizes valid scores and drops zero", () => {
    assert.strictEqual(normalizeAnimeScore(10), 10)
    assert.strictEqual(normalizeAnimeScore(1), 1)
    assert.strictEqual(normalizeAnimeScore(0), undefined)
    assert.strictEqual(normalizeAnimeScore(11), undefined)
  })

  test("maps a collection to the internal anime schema", () => {
    assert.deepStrictEqual(
      normalizeBangumiCollection(
        {
          subject_id: 42,
          rate: 9,
          subject: {
            name: "Example",
            name_cn: "示例",
            date: "2026-01-01",
            images: { large: "https://lain.bgm.tv/pic/cover/example.jpg" },
            tags: [{ name: "动画" }],
          },
        },
        "watched",
      ),
      {
        id: 42,
        name: "Example",
        nameCn: "示例",
        score: 9,
        status: "watched",
        airDate: "2026-01-01",
        cover: "https://lain.bgm.tv/pic/cover/example.jpg",
        tags: ["动画"],
      },
    )
  })

  test("normalizes blank cover URLs to null", () => {
    const item = normalizeBangumiCollection(
      {
        subject_id: 43,
        subject: {
          name: "Blank Cover",
          images: { large: "   ", common: "" },
        },
      },
      "watching",
    )

    assert.ok(item)
    assert.strictEqual(item.cover, null)
  })

  test("drops invalid IDs and ignores malformed optional fields in a remote record", () => {
    assert.strictEqual(
      normalizeBangumiCollection({ subject_id: 1, subject: { id: 2, name: "Other" } }, "watched"),
      null,
    )
    for (const id of [0, -1, 2.5, Number.MAX_SAFE_INTEGER + 1]) {
      assert.strictEqual(
        normalizeBangumiCollection({ subject: { id, name: "Title" } }, "watched"),
        null,
      )
    }
    const raw = JSON.parse(
      '{"id":7,"name":" Title ","name_cn":false,"date":23,"tags":[null,{"name":7},{"name":" Test "}],"images":{"large":123,"medium":"https://lain.bgm.tv/cover.jpg"}}',
    )
    assert.deepStrictEqual(normalizeBangumiCollection({ subject: raw }, "watching"), {
      id: 7,
      name: "Title",
      status: "watching",
      tags: ["Test"],
      cover: "https://lain.bgm.tv/cover.jpg",
    })
  })
})
