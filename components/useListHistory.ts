import { useEffectEvent, useLayoutEffect } from "react"
import { pageScroller, scrollOffset } from "@/lib/page-scroll"

// DOM href is absolute even when the attribute was rendered as a relative path.
export function listLink(href?: string) {
  if (!href) return
  return Array.from(
    document.querySelectorAll<HTMLAnchorElement>(".note-collection a, #watching a, #watched a"),
  ).find((link) => link.href === href)
}

export function focusListRow(row: HTMLElement, list?: Element | null) {
  row.focus({ preventScroll: true })
  const rect = row.getBoundingClientRect()
  const pane = list?.contains(row) ? list.getBoundingClientRect() : undefined
  const top = pageScroller() === window ? 56 : 72
  if (
    rect.top < Math.max(top, pane?.top ?? 0) ||
    rect.bottom > Math.min(innerHeight, pane?.bottom ?? innerHeight)
  )
    row.scrollIntoView({ block: "center", behavior: "instant" })
}

// A link in search or the navbar can leave a filtered list too. Store the
// filters on the outgoing history entry, never in the destination URL.
export function useListHistory<T extends object>(filters: T, restore: (saved: T) => void) {
  const snapshot = useEffectEvent(() => filters)
  const apply = useEffectEvent(restore)
  useLayoutEffect(() => {
    // Rotation can move focus between the page and an independently scrolling
    // column. Realign the active result after the responsive layout has settled.
    let resultFrame = 0
    const alignResult = () => {
      const active = document.activeElement
      if (!active?.matches("button[data-paper-id], #watched a, #watching a")) return
      cancelAnimationFrame(resultFrame)
      resultFrame = requestAnimationFrame(() => {
        if (active === document.activeElement)
          active.scrollIntoView({ block: "center", behavior: "instant" })
      })
    }
    let selected: Element | null = null
    const track = (event: FocusEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest("main") && !target.closest("dialog"))
        selected = target.closest(
          "[data-paper-id], #watching a, #watched a, .note-collection a, .journal-search input[aria-label], select[aria-label]",
        )
    }
    const save = (event: MouseEvent) => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link =
        event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]")
      if (
        !link ||
        link.hasAttribute("download") ||
        link.target ||
        link.origin !== location.origin ||
        (link.pathname === location.pathname && !link.hash.startsWith("#paper="))
      )
        return
      const row = link.closest(".note-collection") ? link : selected
      const journalList = {
        url: location.href,
        filters: snapshot(),
        paper: row?.getAttribute("data-paper-id"),
        field:
          row instanceof HTMLInputElement || row instanceof HTMLSelectElement
            ? row.getAttribute("aria-label")
            : undefined,
        selection:
          row instanceof HTMLInputElement
            ? [row.selectionStart, row.selectionEnd, row.selectionDirection]
            : undefined,
        href: row instanceof HTMLAnchorElement ? row.href : undefined,
        top: row?.getBoundingClientRect().top,
        scroll: scrollOffset(),
        inner: document.querySelector("[data-list-scroll]")?.scrollTop,
      }
      history.replaceState({ ...history.state, journalList }, "", location.href)
    }
    let frame = 0
    function restoreList(event?: HashChangeEvent) {
      // Back from a search result can return to this list without remounting it.
      if (event && !new URL(event.oldURL).hash.startsWith("#paper=")) return
      const saved = history.state?.journalList ?? history.state?.noteFolder
      if (
        !saved ||
        (saved.url && saved.url !== location.href) ||
        (saved.filters &&
          Object.entries(snapshot()).some(
            ([key, value]) => typeof saved.filters[key] !== typeof value,
          ))
      )
        return
      const url = location.href
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (url !== location.href) return
        if (saved.filters) apply(saved.filters)
        frame = requestAnimationFrame(() => {
          if (url !== location.href) return
          const root = pageScroller()
          if (Number.isFinite(saved.scroll))
            root.scrollTo({ top: saved.scroll, behavior: "instant" })
          const list = document.querySelector("[data-list-scroll]")
          if (list) list.scrollTop = saved.inner ?? 0
          const row = saved.field
            ? document.querySelector<HTMLElement>(
                `main :is(.journal-search input, select)[aria-label="${CSS.escape(saved.field)}"]`,
              )
            : saved.paper
              ? document.querySelector<HTMLElement>(`[data-paper-id="${CSS.escape(saved.paper)}"]`)
              : listLink(saved.href)
          if (!row) return
          if (!row.closest(".note-collection") || !Number.isFinite(saved.top)) {
            if (document.activeElement !== document.body && !event) return
            focusListRow(row, list)
            if (row instanceof HTMLInputElement && Array.isArray(saved.selection)) {
              const [start, end, direction] = saved.selection
              if (Number.isInteger(start) && Number.isInteger(end) && end <= row.value.length)
                row.setSelectionRange(
                  start,
                  end,
                  direction === "backward" || direction === "forward" ? direction : "none",
                )
            }
            return
          }
          // Visible excerpts can replace their estimated heights on the next paint.
          row.focus({ preventScroll: true })
          const align = () => {
            const rect = row.getBoundingClientRect()
            const top = Math.max(72, Math.min(saved.top, innerHeight - rect.height - 12))
            root.scrollBy({ top: rect.top - top, behavior: "instant" })
          }
          align()
          const offset = scrollOffset(root)
          frame = requestAnimationFrame(() => {
            if (
              url === location.href &&
              document.activeElement === row &&
              scrollOffset(root) === offset
            )
              align()
          })
        })
      })
    }
    restoreList()
    window.addEventListener("resize", alignResult)
    window.addEventListener("hashchange", restoreList)
    document.addEventListener("focusin", track)
    document.addEventListener("click", save, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", alignResult)
      cancelAnimationFrame(resultFrame)
      window.removeEventListener("hashchange", restoreList)
      document.removeEventListener("focusin", track)
      document.removeEventListener("click", save, true)
    }
  }, [])
}
