import type { ReadingPosition } from "./notes/reading"

export const DESKTOP_QUERY = "(min-width: 768px)"
export const SCROLL_ROOT_ID = "app-scroll-root"
// Only the entry key goes into browser history. Store offsets and search
// selections in this tab, and live DOM ranges for the mounted article alone.
export type PagePosition = {
  top: number
  horizontal?: Map<number, number>
  reading?: { position: ReadingPosition; width: number; font: string }
  match?: { term: string; index: number; top: number }
  explorer?: { path: string; query: string; limit: number; href: string; top: number }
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
