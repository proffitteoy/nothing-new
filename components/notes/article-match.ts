import { useEffect, useSyncExternalStore } from "react"
import { highlightRanges, searchPattern } from "@/lib/search"
import { readingBounds, readingMarker, type ReadingPosition } from "@/lib/notes/reading"
import {
  pageScroller,
  scrollOffset,
  rememberOffset,
  savedPosition,
  type PagePosition,
} from "@/lib/page-scroll"

// Live ranges belong to the mounted article. History stores only a term and ordinal.
type ArticleMatch = { term: string; ranges: Range[]; index: number; resumeHorizontal?: boolean }
let activeMatch: ArticleMatch | null = null

function subscribeMatch(refresh: () => void) {
  window.addEventListener("note-match", refresh)
  return () => window.removeEventListener("note-match", refresh)
}

export function useArticleMatch() {
  const match = useSyncExternalStore(
    subscribeMatch,
    () => activeMatch,
    () => null,
  )
  // A hit in a long line of code or a table can still be outside the
  // horizontal viewport after the article has scrolled to the correct line.
  useEffect(() => {
    const range = match?.ranges[match.index]
    const parent = range?.startContainer.parentElement
    const pane = parent?.closest<HTMLElement>(".table-container, pre > code")
    if (!range || !parent || !pane) return
    const hit = parent?.closest(".katex") ?? range
    // The first ResizeObserver delivery after Back is not a resize. Respect
    // the column the reader moved to after finding the highlighted cell.
    let restoredWidth = match?.resumeHorizontal ? pane.clientWidth : 0
    const observer = new ResizeObserver(() => {
      if (restoredWidth && pane.clientWidth === restoredWidth) return
      restoredWidth = 0
      if (pane.scrollWidth <= pane.clientWidth) return
      const rect = hit.getBoundingClientRect()
      const bounds = pane.getBoundingClientRect()
      const label = pane.hasAttribute("data-pin-label") && parent.closest("tr")?.firstElementChild
      if (label && label.contains(parent)) {
        pane.scrollLeft = 0
        return
      }
      const left = label ? label.getBoundingClientRect().right : bounds.left
      if (rect.left >= left && rect.right <= bounds.right) return
      const inset = Math.max(0, (bounds.right - left - rect.width) / 2)
      pane.scrollBy({ left: rect.left - left - inset, behavior: "instant" })
    })
    observer.observe(pane)
    return () => observer.disconnect()
  }, [match])
  return match
}

export function clearMatch() {
  CSS.highlights?.delete("note-match")
  if (!activeMatch) return
  const range = activeMatch.ranges[activeMatch.index]
  range.startContainer.parentElement?.closest(".katex")?.removeAttribute("data-note-match")
  const selection = window.getSelection()
  if (selection?.rangeCount && selection.getRangeAt(0) === range) selection.removeAllRanges()
  activeMatch = null
  window.dispatchEvent(new Event("note-match"))
}

// The index sees a continuous word across emphasis, links and syntax tokens.
// Group only adjacent text within a block, keeping the original DOM untouched.
function* textRuns(article: HTMLElement) {
  const walker = document.createTreeWalker(
    article,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT
        return node.matches(".katex-html, [data-code-tools], script, style")
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP
      },
    },
  )
  let block: Element | null = null
  let run: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement
    if (!(node instanceof Text) || !parent) continue
    // The searchable text of an equation is its original TeX annotation.
    const owner = parent.closest(
      ".katex, p, li, td, th, pre, blockquote, h1, h2, h3, h4, h5, h6, div",
    )
    if (owner?.classList.contains("katex") && parent.localName !== "annotation") continue
    if (owner !== block && run.length) {
      yield run
      run = []
    }
    block = owner
    run.push(node)
  }
  if (run.length) yield run
}

function matchRanges(article: HTMLElement, term: string) {
  const pattern = searchPattern([term])
  if (!pattern) return []
  const ranges: Range[] = []
  for (const nodes of textRuns(article)) {
    const hits = highlightRanges(nodes.map((node) => node.data).join(""), pattern)
    for (const hit of hits) {
      const range = new Range()
      let offset = 0
      for (const node of nodes) {
        const end = offset + node.length
        if (offset <= hit[0] && hit[0] < end) range.setStart(node, hit[0] - offset)
        if (hit[1] <= end) {
          range.setEnd(node, hit[1] - offset)
          break
        }
        offset = end
      }
      const math = range.startContainer.parentElement?.closest(".katex")
      // Count each typeset expression once, even if its TeX contains repeated commands.
      if ((math ?? range).getBoundingClientRect().height) ranges.push(range)
      if (math) break
    }
  }
  return ranges
}

