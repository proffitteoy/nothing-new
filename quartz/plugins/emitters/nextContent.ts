import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import type { Element, Root } from "hast"
import { toHtml } from "hast-util-to-html"
import { toString } from "hast-util-to-string"
import sharp from "sharp"
import { EXIT, visit } from "unist-util-visit"

import { extractPaperRefs } from "../../../lib/paper-library"
import type {
  NoteArtifact,
  ImageDimensions,
  NoteManifest,
  NoteReference,
  NoteSearchRecord,
  NoteSection,
  NoteTreeNode,
  NoteTocEntry,
} from "../../../lib/notes/types"
import { siteConfig } from "../../../siteConfig"
import type { BuildCtx } from "../../util/ctx"
import { escapeHTML } from "../../util/escape"
import { glob } from "../../util/glob"
import {
  type FilePath,
  type FullSlug,
  simplifySlug,
  slugifyFilePath,
  splitAnchor,
} from "../../util/path"
import type { ProcessedContent, QuartzPluginData } from "../vfile"
import type { QuartzEmitterPlugin } from "../types"

const artifactRoot = path.join(".quartz-cache", "next")
const publicAssetRoot = path.join("public", "quartz-assets", "content")
const coverRoot = path.join("public", "quartz-assets", "covers")
const assetExtension = /\.(?:avif|gif|ico|jpe?g|pdf|png|svg|webp|mp3|mp4|wav|woff2?|ttf)$/i
// Must remain a subset of next.config.ts images.deviceSizes + images.imageSizes.
const optimizedImageWidths = [384, 640, 828, 1200, 1440, 1920]
const noteImageSizes =
  "(max-width: 639px) calc(100vw - 3rem), (max-width: 1023px) calc(100vw - 6rem), 820px"

function isMiscContent(simpleSlug: string) {
  return simpleSlug === "misc" || simpleSlug.startsWith("misc/")
}

export function getNoteSection(slug: string): NoteSection {
  const simple = simplifySlug(slug as FullSlug).replace(/^\/+|\/+$/g, "")
  if (isMiscContent(simple)) return "chatter"
  if (simple === "math" || simple.startsWith("math/") || !simple) return "blog"
  return "chatter"
}

export function getNoteRoute(slug: string, fallbackSection?: NoteSection): string {
  const simple = simplifySlug(slug as FullSlug).replace(/^\/+|\/+$/g, "")
  const section = fallbackSection ?? getNoteSection(slug)
  const localSlug =
    section === "chatter" && isMiscContent(simple) ? simple.replace(/^misc\/?/, "") : simple
  return `/${section}${localSlug ? `/${localSlug}` : ""}`
}

export function getLegacyBlogAliases(slug: string) {
  const simple = simplifySlug(slug as FullSlug).replace(/^\/+|\/+$/g, "")
  if (getNoteSection(slug) !== "chatter" || isMiscContent(simple)) return []

  const targetSegments = getNoteRoute(slug).split("/").filter(Boolean)
  return Array.from({ length: targetSegments.length - 1 }, (_, index) => {
    const target = `/${targetSegments.slice(0, index + 2).join("/")}`
    return [target.replace(/^\/chatter/, "/blog"), target] as const
  })
}

function artifactPathFor(route: string): string {
  const segments = route.split("/").filter(Boolean)
  const section = segments.shift() ?? "blog"
  const fileName = segments.pop() ?? "index"
  return path.join("artifacts", section, ...segments, `${fileName}.json`)
}

function toIsoString(value: unknown): string | undefined {
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : undefined
}

function isExternalUrl(value: string): boolean {
  return /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value)
}

// Next indexes static files by encoded path segment. A browser encodes Chinese
// characters but leaves "+" and "@" untouched, which can produce a mixed URL
// that matches neither the encoded path nor the original filename.
function contentAssetUrl(slug: string, relativeUrl: string) {
  const current = simplifySlug(slug as FullSlug).replace(/^\/+/, "")
  const { pathname } = new URL(relativeUrl, "https://notes.invalid/" + current)
  const file = decodeURI(pathname).replace(/^\/+/, "")
  return "/quartz-assets/content/" + file.replace(/[+@=:;,]/g, encodeURIComponent)
}

