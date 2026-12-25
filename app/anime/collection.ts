import type { AnimeItem } from "../../lib/anime/schema"
import { normalizeAnimeScore } from "../../lib/anime/normalize"
import { foldSearchText, searchTerms } from "../../lib/search"

export function animeSubjectId(terms: string[]) {
  // A bare number may be a year or part of a title. #42 is an explicit ID.
  if (terms.length !== 1) return null
  const subject = terms[0].match(
    /^(?:#|(?:https?:\/\/)?(?:bgm\.tv|bangumi\.tv|chii\.in)\/subject\/)(\d+)\/?(?:[?#].*)?$/,
  )
  return subject ? Number(subject[1]) : null
}

export function searchAnime<
  T extends Pick<AnimeItem, "name" | "id" | "nameCn" | "tags" | "airDate">,
>(items: T[], query: string) {
  const terms = searchTerms(query)
  if (!terms.length) return items
  const subject = animeSubjectId(terms)
  if (subject !== null) return items.filter((item) => item.id === subject)
  return items.filter((item) => {
    const text = foldSearchText(
      [item.name, item.nameCn, item.airDate, ...(item.tags ?? [])].join(" "),
    )
    return terms.every((term) => text.includes(term))
  })
}

export function sortAnimeByScore<T extends { score?: number }>(items: readonly T[]) {
  return items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const scoreDifference =
        (normalizeAnimeScore(right.item.score) ?? -1) - (normalizeAnimeScore(left.item.score) ?? -1)
      return scoreDifference || left.index - right.index
    })
    .map(({ item }) => item)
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
