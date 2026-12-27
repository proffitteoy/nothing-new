import { foldSearchText, matchingDetails, pastedLink, searchTerms, siteSearchLink } from "./search"
import type { NoteArtifact } from "./notes/types"
import type { PaperReport } from "./papers"

export type ZoteroPaper = {
  id: string
  aliases: string[]
  title: string
  authors: string[]
  year: string
  doi: string | null
  arxiv: string | null
  url: string | null
  abstract?: string
  abstractHtml?: string
  collections: { id: string; name: string; parentId?: string | null }[]
  readingStatus: "read" | "reading" | null
  updatedAt: string
}

export type PublicPaperNote = Pick<
  NoteArtifact,
  "route" | "sourcePath" | "title" | "description" | "dates" | "html"
> & { refs: string[] }
export type LibraryPaper = ZoteroPaper & {
  refs: string[]
  notes: PublicPaperNote[]
  reports: { date: string; index: number }[]
}

export function normalizePaperRef(input: string): string | null {
  let value = input.trim().replace(/&amp;/g, "&")
  if (/[\uD800-\uDFFF]/u.test(value)) return null
  try {
    if (value.includes("%")) value = decodeURIComponent(value)
  } catch {
    return null
  }
  const zotero = /^zotero:(personal|(?:users|groups):\d+):([A-Z0-9]{8})$/i.exec(value)
  if (zotero) return `zotero:${zotero[1].toLowerCase()}:${zotero[2].toUpperCase()}`
  const select =
    /^zotero:\/\/select\/(library|groups\/\d+)\/items\/([A-Z0-9]{8})(?:[?#].*)?$/i.exec(value)
  if (select)
    return `zotero:${select[1].toLowerCase() === "library" ? "personal" : select[1].toLowerCase().replace("/", ":")}:${select[2].toUpperCase()}`
  const web =
    /^https?:\/\/(?:www\.)?zotero\.org\/(users|groups)\/(\d+)\/items\/([A-Z0-9]{8})(?:[/?#].*)?$/i.exec(
      value,
    )
  if (web) return `zotero:${web[1].toLowerCase()}:${web[2]}:${web[3].toUpperCase()}`
  value = value.replace(/[。；，]+$/, "")
  if (/^https?:\/\/(?:www\.)?arxiv\.org\//i.test(value)) value = value.replace(/\/(?=[?#]|$)/, "")
  const arxiv =
    /^(?:arxiv:|https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/)(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?(?:\.pdf)?(?:[?#].*)?$/i.exec(
      value,
    )
  if (arxiv) return `arxiv:${arxiv[1].toLowerCase()}`
  if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(value)) value = value.replace(/[?#].*$/, "")
  const doi = /^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[^\s<>"#?]+)$/i.exec(value)
  if (doi) {
    let identifier = doi[1].replace(/[.,;]+$/, "").toLowerCase()
    // Markdown links add a closing bracket. Parentheses within the DOI are significant.
    const extra = (identifier.match(/\)/g)?.length ?? 0) - (identifier.match(/\(/g)?.length ?? 0)
    if (extra > 0) identifier = identifier.replace(/\)+$/, (end) => end.slice(extra))
    if (
      identifier.endsWith("/") ||
      identifier.split("/").some((part) => part === "." || part === "..")
    )
      return null
    // arXiv's DOI names the same preprint, even when Zotero has no arXiv URL.
    if (identifier.startsWith("10.48550/arxiv.")) {
      return normalizePaperRef(`arxiv:${identifier.slice("10.48550/arxiv.".length)}`)
    }
    return `doi:${identifier}`
  }
  return null
}

export function paperLinks(paper: ZoteroPaper) {
  const ref = paper.doi && normalizePaperRef("doi:" + paper.doi)
  const doi = ref?.startsWith("arxiv:") ? "10.48550/arXiv." + ref.slice(6) : ref?.slice(4)
  const arxiv = paper.arxiv && normalizePaperRef("arxiv:" + paper.arxiv)
  return {
    doi: doi ? "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/") : null,
    arxiv: arxiv?.startsWith("arxiv:") ? "https://arxiv.org/abs/" + arxiv.slice(6) : null,
  }
}

export function citationHeading(paper: ZoteroPaper) {
  const byline = [paper.authors.join(", "), paper.year && "(" + paper.year + ")"]
    .filter(Boolean)
    .join(" ")
  const sentence = (s: string) => (!s || /[.!?。！？]$/.test(s) ? s : s + ".")
  return [sentence(byline), sentence(paper.title)].filter(Boolean).join(" ").trim()
}

export function paperCitation(paper: ZoteroPaper) {
  const { doi, arxiv } = paperLinks(paper)
  const link = doi ?? arxiv ?? (paper.url && /^https?:\/\//i.test(paper.url) ? paper.url : "")
  return [citationHeading(paper), link].filter(Boolean).join(" ")
}

export function citationQuery(query: string) {
  const heading = query.trim().replace(/\s+https?:\/\/\S+$/i, "")
  return /[.!?。！？]$/u.test(heading) ? foldSearchText(heading.replace(/\s+/g, " ")) : ""
}

export function publicPaperRefs(paper: LibraryPaper) {
  return paper.refs.filter((ref) => ref.startsWith("doi:") || ref.startsWith("arxiv:"))
}

function paperSearchText(paper: LibraryPaper) {
  return [
    paper.title,
    ...paper.authors,
    paper.year,
    paper.doi,
    paper.arxiv,
    ...paper.collections.map((item) => item.name),
    ...publicPaperRefs(paper),
  ].join("\n")
}

export function paperSearchRef(query: string, link = siteSearchLink(query)) {
  if (link?.route === "/papers") {
    if (!link.hash.startsWith("#paper=")) return null
    const key = new URLSearchParams(link.hash.slice(1)).get("paper")
    const ref = key && normalizePaperRef(key)
    return ref?.startsWith("arxiv:") || ref?.startsWith("doi:") ? ref : null
  }
  const value = pastedLink(query).normalize("NFKC")
  // A PDF margin can include the subject class and submission date.
  // Require the entire line so a reference list cannot pick one paper.
  const header = value.match(
    /^arxiv(?::\s*|\s+)(\S+)\s+\[[a-z-]+(?:\.[a-z]+)?\](?:\s+(?:0?[1-9]|[12]\d|3[01])\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{4})?$/i,
  )
  if (header) return normalizePaperRef("arxiv:" + header[1])
  // Only a standalone, final DOI/arXiv URL can identify a pasted citation.
  // Never follow URLs in the pasted text or extract IDs from foreign query strings.
  const cited = value.match(/[.!?。！？]\s+(https?:\/\/\S+)$/i)
  if (cited) {
    // A pasted bibliography must not silently select just its final entry.
    if (/https?:\/\//i.test(value.slice(0, cited.index))) return null
    const ref = normalizePaperRef(cited[1])
    return ref?.startsWith("doi:") || ref?.startsWith("arxiv:") ? ref : null
  }
  const input = value
    .replace(/^(?=(?:(?:www\.)?arxiv\.org|(?:dx\.)?doi\.org)\/)/i, "https://")
    .replace(/^(arxiv|doi)(?:\s*:\s*|\s+)/i, "$1:")
    .replace(/[?#].*$/, "")
    .replace(/[.,;。]+$/, "")
  return normalizePaperRef(input) ?? normalizePaperRef(`arxiv:${input}`)
}

// A copied byline separates authors and the year with a standalone dot.
// Keep dots inside a name or a quoted phrase literal.
export function paperTerms(words: string[]) {
  return words.filter((word, i) => word !== "·" || i === 0 || i === words.length - 1)
}

export function createPaperSearch(query: string) {
  const link = siteSearchLink(query)
  const ref = paperSearchRef(query, link)
  if (link?.route === "/papers" && !ref) {
    if (!link.hash.startsWith("#paper=")) return () => false
    const target = new URLSearchParams(link.hash.slice(1)).get("paper")
    return (item: LibraryPaper | string) =>
      typeof item !== "string" && !!target && target === item.id
  }
  // Match the entire canonical identifier, even if another paper shares its prefix.
  if (ref)
    return (item: LibraryPaper | string) =>
      typeof item !== "string" && publicPaperRefs(item).includes(ref)
  const terms = paperTerms(searchTerms(query))
  if (!terms.length) return () => true
  const citation = citationQuery(query)
  return (item: LibraryPaper | string) => {
    // A citation is an exact lookup. Its punctuation must not join otherwise
    // separate author, year and title fields for ordinary phrase searches.
    if (citation && typeof item !== "string" && citationQuery(citationHeading(item)) === citation)
      return true
    const folded = foldSearchText(typeof item === "string" ? item : paperSearchText(item))
    return terms.every((term) => folded.includes(term))
  }
}

export function searchReadPapers(papers: LibraryPaper[], query: string) {
  if (!query.trim()) return papers
  const matches = createPaperSearch(query)
  const phrase = searchTerms(query).join(" ")
  const exact: LibraryPaper[] = []
  const others: LibraryPaper[] = []
  for (const paper of papers) {
    if (!matches(paper)) continue
    if (
      foldSearchText(paper.title) === phrase ||
      paper.authors.some((author) => foldSearchText(author) === phrase)
    )
      exact.push(paper)
    else others.push(paper)
  }
  return exact.concat(others)
}

export function paperByline(paper: LibraryPaper, query: string) {
  const byline = [...paper.authors, paper.year].filter(Boolean).join(" · ")
  if (!query.trim()) return byline
  const ref = paperSearchRef(query)
  const detail =
    ref && publicPaperRefs(paper).includes(ref)
      ? ref.replace(/^arxiv:/, "arXiv ").replace(/^doi:/, "DOI ")
      : matchingDetails(searchTerms(query), paper.title + " " + byline, [
          ...paper.collections.map((item) => item.name),
          paper.arxiv,
          paper.doi,
        ])
  return detail ? [detail, byline].filter(Boolean).join("　") : byline
}

export function weeklyPapers(library: LibraryPaper[], query: string, date?: string) {
  const matches = query.trim() ? createPaperSearch(query) : null
  const counts = new Map<string, number>()
  const entries = []
  let total = 0
  for (const paper of library) {
    if (!paper.reports.length || (matches && !matches(paper))) continue
    total++
    for (const day of new Set(paper.reports.map((report) => report.date))) {
      counts.set(day, (counts.get(day) ?? 0) + 1)
    }
    // Reports arrive newest first. Open the newest review unless a specific issue was chosen.
    const review = date ? paper.reports.find((entry) => entry.date === date) : paper.reports[0]
    if (review) entries.push({ paper, ...review })
  }
  entries.sort((a, b) => b.date.localeCompare(a.date) || a.index - b.index)
  return { entries, counts, total }
}

export function extractPaperRefs(text: string, declared: unknown = []): string[] {
  const candidates =
    text.match(
      /zotero:(?:personal|(?:users|groups):\d+):[A-Z0-9]{8}(?!\w)|zotero:\/\/select\/(?:library|groups\/\d+)\/items\/[A-Z0-9]{8}(?!\w)|https?:\/\/(?:www\.)?zotero\.org\/(?:users|groups)\/\d+\/items\/[A-Z0-9]{8}(?!\w)|(?:https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/|arxiv:\s*)(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?(?!\w)|(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)10\.\d{4,9}\/[^\s<>"\]；。，）]+/gi,
    ) ?? []
  const refs = new Set<string>()
  for (const raw of Array.isArray(declared) ? declared : [declared]) {
    if (typeof raw === "string") {
      const ref = normalizePaperRef(raw)
      if (ref) refs.add(ref)
    }
  }
  for (const raw of candidates) {
    const ref = normalizePaperRef(raw.replace(/^arxiv:\s*/i, "arxiv:"))
    if (ref) refs.add(ref)
  }
  return [...refs]
}

// Only notes emitted by Quartz enter this function; the private Obsidian vault is never scanned.
export function publicPaperNote(note: NoteArtifact): PublicPaperNote {
  return {
    route: note.route,
    sourcePath: note.sourcePath,
    title: note.title,
    description: note.description,
    dates: note.dates,
    html: note.html,
    refs: note.paperRefs ?? [],
  }
}

export function buildPaperLibrary(
  zotero: ZoteroPaper[],
  reports: PaperReport[],
  notes: PublicPaperNote[] = [],
  links: Record<string, string[]> = {},
): LibraryPaper[] {
  const papers = new Set<LibraryPaper>()
  const byRef = new Map<string, LibraryPaper>()
  function insert(source: ZoteroPaper, refs: string[], report?: { date: string; index: number }) {
    refs = [...new Set(refs.map(normalizePaperRef).filter((ref): ref is string => !!ref))]
    const matches = [
      ...new Set(
        refs.map((ref) => byRef.get(ref)).filter((paper): paper is LibraryPaper => !!paper),
      ),
    ]
    const target: LibraryPaper = matches[0] ?? {
      ...source,
      // Match the whitespace readers see when copying a typeset title.
      title: source.title.replace(/\s+/g, " ").trim(),
      // Some imported affiliations still carry an escaped ampersand. Keep
      // the snapshot intact and use one plain byline for search and citation.
      authors: source.authors.map((author) => author.replaceAll("&amp;", "&")),
      collections: [],
      refs: [],
      notes: [],
      reports: [],
    }
    if (!matches.length) papers.add(target)
    for (const entry of matches.slice(1)) {
      target.doi ||= entry.doi
      target.arxiv ||= entry.arxiv
      target.url ||= entry.url
      target.refs.push(...entry.refs)
      target.collections.push(...entry.collections)
      target.reports.push(...entry.reports)
      if (entry.readingStatus === "read" || !target.readingStatus)
        target.readingStatus = entry.readingStatus
      papers.delete(entry)
    }
    // Zotero entries are inserted first and own bibliographic metadata and reading state.
    if (source.readingStatus === "read" || !target.readingStatus)
      target.readingStatus = source.readingStatus
    target.doi ||= source.doi
    target.arxiv ||= source.arxiv
    target.url ||= source.url
    target.collections = [
      ...new Map(
        [...target.collections, ...source.collections].map((item) => [item.id, item]),
      ).values(),
    ]
    target.refs = [...new Set([...target.refs, ...refs])]
    if (report) target.reports.push(report)
    target.refs.forEach((ref) => byRef.set(ref, target))
  }
  for (const paper of zotero) {
    insert(paper, [
      paper.id,
      ...paper.aliases,
      ...(paper.doi ? [`doi:${paper.doi}`] : []),
      ...(paper.arxiv ? [`arxiv:${paper.arxiv}`] : []),
    ])
  }
  reports.forEach((report) =>
    report.papers.forEach((paper, index) => {
      const primary = paper.url ? normalizePaperRef(paper.url) : null
      const id = primary ?? `report:${report.date}:${index}`
      insert(
        {
          id,
          aliases: [],
          title: paper.title,
          authors: paper.authors ?? [],
          year: paper.year ?? "",
          doi: primary?.startsWith("doi:") ? primary.slice(4) : null,
          arxiv: primary?.startsWith("arxiv:") ? primary.slice(6) : null,
          url: paper.url,
          abstract: "",
          collections: [],
          readingStatus: null,
          updatedAt: report.date,
        },
        primary ? [primary] : [],
        { date: report.date, index },
      )
    }),
  )
  const explicitLinks = Object.entries(links).map(
    ([ref, paths]) => [normalizePaperRef(ref), paths] as const,
  )
  for (const note of notes) {
    const refs = new Set(note.refs)
    for (const [ref, paths] of explicitLinks) {
      if (ref && paths.includes(note.sourcePath)) refs.add(ref)
    }
    for (const ref of refs) {
      const paper = byRef.get(ref)
      if (paper && !paper.notes.some((existing) => existing.route === note.route))
        paper.notes.push(note)
    }
  }
  return [...papers].sort(
    (a, b) =>
      b.year.localeCompare(a.year) ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      a.title.localeCompare(b.title),
  )
}

export function yearlyPapers(library: LibraryPaper[], query: string, year: string) {
  const matches = query.trim() ? createPaperSearch(query) : null
  const counts = new Map<string, number>()
  const entries = []
  let total = 0
  for (const paper of library) {
    if (paper.readingStatus !== "read") continue
    const key = paper.year || "年份不详"
    // A selected year must remain available in both the mobile select and
    // the year list, even when typing filters out its final paper.
    if (key === year && !counts.has(key)) counts.set(key, 0)
    if (matches && !matches(paper)) continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
    total++
    if (!year || year === key) entries.push({ paper, date: paper.reports[0]?.date })
  }
  return { entries, counts, total }
}
