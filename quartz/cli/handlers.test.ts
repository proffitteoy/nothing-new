import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { read } from "to-vfile"
import { FrontMatter } from "../plugins/transformers/frontmatter"
import { CreatedModifiedDate } from "../plugins/transformers/lastmod"
import type { BuildCtx } from "../util/ctx"
import type { FilePath } from "../util/path"
import { prepareNoteHistory } from "./handlers.js"

test("hosted shallow builds use per-note history, not the latest unrelated commit", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "note dates-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const source = path.join(root, "origin")
  const checkout = path.join(root, "checkout")
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim()
  git(root, "init", "-q", source)
  git(source, "config", "uploadpack.allowFilter", "true")
  const commit = (file: string, text: string, date: string) => {
    writeFileSync(path.join(source, file), text)
    git(source, "add", "--", file)
    execFileSync(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", file],
      {
        cwd: source,
        env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      },
    )
  }
  mkdirSync(path.join(source, "content"))
  const old = "2026-09-09T11:00:00.000Z"
  const recent = "2026-12-31T08:00:00.000Z"
  commit("content/早期 随笔.md", "Old", old)
  commit("content/年终.md", "New", recent)
  commit("content/手填.md", "---\npublished: " + old + "\n---\nExplicit", recent)
  commit("style.css", "body {}", "2026-12-31T13:00:00.000Z")
  git(root, "clone", "-q", "--depth=1", pathToFileURL(source).href, checkout)
  const head = git(checkout, "rev-parse", "HEAD")
  prepareNoteHistory(checkout, { ...process.env, WORKERS_CI: "", GITHUB_ACTIONS: "" })
  assert.equal(git(checkout, "rev-parse", "--is-shallow-repository"), "true")
  prepareNoteHistory(checkout, { ...process.env, WORKERS_CI: "1" })
  assert.equal(git(checkout, "rev-parse", "HEAD"), head)
  assert.equal(git(checkout, "rev-parse", "--is-shallow-repository"), "false")

  // Full checkouts must also build offline.
  git(checkout, "remote", "remove", "origin")
  prepareNoteHistory(checkout, { ...process.env, GITHUB_ACTIONS: "true" })
  const directory = path.join(checkout, "content")
  const ctx = { argv: { directory } } as BuildCtx
  const parser = unified()
    .use(remarkParse)
    .use(FrontMatter().markdownPlugins!(ctx))
    .use(CreatedModifiedDate().markdownPlugins!(ctx))
  const modified = async (name: string) => {
    const file = await read(path.join(directory, name))
    file.data.filePath = file.path as FilePath
    file.data.relativePath = name as FilePath
    await parser.run(parser.parse(file), file)
    return file.data.dates?.modified.toISOString()
  }
  assert.equal(await modified("早期 随笔.md"), old)
  assert.equal(await modified("年终.md"), recent)
  assert.equal(await modified("手填.md"), old)
})
