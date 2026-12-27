// Fold accents on Latin letters only. In Japanese, voicing marks distinguish different names.
export function foldSearchText(text: string) {
  const decomposed = text.normalize("NFKC").toLowerCase().normalize("NFD")
  const folded = /\p{M}/u.test(decomposed)
    ? decomposed.replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    : decomposed
  return folded
    .normalize("NFC")
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/(\p{Script=Latin})’(?=\p{Script=Latin})/gu, "$1'")
}

// Accept one Markdown link or autolink as a pasted lookup key. Preserve
// case-sensitive paths and balanced parentheses in identifiers. The caller
// still decides which origins and indexed destinations are supported.
export function pastedLink(query: string) {
  const input = query.trim()
  if (!input.startsWith("[") && !input.startsWith("<")) return input
  // A Markdown title belongs to the link, never to its lookup key. Only
  // unwrap a single destination and a complete optional title on one line.
  const target =
    input.match(
      /^\[[^\][\r\n]*\]\([ \t]*(\S+?)(?:[ \t]+(?:"[^"\r\n]*"|'[^'\r\n]*'|\([^()\r\n]*\)))?[ \t]*\)$/,
    )?.[1] ?? input
  const url = target.replace(/^<([^<>]+)>$/, "$1")
  return /^(?:https?:\/\/|\/(?!\/))[^\s<>[\]]+$/i.test(url) ? url : input
}

export function searchTerms(query: string) {
  const text = foldSearchText(pastedLink(query))
  if (!/["“《]/u.test(text)) return text.match(/\S+/g) ?? []
  // Group phrases, Chinese quotations and titles. A single ASCII-quoted
  // token such as "hello" stays literal for searches in source code.
  const terms = []
  const pattern = /(?:^|\s)(?:(?:"([^"]+)"|“([^”]+)”|《([^《》]+)》)(?=\s|$)|\S+)/gu
  for (const match of text.matchAll(pattern)) {
    const phrase = (match[1] ?? match[2] ?? match[3])?.trim().replace(/\s+/g, " ")
    terms.push(phrase && (!match[1] || phrase.includes(" ")) ? phrase : match[0].trim())
  }
  return terms
}

// Match against original labels. A hash added for display on a longer tag
// must never satisfy another, shorter search term.
export function matchesTag(tags: string[], term: string) {
  return term.startsWith("#") && tags.some((tag) => "#" + foldSearchText(tag) === term)
}

// Only add the hashtag spelling for a complete tag requested by the reader.
// A bare # or a partial tag should keep its ordinary literal meaning.
export function searchTags(tags: string[], terms: string[]) {
  return tags.map((tag) => (terms.includes("#" + foldSearchText(tag)) ? "#" + tag : tag))
}

// A note-less [[#heading]] is meaningful only inside the current outline.
export function wikiLink(phrase: string) {
  const match = phrase.match(
    /^\[\[([^#|[\]]*?)(?:\.md)?(?:#([^#|[\]]+(?:#[^#|[\]]+)*))?(?:\|[^|[\]]+)?\]\]$/,
  )
  if (!match || (!match[1] && !match[2])) return
  return {
    note: match[1],
    // Quartz replaces spaces in each file and folder name with hyphens.
    suffix: "/" + match[1].replaceAll(" ", "-"),
    heading: match[2],
    path: match[2]?.replaceAll("#", " / "),
  }
}

// Some browsers send compositionend before the Enter that accepts a candidate.
// That keydown can still report IME processing (229) and must not navigate.
export function isCompositionKey(event: KeyboardEvent) {
  return event.isComposing || event.keyCode === 229
}

export function encodable(value: unknown): value is string {
  return typeof value === "string" && !/[\uD800-\uDFFF]/u.test(value)
}

// A copied link is a lookup key only. Always navigate via a known index entry.
export function siteSearchLink(query: string) {
  const input = pastedLink(query)
  if (!/^(?:\/(?!\/)|https?:\/\/)/i.test(input)) return null
  const site = "https://nothing-new.cn"
  const here = typeof location === "undefined" ? site : location.origin
  try {
    const url = new URL(input, here)
    if ((url.origin !== here && url.origin !== site) || url.username || url.password) return null
    const route = decodeURIComponent(url.pathname).replace(/\/$/, "")
    if (!/^\/(?:papers|anime|about|friends|projects|(?:blog|chatter)\/.+)$/.test(route)) return null
    if (route === "/papers" && url.hash.startsWith("#paper=")) {
      const id = new URLSearchParams(url.hash.slice(1)).get("paper")
      if (id) return { route, hash: "#paper=" + encodeURIComponent(id) }
    }
    return { route, hash: url.hash }
  } catch {
    return null
  }
}

export function animeSubjectId(terms: string[]) {
  // A bare number may be a year or part of a title. #42 is an explicit ID.
  if (terms.length !== 1) return null
  const link = siteSearchLink(terms[0])
  if (link?.route === "/anime") {
    const id = link.hash.match(/^#subject=(\d+)$/)
    return id ? Number(id[1]) : null
  }
  // A subject tab keeps the same series ID. A standalone /ep/ link
  // identifies one episode and cannot be resolved from the local shelf.
  const subject =
    terms[0].match(/^#(\d+)\/?(?:[?#].*)?$/) ??
    terms[0].match(
      /^(?:https?:\/\/)?(?:bgm\.tv|bangumi\.tv|chii\.in)\/subject\/(\d+)(?:\/(?:ep|characters|persons|reviews|comments|board))?\/?(?:[?#].*)?$/,
    )
  return subject ? Number(subject[1]) : null
}

// Explain matches on metadata that the card normally omits, without repeating
// terms already visible in the title or byline.
export function matchingDetails(
  terms: string[],
  visible: string,
  details: (string | null | undefined)[],
) {
  if (!terms.length) return ""
  const shown = foldSearchText(visible)
  const hidden = terms.filter((term) => !shown.includes(term))
  if (!hidden.length) return ""
  return details
    .filter((detail) => {
      if (!detail) return false
      const folded = foldSearchText(detail)
      return hidden.some((term) => folded.includes(term))
    })
    .join(" · ")
}

// A quoted phrase may span markup and line breaks within a single block.
export function searchPattern(terms: string[]) {
  const pattern = terms
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .slice(0, 12)
    .map((term) => term.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&").replaceAll(" ", "\\s+"))
    .join("|")
  return pattern ? new RegExp(pattern, "giu") : null
}

const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : null

// A single displayed character can occupy several positions in the search index
// ("ﬃ" becomes "ffi"), or multiple code points can fold into one character.
export function highlightRanges(text: string, matcher: RegExp) {
  const folded = foldSearchText(text)
  const ranges: [number, number][] = []
  let offsets: number[] | undefined
  const needsOffsets = folded.length !== text.length || text.normalize("NFKC") !== text
  for (const match of folded.matchAll(matcher)) {
    if (!offsets && needsOffsets) {
      offsets = []
      for (const part of graphemes?.segment(text) ?? text.matchAll(/.[\p{M}\uFF9E\uFF9F]*/gsu)) {
        const size = foldSearchText("segment" in part ? part.segment : part[0]).length
        for (let i = 0; i < size; i++) offsets.push(part.index)
      }
      offsets.push(text.length)
    }
    const start = offsets?.[match.index] ?? match.index
    let end = match.index + match[0].length
    if (offsets) {
      while (end < offsets.length && offsets[end] === offsets[end - 1]) end++
      end = offsets[end] ?? text.length
    }
    const last = ranges.at(-1)
    // Only overlapping source spans (e.g. two letters in one ligature)
    // are the same hit. Neighbouring words remain individually navigable.
    if (last && last[1] > start) last[1] = Math.max(last[1], end)
    else ranges.push([start, end])
  }
  return ranges
}
