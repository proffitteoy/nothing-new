import { highlightRanges, searchTerms } from "@/lib/search"

// Compile once for the visible result list, not once per title and byline.
export function createHighlighter(query: string | string[]) {
  const pattern = (typeof query === "string" ? searchTerms(query) : [...query])
    .sort((a, b) => b.length - a.length)
    .slice(0, 12)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")
  const matcher = pattern ? new RegExp(pattern, "giu") : null
  return (text: string, mode?: "excerpt" | "title") => {
    if (!matcher) return text
    const parts = []
    let offset = 0
    for (const [start, end] of highlightRanges(text, matcher)) {
      // Keep the full title for assistive technology. A short visual viewport
      // can hide this prefix only when line clamping would hide the match.
      if (!offset && mode === "title" && start > 8) {
        const previous = text.lastIndexOf(" ", start - 2) + 1
        offset = previous > 0 && start - previous <= 11 ? previous : start - 6
        if (/[\uDC00-\uDFFF]/.test(text.charAt(offset))) offset--
        parts.push(
          <span key="prefix" data-title-prefix>
            {text.slice(0, offset)}
          </span>,
        )
      }
      // A compact result has only one line above the mobile keyboard. Preserve
      // the matching name or tag instead of showing the start of a long byline.
      if (!offset && mode === "excerpt" && start > 8) {
        const dot = text.lastIndexOf(" · ", start - 3)
        offset = Math.max(start - 7, dot < 0 ? 0 : dot + 3, text.lastIndexOf("　", start - 1) + 1)
        if (/[\uDC00-\uDFFF]/.test(text.charAt(offset))) offset--
        parts.push("…")
      }
      parts.push(
        text.slice(offset, start),
        <mark className="search-match" key={start}>
          {text.slice(start, end)}
        </mark>,
      )
      offset = end
    }
    return offset ? [...parts, text.slice(offset)] : text
  }
}
