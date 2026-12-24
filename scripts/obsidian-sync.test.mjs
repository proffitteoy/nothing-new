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

test("a moved vault folder keeps approved notes at their published paths", async (t) => {
  const root = fileURLToPath(new URL("../", import.meta.url))
  const directory = await fs.mkdtemp(path.join(root, ".sync", "tmp-moved-notes-"))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const write = (file, text) => fs.writeFile(path.join(directory, file), text)
  const run = (...args) =>
    promisify(execFile)(process.execPath, [path.join(root, "scripts/obsidian-sync.mjs"), ...args], {
      cwd: directory,
    })
  await fs.mkdir(path.join(directory, "source/blog/moved"), { recursive: true })
  await fs.mkdir(path.join(directory, "content/blog"), { recursive: true })
  const config = {
    sourceRoot: "source",
    includeFile: "include.txt",
    stateFile: "state.json",
    noteDirectories: { "blog/moved": "blog" },
  }
  await write("obsidian-sync.config.mjs", `export default ${JSON.stringify(config)}`)
  await write("content/blog/note.md", "old")
  await write("state.json", JSON.stringify({ managedFiles: ["blog/note.md"] }))
  await write("source/blog/moved/note.md", "new")
  await write("source/blog/moved/private.md", "private")
  await write("include.txt", "blog/moved/note.md\n")
  await run("--skip-review")
  const published = path.join(directory, "content/blog/note.md")
  assert.equal(await fs.readFile(published, "utf8"), "new")
  assert.deepEqual(await fs.readdir(path.dirname(published)), ["note.md"])
  await run("--check")
  await run("--init-from-content", "--force")
  assert.match(await fs.readFile(path.join(directory, "include.txt"), "utf8"), /^blog\/moved\/note\.md$/m)
  await write("source/blog/note.md", "conflict")
  await write("include.txt", "blog/moved/note.md\nblog/note.md\n")
  await assert.rejects(run("--skip-review"), /同一目标/)
  assert.equal(await fs.readFile(published, "utf8"), "new")
})
