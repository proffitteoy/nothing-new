import type { AnimeItem, AnimeStatus } from "./schema"

export type BangumiSubject = {
  id?: number
  name?: string
  name_cn?: string
  date?: string
  images?: {
    large?: string
    common?: string
    medium?: string
  }
  tags?: Array<{ name?: string }>
}

export type BangumiCollection = {
  subject_id?: number
  rate?: number
  subject?: BangumiSubject
}

export function normalizeAnimeScore(rate: number | undefined) {
  return typeof rate === "number" && rate >= 1 && rate <= 10 ? rate : undefined
}

export function bangumiSubjectId(collection: BangumiCollection) {
  const id = collection?.subject_id ?? collection?.subject?.id
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null
}

function trimmed(value: unknown) {
  return typeof value === "string" ? value.trim() : ""
}

export function normalizeBangumiCollection(
  collection: BangumiCollection,
  status: AnimeStatus,
): AnimeItem | null {
  const subject = collection?.subject
  const id = bangumiSubjectId(collection)
  if (subject?.id != null && subject.id !== id) return null
  const name = trimmed(subject?.name)

  if (id === null || !name) return null

  const nameCn = trimmed(subject?.name_cn)
  const airDate = trimmed(subject?.date)
  const score = normalizeAnimeScore(collection.rate)
  const tags = Array.isArray(subject?.tags)
    ? subject.tags.map((tag) => trimmed(tag?.name)).filter(Boolean)
    : []
  const images = subject?.images
  const cover = trimmed(images?.large) || trimmed(images?.common) || trimmed(images?.medium) || null
  return {
    id,
    name,
    ...(nameCn ? { nameCn } : {}),
    ...(score !== undefined ? { score } : {}),
    status,
    ...(airDate ? { airDate } : {}),
    cover,
    ...(tags.length > 0 ? { tags } : {}),
  }
}
