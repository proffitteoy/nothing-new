import assert from "node:assert/strict"
import { describe, it } from "node:test"

import {
  assignFallbackCovers,
  distributeCovers,
  findFirstImageReference,
  upsertCover,
} from "./assign-chatter-covers.mjs"

describe("杂谈封面分配", () => {
  it("按正文顺序识别第一张图片，并忽略 frontmatter 中的封面", () => {
    const content = [
      "---",
      'cover: "/old.png"',
      "---",
      "普通链接 ![[readme.md]]",
      "![[图片/第一张图.png|说明]]",
      "![第二张](./second.webp)",
    ].join("\n")

    const result = findFirstImageReference(content)
    assert.equal(result.kind, "wiki")
    assert.equal(result.target, "图片/第一张图.png")
  })

  it("跳过示例、公式、转义和注释，读取正文中引用式图片的原始地址", () => {
    const content = [
      "~~~md\n![[example.png]]\n~~~",
      "$![[formula.png]]$",
      "\\![[escaped.png]]",
      "%% ![](hidden.jpg) %%",
      "![图][main]",
      '[main]: https://example.org/fig(1).png?sig=a%2Bb "说明"',
    ].join("\n\n")
    assert.equal(
      findFirstImageReference(content).target,
      "https://example.org/fig(1).png?sig=a%2Bb",
    )
    assert.equal(findFirstImageReference("\x60%%\x60 ![[a.jpg]] \x60%%\x60").target, "a.jpg")
  })

  it("保留 BOM、块标量和行尾，拒绝改写损坏的头部", () => {
    const body = "intro: |+\r\n  第一段\r\n\r\n  第二段\r\n\r\n---\r\n正文"
    const updated = upsertCover('\uFEFF---\r\n"image": old.jpg\r\n' + body, "x.jpg")
    assert.equal(updated, '\uFEFF---\r\ncover: "x.jpg"\r\n' + body)
    assert.equal(upsertCover(updated, "x.jpg"), updated)
    assert.throws(() => upsertCover("---\ntitle: T\n正文", "x.jpg"))
    assert.throws(() => upsertCover("---\ncover: [one,\ntwo]\n---\n正文", "x.jpg"))
  })

  it("一个循环内不重复，图片不足时避免循环交界连续重复", () => {
    const assigned = distributeCovers(7, ["a", "b", "c"], () => 0)

    assert.equal(new Set(assigned.slice(0, 3)).size, 3)
    assert.equal(new Set(assigned.slice(3, 6)).size, 3)
    for (let index = 1; index < assigned.length; index += 1) {
      assert.notEqual(assigned[index], assigned[index - 1])
    }
  })

  it("保留已有唯一封面，只重分配重复项和新增项", () => {
    const pool = ["a", "b", "c", "d"]
    const assigned = assignFallbackCovers(
      [{ currentCover: "a" }, { currentCover: "a" }, { currentCover: "b" }, { currentCover: null }],
      pool,
      () => 0,
    )

    assert.deepEqual(assigned, ["a", "d", "b", "c"])
    assert.deepEqual(
      assignFallbackCovers(
        assigned.map((currentCover) => ({ currentCover })),
        pool,
        () => 0,
      ),
      assigned,
    )
  })

  it("图片池不足时保留不可避免的重复封面，避免每次运行抖动", () => {
    assert.deepEqual(
      assignFallbackCovers([{ currentCover: "a" }, { currentCover: "a" }], ["a"], () => 0),
      ["a", "a"],
    )
  })

  it("新增或替换 cover 时保留其余 frontmatter 和正文", () => {
    const withoutFrontmatter = "# 标题\n\n正文"
    assert.equal(
      upsertCover(withoutFrontmatter, "/chatter-covers/a.jpg"),
      '---\ncover: "/chatter-covers/a.jpg"\n---\n\n# 标题\n\n正文',
    )

    const withFrontmatter = "---\ntags:\n  - 随笔\nimage: old.png\n---\n\n正文"
    assert.equal(
      upsertCover(withFrontmatter, "../图片/正文.png"),
      '---\ncover: "../图片/正文.png"\ntags:\n  - 随笔\n---\n\n正文',
    )
  })
})