export function isOptimizableSiteImage(value: string) {
  return value.startsWith("/") && !value.startsWith("//") && !/\.(?:gif|svg)(?:[?#]|$)/i.test(value)
}

export function buildNextImageUrl(src: string, width: number) {
  return `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=75`
}

export function getResponsiveImageAttributes(src: string, dimensions?: ImageDimensions) {
  if (!dimensions || !isOptimizableSiteImage(src)) return { src }

  const widths = optimizedImageWidths.filter((width) => width < dimensions.width)
  const ceiling = optimizedImageWidths.find((width) => width >= dimensions.width)
  if (ceiling) widths.push(ceiling)
  if (widths.length === 0) widths.push(optimizedImageWidths[0])

  return {
    src: buildNextImageUrl(src, widths.at(-1)!),
    srcSet: widths.map((width) => `${buildNextImageUrl(src, width)} ${width}w`).join(", "),
    sizes: noteImageSizes,
  }
}

export function resolveNoteCover(slug: string, value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined

  const cover = value.trim()
  if (cover.startsWith("/") || isExternalUrl(cover)) return cover

  return contentAssetUrl(slug, cover)
}

function localImagePath(src: string) {
  const pathname = src.split(/[?#]/, 1)[0]
  const quartzPrefix = "/quartz-assets/content/"
  const root = path.resolve(pathname.startsWith(quartzPrefix) ? publicAssetRoot : "public")
  const relativeUrl = pathname.startsWith(quartzPrefix)
    ? pathname.slice(quartzPrefix.length)
    : pathname.replace(/^\/+/, "")

  let segments: string[]
  try {
    segments = relativeUrl.split("/").filter(Boolean).map(decodeURIComponent)
  } catch {
    return null
  }

  const candidate = path.resolve(root, ...segments)
  const relative = path.relative(root, candidate)
  if (relative.startsWith("..") || path.isAbsolute(relative)) return null
  return candidate
}

async function readImageDimensions(
  src: string,
  cache: Map<string, Promise<ImageDimensions | undefined>>,
) {
  if (!src.startsWith("/") || src.startsWith("//")) return undefined
  const filePath = localImagePath(src)
  if (!filePath) return undefined

  let pending = cache.get(filePath)
  if (!pending) {
    pending = sharp(filePath, { animated: false, failOn: "none" })
      .metadata()
      .then(({ width, height }) =>
        width && height && Number.isFinite(width) && Number.isFinite(height)
          ? { width, height }
          : undefined,
      )
      .catch(() => undefined)
    cache.set(filePath, pending)
  }
  return pending
}

async function rewriteTree(
  tree: Root,
  fileData: QuartzPluginData,
  links: ReturnType<typeof indexNoteLinks>,
  dimensionCache: Map<string, Promise<ImageDimensions | undefined>>,
) {
  const copy = structuredClone(tree)
  const assets = new Set<string>()
  const imageTasks: Promise<void>[] = []
  const ids = new Set(links.anchors.get(getNoteRoute(fileData.slug!)))
  const headings: number[] = []

  // A new paragraph above the equation should not change its permalink.
  // Preserve author-supplied block IDs, and disambiguate repeated expressions.
  function mark(node: Element, kind: "eq" | "fig", source: string) {
    if (node.properties.id || !source) return
    const prefix = kind + "-" + createHash("sha256").update(source).digest("hex").slice(0, 12)
    let id = prefix
    for (let i = 2; ids.has(id); i++) id = prefix + "-" + i
    node.properties.id = id
    ids.add(id)
  }

  visit(copy, "element", (node: Element, index, parent) => {
    // The article title is already level 1. Authors often start a note at
    // ### or skip levels. Preserve their styling and fragment IDs.
    if (/^h[1-6]$/.test(node.tagName)) {
      const level = Number(node.tagName.slice(1))
      while (headings.length && headings.at(-1)! >= level) headings.pop()
      headings.push(level)
      const depth = Math.min(headings.length + 1, 6)
      if (level !== depth) node.properties.ariaLevel ??= depth
    }
    if (node.tagName === "span" && String(node.properties.className) === "katex-display") {
      visit(node, "element", (part) => {
        if (part.tagName === "annotation") {
          mark(node, "eq", toString(part))
          return EXIT
        }
      })
    }
    if (
      node.tagName === "table" &&
      parent &&
      index !== undefined &&
      !(
        parent.type === "element" && String(parent.properties.className).includes("table-container")
      )
    ) {
      parent.children[index] = {
        type: "element",
        tagName: "div",
        properties: { className: ["table-container"] },
        children: [node],
      }
    }
    if (node.tagName === "a" && typeof node.properties.href === "string") {
      const href = node.properties.href
      if (href.startsWith("#") || isExternalUrl(href)) return

      const [, anchor] = splitAnchor(href)
      if (assetExtension.test(href.split("#", 1)[0])) {
        const url = contentAssetUrl(fileData.slug!, href)
        node.properties.href = url + anchor
        assets.add(url)
        return
      }

      const dataSlug = node.properties.dataSlug ?? node.properties["data-slug"]
      if (typeof dataSlug === "string") {
        if (dataSlug.startsWith("tags/")) {
          const section = getNoteSection(fileData.slug!)
          node.properties.href = `/${section}?tag=${encodeURIComponent(dataSlug.slice(5))}`
        } else {
          // Vault references may point to local files or unpublished notes.
          // Preserve their visible words without publishing a guessed URL.
          const route = links.routeFor(dataSlug)
          if (!links.routes.has(route)) {
            node.tagName = "span"
            node.properties = node.properties.id ? { id: node.properties.id } : {}
          } else {
            const valid = anchor && links.anchors.get(route)?.has(anchor.slice(1))
            node.properties.href = valid ? route + anchor : route
          }
        }
      }
    }

    if (
      ["img", "video", "audio", "iframe", "source"].includes(node.tagName) &&
      typeof node.properties.src === "string"
    ) {
      let src = node.properties.src
      if (!src.startsWith("/") && !src.startsWith("#") && !isExternalUrl(src)) {
        src = contentAssetUrl(fileData.slug!, src)
        node.properties.src = src
        assets.add(src)
      }

      if (["img", "video", "iframe"].includes(node.tagName)) {
        node.properties.loading ??= "lazy"
      }
      if (node.tagName === "img") {
        node.properties.decoding ??= "async"
        // Keep the original path for on-demand zoom, independent of the responsive thumbnail.
        if (src.startsWith("/quartz-assets/content/")) {
          node.properties.dataOriginal = src
          mark(node, "fig", src)
        }
        imageTasks.push(
          readImageDimensions(src, dimensionCache).then((dimensions) => {
            if (dimensions) {
              if (!(Number(node.properties.width) > 0)) {
                node.properties.width = dimensions.width
              }
              if (!(Number(node.properties.height) > 0)) {
                node.properties.height = dimensions.height
              }
            }
            const responsive = getResponsiveImageAttributes(src, dimensions)
            node.properties.src = responsive.src
            if (responsive.srcSet) node.properties.srcSet ??= responsive.srcSet
            if (responsive.sizes) node.properties.sizes ??= responsive.sizes
          }),
        )
      }
    }
  })

  await Promise.all(imageTasks)

  return { tree: copy, assets: [...assets] }
}

function createReference(fileData: QuartzPluginData): NoteReference {
  return {
    slug: simplifySlug(fileData.slug!),
    route: getNoteRoute(fileData.slug!),
    title: fileData.frontmatter?.title ?? simplifySlug(fileData.slug!),
  }
}

function indexNoteLinks(content: ProcessedContent[]) {
  const targets = new Map<string, string>()
  const routes = new Set(["/blog", "/chatter"])
  const anchors = new Map<string, Set<string>>()
  for (const [tree, { data }] of content) {
    const route = getNoteRoute(data.slug!)
    routes.add(route)
    collectFolders(route, routes)
    const ids = new Set<string>()
    visit(tree, "element", (node) => {
      if (typeof node.properties.id === "string") ids.add(node.properties.id)
    })
    anchors.set(route, ids)
    for (const alias of data.aliases ?? []) {
      const key = simplifySlug(alias)
      if (targets.has(key) && targets.get(key) !== route) {
        throw new Error(`Ambiguous note alias: ${alias}`)
      }
      targets.set(key, route)
    }
  }
  const routeFor = (slug: string) =>
    targets.get(simplifySlug(slug as FullSlug)) ?? getNoteRoute(slug)
  const backlinks = new Map<string, NoteReference[]>()
  for (const [, file] of content) {
    if (!file.data.links?.length) continue
    const reference = createReference(file.data)
    for (const target of new Set(file.data.links.map(routeFor))) {
      const entries = backlinks.get(target)
      if (entries) entries.push(reference)
      else backlinks.set(target, [reference])
    }
  }
  return { routeFor, backlinks, routes, anchors }
}

function insertTreeNode(tree: NoteTreeNode[], artifact: NoteArtifact) {
  const segments = artifact.route.split("/").filter(Boolean).slice(1)
  if (segments.length === 0) return

  let nodes = tree
  let currentPath = `/${artifact.section}`
  const folderSegments = artifact.slug.endsWith("/index") ? segments : segments.slice(0, -1)
  let folder: NoteTreeNode | undefined
  for (const segment of folderSegments) {
    currentPath += `/${segment}`
    folder = nodes.find((node) => node.type === "folder" && node.name === segment)
    if (!folder) {
      folder = {
        name: segment,
        title: segment,
        path: currentPath,
        type: "folder",
        children: [],
      }
      nodes.push(folder)
    }
    nodes = folder.children!
  }

  if (artifact.slug.endsWith("/index")) {
    if (folder) folder.title = artifact.title
    return
  }

  nodes.push({
    name: segments.at(-1)!,
    title: artifact.title,
    path: artifact.route,
    type: "note",
  })
}

function sortTree(nodes: NoteTreeNode[]) {
  nodes.sort((left, right) => {
    if (left.type !== right.type) return left.type === "folder" ? -1 : 1
    return left.title.localeCompare(right.title, "zh-CN")
  })
  for (const node of nodes) {
    if (node.children) sortTree(node.children)
  }
}

async function writeJson(filePath: string, value: unknown) {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true })
  await fs.promises.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8")
}

export function buildRss(
  notes: readonly Pick<NoteArtifact, "route" | "section" | "title" | "description" | "dates">[],
) {
  // Keep XML 1.0 characters, including supplementary Unicode, even in truncated excerpts.
  const xml = (text: string) =>
    escapeHTML(text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, ""))
  const entries = notes
    .map((note) => ({
      note,
      updated: note.dates.modified ?? note.dates.published ?? note.dates.created ?? "",
    }))
    .sort(
      (a, b) =>
        b.updated.localeCompare(a.updated) || a.note.route.localeCompare(b.note.route, "zh-CN"),
    )
  const latest = entries[0]?.updated
  // Notes synced in a single commit can share a timestamp. Keep the entire last batch.
  const limit = 30
  const items = entries
    .filter(({ updated }, i) => i < limit || updated === entries[limit - 1].updated)
    .map(({ note, updated }) => {
      const url = xml(new URL(note.route, siteConfig.url).href)
      const published = note.dates.published ?? updated
      // Readers interpret descriptions as HTML. Preserve literal inequalities and code as text.
      return `    <item>
      <title>${xml(note.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <category>${note.section === "blog" ? "笔记" : "杂谈"}</category>
      ${published ? `<pubDate>${new Date(published).toUTCString()}</pubDate>` : ""}
      <description><![CDATA[${xml(note.description)}]]></description>
    </item>`
    })
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(siteConfig.title)}</title>
    <link>${xml(siteConfig.url)}/</link>
    <atom:link href="${xml(new URL(siteConfig.rssPath, siteConfig.url).href)}" rel="self" type="application/rss+xml" />
    <description>${xml(siteConfig.bio)}</description>
    <language>zh-CN</language>
    ${latest ? `<lastBuildDate>${new Date(latest).toUTCString()}</lastBuildDate>` : ""}
${items.join("\n")}
  </channel>
</rss>
`
}

async function copyContentAssets(ctx: BuildCtx) {
  const files = await glob("**", ctx.argv.directory, [
    "**/*.md",
    ...ctx.cfg.configuration.ignorePatterns,
  ])

  for (const file of files) {
    const source = path.join(ctx.argv.directory, file)
    const destination = path.join(publicAssetRoot, slugifyFilePath(file as FilePath))
    await fs.promises.mkdir(path.dirname(destination), { recursive: true })
    await fs.promises.copyFile(source, destination)
  }
}

export const NextContentArtifacts: QuartzEmitterPlugin = () => ({
  name: "NextContentArtifacts",
  async *emit(ctx, content) {
    const links = indexNoteLinks(content)
    const dimensionCache = new Map<string, Promise<ImageDimensions | undefined>>()
    const trees: Record<NoteSection, NoteTreeNode[]> = { blog: [], chatter: [] }
    const folderSets: Record<NoteSection, Set<string>> = {
      blog: new Set(),
      chatter: new Set(),
    }
    const manifest: NoteManifest = {
      version: 2,
      generatedAt: new Date().toISOString(),
      artifacts: {},
      aliases: {},
      folders: { blog: [], chatter: [] },
      trees,
    }

    await fs.promises.rm(artifactRoot, { recursive: true, force: true })
    await fs.promises.mkdir(coverRoot, { recursive: true })
    await copyContentAssets(ctx)
    const artifacts = await Promise.all(
      content.map((entry) => buildArtifact(entry, links, dimensionCache)),
    )

    const searchRecords: Record<NoteSection, NoteSearchRecord[]> = {
      blog: [],
      chatter: [],
    }

    for (const [index, artifact] of artifacts.entries()) {
      if (!artifact) continue
      const fileData = content[index][1].data
      const relativeArtifactPath = artifactPathFor(artifact.route).replaceAll("\\", "/")
      if (Object.hasOwn(manifest.artifacts, artifact.route)) {
        throw new Error(
          `Duplicate note route ${artifact.route}: ${manifest.artifacts[artifact.route].sourcePath} and ${artifact.sourcePath}`,
        )
      }
      const destination = path.join(artifactRoot, relativeArtifactPath)
      await writeJson(destination, artifact)
      manifest.artifacts[artifact.route] = {
        file: relativeArtifactPath,
        sourcePath: artifact.sourcePath,
        hasPaperRefs: !!artifact.paperRefs?.length,
      }
      collectFolders(artifact.route, folderSets[artifact.section])
      insertTreeNode(trees[artifact.section], artifact)
      const chapterParents: Record<string, string> = Object.create(null)
      for (const { slug, parent } of artifact.toc) if (parent) chapterParents[slug] = parent
      searchRecords[artifact.section].push({
        slug: artifact.slug,
        route: artifact.route,
        section: artifact.section,
        title: artifact.title,
        text: fileData.text ?? "",
        tags: artifact.tags,
        // A copied fragment can be previewed without fetching the article or its HTML.
        chapters: artifact.toc.length
          ? Object.fromEntries(artifact.toc.map(({ slug, text }) => [slug, text]))
          : undefined,
        chapterParents: Object.keys(chapterParents).length ? chapterParents : undefined,
      })
      for (const [legacyRoute, targetRoute] of getLegacyBlogAliases(artifact.slug)) {
        manifest.aliases[legacyRoute] = targetRoute
      }

      for (const alias of fileData.aliases ?? []) {
        const route = getNoteRoute(alias, artifact.section)
        if (route !== artifact.route) manifest.aliases[route] = artifact.route
      }

      yield destination as FilePath
    }

    for (const alias of Object.keys(manifest.aliases)) {
      if (Object.hasOwn(manifest.artifacts, alias)) throw new Error(`Alias hides a note: ${alias}`)
    }
    for (const section of ["blog", "chatter"] as const) {
      sortTree(trees[section])
      manifest.folders[section] = [...folderSets[section]].sort((left, right) =>
        left.localeCompare(right, "zh-CN"),
      )
      const searchPath = path.join("public", "quartz-assets", "search", `${section}.json`)
      await writeJson(searchPath, searchRecords[section])
      yield searchPath as FilePath
    }

    const rssPath = path.join("public", siteConfig.rssPath)
    await fs.promises.writeFile(rssPath, buildRss(artifacts.filter((note) => note !== null)))
    yield rssPath as FilePath

    const manifestPath = path.join(artifactRoot, "manifest.json")
    await writeJson(manifestPath, manifest)
    yield manifestPath as FilePath
  },
})

// Use the rendered paragraph so math survives; never change the article tree or author summary.
export function getDescriptionHtml(tree: Root, authorDescription?: unknown): string | undefined {
  if (typeof authorDescription === "string" && authorDescription.trim()) return undefined

  function firstParagraph(parent: Root | Element): Root["children"] | undefined {
    for (const [index, node] of parent.children.entries()) {
      if (node.type !== "element") continue
      const classes = String(node.properties.className ?? "")
      if (/^h[1-6]$/.test(node.tagName) || classes.includes("callout-title")) continue
      if (node.tagName === "p" && toString(node).replaceAll("\u200b", "").trim()) {
        const nodes: Root["children"] = [node]
        const next = parent.children.slice(index + 1).find((child) => child.type === "element")
        if (next?.type === "element") {
          let displayMath = false
          visit(next, "element", (child) => {
            if (String(child.properties.className ?? "").includes("katex-display"))
              displayMath = true
          })
          if (displayMath) nodes.push(next)
        }
        return nodes
      }
      if (["script", "style", "button", "textarea", "select", "iframe"].includes(node.tagName))
        continue
      const found = firstParagraph(node)
      if (found) return found
    }
  }

  const nodes = firstParagraph(tree)
  if (!nodes) return undefined
  const excerpt: Root = { type: "root", children: structuredClone(nodes) }
  visit(excerpt, "element", (node, index, parent) => {
    delete node.properties.id
    for (const key of Object.keys(node.properties)) {
      if (/^on/i.test(key)) delete node.properties[key]
    }
    if (!parent || index === undefined) return
    if (
      [
        "script",
        "style",
        "button",
        "input",
        "iframe",
        "textarea",
        "select",
        "form",
        "img",
        "video",
        "audio",
      ].includes(node.tagName)
    ) {
      parent.children.splice(index, 1)
      return index
    }
    if (node.tagName === "a") {
      parent.children.splice(index, 1, ...node.children)
      return index
    }
  })
  return toHtml(excerpt)
}

// Keep plain labels readable without flattening fractions, roots or matrices.
// For unsupported structures the original TeX is more accurate than textContent.
function linearMath(node: Element): string | undefined {
  if (["mi", "mn", "mo", "mtext"].includes(node.tagName))
    return toString(node).replaceAll("\u2061", "")
  if (!["mrow", "msub", "msup"].includes(node.tagName)) return
  const parts = node.children.map((part) =>
    part.type === "element" ? linearMath(part) : undefined,
  )
  if (parts.includes(undefined)) return
  if (node.tagName === "mrow") return parts.join("")
  const [base, script] = parts
  if (parts.length !== 2 || !base || !script || Array.from(base).length !== 1) return
  return (
    base +
    (node.tagName === "msup" ? "^" : "_") +
    (Array.from(script).length === 1 ? script : "(" + script + ")")
  )
}

// Reuse the typeset formula. The original Markdown text still owns the anchor.
export function getNoteToc(tree: Root, toc: NoteTocEntry[]) {
  const headings = new Map<string, { mathHtml: string; text?: string }>()
  for (const node of tree.children) {
    if (node.type !== "element" || !/^h[1-6]$/.test(node.tagName)) continue
    const id = node.properties.id
    if (typeof id !== "string") continue
    const hasMath = node.children.some(
      (child) => child.type === "element" && String(child.properties.className) === "katex",
    )
    if (!hasMath) continue
    // Keep links and other heading markup out of the table of contents link.
    let text = ""
    let complete = true
    const mathHtml = toHtml(
      node.children.map((child) => {
        if (child.type !== "element" || String(child.properties.className) !== "katex") {
          const value = toString(child)
          text += value
          return { type: "text" as const, value }
        }
        let expression = ""
        visit(child, "element", (part) => {
          if (part.tagName !== "semantics") return
          const [body, source] = part.children
          const plain = body?.type === "element" ? linearMath(body) : undefined
          expression = plain || (source ? toString(source) : "")
          return EXIT
        })
        if (!expression) complete = false
        text += expression
        return child
      }),
    )
    headings.set(id, complete ? { text, mathHtml } : { mathHtml })
  }
  // Use the same readable path in copied links, the outline and recent reading.
  // Unique section names need no extra context in either artifact.
  const entries = toc.map((entry) => ({ ...entry, ...headings.get(entry.slug) }))
  const counts = new Map<string, number>()
  for (const { text } of entries) counts.set(text, (counts.get(text) ?? 0) + 1)
  const parents: string[] = []
  for (const entry of entries) {
    parents.length = entry.depth
    if (entry.depth && counts.get(entry.text)! > 1) {
      const path = parents.filter(Boolean).join(" / ")
      if (path) entry.parent = path
    }
    parents.push(entry.text)
  }
  return entries
}

function collectFolders(route: string, folders: Set<string>) {
  const segments = route.split("/").filter(Boolean)
  for (let index = 1; index < segments.length - 1; index++) {
    folders.add(`/${segments.slice(0, index + 1).join("/")}`)
  }
}

// A 10000×4759 original fails at the edge image transformer. Keep the original
// URL if a card cannot be decoded. A failed write must still fail the build.
async function buildCover(source: string | undefined) {
  if (!source?.startsWith("/chatter-covers/") || !/\.(jpe?g|png|webp)$/i.test(source)) return source
  const file = localImagePath(source)
  if (!file) return source
  const preview = await sharp(file)
    .rotate()
    .resize({ width: 1080, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer()
    .catch((error: unknown) => {
      console.warn(`Cannot generate cover preview for ${source}, keeping original`, error)
    })
  if (!preview) return source
  const hash = createHash("sha256").update(preview).digest("hex").slice(0, 20)
  await fs.promises.writeFile(path.join(coverRoot, `${hash}.webp`), preview)
  return `/quartz-assets/covers/${hash}.webp`
}

async function buildArtifact(
  content: ProcessedContent,
  links: ReturnType<typeof indexNoteLinks>,
  dimensionCache: Map<string, Promise<ImageDimensions | undefined>>,
): Promise<NoteArtifact | null> {
  const [tree, file] = content
  const fileData = file.data
  const route = getNoteRoute(fileData.slug!)
  if (route === "/blog" || route === "/chatter") return null

  const source = resolveNoteCover(fileData.slug!, fileData.frontmatter?.socialImage)
  const [rewritten, cover] = await Promise.all([
    rewriteTree(tree, fileData, links, dimensionCache),
    buildCover(source),
  ])
  const html = toHtml(rewritten.tree, { allowDangerousHtml: true })
  const description = fileData.description?.trim()
  const images = !description && html.match(/<img\b/g)?.length
  return {
    version: 1,
    slug: fileData.slug!,
    section: getNoteSection(fileData.slug!),
    route,
    sourcePath: fileData.relativePath!,
    title: fileData.frontmatter?.title ?? simplifySlug(fileData.slug!),
    description:
      description ||
      (images ? "共 " + images + " 张插图。" : html.trim() ? "" : "这篇笔记暂时没有正文。"),
    descriptionHtml: getDescriptionHtml(rewritten.tree, fileData.frontmatter?.description),
    cover,
    dates: {
      created: toIsoString(fileData.dates?.created),
      modified: toIsoString(fileData.dates?.modified),
      published: toIsoString(fileData.dates?.published),
    },
    tags: fileData.frontmatter?.tags ?? [],
    paperRefs: extractPaperRefs(html, fileData.frontmatter?.paper_refs),
    toc: getNoteToc(rewritten.tree, fileData.toc ?? []),
    backlinks: links.backlinks.get(route) ?? [],
    html,
    textLength: fileData.text?.trim().length ?? 0,
    assets: rewritten.assets,
  }
}
