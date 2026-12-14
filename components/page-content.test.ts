import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import ts from "typescript"

test("about keeps three independent semantic chapters after the article restructure", () => {
  const source = readFileSync(new URL("./AboutClient.tsx", import.meta.url), "utf8")
  const tree = ts.createSourceFile(
    "AboutClient.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  const chapters: string[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isJsxSelfClosingElement(node) &&
      ["WebsiteSection", "EngineeringSection", "ResearchSection"].includes(
        node.tagName.getText(tree),
      )
    )
      chapters.push(node.tagName.getText(tree))
    ts.forEachChild(node, visit)
  }
  visit(tree)
  assert.deepEqual(chapters, ["WebsiteSection", "EngineeringSection", "ResearchSection"])
  assert.doesNotMatch(source, /dangerouslySetInnerHTML|SpectralFieldRuntime|FieldScene/)
  for (const [component, id] of [
    ["WebsiteSection", "website"],
    ["EngineeringSection", "engineering"],
    ["ResearchSection", "research"],
  ]) {
    const chapter = readFileSync(new URL(`./about/${component}.tsx`, import.meta.url), "utf8")
    assert.match(chapter, new RegExp(`id="about-${id}"`))
    assert.match(chapter, new RegExp(`data-about-section="${id}"`))
    assert.match(chapter, /<section\s/)
    assert.match(chapter, /dangerouslySetInnerHTML=\{\{ __html: html \}\}/)
  }
})

test("friends keep individual links and a separate application section", () => {
  const source = readFileSync(new URL("../app/friends/FriendsBoard.tsx", import.meta.url), "utf8")
  assert.match(source, /<a\s+[^>]*href=\{friend.url\}/)
  assert.match(source, /<section\s+[^>]*id="friend-application"[^>]*>[\s\S]*?提交友链申请/)
})
