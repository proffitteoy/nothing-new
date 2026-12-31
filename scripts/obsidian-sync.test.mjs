import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { tmpdir } from "node:os"
import { execFile, execFileSync, spawnSync } from "node:child_process"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"
import { test } from "node:test"

const root = fileURLToPath(new URL("../", import.meta.url))

async function syncFixture(t) {
  const directory = await fs.mkdtemp(path.join(tmpdir(), "nothing-new-sync-"))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  return directory
}

test("public notes and images sync while PDFs require their own explicit approval", async (t) => {
  const directory = await syncFixture(t)
  await fs.mkdir(path.join(directory, "source"))
  await fs.mkdir(path.join(directory, "content"))
  await fs.writeFile(
    path.join(directory, "source/note.md"),
    "# Public\n\n![[image.png]]\n\n[Paper](paper.pdf)",
  )
  await fs.writeFile(path.join(directory, "source/image.png"), "image")
  await fs.writeFile(path.join(directory, "source/paper.pdf"), "private paper")
  await fs.writeFile(path.join(directory, "include.txt"), "note.md\npaper.pdf\n")
  const config = {
    sourceRoot: "source",
    targetRoot: "content",
    includeFile: "include.txt",
    excludeFile: "exclude.txt",
    stateFile: "state.json",
    publicPdfFiles: [],
  }
  const writeConfig = () =>
    fs.writeFile(
      path.join(directory, "obsidian-sync.config.mjs"),
      `export default ${JSON.stringify(config)}`,
    )
  await writeConfig()
  const run = () =>
    promisify(execFile)(process.execPath, [path.join(root, "scripts/obsidian-sync.mjs")], {
      cwd: directory,
    })
  await run()
  assert.equal(await fs.readFile(path.join(directory, "content/image.png"), "utf8"), "image")
  await assert.rejects(fs.access(path.join(directory, "content/paper.pdf")))
  config.publicPdfFiles.push("paper.pdf")
  await writeConfig()
  await run()
  assert.equal(
    await fs.readFile(path.join(directory, "content/paper.pdf"), "utf8"),
    "private paper",
  )

  const statePath = path.join(directory, "state.json")
  const before = await fs.readFile(statePath, "utf8")
  await fs.rename(path.join(directory, "source"), path.join(directory, "offline"))
  await fs.mkdir(path.join(directory, "source"))
  await assert.rejects(run(), /未匹配到任何源文件/)
  await fs.writeFile(path.join(directory, "source/paper.pdf"), "asset only")
  await assert.rejects(run(), /未匹配到任何源文件/)
  assert.equal(await fs.readFile(statePath, "utf8"), before)
  assert.match(await fs.readFile(path.join(directory, "content/note.md"), "utf8"), /Public/)
})

test("revoking a managed PDF supersedes chatter preservation without removing edited notes", async (t) => {
  const directory = await syncFixture(t)
  await fs.mkdir(path.join(directory, "source/misc"), { recursive: true })
  await fs.mkdir(path.join(directory, "content"))
  await fs.writeFile(path.join(directory, "source/misc/note.md"), "# Public\n\n[Paper](paper.pdf)")
  await fs.writeFile(path.join(directory, "source/misc/paper.pdf"), "paper")
  await fs.writeFile(path.join(directory, "include.txt"), "misc/note.md\n")
  const run = async (publicPdfFiles) => {
    const config = { sourceRoot: "source", includeFile: "include.txt", publicPdfFiles }
    await fs.writeFile(
      path.join(directory, "obsidian-sync.config.mjs"),
      `export default ${JSON.stringify(config)}`,
    )
    await promisify(execFile)(
      process.execPath,
      [path.join(root, "scripts/obsidian-sync.mjs"), "--skip-review"],
      { cwd: directory },
    )
  }
  await run(["misc/paper.pdf"])
  const pdf = path.join(directory, "content/misc/paper.pdf")
  await fs.access(pdf)
  await fs.writeFile(path.join(directory, "source/misc/note.md"), "# Public without a link")
  await run(["misc/paper.pdf"])
  await fs.access(pdf)
  const note = path.join(directory, "content/misc/note.md")
  await fs.writeFile(note, "edited")
  await run([])
  await assert.rejects(fs.access(pdf), { code: "ENOENT" })
  assert.equal(await fs.readFile(note, "utf8"), "edited")
})

