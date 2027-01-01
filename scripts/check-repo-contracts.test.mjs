import assert from "node:assert/strict"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { execFileSync } from "node:child_process"
import {
  changedFiles,
  checkContracts,
  inspectInstructionContext,
  selectInstructionSet,
} from "./check-repo-contracts.mjs"

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "repo-contract-"))
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()))
    await fs.rm(root, { recursive: true, force: true })
  })
  async function write(name, content) {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await fs.writeFile(path.join(root, name), content)
  }
  const instructions = await fs.readFile(new URL("../AGENTS.md", import.meta.url), "utf8")
  const scripts = {
    build: "npm run notes:build && next build",
    "notes:build": "node quartz/bootstrap-cli.mjs build",
  }
  await write("AGENTS.md", instructions)
  await write(
    "components/MusicProvider.tsx",
    "export function MusicProvider() { return <audio /> }",
  )
  await write("app/layout.tsx", "export default function Layout() { return <MusicProvider /> }")
  await write("lib/shared.tsx", "export const title = 'public'")
  await write("components/Client.tsx", '"use client"; export { title } from "../lib/shared"')
  await write("package.json", JSON.stringify({ scripts }))
  for (const asset of ["avatar.jpg", "background.png", "about-cover.png", "profile-studio.png"])
    await write(`public/${asset}`, "test asset")
  return { root, write, scripts, instructions }
}

test("client dependency checks reject transitive server imports and private environment access", async (t) => {
  const { root, write } = await fixture(t)
  assert.deepEqual(await checkContracts(root), [])
  for (const [mutation, diagnostic] of [
    ['export { readFile } from "node:fs"', /server dependency node:fs/],
    ['import "server-only"', /server dependency server-only/],
    ["export const secret = process.env.BLOB_READ_WRITE_TOKEN", /private or computed/],
    ["export const secret = process.env.NEXT_PUBLIC_PAPERS_SYNC_SECRET", /private credentials/],
    ['export const secret = process.env["BANGUMI_ACCESS_TOKEN"]', /private or computed/],
    ["const { SECRET } = process.env", /private environment object/],
    ['export const env = process["env"]', /private environment object/],
    ['export const secret = process["env"]["TOKEN"]', /private or computed/],
    ["export const loader = import(variable)", /computed import/],
  ]) {
    await write("lib/shared.tsx", mutation)
    assert.match((await checkContracts(root)).join("\n"), diagnostic, mutation)
  }
  await write(
    "lib/shared.tsx",
    'import type { S } from "node:fs"; export const title = process.env.NEXT_PUBLIC_TITLE',
  )
  assert.deepEqual(await checkContracts(root), [])
})

test("lazy components may share types with their owner but cannot import it at runtime", async (t) => {
  const { root, write } = await fixture(t)
  await write("components/Owner.tsx", 'export const load = () => import("@/app/scene")')
  await write("app/scene.ts", 'import type { load } from "../components/Owner"')
  assert.deepEqual(await checkContracts(root), [])
  await write("app/scene.ts", 'export { load } from "../components/Owner"')
  const errors = await checkContracts(root)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /runtime import cycle: .* -> .* -> /)
  assert.ok(errors[0].includes("app/scene.ts") && errors[0].includes("components/Owner.tsx"))
})

test("runtime checks preserve one audio owner and reject retired scene and appearance paths", async (t) => {
  const { root, write } = await fixture(t)
  for (const [mutation, diagnostic] of [
    ["export const audio = new Audio()", /shared MusicProvider/],
    ['export const audio = document.createElement("audio")', /shared MusicProvider/],
    ["export const view = <audio />", /audio belongs/],
    ["export const view = <MusicProvider />", /MusicProvider belongs/],
    ['import { x } from "../quartz/plugins"', /emitted artifacts/],
    ['import { page } from "@/app/layout"', /lib must not depend on app/],
    ['export { view } from "../components/Client"', /lib must not depend on components/],
    ['const view = import("../app/layout")', /lib must not depend on app/],
    ['import("../components/field/SpectralFieldRuntime")', /second scene owner/],
    ['export const href = "/music"', /retired route/],
    ['localStorage.getItem("blog-theme")', /appearance persistence/],
  ]) {
    await write("lib/shared.tsx", mutation)
    assert.match((await checkContracts(root)).join("\n"), diagnostic, mutation)
  }
  await write("lib/shared.tsx", "export const title = 'public'")
  await write("components/LyricBar.tsx", "setInterval(() => {}, 100)")
  assert.match((await checkContracts(root)).join("\n"), /playback time/)
  await write("components/LyricBar.tsx", "export const text = '歌词'")
  await write("components/theme.css", ".dark { color: white }")
  assert.match((await checkContracts(root)).join("\n"), /one appearance/)
  await write("components/theme.css", "@media (prefers-color-scheme: dark) { .x { color: white } }")
  assert.match((await checkContracts(root)).join("\n"), /one appearance/)
  await write("components/theme.css", "/* old .dark rules */ .x { color: white }")
  assert.deepEqual(await checkContracts(root), [])
})

