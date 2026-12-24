import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"
import { test } from "node:test"

test("public notes and images sync while PDFs require their own explicit approval", async (t) => {
  const root = fileURLToPath(new URL("../", import.meta.url))
  const directory = await fs.mkdtemp(path.join(root, ".sync", "tmp-paper-pdf-test-"))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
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
  const root = fileURLToPath(new URL("../", import.meta.url))
  const directory = await fs.mkdtemp(path.join(root, ".sync", "tmp-chatter-pdf-test-"))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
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

test(
  "Windows sync restores dependencies and runs both sources independently",
  {
    skip: process.platform !== "win32",
  },
  async (t) => {
    const root = fileURLToPath(new URL("../", import.meta.url))
    const directory = await fs.mkdtemp(path.join(root, ".sync", "tmp-windows-sync-"))
    t.after(() => fs.rm(directory, { recursive: true, force: true }))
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
    assert.deepEqual(await run("sync", "ci"), ["ci", "sync:zotero"])
    assert.deepEqual(await run("sync"), ["ci", ...both])
    assert.deepEqual(await run("sync"), both)
    for (const step of both) assert.deepEqual(await run("sync", step), both)
    assert.deepEqual(await run("review"), ["sync:obsidian:review"])
  },
)
