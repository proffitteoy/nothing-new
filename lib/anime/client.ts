import { validateAnimeItems, type AnimeLatestPointer, type AnimeSnapshot } from "./schema"
import { ANIME_CACHE } from "./cache"
import { requestTimeout } from "../request-timeout"

function isSnapshot(value: unknown): value is AnimeSnapshot {
  if (!value || typeof value !== "object") return false
  const candidate = value as Partial<AnimeSnapshot>
  if (
    candidate.version !== 1 ||
    typeof candidate.username !== "string" ||
    !candidate.username.trim() ||
    !Array.isArray(candidate.items)
  )
    return false
  validateAnimeItems(candidate.items)
  return true
}

async function fetchSnapshot() {
  const timeout = 6000
  // Leave half of the original 12 seconds for the API if the CDN stalls.
  const signal = requestTimeout(timeout)
  try {
    const latestResponse = await fetch("/anime/latest.json", { signal })
    if (!latestResponse.ok) throw new Error(`latest.json returned ${latestResponse.status}`)
    const latest = (await latestResponse.json()) as AnimeLatestPointer
    if (typeof latest.snapshot !== "string" || !/^\/(?!\/)[^\s\\]+\.json$/.test(latest.snapshot)) {
      throw new Error("invalid snapshot path")
    }
    if (
      latest.version !== undefined &&
      (typeof latest.version !== "string" ||
        !/^[a-f0-9]{12}$/.test(latest.version) ||
        latest.snapshot !== "/anime/blob/snapshots/" + latest.version + ".json")
    )
      throw new Error("snapshot version mismatch")
    const snapshotResponse = await fetch(latest.snapshot, {
      cache: "force-cache",
      signal,
    })
    if (!snapshotResponse.ok) throw new Error(`snapshot returned ${snapshotResponse.status}`)
    const snapshot = await snapshotResponse.json()
    if (!isSnapshot(snapshot)) throw new Error("snapshot schema is invalid")
    if (latest.count !== undefined && latest.count !== snapshot.items.length)
      throw new Error("snapshot count mismatch")
    if (latest.updatedAt !== undefined && latest.updatedAt !== snapshot.updatedAt)
      throw new Error("snapshot date mismatch")
    return snapshot
  } catch (error) {
    console.warn(
      "[AnimeShelf] snapshot load failed, falling back to the anime API:",
      error instanceof Error ? error.message : "unknown error",
    )
  }

  const fallbackResponse = await fetch("/api/anime", {
    cache: "no-cache",
    signal: requestTimeout(timeout),
  })
  if (!fallbackResponse.ok) throw new Error(`fallback API returned ${fallbackResponse.status}`)
  const fallback = await fallbackResponse.json()
  if (!isSnapshot(fallback)) throw new Error("fallback snapshot schema is invalid")
  return fallback
}

// A single metadata request serves startup, the home count and the shelf.
// Keep the same freshness window as latest.json; failures are never cached.
let pending: Promise<AnimeSnapshot> | null = null
let snapshot: AnimeSnapshot | null = null
let expiresAt = 0
export function getCachedAnimeSnapshot() {
  return Date.now() < expiresAt ? snapshot : null
}
export function loadAnimeSnapshot(): Promise<AnimeSnapshot> {
  const cached = getCachedAnimeSnapshot()
  if (cached) return Promise.resolve(cached)
  if (pending) return pending
  pending = fetchSnapshot()
    .then((data) => {
      snapshot = data
      expiresAt = Date.now() + ANIME_CACHE.latestBrowserSeconds * 1000
      return data
    })
    .finally(() => {
      pending = null
    })
  return pending
}
