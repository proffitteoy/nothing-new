import "server-only"

import { bangumiSubjectId, type BangumiCollection, type BangumiSubject } from "./normalize"
import type { AnimeStatus } from "./schema"

const BANGUMI_API_BASE = "https://api.bgm.tv/v0"
const BANGUMI_PAGE_SIZE = 50
const BANGUMI_TIMEOUT_MS = 8_000
const BANGUMI_RETRY_DELAYS_MS = [500, 1_500] as const
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504])

class BangumiHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = "BangumiHttpError"
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getAccessToken() {
  return process.env.BANGUMI_ACCESS_TOKEN?.trim() || null
}

export function getBangumiErrorStatus(error: unknown) {
  return error instanceof BangumiHttpError ? error.status : null
}

export async function bangumiRequest<T>(path: string): Promise<T> {
  const token = getAccessToken()
  let lastError: unknown

  for (let attempt = 0; attempt <= BANGUMI_RETRY_DELAYS_MS.length; attempt += 1) {
    let retryAfter = 0
    try {
      const response = await fetch(BANGUMI_API_BASE + path, {
        redirect: "error",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "User-Agent": "nothing-new/1.0 (https://github.com/proffitteoy/nothing-new)",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(BANGUMI_TIMEOUT_MS),
      })

      if (response.ok) return (await response.json()) as T

      if (response.status === 429 || response.status === 503) {
        const wait = response.headers.get("retry-after")
        if (wait) {
          const delay = /^\d+$/.test(wait) ? Number(wait) * 1000 : Date.parse(wait) - Date.now()
          if (delay > 0) retryAfter = delay
        }
      }
      void response.body?.cancel().catch(() => {})
      const error = new BangumiHttpError(
        response.status,
        `Bangumi request failed: ${response.status} ${path}`,
      )
      if (!RETRYABLE_STATUS.has(response.status)) throw error
      lastError = error
    } catch (error) {
      if (error instanceof BangumiHttpError && !RETRYABLE_STATUS.has(error.status)) throw error
      lastError = error
    }

    const delay = BANGUMI_RETRY_DELAYS_MS[attempt]
    if (delay === undefined || retryAfter > BANGUMI_TIMEOUT_MS) break
    await sleep(Math.max(delay, retryAfter))
  }

  throw lastError instanceof Error ? lastError : new Error(`Bangumi request failed: ${path}`)
}

type BangumiMe = {
  username?: string
}

type BangumiCollectionPage = {
  total: number
  limit: number
  offset: number
  data: BangumiCollection[]
}

export async function getBangumiUsername() {
  const configured = process.env.BANGUMI_USERNAME?.trim()
  if (configured) return configured

  if (!getAccessToken()) {
    throw new Error("BANGUMI_USERNAME or BANGUMI_ACCESS_TOKEN is required")
  }

  const me = await bangumiRequest<BangumiMe>("/me")
  const username = me.username?.trim()
  if (!username) throw new Error("Bangumi /me did not return a username")
  return username
}

function collectionType(status: AnimeStatus) {
  return status === "watching" ? 3 : 2
}

export async function getBangumiCollections(username: string, status: AnimeStatus) {
  let total: number | undefined
  const seen = new Set<number>()
  const items: BangumiCollection[] = []

  for (;;) {
    const offset = items.length
    const params = new URLSearchParams({
      subject_type: "2",
      type: String(collectionType(status)),
      limit: String(BANGUMI_PAGE_SIZE),
      offset: String(offset),
    })
    const page = await bangumiRequest<BangumiCollectionPage>(
      `/users/${encodeURIComponent(username)}/collections?${params}`,
    )
    if (!Array.isArray(page.data) || !Number.isSafeInteger(page.total) || page.total < 0)
      throw new Error("Invalid Bangumi page")
    if (page.offset !== offset) throw new Error("Unexpected Bangumi offset")
    if (total !== undefined && total !== page.total)
      throw new Error("Bangumi collection changed during sync")
    total = page.total
    for (const entry of page.data) {
      const id = bangumiSubjectId(entry)
      if (id === null || seen.has(id)) throw new Error("Invalid or repeated Bangumi subject")
      seen.add(id)
    }
    if (
      !Number.isSafeInteger(page.limit) ||
      page.limit <= 0 ||
      page.limit > BANGUMI_PAGE_SIZE ||
      page.data.length > page.limit
    )
      throw new Error("Invalid Bangumi page limit")
    items.push(...page.data)
    if (items.length > page.total) throw new Error("Oversized Bangumi collection")
    if (items.length === page.total) break
    if (page.data.length < page.limit) throw new Error("Incomplete Bangumi collection")
  }

  return items
}

export function getBangumiSubject(id: number) {
  return bangumiRequest<BangumiSubject>(`/subjects/${id}`)
}