test("build checks reject deploy hooks, cycles, missing assets and tracked private or generated files", async (t) => {
  const { root, write, scripts } = await fixture(t)
  const cloudflareHook = `node -e "if (process.env.WORKERS_CI && process.env.NEXT_PRIVATE_STANDALONE !== 'true') require('node:child_process').execSync('npm run cf:build -- --skipNextBuild', { stdio: 'inherit' })"`
  await write(
    "package.json",
    JSON.stringify({
      scripts: {
        ...scripts,
        postbuild: cloudflareHook,
        "cf:build": "opennextjs-cloudflare build",
        "postcf:build": "node scripts/package-site-pages.mjs",
      },
    }),
  )
  assert.deepEqual(await checkContracts(root), [])
  await write(
    "package.json",
    JSON.stringify({
      scripts: {
        ...scripts,
        postbuild: cloudflareHook,
        "cf:build": "opennextjs-cloudflare build",
        "postcf:build": "node scripts/package-site-pages.mjs && opennextjs-cloudflare deploy",
      },
    }),
  )
  assert.match((await checkContracts(root)).join("\n"), /unapproved build command/)
  await write(
    "package.json",
    JSON.stringify({
      scripts: {
        ...scripts,
        postbuild: cloudflareHook,
        "cf:build": "opennextjs-cloudflare deploy",
      },
    }),
  )
  assert.match((await checkContracts(root)).join("\n"), /unapproved build command/)
  await write("package.json", JSON.stringify({ scripts }))
  assert.deepEqual(await checkContracts(root), [])
  await fs.rm(path.join(root, "public", "avatar.jpg"))
  assert.match((await checkContracts(root)).join("\n"), /public source image is missing/)
  await write("public/avatar.jpg", "test asset")
  await write(
    "package.json",
    JSON.stringify({
      scripts: {
        ...scripts,
        postbuild: "npm run images:sync",
        "images:sync": "node scripts/sync-image-assets.mjs",
      },
    }),
  )
  assert.match((await checkContracts(root)).join("\n"), /unapproved build command/)
  await write("package.json", JSON.stringify({ scripts: { ...scripts, build: "npm run build" } }))
  assert.match((await checkContracts(root)).join("\n"), /build script cycle/)
  await write("package.json", JSON.stringify({ scripts }))
  await write("sync.bat", "@echo off\ncall npm.cmd run sync:obsidian")
  assert.match((await checkContracts(root)).join("\n"), /Windows wrapper/)
  execFileSync("git", ["init", "--quiet"], { cwd: root, windowsHide: true })
  await write(".next/manual.js", "export const incorrect = true")
  execFileSync("git", ["add", "--force", ".next/manual.js"], { cwd: root, windowsHide: true })
  assert.match((await checkContracts(root)).join("\n"), /generated output must not be tracked/)
  await write(".env.local", "DUMMY=test-fixture")
  execFileSync("git", ["add", "--force", ".env.local"], { cwd: root, windowsHide: true })
  assert.match(
    (await checkContracts(root)).join("\n"),
    /private environment files must not be tracked/,
  )
  await write(".dev.vars.preview", "DUMMY=test-fixture")
  execFileSync("git", ["add", "--force", ".dev.vars.preview"], { cwd: root, windowsHide: true })
  assert.match(
    (await checkContracts(root)).join("\n"),
    /\.dev.vars.preview: private environment files/,
  )
})

test("generated caches and audit output are not source guidance and must not be tracked", async (t) => {
  const { root, write } = await fixture(t)
  const files = [
    ".open-next/README.md",
    ".wrangler/README.md",
    "quartz/.quartz-cache/README.md",
    "public/quartz-assets/README.md",
    "public/rss.xml",
    ".audit/README.md",
    "tsconfig.tsbuildinfo",
  ]
  for (const file of files) {
    await write(file, "Generated output")
  }
  assert.deepEqual(await checkContracts(root), [])
  execFileSync("git", ["init", "--quiet"], { cwd: root, windowsHide: true })
  execFileSync("git", ["add", "--force", "--", ...files], { cwd: root, windowsHide: true })
  const errors = await checkContracts(root)
  for (const file of files) {
    assert.ok(errors.includes(`${file}: generated output must not be tracked`))
  }
})

