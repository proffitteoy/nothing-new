export type AnimeStatus = "watching" | "watched"

export type AnimeItem = {
  id: number
  name: string
  nameCn?: string
  score?: number
  status: AnimeStatus
  airDate?: string
  cover: string | null
  tags?: string[]
}

export type AnimeSnapshot = {
  version: 1
  updatedAt: string
  username: string
  items: AnimeItem[]
}

export type AnimeLatestPointer = {
  version: string
  snapshot: string
  updatedAt: string
  count: number
}

export const ANIME_BATCH_SIZE = 30

function validCoverUrl(value: string | null) {
  if (value === null) return true
  if (typeof value !== "string") return false
  if (value.startsWith("/anime/blob/covers/"))
    return /^\/anime\/blob\/covers\/[\w-]+\.(?:jpe?g|png|webp|avif|gif)$/i.test(value)
  if (!/^https:\/\//i.test(value)) return false
  try {
    return new URL(value).protocol === "https:"
  } catch {
    return false
  }
}

export function validateAnimeItems(items: AnimeItem[]) {
  const ids = new Set<number>()
  for (const item of items) {
    if (!item || !Number.isSafeInteger(item.id) || item.id <= 0)
      throw new Error("Anime snapshot has invalid id")
    if (ids.has(item.id)) throw new Error(`Anime snapshot contains duplicate id ${item.id}`)
    ids.add(item.id)
    if (typeof item.name !== "string" || !item.name.trim())
      throw new Error(`Anime ${item.id} has no name`)
    if (
      (item.nameCn !== undefined && typeof item.nameCn !== "string") ||
      (item.airDate !== undefined && typeof item.airDate !== "string") ||
      (item.tags !== undefined &&
        (!Array.isArray(item.tags) || item.tags.some((tag) => typeof tag !== "string")))
    ) {
      throw new Error(`Anime ${item.id} has invalid metadata`)
    }
    if (item.status !== "watching" && item.status !== "watched") {
      throw new Error(`Anime ${item.id} has invalid status`)
    }
    if (
      item.score !== undefined &&
      (!Number.isFinite(item.score) || item.score < 1 || item.score > 10)
    ) {
      throw new Error(`Anime ${item.id} has invalid score`)
    }
    if (!validCoverUrl(item.cover)) throw new Error(`Anime ${item.id} has invalid cover URL`)
  }
}

export function getAnimeTitle(item: AnimeItem) {
  return item.nameCn?.trim() || item.name
}
