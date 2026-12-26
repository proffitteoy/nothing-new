import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

// Run after OpenNext recreates its assets directory. Only publish complete,
// public SSG pages. Device redirects, ISR, route handlers and errors stay in Next.
const allowed = new Set([
  "/about",
  "/anime",
  "/friends",
  "/blog",
  "/blog/[...path]",
  "/chatter",
  "/chatter/[...path]",
])
const { routes } = JSON.parse(readFileSync(".next/prerender-manifest.json", "utf8"))
const app = path.resolve(".next/server/app")
const output = ".open-next/assets/cdn-cgi/site-pages"
mkdirSync(output, { recursive: true })
const pages = {}
let count = 0
for (const [route, entry] of Object.entries(routes)) {
  if (
    !allowed.has(entry.srcRoute) ||
    entry.routeType !== "page" ||
    entry.compute !== "static" ||
    entry.response !== "complete" ||
    entry.initialRevalidateSeconds !== false
  )
    continue

  const base = path.resolve(app, "." + route)
  if (!base.startsWith(app + path.sep)) throw Error("Invalid prerender path")
  const { headers, status = 200 } = JSON.parse(readFileSync(base + ".meta", "utf8"))
  const key = route.split("/").map(encodeURIComponent).join("/")
  if (headers?.["x-nextjs-prerender"] !== "1" || headers["set-cookie"] || headers["cache-control"])
    continue
  if (status === 307 || status === 308) {
    if (/^\/(blog|chatter)\//.test(headers.location))
      pages[key] = { status, location: headers.location }
    continue
  }
  if (status !== 200) continue
  // Numeric filenames keep Unicode paths and HTML redirect rules out of the
  // asset lookup. Stream the original bytes, including the exact Next build ID.
  const id = ++count
  for (const format of ["html", "rsc"]) {
    copyFileSync(base + "." + format, `${output}/${id}.${format}.txt`)
  }
  pages[key] = { id, stale: headers["x-nextjs-stale-time"] }
}
writeFileSync(".open-next/site-pages.json", JSON.stringify(pages))
console.log(
  `Packaged ${count} static Next pages and ${Object.keys(pages).length - count} redirects`,
)