async function blogFixture(t) {
  const cwd = await syncFixture(t)
  const env = {
    ...process.env,
    GIT_ALLOW_PROTOCOL: "file",
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.test",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.test",
  }
  const git = (...args) =>
    execFileSync("git", args, { cwd, env, encoding: "utf8", windowsHide: true }).trim()
  git("init", "-q", "-b", "main")
  await fs.mkdir(path.join(cwd, "scripts"))
  await fs.copyFile(
    path.join(root, "scripts/blog-main.mjs"),
    path.join(cwd, "scripts/blog-main.mjs"),
  )
  return { cwd, env, git }
}

test("upload targets main, retries pushes and merges only conflict-free changes", async (t) => {
  const { cwd, env, git } = await blogFixture(t)
  const remote = await syncFixture(t)
  const windows = process.platform === "win32"
  const write = (name, value) => fs.writeFile(path.join(cwd, name), value, { mode: 0o755 })
  if (windows) {
    await fs.copyFile(path.join(root, "上传.bat"), path.join(cwd, "upload.bat"))
    await write("gh.cmd", "@echo off\r\necho %TEST_LOGIN%\r\n")
  } else {
    env.PATH = cwd + path.delimiter + env.PATH
    await write("gh", '#!/bin/sh\necho "$TEST_LOGIN"\n')
  }
  const upload = (login = "proffitteoy") =>
    spawnSync(
      windows ? "cmd.exe" : process.execPath,
      windows ? ["/d", "/c", "upload.bat"] : ["scripts/blog-main.mjs", "--upload"],
      {
        cwd,
        env: { ...env, TEST_LOGIN: login },
        input: "更新文章 & 封面\n",
        encoding: "utf8",
        windowsHide: true,
      },
    )
  git("init", "--bare", "-q", "-b", "main", remote)
  git("remote", "add", "origin", remote)
  git("add", ".")
  git("commit", "-qm", "base")
  git("switch", "-qc", "upstream")
  await write("upstream.txt", "new")
  git("add", ".")
  git("commit", "-qm", "upstream")
  git("push", "-q", "origin", "upstream:main")
  git("switch", "-qc", "feature", "main")
  await write("feature.txt", "code")
  git("add", ".")
  git("commit", "-qm", "feature")
  const feature = git("rev-parse", "feature")

  await fs.mkdir(path.join(cwd, "content"))
  await write("content/note.md", "new article")
  assert.equal(upload("wrong-account").status, 1)
  assert.equal(git("branch", "--show-current"), "feature")
  git("remote", "set-url", "--push", "origin", path.join(remote, "unavailable"))
  const failed = upload()
  assert.equal(failed.status, 1, failed.stderr)
  assert.equal(git("branch", "--show-current"), "main", failed.stderr)
  assert.equal(git("rev-parse", "main^"), git("rev-parse", "upstream"))
  assert.equal(git("--git-dir", remote, "rev-parse", "main"), git("rev-parse", "upstream"))
  assert.equal(git("rev-parse", "feature"), feature)
  assert.equal(git("status", "--porcelain"), "")
  assert.equal(git("log", "-1", "--format=%s"), "更新文章 & 封面")
  assert.equal(git("show", "main:content/note.md"), "new article")
  assert.equal(git("ls-tree", "--name-only", "main", "feature.txt"), "")
  git("remote", "set-url", "--push", "origin", remote)
  const retry = upload()
  assert.equal(retry.status, 0, retry.stderr)
  assert.equal(git("--git-dir", remote, "rev-parse", "main"), git("rev-parse", "main"))
  assert.equal(git("--git-dir", remote, "branch", "--format=%(refname:short)"), "main")

  // A merged feature on the remote must not block a local article revision.
  git("switch", "-qc", "remote-update")
  await write("upstream.txt", "another upstream update")
  git("commit", "-qam", "remote change")
  git("push", "-q", "origin", "remote-update:main")
  const remoteTip = git("rev-parse", "remote-update")
  git("switch", "-q", "main")
  await write("content/note.md", "article revision")
  git("commit", "-qam", "local change")
  const localTip = git("rev-parse", "main")
  const merged = upload()
  assert.equal(merged.status, 0, merged.stderr)
  assert.equal(git("log", "-1", "--format=%P"), `${localTip} ${remoteTip}`)
  assert.equal(git("--git-dir", remote, "rev-parse", "main"), git("rev-parse", "main"))
  assert.equal(git("show", "main:content/note.md"), "article revision")
  assert.equal(git("show", "main:upstream.txt"), "another upstream update")

  // A real conflict must not leave a merge in progress or touch unsaved drafts.
  git("switch", "-qc", "remote-conflict")
  await write("content/note.md", "remote version")
  git("commit", "-qam", "remote edit")
  git("push", "-q", "origin", "remote-conflict:main")
  git("switch", "-q", "main")
  await write("content/note.md", "local version")
  git("commit", "-qam", "local edit")
  const beforeConflict = git("rev-parse", "main")
  await write("content/draft.md", "keep this draft")
  execFileSync(process.execPath, ["scripts/blog-main.mjs"], { cwd, env, windowsHide: true })
  const conflict = upload()
  assert.equal(conflict.status, 1)
  assert.match(conflict.stderr, /合并冲突[\s\S]*content\/note\.md/)
  assert.equal(git("rev-parse", "main"), beforeConflict)
  assert.equal(git("--git-dir", remote, "rev-parse", "main"), git("rev-parse", "remote-conflict"))
  assert.equal(git("status", "--porcelain"), "?? content/draft.md")
  assert.equal(await fs.readFile(path.join(cwd, "content/draft.md"), "utf8"), "keep this draft")
  await assert.rejects(fs.access(path.join(cwd, ".git/MERGE_HEAD")), { code: "ENOENT" })
})

