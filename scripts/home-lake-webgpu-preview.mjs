// Local-only WebGPU experiment. This script is never imported by the website.
import { build } from "esbuild"
import { createServer } from "node:http"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, extname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "3187" },
    "build-only": { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
})
if (values.help) {
  console.log(
    "Usage: npm run preview:lake-webgpu -- [--port 3187] [--build-only]\nFirst run npm run prepare:lake-webgpu for the local CC0 models and textures.\nWrites .sync/tmp-home-lake-webgpu; serves only on 127.0.0.1.\nUse ?backend=webgl for an explicit comparison with the same scene.",
  )
  process.exit(0)
}
const port = Number(values.port)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid preview port")
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const output = resolve(root, ".sync/tmp-home-lake-webgpu")
await mkdir(output, { recursive: true })
await build({
  absWorkingDir: root,
  entryPoints: ["scripts/home-lake-webgpu-scene.mjs"],
  outfile: resolve(output, "scene.js"),
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  sourcemap: true,
  logLevel: "warning",
})
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><link rel="icon" href="data:,"><title>山地河谷 · WebGPU 试作</title>
<style>
*{box-sizing:border-box}html{color-scheme:light;background:#c9dbe4;scrollbar-width:thin}body{margin:0;color:#193846;font:14px/1.6 "Noto Serif SC","Source Han Serif SC",serif}main{position:fixed;inset:0;overflow:hidden}canvas,.fallback{position:absolute;inset:0;width:100%;height:100%;display:block}canvas{opacity:0;transition:opacity .6s}.fallback{object-fit:cover}main[data-ready=true] canvas{opacity:1}main[data-ready=true] .fallback{visibility:hidden}.track{height:1400vh;pointer-events:none}.caption{position:absolute;left:30px;top:20px;margin:0;pointer-events:none;text-shadow:0 1px 10px #ffffffa0;font-size:13px;letter-spacing:.2em}.caption small{display:block;font:10px/1.7 ui-monospace,monospace;letter-spacing:.08em;opacity:.6}nav{position:absolute;bottom:22px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:3px;padding:5px;border:1px solid #ffffff80;border-radius:4px;background:#f6fbffdf;box-shadow:0 3px 24px #19384612;white-space:nowrap}button{appearance:none;border:0;border-radius:2px;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:7px 15px}button:hover,button[aria-pressed=true]{background:#d8e8ef}button:focus-visible,a:focus-visible{outline:2px solid #166a85;outline-offset:3px}button:disabled{opacity:.45;cursor:wait}.divider{width:1px;height:18px;background:#b8cbd3;margin:0 5px}.status{position:absolute;right:25px;top:22px;font:11px/1.6 ui-monospace,monospace;letter-spacing:.04em;opacity:.7}.error{position:absolute;top:45%;left:50%;transform:translate(-50%,-50%);padding:20px 30px;background:#f5faffed;border-radius:4px;text-align:center}.error[hidden]{display:none}.credit{position:absolute;right:24px;bottom:24px;color:#e3eef3;font-size:10px;text-shadow:0 1px 4px #193846;text-decoration:none} @media(max-width:650px){.caption{left:16px;top:12px}.status{right:16px;top:14px}nav{bottom:18px}button{padding:7px 10px}.credit{bottom:75px;right:16px}}@media(prefers-reduced-motion:reduce){canvas{transition:none}}
</style></head><body>
<main id="lake-preview" data-ready="false" data-state="loading">
<img class="fallback" src="/home-window/convict-lake-day-study.webp" alt="雪山与湖泊的静态预览">
<canvas aria-label="窗前至高山上游的岩质河谷预览"></canvas>
<p class="caption">山地河谷<small>NOTHING NEW / 01</small></p><output class="status" aria-live="polite">准备场景</output>
<nav aria-label="场景位置"><button data-position="0" aria-pressed="true" disabled>窗前</button><button data-position="0.35714285714285715" aria-pressed="false" disabled>近岸</button><button data-position="0.6428571428571429" aria-pressed="false" disabled>林谷</button><button data-position="0.7857142857142857" aria-pressed="false" disabled>峡口</button><button data-position="1" aria-pressed="false" disabled>上游</button><span class="divider"></span><button id="tour" aria-pressed="false" disabled>往返预览</button></nav>
<p class="error" hidden>场景暂时无法加载。<br><button id="retry">重新尝试</button></p>
<a class="credit" href="/nature/NOTICE.txt" target="_blank" rel="noopener">素材来源 · Poly Haven / 景观摄影</a>
</main><div class="track" aria-hidden="true"></div><script type="module" src="/scene.js"></script></body></html>`
await writeFile(resolve(output, "index.html"), html)
console.log(`Built ${output}`)
if (!values["build-only"]) {
  const nature = resolve(output, "nature")
  const manifest = JSON.parse(await readFile(resolve(nature, "manifest.json"), "utf8"))
  const natureFiles = new Set(manifest.files.map((entry) => entry.path))
  const assets = new Set([
    "convict-lake-day-study.webp",
    "observation-room-open.webp",
    "lake-periphery-v1.webp",
    "NOTICE-day-study.txt",
    "NOTICE-periphery.txt",
    "NOTICE-observation-room-open.txt",
  ])
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".map": "application/json",
    ".webp": "image/webp",
    ".gltf": "model/gltf+json",
    ".bin": "application/octet-stream",
    ".txt": "text/plain; charset=utf-8",
  }
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://127.0.0.1").pathname
    const asset = path.startsWith("/home-window/") ? path.slice(13) : null
    const naturalAsset = path.startsWith("/nature/") ? path.slice(8) : null
    const file =
      naturalAsset && natureFiles.has(naturalAsset) && !naturalAsset.split("/").includes("..")
        ? resolve(nature, naturalAsset)
        : asset && assets.has(asset)
          ? resolve(root, "public/home-window", asset)
          : ["/", "/index.html", "/scene.js", "/scene.js.map"].includes(path)
            ? resolve(output, path === "/" ? "index.html" : path.slice(1))
            : null
    if (!file || !["GET", "HEAD"].includes(request.method)) {
      response.writeHead(404).end()
      return
    }
    try {
      const content = await readFile(file)
      response.writeHead(200, {
        "Content-Type": mime[extname(file)] || "application/octet-stream",
        "Content-Length": content.length,
        "Cache-Control": "no-store",
      })
      response.end(request.method === "HEAD" ? undefined : content)
    } catch {
      response.writeHead(404).end()
    }
  })
  server.on("error", (error) => {
    console.error(error.message)
    process.exitCode = 1
  })
  server.listen(port, "127.0.0.1", () => console.log(`Preview: http://127.0.0.1:${port}`))
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close())
}
