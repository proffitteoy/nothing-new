import { useEffectEvent, useLayoutEffect } from "react"
import { pageScroller, scrollOffset } from "@/lib/page-scroll"

// DOM href is absolute even when the attribute was rendered as a relative path.
export function listLink(href?: string) {
  if (!href) return
  return Array.from(
    document.querySelectorAll<HTMLAnchorElement>(".note-collection a, #watching a, #watched a"),
  ).find((link) => link.href === href)
}

export function listField(name: string) {
  const key = CSS.escape(name)
  return document.querySelector<HTMLElement>(
    `main :is(.journal-search input, select)[aria-label="${key}"], main [data-list-field="${key}"]:not(:disabled)`,
  )
}

export function focusListRow(row: HTMLElement, list?: Element | null, selection?: unknown) {
  // On wide screens the graph replaces its mobile toggle.
  if (!row.offsetWidth && row.dataset.listField === "graph-toggle") {
    const canvas = listField("graph-canvas")
    if (canvas?.offsetWidth) row = canvas
  }
  // The same year filter is a native select on small screens and buttons on wide ones.
  if (!row.offsetWidth && list?.matches("nav")) {
    const alternate = list.querySelector<HTMLElement>(
      row instanceof HTMLSelectElement ? 'button[aria-pressed="true"]' : "select",
    )
    if (!alternate?.offsetWidth) return
    row = alternate
  }
  row.focus({ preventScroll: true })
  if (row instanceof HTMLInputElement && Array.isArray(selection)) {
    const [start, end, direction] = selection
    if (Number.isInteger(start) && Number.isInteger(end) && end <= row.value.length)
      row.setSelectionRange(
        start,
        end,
        direction === "backward" || direction === "forward" ? direction : "none",
      )
  }
  const rect = row.getBoundingClientRect()
  const pane = list?.contains(row) ? list.getBoundingClientRect() : undefined
  const root = pageScroller()
  const top = root === window ? 56 : 72
  // Centering a tall excerpt can put the title behind the fixed navbar.
  if (rect.height > innerHeight - top && row.matches(".note-collection > li > a")) {
    root.scrollBy({ top: rect.top - top - 4, behavior: "instant" })
    return
  }
  if (
    (pane && (rect.left < pane.left || rect.right > pane.right)) ||
    rect.top < Math.max(top, pane?.top ?? 0) ||
    rect.bottom > Math.min(innerHeight, pane?.bottom ?? innerHeight)
  )
    row.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" })
}

