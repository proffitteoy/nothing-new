import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { styleText } from "node:util"
import esbuild from "esbuild"
import { sassPlugin } from "esbuild-sass-plugin"

const cacheFile = "./quartz/.quartz-cache/transpiled-build.mjs"
const { version, repository } = JSON.parse(readFileSync("./package.json", "utf8"))

// In a depth-one checkout every file appears to have changed in the build commit.
// Restore ancestry once, before any Quartz worker opens its Git reader.
export function prepareNoteHistory(cwd, env = process.env) {
  if (env.WORKERS_CI !== "1" && env.GITHUB_ACTIONS !== "true") return

  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      timeout: 120_000,
    }).trim()
  const shallow = () => git("rev-parse", "--is-shallow-repository") === "true"
  if (!shallow()) return

  // A detached Workers build may not have a named remote. Never follow a moving branch.
  const remote = git("remote").split("\n").includes("origin") ? "origin" : repository.url
  git(
    "fetch",
    "--unshallow",
    "--filter=blob:none",
    "--no-tags",
    "--no-recurse-submodules",
    "--no-write-fetch-head",
    remote,
    git("rev-parse", "HEAD"),
  )
  if (shallow()) throw new Error("Incomplete Git history: cannot determine note modification dates")
}

export async function handleBuild(argv) {
  prepareNoteHistory(process.cwd())
  console.log(`\n${styleText(["bgGreen", "black"], ` Notes v${version} `)} \n`)

  await esbuild.build({
    entryPoints: ["./quartz/build.ts"],
    outfile: cacheFile,
    bundle: true,
    keepNames: true,
    minifyWhitespace: true,
    minifySyntax: true,
    platform: "node",
    format: "esm",
    packages: "external",
    sourcemap: true,
    sourcesContent: false,
    plugins: [
      sassPlugin({
        type: "css-text",
        cssImports: true,
      }),
    ],
  })

  const { default: buildNotes } = await import(`../../${cacheFile}?update=${randomUUID()}`)
  await buildNotes(argv)
}