test(
  "Windows sync restores dependencies and runs both sources independently",
  {
    skip: process.platform !== "win32",
  },
  async (t) => {
    const { cwd: directory, git } = await blogFixture(t)
    await fs.copyFile(path.join(root, "同步博客.bat"), path.join(directory, "sync.bat"))
    await fs.copyFile(path.join(root, "审阅未决笔记.bat"), path.join(directory, "review.bat"))
    await fs.writeFile(
      path.join(directory, "npm.cmd"),
      [
        "@echo off",
        'if "%1"=="ci" (echo ci) else (echo %2)',
        'if "%1"=="%FAIL_STEP%" exit /b 1',
        'if "%2"=="%FAIL_STEP%" exit /b 1',
        'if "%1"=="ci" mkdir node_modules',
        "exit /b 0",
      ].join("\r\n"),
    )
    const run = async (script, fail = "none") => {
      const result = await promisify(execFile)("cmd.exe", ["/d", "/c", script + ".bat <nul"], {
        cwd: directory,
        env: { ...process.env, FAIL_STEP: fail },
        windowsHide: true,
      }).catch((error) => error)
      assert.equal(result.code ?? 0, fail === "none" ? 0 : 1, result.stderr)
      return result.stdout.split(/\r?\n/).filter((line) => /^(ci|sync:)/.test(line))
    }
    const both = ["sync:obsidian", "sync:zotero"]
    git("add", ".")
    git("commit", "-qm", "base")
    git("switch", "-qc", "feature")
    const unrelated = path.join(directory, "work-in-progress.txt")
    await fs.writeFile(unrelated, "unfinished")
    assert.deepEqual(await run("sync", "branch"), [])
    assert.equal(git("branch", "--show-current"), "feature")
    assert.equal(await fs.readFile(unrelated, "utf8"), "unfinished")
    await fs.unlink(unrelated)
    assert.deepEqual(await run("sync", "ci"), ["ci", "sync:zotero"])
    assert.equal(git("branch", "--show-current"), "main")
    assert.deepEqual(await run("sync"), ["ci", ...both])
    assert.deepEqual(await run("sync"), both)
    for (const step of both) assert.deepEqual(await run("sync", step), both)
    git("switch", "-q", "feature")
    assert.deepEqual(await run("review"), ["sync:obsidian:review"])
    assert.equal(git("branch", "--show-current"), "main")
  },
)