// A filter can move between a vertical list and a horizontal strip. Scroll
// just that container, leaving the paper and the reader's focus in place.
export function revealListFilter(pane: HTMLElement | null) {
  // A queued resize or toggle must not undo a more recent keyboard move.
  const selected =
    pane?.querySelector<HTMLElement>("button:focus") ??
    pane?.querySelector<HTMLElement>('button[aria-pressed="true"]')
  if (!pane || !selected?.offsetWidth) return
  const row = selected.getBoundingClientRect()
  const bounds = pane.getBoundingClientRect()
  if (row.top < bounds.top || row.bottom > bounds.bottom)
    pane.scrollTop += row.top - bounds.top - (bounds.height - row.height) / 2
  if (row.left < bounds.left || row.right > bounds.right)
    pane.scrollLeft += row.left - bounds.left - (bounds.width - row.width) / 2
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
      if (
        !active?.matches(
          "button[data-paper-id], .anime-scores button, :is(#watched, #watching) :is(a, button), .note-collection > li > a",
        )
      )
        return
      cancelAnimationFrame(resultFrame)
      resultFrame = requestAnimationFrame(() => {
        if (active !== document.activeElement) return
        // A long excerpt can be taller than the landscape viewport.
        const target = active.querySelector(":scope > h3") ?? active
        target.scrollIntoView({ block: "center", behavior: "instant" })
      })
    }
    let selected: Element | null = null
    const track = (event: FocusEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest("main") && !target.closest("dialog"))
        selected = target.closest(
          "[data-paper-id], [data-list-field], #watching a, #watched a, .note-collection a, .journal-search input[aria-label], select[aria-label]",
        )
    }
    const remember = (row: Element | null) => {
      const summary = document.querySelector<HTMLElement>("main details > summary[data-list-field]")
      const journalList = {
        url: location.href,
        filters: snapshot(),
        paper: row?.getAttribute("data-paper-id"),
        field:
          row instanceof HTMLInputElement || row instanceof HTMLSelectElement
            ? row.getAttribute("aria-label")
            : row?.getAttribute("data-list-field"),
        selection:
          row instanceof HTMLInputElement
            ? [row.selectionStart, row.selectionEnd, row.selectionDirection]
            : undefined,
        href: row instanceof HTMLAnchorElement ? row.href : undefined,
        summary: summary?.dataset.listField,
        expanded: summary?.closest("details")?.open,
        top: row?.getBoundingClientRect().top,
        scroll: scrollOffset(),
        inner: document.querySelector("[data-list-scroll]")?.scrollTop,
      }
      history.replaceState({ ...history.state, journalList }, "", location.href)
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
      remember(link.closest(".note-collection") ? link : selected)
    }
    // Adjacent /papers entries may be traversed without a link click. Update only
    // an existing snapshot, after React commits the filters. Coalesce continuous typing.
    let editTimer = 0
    const updatePaper = (event: Event) => {
      const entry = history.state?.journalList
      const target = event.target
      if (
        entry?.url !== location.href ||
        !(target instanceof Element) ||
        !target.closest("main") ||
        target.closest("dialog, a")
      )
        return
      clearTimeout(editTimer)
      editTimer = window.setTimeout(
        () => {
          if (history.state?.journalList === entry) remember(selected)
        },
        event.type === "input" ? 120 : 0,
      )
    }
    let frame = 0
    function restoreList(event?: HashChangeEvent | PopStateEvent) {
      // Back from a search result can return to this list without remounting it.
      if (event instanceof HashChangeEvent && !new URL(event.oldURL).hash.startsWith("#paper="))
        return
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
          // Restore the report or folder directory before measuring the scroll areas.
          const details = saved.summary && listField(saved.summary)?.closest("details")
          if (details) details.open = saved.expanded
          const root = pageScroller()
          if (Number.isFinite(saved.scroll))
            root.scrollTo({ top: saved.scroll, behavior: "instant" })
          const list = document.querySelector("[data-list-scroll]")
          if (list) list.scrollTop = saved.inner ?? 0
          const row = saved.field
            ? listField(saved.field)
            : saved.paper
              ? document.querySelector<HTMLElement>(`[data-paper-id="${CSS.escape(saved.paper)}"]`)
              : listLink(saved.href)
          if (!row) return
          if (!row.closest(".note-collection") || !Number.isFinite(saved.top)) {
            if (document.activeElement !== document.body && !event) return
            // A reader midway through a long report can be far below its toggle.
            if (row.matches("summary")) return row.focus({ preventScroll: true })
            focusListRow(row, row.closest("nav, [data-list-filters]") ?? list, saved.selection)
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
    // Only paper previews leave adjacent lists at the same URL. The anime
    // shelf restores its own per-subject filters on a history traversal.
    if (location.pathname === "/papers") window.addEventListener("popstate", restoreList)
    document.addEventListener("focusin", track)
    document.addEventListener("click", save, true)
    if (location.pathname === "/papers") {
      document.addEventListener("focusin", updatePaper)
      document.addEventListener("input", updatePaper)
      document.addEventListener("click", updatePaper)
    }
    return () => {
      clearTimeout(editTimer)
      document.removeEventListener("focusin", updatePaper)
      document.removeEventListener("input", updatePaper)
      document.removeEventListener("click", updatePaper)
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", alignResult)
      cancelAnimationFrame(resultFrame)
      window.removeEventListener("hashchange", restoreList)
      window.removeEventListener("popstate", restoreList)
      document.removeEventListener("focusin", track)
      document.removeEventListener("click", save, true)
    }
  }, [])
}
