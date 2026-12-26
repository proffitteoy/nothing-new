import "server-only"

import { createHash } from "node:crypto"
import { ANIME_CACHE } from "./cache"
import { getAnimePublicAssetPath, putAnimeBlob, fetchAnimeBlob, readAnimeBlobText } from "./blob"
import {
  validateAnimeItems,
  type AnimeItem,
  type AnimeLatestPointer,
  type AnimeSnapshot,
} from "./schema"

const LATEST_PATH = "anime/latest.json"
const SNAPSHOT_VERSION = 1 as const

function validTimestamp(value: string) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return false
  const iso = value.replace(
    /T(\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/,
    (_, hms, ms = "") => "T" + hms + "." + ms.padEnd(3, "0") + "Z",
  )
  return new Date(value).toISOString() === iso
}

export function validateAnimeSnapshot(snapshot: AnimeSnapshot, previousCount = 0) {
  if (snapshot.version !== SNAPSHOT_VERSION) throw new Error("Unsupported anime snapshot version")
  if (!validTimestamp(snapshot.updatedAt)) throw new Error("Invalid anime timestamp")
  if (!snapshot.username.trim()) throw new Error("Anime snapshot username is empty")
  if (snapshot.items.length === 0) throw new Error("Anime snapshot contains no items")
  if (previousCount > 0 && snapshot.items.length < previousCount * 0.7) {
    throw new Error(
      `Anime snapshot count dropped unexpectedly: ${previousCount} -> ${snapshot.items.length}`,
    )
  }

  validateAnimeItems(snapshot.items)
}

function snapshotVersion(serialized: string) {
  return createHash("sha256").update(serialized).digest("hex").slice(0, 12)
}

async function readVerifiedSnapshot(pathname: string, expectedVersion: string) {
  const serialized = await readAnimeBlobText(pathname)
  if (snapshotVersion(serialized) !== expectedVersion) {
    throw new Error("Anime snapshot verification failed: content hash mismatch")
  }

  const snapshot = JSON.parse(serialized) as AnimeSnapshot
  validateAnimeSnapshot(snapshot)
  return snapshot
}

export class AnimeSnapshotMissing extends Error {}

export async function readAnimeLatestPointer() {
  const response = await fetchAnimeBlob(LATEST_PATH)
  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    if (response.status === 404) throw new AnimeSnapshotMissing("Anime snapshot not yet published")
    throw new Error("Anime pointer unavailable: " + response.status)
  }
  const latest = (await response.json()) as AnimeLatestPointer
  if (
    typeof latest?.version !== "string" ||
    !/^[a-f0-9]{12}$/.test(latest.version) ||
    !Number.isSafeInteger(latest.count) ||
    latest.count <= 0 ||
    !validTimestamp(latest.updatedAt) ||
    latest.snapshot !== getAnimePublicAssetPath("anime/snapshots/" + latest.version + ".json")
  ) {
    throw new Error("Invalid anime snapshot pointer")
  }
  return latest
}

export async function readLatestAnimeSnapshot() {
  const latest = await readAnimeLatestPointer()
  const pathname = `anime/snapshots/${latest.version}.json`
  const snapshot = await readVerifiedSnapshot(pathname, latest.version)
  if (snapshot.items.length !== latest.count || snapshot.updatedAt !== latest.updatedAt)
    throw new Error("Anime snapshot does not match the latest pointer")
  return { latest, snapshot }
}

export async function writeAnimeSnapshot(snapshot: AnimeSnapshot, previousCount = 0) {
  validateAnimeSnapshot(snapshot, previousCount)

  const serialized = JSON.stringify(snapshot)
  const version = snapshotVersion(serialized)
  const pathname = `anime/snapshots/${version}.json`
  await putAnimeBlob(pathname, serialized, {
    contentType: "application/json; charset=utf-8",
    cacheControlMaxAge: ANIME_CACHE.immutableSeconds,
  })

  await readVerifiedSnapshot(pathname, version)

  const latest: AnimeLatestPointer = {
    version,
    snapshot: getAnimePublicAssetPath(pathname),
    updatedAt: snapshot.updatedAt,
    count: snapshot.items.length,
  }

  await putAnimeBlob(LATEST_PATH, JSON.stringify(latest), {
    contentType: "application/json; charset=utf-8",
    cacheControlMaxAge: ANIME_CACHE.latestBrowserSeconds,
    allowOverwrite: true,
  })

  return latest
}

export function createAnimeSnapshot(username: string, items: AnimeItem[]): AnimeSnapshot {
  return {
    version: SNAPSHOT_VERSION,
    updatedAt: new Date().toISOString(),
    username,
    items,
  }
}