function showMatch(match: ArticleMatch, action: "open" | "step" | "restore" | "resize") {
  const { ranges, index, term } = match
  const range = ranges[index]
  const parent = range?.startContainer.parentElement
  if (!parent?.isConnected) return false
  const math = parent.closest<HTMLElement>(".katex")
  const block = math ?? parent
  const bounds = (math ?? range).getBoundingClientRect()
  if (!bounds.height) return false
  if (!block.hasAttribute("tabindex") && block.tabIndex < 0) block.tabIndex = -1
  const focus =
    action === "open" ||
    (action === "restore"
      ? bounds.bottom > 100 && bounds.top < innerHeight
      : !document.activeElement?.closest(".reader-matches"))
  if (focus && action !== "resize") block.focus({ preventScroll: true })
  if (action !== "restore") {
    const root = pageScroller()
    root.scrollBy({ top: bounds.top - Math.max(130, innerHeight * 0.36), behavior: "instant" })
    // Repeating a search at the same position creates a new history entry
    // but emits no scroll event. Back must still find the selected passage.
    const top = scrollOffset(root)
    rememberOffset(top).match = { term, index, top }
  }
  if (action === "resize") return true
  if (math) {
    math.setAttribute("data-note-match", "")
  } else if (CSS.highlights && typeof Highlight !== "undefined") {
    CSS.highlights.set("note-match", new Highlight(range))
  } else {
    const selection = window.getSelection()
    if (selection?.isCollapsed) {
      selection.removeAllRanges()
      selection.addRange(range)
    }
  }
  activeMatch = match
  window.dispatchEvent(new Event("note-match"))
  return true
}

// On rotation or a type change, follow the selected occurrence only until
// the reader scrolls away. Keep the active control and the existing range.
export function realignArticleMatch() {
  if (!activeMatch) return false
  const entry = savedPosition()
  if (!entry?.match || Math.abs(entry.top - entry.match.top) >= 3) return false
  return showMatch(activeMatch, "resize")
}

export function stepArticleMatch(delta: number) {
  if (!activeMatch) return
  const { term, ranges, index } = activeMatch
  clearMatch()
  showMatch({ term, ranges, index: (index + delta + ranges.length) % ranges.length }, "step")
}

export function dismissArticleMatch() {
  if (!activeMatch) return
  const range = activeMatch.ranges[activeMatch.index]
  const parent = range.startContainer.parentElement
  const math = parent?.closest<HTMLElement>(".katex")
  const block = math ?? parent
  const focused = document.activeElement
  if (block && (focused === block || focused?.closest(".reader-matches"))) {
    // Tab should continue from the paragraph the reader reached, even if
    // the original match has scrolled several screens out of view.
    const marker = readingMarker(pageScroller())
    const hit = (math ?? range).getBoundingClientRect()
    let target = block
    if (hit.bottom <= marker || hit.top >= innerHeight) {
      const article = block.closest("#main-content")
      for (const el of article?.children ?? []) {
        if (!(el instanceof HTMLElement)) continue
        const rect = el.getBoundingClientRect()
        if (rect.bottom <= marker || !rect.height) continue
        if (rect.top < innerHeight) target = el
        break
      }
    }
    if (!target.hasAttribute("tabindex") && target.tabIndex < 0) target.tabIndex = -1
    target.focus({ preventScroll: true })
  }
  const entry = savedPosition()
  if (entry) delete entry.match
  clearMatch()
}

export function revealMatch(term: string | ReadingPosition): boolean {
  const article = document.getElementById("main-content")
  if (!article) return false
  clearMatch()
  const root = pageScroller()
  if (term === "") {
    root.scrollTo({ top: 0, behavior: "instant" })
    const title = document.querySelector<HTMLElement>(".journal-entry-head h1")
    if (title) {
      title.tabIndex = -1
      title.focus({ preventScroll: true })
    }
    return true
  }
  if (typeof term !== "string") {
    const block = article.children[term.block]
    const bounds = block && readingBounds(block)
    if (!bounds?.height) return false
    root.scrollBy({
      top: bounds.top + term.fraction * bounds.height - readingMarker(root),
      behavior: "instant",
    })
    article.focus({ preventScroll: true })
    return true
  }
  const ranges = matchRanges(article, term)
  if (ranges.length) return showMatch({ term, ranges, index: 0 }, "open")
  // Index whitespace can also span separate paragraphs. Never highlight
  // across unrelated blocks if the exact phrase isn't present in one.
  if (term.includes(" ")) return revealMatch(term.split(" ").sort((a, b) => b.length - a.length)[0])
  return false
}

export function restoreArticleMatch(entry?: PagePosition) {
  const article = document.getElementById("main-content")
  if (!article || !entry?.match) return
  const { term, index, top } = entry.match
  const resumeHorizontal =
    !!entry.horizontal && (!entry.reading || entry.reading.width === article.clientWidth)
  // A reader may have continued scrolling after finding the passage.
  showMatch(
    { term, index, ranges: matchRanges(article, term), resumeHorizontal },
    Math.abs(entry.top - top) < 3 ? "open" : "restore",
  )
}
