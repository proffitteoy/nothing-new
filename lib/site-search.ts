import { getAnimeTitle, type AnimeItem } from "./anime/schema"
import { matchNotes, type NoteSearch } from "./notes/search"
import type { ReadingPosition } from "./notes/reading"
import { citationQuery, paperSearchRef, paperTerms } from "./paper-library"
import { requestTimeout } from "./request-timeout"
import {
  animeSubjectId,
  foldSearchText,
  matchesTag,
  matchingDetails,
  searchTags,
  searchTerms,
  siteSearchLink,
} from "./search"

// The public endpoint owns these four groups. Notes and anime are loaded
// independently, so a failed directory refresh cannot hide their results.
const prefixes = {
  论文: "/papers#paper=",
  友链: "/friends#friend-",
  项目: "/projects#project=",
  关于: "/about#about-",
}

export const searchGroups = ["全部", "笔记", "杂谈", "论文", "番剧", "友链", "项目", "关于"]

export type DirectoryItem = { title: string; info: string; href: string } & (
  | { label: "论文"; refs: string[]; citation?: string }
  | { label: Exclude<keyof typeof prefixes, "论文"> }
)

export type SearchHit = Pick<DirectoryItem, "title" | "info" | "href"> & {
  label: string
  matchedName?: boolean
  bodyTerm?: string
  position?: ReadingPosition
}

function validRow(value: unknown): value is DirectoryItem {
  if (!value || typeof value !== "object") return false
  const row = value as Partial<DirectoryItem>
  if (typeof row.label !== "string" || !Object.hasOwn(prefixes, row.label)) return false
  const prefix = prefixes[row.label]
  return (
    typeof row.title === "string" &&
    typeof row.info === "string" &&
    typeof row.href === "string" &&
    row.href.startsWith(prefix) &&
    row.href.length > prefix.length &&
    (row.label !== "论文" ||
      ((row.citation === undefined || typeof row.citation === "string") &&
        Array.isArray(row.refs) &&
        row.refs.every((ref) => typeof ref === "string" && /^(doi|arxiv):.+/.test(ref))))
  )
}

let index: Promise<DirectoryItem[]> | undefined
let expires = 0
export function loadDirectory() {
  if (!index || Date.now() >= expires) {
    expires = Date.now() + 60000
    const request = fetch("/api/search-index", { signal: requestTimeout(12000) })
      .then(async (response): Promise<DirectoryItem[]> => {
        if (!response.ok) throw Error("Search unavailable")
        const rows: unknown = await response.json()
        if (!Array.isArray(rows) || !rows.every(validRow)) throw Error("Invalid index")
        return rows
      })
      .catch((error) => {
        if (index === request) index = undefined
        throw error
      })
    index = request
  }
  return index
}

export function prepareDirectory(library: DirectoryItem[], anime: AnimeItem[], mobile: boolean) {
  const shows = anime.map((item) => {
    const title = getAnimeTitle(item)
    return {
      label: "番剧" as const,
      href: "/anime#subject=" + item.id,
      title,
      originalName: item.name,
      tags: item.tags ?? [],
      airDate: item.airDate,
      info: [item.name !== title && item.name, item.airDate, ...(item.tags ?? [])]
        .filter(Boolean)
        .join(" · "),
    }
  })
  return [...library, ...shows]
    .filter((row) => !mobile || row.label !== "项目")
    .map((row) => ({
      row,
      name: foldSearchText(row.title),
      // NFKC turns the separator into an ordinary space. A quoted phrase
      // should stay within a single bibliographic field, as in the catalogue.
      info: foldSearchText(row.label === "论文" ? row.info.replaceAll("　", "\n") : row.info),
      names:
        row.label === "论文"
          ? row.info.split("　", 1)[0].split(" · ").map(foldSearchText)
          : row.label === "番剧"
            ? [foldSearchText(row.originalName)]
            : [],
    }))
}

export function searchSite(
  directory: ReturnType<typeof prepareDirectory>,
  blog: NoteSearch,
  chatter: NoteSearch,
  query: string,
) {
  const words = searchTerms(query)
  const paperWords = paperTerms(words)
  const phrase = words.join(" ")
  const link = siteSearchLink(query)
  const ref = paperSearchRef(query, link)
  const citation = citationQuery(query)
  const subject = animeSubjectId(words)
  const hasTag = subject === null && words.some((word) => word.startsWith("#"))
  const matches: (SearchHit & { rank: number })[] = []
  if (words.length) {
    for (const { row, name, info, names } of directory) {
      const tagged =
        row.label === "番剧" && hasTag
          ? matchingDetails(words, row.title, [
              row.originalName,
              row.airDate,
              ...searchTags(row.tags, words),
            ])
          : ""
      if (row.label === "论文" && ref) {
        if (row.refs.includes(ref)) matches.push({ ...row, rank: 0 })
      } else if (
        citation &&
        row.label === "论文" &&
        row.citation &&
        citationQuery(row.citation) === citation
      ) {
        matches.push({ ...row, rank: 0 })
      } else if (row.label === "番剧" && subject !== null) {
        if (row.href === "/anime#subject=" + subject) matches.push({ ...row, rank: 0 })
      } else if (link) {
        if (row.href === link.route + link.hash) matches.push({ ...row, rank: 0 })
      } else if (
        (row.label === "论文" ? paperWords : words).every(
          (word) =>
            name.includes(word) ||
            info.includes(word) ||
            (row.label === "番剧" && matchesTag(row.tags, word)),
        )
      ) {
        const matchedName = name !== phrase && names.includes(phrase)
        const inTitle = words.every(
          (word) => name.includes(word) || (row.label === "番剧" && names[0].includes(word)),
        )
        const rank = name === phrase || matchedName ? 0 : inTitle ? 1 : 2
        // Distant coauthors can be several lines apart in the full byline.
        const detail =
          row.label === "论文" && words.length > 1 && !matchedName
            ? matchingDetails(words, row.title, row.info.split(/ · |　/))
            : ""
        matches.push({ ...row, info: detail || tagged || row.info, rank, matchedName })
      }
    }
    for (const [label, rows] of [
      ["笔记", blog],
      ["杂谈", chatter],
    ] as const) {
      for (const item of matchNotes(rows, words, link)) {
        matches.push({
          title: item.title,
          label,
          info:
            item.excerpt || item.tags.join(" · ") || item.route.split("/").slice(2, -1).join(" / "),
          href: encodeURI(item.route) + item.hash,
          bodyTerm: item.bodyTerm,
          rank: item.rank,
        })
      }
    }
    matches.sort((a, b) => a.rank - b.rank)
  }
  return { matches, words, paperRef: ref, subjectId: subject }
}
