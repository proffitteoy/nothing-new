import type { AnimeItem } from "../../lib/anime/schema"
import { normalizeAnimeScore } from "../../lib/anime/normalize"
import { foldSearchText, searchTerms, siteSearchLink } from "../../lib/search"

export function animeSubjectId(terms: string[]) {
  // A bare number may be a year or part of a title. #42 is an explicit ID.
  if (terms.length !== 1) return null
  const link = siteSearchLink(terms[0])
  if (link?.route === "/anime") {
    const id = link.hash.match(/^#subject=(\d+)$/)
    return id ? Number(id[1]) : null
  }
  const subject = terms[0].match(
    /^(?:#|(?:https?:\/\/)?(?:bgm\.tv|bangumi\.tv|chii\.in)\/subject\/)(\d+)\/?(?:[?#].*)?$/,
  )
  return subject ? Number(subject[1]) : null
}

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
    const source = [item.name, item.nameCn, item.airDate, ...(item.tags ?? [])].join("\n")
    let cached = index[i]
    if (!cached || cached.source !== source) {
      cached = { source, text: foldSearchText(source) }
      index[i] = cached
    }
    const { text } = cached
    return terms.every((term) => text.includes(term))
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
