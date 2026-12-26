"use client"

import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react"
import { usePathname } from "next/navigation"
import type { ReadingPosition } from "@/lib/notes/reading"
import {
  DESKTOP_QUERY,
  SCROLL_ROOT_ID,
  nextHistoryId,
  pageScroller,
  scrollOffset,
  positionKey,
  savedPosition,
  rememberOffset,
  type PagePosition,
} from "@/lib/page-scroll"
import { clearMatch, restoreArticleMatch, revealMatch } from "./notes/article-match"

let pendingMatch: { path: string; target: string | ReadingPosition } | null = null

// Carry a body hit or saved position only through this client navigation.
// The link itself remains shareable and contains no search query.
export function followNoteMatch(href: string, target: string | ReadingPosition) {
  const destination = new URL(href, location.href)
  const path = destination.pathname
  if (path !== location.pathname) {
    pendingMatch = target ? { path, target } : null
    return false
  }
  const top = scrollOffset()
  if (location.href !== destination.href || (typeof target === "string" && (top > 0 || target))) {
    rememberOffset(top)
    history.pushState({ journalNote: nextHistoryId() }, "", href)
  }
  requestAnimationFrame(() => {
    if (location.href !== destination.href) return
    if (!revealMatch(target)) fragmentTarget(location.hash)?.scrollIntoView()
  })
  return true
}

function fragmentTarget(hash: string) {
  if (!hash) return null
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)))
  } catch {
    return null
  }
}

function focusChapter(target: HTMLElement) {
  if (!target.matches("#main-content :is(h1,h2,h3,h4,h5,h6)")) return false
  if (!target.hasAttribute("tabindex")) target.tabIndex = -1
  target.focus({ preventScroll: true })
  return true
}

// A final batch removes its button. If the reader has already moved to
// another control, the next paint must not take focus back from it.
export function focusNewResult(find: () => HTMLElement | null | undefined) {
  const trigger = document.activeElement
  requestAnimationFrame(() => {
    if (
      document.activeElement === trigger ||
      (!trigger?.isConnected && document.activeElement === document.body)
    )
      find()?.focus()
  })
}

function restorePosition(root: Window | HTMLElement, entry?: PagePosition) {
  const previous = entry?.top
  const article = document.getElementById("main-content")
  if (article && entry?.reading) {
    const { position, width, font } = entry.reading
    if (
      (article.clientWidth !== width || getComputedStyle(article).fontSize !== font) &&
      revealMatch(position)
    )
      return
  }
  // Unseen excerpts have estimated heights. On return, anchor to the link
  // the reader actually followed, even if the viewport changed in the article.
  const saved = history.state?.journalList ?? history.state?.noteFolder
  if (previous !== undefined && saved?.href && Number.isFinite(saved.top)) {
    const link = Array.from(
      document.querySelectorAll<HTMLAnchorElement>(".note-collection > li > a"),
    ).find((entry) => entry.href === saved.href)
    if (link) {
      link.focus({ preventScroll: true })
      const align = () => {
        const rect = link.getBoundingClientRect()
        const top = Math.max(72, Math.min(saved.top, innerHeight - rect.height - 12))
        root.scrollBy({ top: rect.top - top, behavior: "instant" })
      }
      align()
      // Visible excerpts replace their estimated heights after the first paint.
      const offset = scrollOffset(root)
      const url = location.href
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (
            url === location.href &&
            document.activeElement === link &&
            scrollOffset(root) === offset
          )
            align()
        }),
      )
      return
    }
  }
  const target = fragmentTarget(location.hash)
  // Filters can move a section such as the friend application. In a note, keep
  // the reader's exact position even if they scrolled past the linked heading.
  if (target && (previous === undefined || !target.closest("#main-content"))) {
    target.scrollIntoView({ block: "start" })
    if (previous === undefined) focusChapter(target)
  } else {
    root.scrollTo({ top: previous ?? 0, behavior: "instant" })
  }
}

