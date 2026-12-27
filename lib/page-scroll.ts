import type { ReadingPosition } from "./notes/reading"

export const DESKTOP_QUERY = "(min-width: 768px)"
export const SCROLL_ROOT_ID = "app-scroll-root"
// Only the entry key goes into browser history. Store offsets and search
// selections in this tab, and live DOM ranges for the mounted article alone.
export type PagePosition = {
  top: number
  horizontal?: Map<number, number>
  wrappedCode?: Set<number>
  reading?: { position: ReadingPosition; width: number; font: string }
  match?: { term: string; index: number; top: number }
  explorer?: {
    path: string
    query: string
    limit: number
    href: string
    top: number
    folders?: string[]
    treeTop?: number
  }
}
const scrollPositions = new Map<string, PagePosition>()

export function pageScroller(): Window | HTMLElement {
  return matchMedia(DESKTOP_QUERY).matches
    ? (document.getElementById(SCROLL_ROOT_ID) ?? window)
    : window
}

export function scrollOffset(root = pageScroller()) {
  return root instanceof Window ? root.scrollY : root.scrollTop
}

// Preview controls sit outside their scrollable content. Leave some overlap
// between pages so the reader can pick up the last visible line.
export function scrollPreview(pane: HTMLElement, key: string) {
  const page = Math.max(40, pane.clientHeight - 48)
  let top = pane.scrollTop
  if (key === "Home") top = 0
  else if (key === "End") top = pane.scrollHeight
  else if (key === "ArrowUp") top -= 40
  else if (key === "ArrowDown") top += 40
  else if (key === "PageUp") top -= page
  else if (key === "PageDown") top += page
  else return false
  pane.scrollTo({ top, behavior: "instant" })
  return true
}

// Multiple pushState calls can occur within the same millisecond.
let sequence = 0
export function nextHistoryId() {
  return performance.timeOrigin + "-" + ++sequence
}

export function positionKey(): string {
  const key = history.state?.journalNote
  return typeof key === "string" ? key : location.href
}

export function savedPosition() {
  return scrollPositions.get(positionKey())
}

export function rememberOffset(top: number): PagePosition {
  const key = positionKey()
  const entry = { ...scrollPositions.get(key), top }
  scrollPositions.delete(key)
  scrollPositions.set(key, entry)
  if (scrollPositions.size > 100) scrollPositions.delete(scrollPositions.keys().next().value!)
  return entry
}

export function rememberReadingBlock(article: HTMLElement, position: ReadingPosition) {
  const entry = savedPosition()
  if (entry)
    entry.reading = {
      position,
      width: article.clientWidth,
      font: getComputedStyle(article).fontSize,
    }
}
