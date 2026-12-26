import { DurableObject, WorkerEntrypoint } from "cloudflare:workers"
import worker, { DOQueueHandler as OpenNextDOQueueHandler } from "./.open-next/worker.js"
import pages from "./.open-next/site-pages.json" with { type: "json" }

export { DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js"

// Loopback calls stay in this deployment, including branch Previews.
function withSelfReference(env, ctx) {
  return { ...env, WORKER_SELF_REFERENCE: ctx.exports.default }
}

// The public pages have no intercepted routes. Full RSC navigations use the
// same prerender as Next. Segment requests and revalidation still need Next.
async function staticPage(request, url, page, assets) {
  const headers = request.headers
  const flight = headers.get("rsc") === "1"
  if (
    (request.method !== "GET" && request.method !== "HEAD") ||
    (url.search && !(flight && url.searchParams.size === 1 && url.searchParams.has("_rsc"))) ||
    headers.has("next-router-segment-prefetch") ||
    headers.has("next-router-prefetch") ||
    headers.has("next-action") ||
    headers.has("x-prerender-revalidate") ||
    headers.has("x-next-revalidated-tags") ||
    headers.has("authorization") ||
    headers.has("range") ||
    /__prerender_bypass|__next_preview_data/.test(headers.get("cookie") ?? "")
  )
    return null

  const vary = "RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch"
  if (page.location) {
    if (flight) return null
    return new Response(null, {
      status: page.status,
      headers: { Location: page.location, Vary: vary },
    })
  }
  const format = flight ? "rsc" : "html"
  const asset = new URL(`/cdn-cgi/site-pages/${page.id}.${format}.txt`, url)
  const etag = headers.get("if-none-match")
  const result = await assets
    .fetch(asset, {
      method: request.method,
      headers: etag ? { "If-None-Match": etag } : {},
      redirect: "manual",
    })
    .catch(() => null)
  if (!result) return null
  if (result.status !== 200 && result.status !== 304) {
    await result.body?.cancel()
    return null
  }
  const response = new Response(result.body, result)
  response.headers.set("Content-Type", flight ? "text/x-component" : "text/html; charset=utf-8")
  response.headers.set("Vary", vary)
  response.headers.set("Cache-Control", "public, max-age=0, must-revalidate")
  response.headers.set("x-nextjs-prerender", "1")
  if (page.stale) response.headers.set("x-nextjs-stale-time", page.stale)
  return response
}

// Keep the application's existing KV interface while using strongly consistent SQLite writes.
// Existing immutable content remains readable from KV without copying all covers again.
function runtimeStorage(env, scope, fallback) {
  const store = (key) => env.SITE_RUNTIME.getByName(`store:${scope}:${key}`)
  const read = async (key) => {
    const stored = await store(key).readValue()
    return (
      stored ??
      (fallback
        ? await fallback.getWithMetadata(key, { type: "arrayBuffer", cacheTtl: 60 })
        : { value: null, metadata: null })
    )
  }
  const decode = (value, options) => {
    if (value === null) return null
    const type = typeof options === "string" ? options : options?.type
    if (type === "arrayBuffer") return value
    const text = new TextDecoder().decode(value)
    return type === "json" ? JSON.parse(text) : text
  }
  return {
    async get(key, options) {
      return decode((await read(key)).value, options)
    },
    async getWithMetadata(key, options) {
      const stored = await read(key)
      return { value: decode(stored.value, options), metadata: stored.metadata }
    },
    async put(key, value, options = {}) {
      const body = await new Response(value).arrayBuffer()
      await store(key).writeValue(body, options.metadata ?? null)
    },
    async delete(key) {
      await store(key).deleteValue()
    },
  }
}

export class SiteRuntime extends DurableObject {
  async fetch(request) {
    // A DurableObjectState lasts across requests; OpenNext and blob write visibility must not.
    const ctx = {
      exports: this.ctx.exports,
      waitUntil: this.ctx.waitUntil.bind(this.ctx),
      passThroughOnException() {},
    }
    const env = {
      ...this.env,
      NEXT_INC_CACHE_KV: runtimeStorage(this.env, "cache"),
      SITE_CONTENT: runtimeStorage(this.env, "content", this.env.SITE_CONTENT),
    }
    return worker.fetch(request, withSelfReference(env, ctx), ctx)
  }

  async readValue() {
    return this.ctx.storage.transaction(async (storage) => {
      const meta = await storage.get("meta")
      if (!meta) return null
      if (meta.deleted) return { value: null, metadata: null }
      const keys = Array.from({ length: meta.chunks }, (_, index) => String(index))
      const chunks = keys.length ? await storage.get(keys) : new Map()
      const value = new Uint8Array(meta.size)
      let offset = 0
      for (const key of keys) {
        const chunk = chunks.get(key)
        if (!chunk) throw new Error("Stored content is incomplete")
        value.set(new Uint8Array(chunk), offset)
        offset += chunk.byteLength
      }
      return { value: value.buffer, metadata: meta.metadata }
    })
  }

  async writeValue(value, metadata) {
    // A cover can reach 8 MiB; each SQLite KV value must stay below its 8 MB limit.
    const chunkSize = 2 * 1024 * 1024
    const chunks = Math.ceil(value.byteLength / chunkSize)
    await this.ctx.storage.transaction(async (storage) => {
      const previous = await storage.get("meta")
      const entries = { meta: { size: value.byteLength, chunks, metadata } }
      for (let index = 0; index < chunks; index++) {
        entries[String(index)] = value.slice(index * chunkSize, (index + 1) * chunkSize)
      }
      await storage.put(entries)
      const obsolete = Array.from(
        { length: Math.max(0, (previous?.chunks ?? 0) - chunks) },
        (_, index) => String(chunks + index),
      )
      if (obsolete.length) await storage.delete(obsolete)
    })
  }

  async deleteValue() {
    await this.ctx.storage.transaction(async (storage) => {
      const previous = await storage.get("meta")
      const keys = Array.from({ length: previous?.chunks ?? 0 }, (_, index) => String(index))
      if (keys.length) await storage.delete(keys)
      // A tombstone prevents a deleted value from reappearing through the legacy KV fallback.
      await storage.put("meta", { deleted: true })
    })
  }
}

export class DOQueueHandler extends OpenNextDOQueueHandler {
  constructor(ctx, env) {
    super(ctx, withSelfReference(env, ctx))
  }
}

export default class CloudflareWorker extends WorkerEntrypoint {
  async scheduled() {
    if (!this.env.CRON_SECRET) throw new Error("Anime cron secret is not configured")
    const response = await this.fetch(
      new Request("https://nothing-new.cn/api/anime/sync", {
        headers: { Authorization: `Bearer ${this.env.CRON_SECRET}` },
      }),
    )
    if (!response.ok) throw new Error(`Anime cron returned ${response.status}`)
    await response.arrayBuffer()
  }

  async fetch(request) {
    const url = new URL(request.url)
    const page = pages[url.pathname]
    if (page) {
      const response = await staticPage(request, url, page, this.env.ASSETS)
      if (response) return response
    }
    // OpenNext does not apply Next rewrites when resolving a static asset.
    if (url.pathname === "/avatar" && ["GET", "HEAD"].includes(request.method)) {
      url.pathname = "/avatar.jpg"
      const asset = await this.env.ASSETS.fetch(new Request(url, request))
      const response = new Response(asset.body, asset)
      response.headers.set(
        "Cache-Control",
        "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      )
      return response
    }
    const image =
      (url.pathname === "/_next/image" || url.pathname === "/_next/image/") &&
      (request.method === "GET" || request.method === "HEAD")
    const snapshot =
      !url.search && /^\/anime\/blob\/snapshots\/[a-f0-9]{12}\.json$/.test(url.pathname)
    const src = image ? url.searchParams.get("url") : null
    const thumbnail =
      src &&
      (["/avatar.jpg", "/about-cover.png", "/profile-studio.png"].includes(src) ||
        src.startsWith("/chatter-covers/") ||
        src.startsWith("/anime/blob/covers/"))
    const cache =
      (thumbnail || snapshot) &&
      request.method === "GET" &&
      !request.headers.has("range") &&
      !request.headers.has("if-none-match") &&
      !request.headers.has("authorization") &&
      globalThis.caches?.default
    let key = request.url
    if (cache) {
      // Match OpenNext's format selection (only WebP is enabled in next.config).
      // The Cache API does not separate variants by Vary: Accept.
      if (thumbnail) {
        const variant = new URL(url)
        variant.searchParams.set(
          "__format",
          request.headers.get("accept")?.includes("image/webp") ? "webp" : "original",
        )
        key = variant.href
      }
      const hit = await cache.match(key).catch(() => undefined)
      if (hit) return hit
    }

    let response
    if (image) {
      // OpenNext handles image transforms with the IMAGES binding before Next
      // middleware. Don't send every thumbnail through a single request actor.
      const env = withSelfReference(this.env, this.ctx)
      // Mirrored covers are routes, not static files. Keep loopbacks in the
      // same deployment and let the source route use the original binding.
      env.ASSETS = {
        fetch: (input, init) => {
          const source = new Request(input, init)
          const sourceURL = new URL(source.url)
          if (
            sourceURL.origin === url.origin &&
            (sourceURL.pathname.startsWith("/anime/blob/covers/") ||
              sourceURL.pathname.startsWith("/assets/"))
          ) {
            return this.ctx.exports.default.fetch(source)
          }
          return this.env.ASSETS.fetch(source)
        },
      }
      response = await worker.fetch(request, env, this.ctx)
    } else {
      // SQLite Durable Objects provide the Free plan's 30-second server execution budget.
      response = await this.env.SITE_RUNTIME.getByName(`request:${url.pathname}`).fetch(request)
    }
    if (
      !cache ||
      response.status !== 200 ||
      response.headers.has("set-cookie") ||
      !response.headers.get("content-type")?.startsWith(image ? "image/" : "application/json")
    )
      return response
    if (image && !response.headers.has("cache-control")) {
      response = new Response(response.body, response)
      response.headers.set("Cache-Control", "public, max-age=3600")
    }
    const policy = response.headers.get("cache-control") ?? ""
    if (/\bpublic\b/i.test(policy) && !/\b(?:no-store|private|no-cache)\b/i.test(policy))
      this.ctx.waitUntil(cache.put(key, response.clone()).catch(() => {}))
    return response
  }
}