// A native fragment navigation creates an entry without App Router state.
// Keep Back working after leaving the page, including for anchors in Quartz HTML.
export function followFragment(hash: string) {
  clearMatch()
  if (location.hash !== hash) {
    const oldURL = location.href
    history.pushState(
      document.getElementById("main-content") ? { journalNote: nextHistoryId() } : null,
      "",
      hash,
    )
    window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: location.href }))
  }
  const target = fragmentTarget(hash)
  target?.scrollIntoView({ block: "start" })
  // Keep keyboard navigation in the chapter after its outline popover closes.
  if (target && !focusChapter(target)) target.focus({ preventScroll: true })
}

// A link in search or the navbar can leave a filtered list too. Store the
// filters on the outgoing history entry, never in the destination URL.
export function useListHistory<T extends object>(filters: T, restore: (saved: T) => void) {
  const snapshot = useEffectEvent(() => filters)
  const apply = useEffectEvent(restore)
  useLayoutEffect(() => {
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
        scroll: matchMedia(DESKTOP_QUERY).matches
          ? document.getElementById(SCROLL_ROOT_ID)?.scrollTop
          : window.scrollY,
        inner: document.querySelector("[data-list-scroll]")?.scrollTop,
      }
      history.replaceState({ ...history.state, journalList }, "", location.href)
    }
    let frame = 0
    function restoreList(event?: HashChangeEvent) {
      // Back from a search result can return to this list without remounting it.
      if (event && !new URL(event.oldURL).hash.startsWith("#paper=")) return
      const saved = history.state?.journalList
      if (
        saved?.url !== location.href ||
        !saved.filters ||
        Object.entries(snapshot()).some(
          ([key, value]) => typeof saved.filters[key] !== typeof value,
        )
      )
        return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (saved.url !== location.href) return
        apply(saved.filters)
        frame = requestAnimationFrame(() => {
          if (saved.url !== location.href) return
          if (event && Number.isFinite(saved.scroll)) {
            const root = matchMedia(DESKTOP_QUERY).matches
              ? document.getElementById(SCROLL_ROOT_ID)
              : window
            root?.scrollTo({ top: saved.scroll, behavior: "instant" })
          }
          const list = document.querySelector("[data-list-scroll]")
          if (list) list.scrollTop = saved.inner ?? 0
          const row = saved.field
            ? document.querySelector<HTMLElement>(
                `main :is(.journal-search input, select)[aria-label="${CSS.escape(saved.field)}"]`,
              )
            : saved.paper
              ? document.querySelector<HTMLElement>(`[data-paper-id="${CSS.escape(saved.paper)}"]`)
              : saved.href &&
                document.querySelector<HTMLElement>(`main a[href="${CSS.escape(saved.href)}"]`)
          if (row && (document.activeElement === document.body || event)) {
            row.focus({ preventScroll: true })
            if (row instanceof HTMLInputElement && Array.isArray(saved.selection)) {
              const [start, end, direction] = saved.selection
              if (Number.isInteger(start) && Number.isInteger(end) && end <= row.value.length)
                row.setSelectionRange(
                  start,
                  end,
                  direction === "backward" || direction === "forward" ? direction : "none",
                )
            }
            const rect = row.getBoundingClientRect()
            const pane = list?.contains(row) ? list.getBoundingClientRect() : undefined
            const top = matchMedia(DESKTOP_QUERY).matches ? 72 : 56
            if (
              rect.top < Math.max(top, pane?.top ?? 0) ||
              rect.bottom > Math.min(innerHeight, pane?.bottom ?? innerHeight)
            )
              row.scrollIntoView({ block: "center", behavior: "instant" })
          }
        })
      })
    }
    restoreList()
    window.addEventListener("hashchange", restoreList)
    document.addEventListener("focusin", track)
    document.addEventListener("click", save, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("hashchange", restoreList)
      document.removeEventListener("focusin", track)
      document.removeEventListener("click", save, true)
    }
  }, [])
}