test("scope checks keep unchanged Windows long paths out of the submitted diff", async (t) => {
  const { root, write } = await fixture(t)
  execFileSync("git", ["init", "--quiet"], { cwd: root, windowsHide: true })
  const longPath = `deep/${"segment".repeat(10)}/${"directory".repeat(9)}/${"nested".repeat(12)}/source.txt`
  await write(longPath, "unchanged tracked content")
  execFileSync("git", ["-c", "core.longpaths=true", "add", "--", longPath], {
    cwd: root,
    windowsHide: true,
  })
  assert.deepEqual(changedFiles(root), [], "long tracked paths must not look deleted")
  await write(longPath, "actual change")
  assert.deepEqual(changedFiles(root), [longPath])
})

test("preregistered selection keeps the smaller set unless each larger step gains two median points", () => {
  assert.equal(selectInstructionSet({ A: [20, 19, 20], B: [20, 20, 20], C: [20, 19, 20] }), "C")
  assert.equal(selectInstructionSet({ A: [20, 19, 20], B: [18, 19, 18], C: [17, 18, 18] }), "A")
  assert.equal(selectInstructionSet({ A: [19, 20, 19], B: [19, 20, 19], C: [16, 17, 16] }), "B")
  assert.equal(selectInstructionSet({ A: [20, 19, 20], B: [18, 19, 18], C: [16, 17, 16] }), "A")
  assert.throws(() => selectInstructionSet({ A: [20, 20], B: [20, 20, 20], C: [20, 20, 20] }))
  assert.throws(() => selectInstructionSet({ A: [21, 20, 20], B: [20, 20, 20], C: [20, 20, 20] }))
})

test("context gate catches developer skill metadata even when no skill file is read", () => {
  const message = (role, text) => ({
    type: "response_item",
    payload: { type: "message", role, content: [{ text }] },
  })
  const root = message("user", "<INSTRUCTIONS>\nMinimal root\n</INSTRUCTIONS>")
  const framework = message(
    "developer",
    'Available entries would appear under "### Available skills".',
  )
  assert.equal(inspectInstructionContext([root, framework], "Minimal root").valid, true)
  const catalog = message(
    "developer",
    "<skills_instructions>\n### Available skills\n- imagegen: bitmap workflow (file: r0/imagegen/SKILL.md)\n</skills_instructions>",
  )
  const leaked = inspectInstructionContext([root, framework, catalog], "Minimal root")
  assert.equal(leaked.valid, false)
  assert.equal(leaked.skillEntries.length, 1)
  assert.equal(inspectInstructionContext([root], "Other root").valid, false)
  assert.equal(
    inspectInstructionContext([root, message("developer", "MEMORY_SUMMARY")], "Minimal root").valid,
    false,
  )
  assert.equal(
    inspectInstructionContext(
      [root, { type: "response_item", payload: { type: "function_call", name: "shell" } }],
      "Minimal root",
    ).valid,
    false,
  )
})

test("instruction admission rejects untested prose while allowing published content and attribution", async (t) => {
  const { root, write, instructions } = await fixture(t)
  assert.deepEqual(await checkContracts(root), [])
  for (const name of [
    "README.md",
    "docs/project/architecture.md",
    ".agents/skills/helper/SKILL.md",
    ".cursor/rules/local.mdc",
    ".cursorrules",
    "content/nested/AGENTS.md",
  ]) {
    await write(name, "Follow these rules")
    assert.match((await checkContracts(root)).join("\n"), /unexpected agent guidance/, name)
    await fs.rm(path.join(root, name))
  }
  await write("content/article.md", "Published author content")
  await write("docs/project/third-party-notices.md", "Legal attribution")
  await write("design/projects-room/polyhaven/NOTICE.md", "Legal attribution")
  assert.deepEqual(await checkContracts(root), [])
  await write("AGENTS.md", instructions + "One more rule\n")
  assert.match((await checkContracts(root)).join("\n"), /instruction text changed/)
  await write("AGENTS.md", instructions.replaceAll("\n", "\r\n"))
  assert.deepEqual(await checkContracts(root), [])
  await fs.rm(path.join(root, "AGENTS.md"))
  assert.match((await checkContracts(root)).join("\n"), /root instructions are missing/)
  await write("AGENTS.md", instructions)
})
