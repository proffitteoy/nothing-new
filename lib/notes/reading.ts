import { encodable } from "../search"

const historyKey = "journal-read-v1"
export type ReadingPosition = { block: number; fraction: number; percent: number }

// The reading line sits below the sticky tools on each layout.
export function readingMarker(scroller: Window | HTMLElement) {
  return scroller === window ? 110 : 128
}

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