export default function ScrollRootManager() {
  const pathname = usePathname()
  const displayedPath = useRef("")
  const historyPath = useRef("")

  useEffect(() => {
    const scrollRoot = document.getElementById(SCROLL_ROOT_ID)
    if (!scrollRoot) return

    const previousScrollRestoration = window.history.scrollRestoration
    window.history.scrollRestoration = "manual"

    const desktop = window.matchMedia(DESKTOP_QUERY)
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
    const rememberPosition = (event: Event) => {
      if (desktop.matches !== (event.currentTarget === scrollRoot)) return
      if (displayedPath.current === location.pathname)
        rememberOffset(desktop.matches ? scrollRoot.scrollTop : window.scrollY)
    }

    const navigate = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return
      const link = event.target.closest<HTMLAnchorElement>('a[href^="#"]:not([download], [target])')
      if (!link || !fragmentTarget(link.hash)) return
      event.preventDefault()
      followFragment(link.hash)
    }
    const markHistoryNavigation = () => {
      if (displayedPath.current !== location.pathname) {
        historyPath.current = location.pathname
        return
      }
      if (!document.getElementById("main-content")) return
      clearMatch()
      const key = positionKey()
      const entry = savedPosition()
      restorePosition(desktop.matches ? scrollRoot : window, entry)
      requestAnimationFrame(() => {
        if (key !== positionKey()) return
        const article = document.getElementById("main-content")
        restoreArticleMatch(entry)
        const active = document.activeElement
        if (!article || !active || !article.contains(active)) return
        const bounds = active.getBoundingClientRect()
        if (bounds.bottom < 100 || bounds.top >= innerHeight)
          (fragmentTarget(location.hash) ?? article).focus({ preventScroll: true })
      })
    }

    window.addEventListener("click", navigate)
    window.addEventListener("resize", alignResult)
    scrollRoot.addEventListener("scroll", rememberPosition, { passive: true })
    window.addEventListener("scroll", rememberPosition, { passive: true })
    // Keep one listener across routes so even a quick Back is marked before layout runs.
    window.addEventListener("popstate", markHistoryNavigation, true)

    return () => {
      window.removeEventListener("click", navigate)
      window.removeEventListener("resize", alignResult)
      cancelAnimationFrame(resultFrame)
      scrollRoot.removeEventListener("scroll", rememberPosition)
      window.removeEventListener("scroll", rememberPosition)
      window.removeEventListener("popstate", markHistoryNavigation, true)
      window.history.scrollRestoration = previousScrollRestoration
    }
  }, [])

  useLayoutEffect(() => {
    const initial = !displayedPath.current
    displayedPath.current = pathname
    const match = pendingMatch
    pendingMatch = null
    clearMatch()
    if (document.getElementById("main-content") && !history.state?.journalNote)
      history.replaceState({ ...history.state, journalNote: nextHistoryId() }, "", location.href)
    if (initial && (!location.hash || !document.getElementById("main-content"))) return

    const scrollRoot = pageScroller()

    const previous = historyPath.current === pathname ? savedPosition() : undefined
    historyPath.current = ""
    if (scrollRoot === window && previous === undefined && !location.hash && !match) return

    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        if (
          document.documentElement.dataset.homeProjectNavigation === "true" &&
          (pathname === "/" || pathname === "/projects")
        )
          return
        if (match?.path === location.pathname && revealMatch(match.target)) {
          // KaTeX fonts can change the height of every formula above this block.
          // Re-align once, provided the user hasn't moved on in the meantime.
          if (document.fonts.status === "loading") {
            const original = location.href
            const focused = document.activeElement
            const top = scrollOffset(scrollRoot)
            void document.fonts.ready.then(() => {
              if (
                secondFrame &&
                location.href === original &&
                focused === document.activeElement &&
                scrollOffset(scrollRoot) === top
              )
                revealMatch(match.target)
            })
          }
          return
        }
        restorePosition(scrollRoot, previous)
        restoreArticleMatch(previous)
      })
    })

    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
      secondFrame = 0
    }
  }, [pathname])

  return null
}
