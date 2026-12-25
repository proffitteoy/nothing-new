import { foldSearchText, searchTerms } from "../search"
import type { NoteSearchRecord, NoteSection } from "./types"

export function prepareNoteSearch(records: NoteSearchRecord[]) {
  return records.map(({ title, route, tags, text }) => {
    const body = text
      .replace(/\s+/g, " ")
      .trim()
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&")
    return {
      title,
      route,
      tags,
      body,
      heading: foldSearchText(title),
      labels: foldSearchText(tags.join(" ")),
      content: foldSearchText(body),
    }
  })
}

type NoteSearch = ReturnType<typeof prepareNoteSearch>

export function searchNotes(records: NoteSearch, query: string) {
  const terms = searchTerms(query)
  if (!terms.length) return []
  const phrase = terms.join(" ")
  const results = []
  for (const { title, route, tags, body, heading, labels, content } of records) {
    if (
      !terms.every(
        (term) => heading.includes(term) || labels.includes(term) || content.includes(term),
      )
    )
      continue
    const bodyTerm = terms.find((term) => !heading.includes(term) && !labels.includes(term))
    const rank =
      heading === phrase ? 0 : terms.every((term) => heading.includes(term)) ? 1 : bodyTerm ? 3 : 2
    const start = bodyTerm ? Math.max(0, content.indexOf(bodyTerm) - 24) : 0
    // NFKC can expand a ligature and shift the match beyond the original slice.
    const excerptText =
      bodyTerm &&
      content.length !== body.length &&
      !foldSearchText(body.slice(start, start + 84)).includes(bodyTerm)
        ? content
        : body
    const excerpt = bodyTerm
      ? (start ? "…" : "") +
        excerptText.slice(start, start + 84) +
        (excerptText.length > start + 84 ? "…" : "")
      : ""
    results.push({ title, route, tags, rank, excerpt })
  }
  return results.sort((a, b) => a.rank - b.rank)
}

const searches = new Map<NoteSection, Promise<NoteSearch>>()

export function loadNoteSearch(section: NoteSection) {
  const cached = searches.get(section)
  if (cached) return cached
  const request = fetch(`/quartz-assets/search/${section}.json`, {
    signal: AbortSignal.timeout(12000),
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Search data returned ${response.status}`)
      const records: unknown = await response.json()
      if (
        !Array.isArray(records) ||
        !records.every(
          (record) =>
            record?.section === section &&
            typeof record.route === "string" &&
            record.route.startsWith(`/${section}/`) &&
            typeof record.title === "string" &&
            typeof record.text === "string" &&
            Array.isArray(record.tags) &&
            record.tags.every((tag: unknown) => typeof tag === "string"),
        )
      )
        throw new Error("Invalid note search data")
      return prepareNoteSearch(records)
    })
    .catch((error) => {
      searches.delete(section)
      throw error
    })
  searches.set(section, request)
  return request
}

const historyKey = "journal-read-v1"
export function readingTrail(): { route: string; anchor: string; heading: string }[] {
  try {
    const values = JSON.parse(sessionStorage.getItem(historyKey) ?? "[]")
    return Array.isArray(values)
      ? values
          .filter(
            (x) =>
              typeof x?.route === "string" &&
              typeof x.anchor === "string" &&
              typeof x.heading === "string",
          )
          .slice(0, 6)
      : []
  } catch {
    return []
  }
}

export function saveTrail(route: string, anchor: string, heading: string) {
  try {
    const previous = readingTrail().filter((item) => item.route !== route)
    sessionStorage.setItem(
      historyKey,
      JSON.stringify(route ? [{ route, anchor, heading }, ...previous.slice(0, 5)] : []),
    )
  } catch {
    /* Browsing with storage disabled still supports search. */
  }
}
