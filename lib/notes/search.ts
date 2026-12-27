import {
  encodable,
  foldSearchText,
  matchesTag,
  searchTags,
  searchTerms,
  siteSearchLink,
  wikiLink,
} from "../search"
import { requestTimeout } from "../request-timeout"
import type { NoteSearchRecord, NoteSection } from "./types"

export function prepareNoteSearch(records: NoteSearchRecord[]) {
  return records.map(({ title, route, tags, text, chapters, chapterParents, section, slug }) => {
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
      // Only migrated posts kept their old /blog/<slug> address. The
      // original misc/ posts drop that prefix and never had this alias.
      legacyRoute: section === "chatter" && route === "/chatter/" + slug ? "/blog/" + slug : "",
      tags,
      chapters: Object.entries(
        chapters && typeof chapters === "object" && !Array.isArray(chapters) ? chapters : {},
      )
        .filter(([slug, name]) => slug && encodable(slug) && encodable(name))
        .map(([slug, name]) => {
          const path = chapterParents?.[slug]
          const parent = encodable(path) ? path : ""
          return {
            slug,
            name: parent ? parent + " / " + name : name,
            folded: foldSearchText(name),
            parent: foldSearchText(parent),
          }
        }),
      body,
      heading: foldSearchText(title),
      labels: foldSearchText(tags.join("\n")),
      content: foldSearchText(body),
    }
  })
}

export type NoteSearch = ReturnType<typeof prepareNoteSearch>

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
  // Finish short words and identifiers without pulling a whole URL or code line into the card.
  const word = /[\p{Script=Latin}\p{M}\d_]/u
  const left = Math.max(0, start - 10)
  const right = Math.min(source.length, end + 10)
  while (start > left && word.test(source[start]) && word.test(source[start - 1])) start--
  while (end < right && word.test(source[end - 1]) && word.test(source[end])) end++
  return (start ? "…" : "") + source.slice(start, end).trim() + (source.length > end ? "…" : "")
}

export function searchNotes(records: NoteSearch, query: string) {
  return matchNotes(records, searchTerms(query), siteSearchLink(query)).sort(
    (a, b) => a.rank - b.rank,
  )
}

// Global search merges multiple sections before applying the same stable ordering.
export function matchNotes(
  records: NoteSearch,
  terms: string[],
  link: ReturnType<typeof siteSearchLink>,
) {
  if (!terms.length) return []
  const phrase = terms.join(" ")
  // Resolve Obsidian links only against published titles and paths. Ordinary
  // code such as data[[k]] can still match literally in the article body.
  const wiki = wikiLink(phrase)
  const hasTag = terms.some((term) => term.startsWith("#"))
  const results = []
  nextNote: for (const {
    title,
    route,
    legacyRoute,
    tags: originalTags,
    chapters,
    body,
    heading,
    labels: originalLabels,
    content,
  } of records) {
    const tags = hasTag ? searchTags(originalTags, terms) : originalTags
    const matchesLabel = (word: string) =>
      originalLabels.includes(word) || matchesTag(originalTags, word)
    if (link) {
      if (route !== link.route && legacyRoute !== link.route) continue
      let excerpt = ""
      if (link.hash && chapters.length) {
        try {
          const key = decodeURIComponent(link.hash.slice(1))
          excerpt = chapters.find((chapter) => chapter.slug === key)?.name ?? ""
        } catch {
          // A stale or malformed fragment can still lead to the correct article.
        }
      }
      results.push({ title, route, tags, rank: 0, excerpt, bodyTerm: "", hash: link.hash })
      continue
    }
    if (wiki?.note && (heading === wiki.note || foldSearchText(route).endsWith(wiki.suffix))) {
      // A nested heading link can disambiguate repeated labels under different parents.
      const path = wiki.path
      const sections = path
        ? chapters.filter(
            ({ folded, parent, slug }) =>
              folded === path ||
              (parent && parent + " / " + folded === path) ||
              foldSearchText(slug) === wiki.heading,
          )
        : []
      const chapter = sections.length === 1 ? sections[0] : null
      results.push({
        title,
        route,
        tags,
        rank: 0,
        excerpt: chapter?.name ?? route.split("/").slice(2, -1).slice(-2).join(" / "),
        bodyTerm: "",
        hash: chapter ? "#" + encodeURIComponent(chapter.slug) : "",
      })
      continue
    }
    let rank = heading === phrase ? 0 : 1
    // Require an exact section label and a distinguishing parent term. If
    // several paths qualify, leave the reader's ordinary text search intact.
    if (rank && (terms.length > 1 || phrase.includes(" / "))) {
      const candidates = chapters.filter(({ folded, parent }) => {
        if (!parent) return false
        if (phrase === parent + " / " + folded) return true
        return (
          terms.includes(folded) &&
          terms.some((word) => word !== folded && parent.includes(word)) &&
          terms.every(
            (word) =>
              word === folded ||
              parent.includes(word) ||
              heading.includes(word) ||
              matchesLabel(word),
          )
        )
      })
      if (candidates.length === 1) {
        const [chapter] = candidates
        results.push({
          title,
          route,
          tags,
          rank: 2,
          excerpt: chapter.name,
          bodyTerm: "",
          hash: "#" + encodeURIComponent(chapter.slug),
        })
        continue
      }
    }
    let offset = -1
    let bodyTerm = ""
    const bodyTerms: string[] = []
    for (const term of terms) {
      if (heading.includes(term)) continue
      if (matchesLabel(term)) {
        rank = Math.max(rank, 2)
        continue
      }
      const index = content.indexOf(term)
      if (index === -1) {
        // The reader sees “σ-finite” but the body index keeps the original TeX.
        // A label-only hit belongs to a heading, not a fabricated text range.
        const chapter = chapters.find(
          ({ folded }) =>
            folded.includes(term) &&
            terms.every(
              (word) => folded.includes(word) || heading.includes(word) || matchesLabel(word),
            ),
        )
        if (chapter)
          results.push({
            title,
            route,
            tags,
            rank: 2,
            excerpt: chapter.name,
            bodyTerm: "",
            hash: "#" + encodeURIComponent(chapter.slug),
          })
        continue nextNote
      }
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
  return results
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
