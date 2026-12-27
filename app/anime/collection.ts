import type { AnimeItem } from "../../lib/anime/schema"
import { normalizeAnimeScore } from "../../lib/anime/normalize"
import { animeSubjectId, foldSearchText, matchesTag, searchTerms } from "../../lib/search"

const searchIndex = new WeakMap<object[], { source: string; text: string }[]>()

export function searchAnime<
  T extends Pick<AnimeItem, "name" | "id" | "nameCn" | "tags" | "airDate">,
>(items: T[], query: string) {
  const terms = searchTerms(query)
  if (!terms.length) return items
  const subject = animeSubjectId(terms)
  if (subject !== null) return items.filter((item) => item.id === subject)
  // Reuse folded titles while typing. Recheck the source in case the list changed in place.
  const index = searchIndex.get(items) ?? []
  index.length = items.length
  searchIndex.set(items, index)
  return items.filter((item, i) => {
    const tags = item.tags ?? []
    const source = [item.name, item.nameCn, item.airDate, ...tags].join("\n")
    let cached = index[i]
    if (!cached || cached.source !== source) {
      cached = { source, text: foldSearchText(source) }
      index[i] = cached
    }
    const { text } = cached
    // A longer tag prefixed for display must not satisfy a shorter hashtag.
    return terms.every((term) => text.includes(term) || matchesTag(tags, term))
  })
}

export function sortAnimeByScore<T extends { score?: number }>(items: readonly T[]) {
  return groupAnimeByScore(items).flatMap((group) => group.items)
}

export function groupAnimeByScore<T extends { score?: number }>(items: readonly T[]) {
  const groups = new Map<number | null, T[]>()

  for (const item of items) {
    const score = normalizeAnimeScore(item.score) ?? null
    const group = groups.get(score)
    if (group) group.push(item)
    else groups.set(score, [item])
  }

  return Array.from(groups, ([score, items]) => ({ score, items })).sort(
    (a, b) => (b.score ?? 0) - (a.score ?? 0),
  )
}
