import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { styleText } from "node:util"
import esbuild from "esbuild"
import { sassPlugin } from "esbuild-sass-plugin"

const cacheFile = "./quartz/.quartz-cache/transpiled-build.mjs"
const { version } = JSON.parse(readFileSync("./package.json", "utf8"))

export async function handleBuild(argv) {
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
