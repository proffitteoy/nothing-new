import { foldSearchText, searchTerms, siteSearchLink } from "../search"
import { requestTimeout } from "../request-timeout"
import type { NoteSearchRecord, NoteSection } from "./types"

export function prepareNoteSearch(records: NoteSearchRecord[]) {
  return records.map(({ title, route, tags, text }) => {
    const body = text
      .replace(/\s+/g, " ")
      .trim()
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", '"')
      .replaceAll("&#039;", "'")
      .replaceAll("&amp;", "&")
    return {
      title,
      route,
      tags,
      body,
      heading: foldSearchText(title),
      labels: foldSearchText(tags.join("\n")),
      content: foldSearchText(body),
    }
  })
}

type NoteSearch = ReturnType<typeof prepareNoteSearch>

function excerptAt(body: string, content: string, term: string, offset: number) {
  let start = Math.max(0, offset - 24)
  let end = Math.max(start + 84, offset + term.length)
  // Expansions and contractions can cancel out across the whole note while shifting the hit.
  const source =
    body.startsWith(term, offset) || foldSearchText(body.slice(start, end)).includes(term)
      ? body
      : content
  if (start > 0 && /[\uDC00-\uDFFF]/.test(source.charAt(start))) start--
  if (/[\uDC00-\uDFFF]/.test(source.charAt(end))) end++
  return (start ? "…" : "") + source.slice(start, end) + (source.length > end ? "…" : "")
}

export function searchNotes(records: NoteSearch, query: string) {
  const terms = searchTerms(query)
  if (!terms.length) return []
  const phrase = terms.join(" ")
  const link = siteSearchLink(query)
  const results = []
  nextNote: for (const { title, route, tags, body, heading, labels, content } of records) {
    if (link) {
      if (route === link.route)
        results.push({ title, route, tags, rank: 0, excerpt: "", bodyTerm: "", hash: link.hash })
      continue
    }
    let rank = heading === phrase ? 0 : 1
    let offset = -1
    let bodyTerm = ""
    const bodyTerms: string[] = []
    for (const term of terms) {
      if (heading.includes(term)) continue
      if (labels.includes(term)) {
        rank = Math.max(rank, 2)
        continue
      }
      const index = content.indexOf(term)
      if (index === -1) continue nextNote
      bodyTerms.push(term)
      if (term.length > bodyTerm.length) {
        rank = 3
        offset = index
        bodyTerm = term
      }
    }
    // Prefer a phrase over an isolated common word. Chinese words are often
    // separated in a query but written together in the original paragraph.
    if (bodyTerms.length > 1) {
      const spaced = bodyTerms.join(" ")
      const candidate = content.includes(spaced)
        ? spaced
        : /^[\p{Script=Han} ]+$/u.test(spaced)
          ? bodyTerms.join("")
          : ""
      if (candidate && content.includes(candidate)) {
        bodyTerm = candidate
        offset = content.indexOf(candidate)
      }
    }
    const excerpt = offset < 0 ? "" : excerptAt(body, content, bodyTerm, offset)
    results.push({ title, route, tags, rank, excerpt, bodyTerm, hash: "" })
  }
  return results.sort((a, b) => a.rank - b.rank)
}

// An unpaired surrogate would make encodeURI or encodeURIComponent throw in SiteSearch.
function encodable(value: unknown): value is string {
  return typeof value === "string" && !/[\uD800-\uDFFF]/u.test(value)
}

const searches = new Map<NoteSection, Promise<NoteSearch>>()

export function loadNoteSearch(section: NoteSection) {
  const cached = searches.get(section)
  if (cached) return cached
  const prefix = "/" + section + "/"
  const request = fetch(`/quartz-assets/search/${section}.json`, {
    signal: requestTimeout(12000),
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Search data returned ${response.status}`)
      const records: unknown = await response.json()
      if (
        !Array.isArray(records) ||
        !records.every(
          (record) =>
            record?.section === section &&
            encodable(record.route) &&
            record.route.length > prefix.length &&
            record.route.startsWith(prefix) &&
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
export type ReadingPosition = { block: number; fraction: number; percent: number }

// A reading line can fall in the margin between two blocks.
export function readingBounds(block: Element) {
  const rect = block.getBoundingClientRect()
  const top = Math.min(
    rect.top,
    block.previousElementSibling?.getBoundingClientRect().bottom ?? rect.top,
  )
  return { top, height: rect.bottom - top }
}

export function readingTrail(): {
  route: string
  anchor: string
  heading: string
  position?: ReadingPosition
}[] {
  try {
    const values = JSON.parse(sessionStorage.getItem(historyKey) ?? "[]")
    if (!Array.isArray(values)) return []
    const entries = []
    for (const x of values) {
      if (typeof x?.route === "string" && encodable(x.anchor) && typeof x.heading === "string") {
        const pos = x.position
        if (
          !Number.isSafeInteger(pos?.block) ||
          pos.block < 0 ||
          !Number.isFinite(pos.fraction) ||
          pos.fraction < 0 ||
          pos.fraction > 1 ||
          !Number.isInteger(pos.percent) ||
          pos.percent < 0 ||
          pos.percent > 100
        )
          delete x.position
        entries.push(x)
      }
      if (entries.length === 6) break
    }
    return entries
  } catch {
    return []
  }
}

export function saveTrail(
  route: string,
  anchor: string,
  heading: string,
  position?: ReadingPosition,
) {
  try {
    if (!route) {
      sessionStorage.setItem(historyKey, "[]")
      return
    }
    const previous = readingTrail().filter((item) => item.route !== route)
    sessionStorage.setItem(
      historyKey,
      JSON.stringify([{ route, anchor, heading, position }, ...previous.slice(0, 5)]),
    )
  } catch {
    /* Browsing with storage disabled still supports search. */
  }
}
