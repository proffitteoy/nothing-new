"use client"

import { useEffect, useLayoutEffect, useRef } from "react"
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
import { readingPanes, restoreCodeWrapping } from "./notes/article"

let pendingMatch: { path: string; target: string | ReadingPosition } | null = null

// Following a result or chapter keeps the current layout. Later edits belong
// only to the new history entry, even though both entries share one article.
function pushNoteHistory(href: string) {
  const previous = rememberOffset(scrollOffset())
  history.pushState({ journalNote: nextHistoryId() }, "", href)
  const next = rememberOffset(previous.top)
  if (previous.wrappedCode?.size) next.wrappedCode = new Set(previous.wrappedCode)
  if (previous.horizontal?.size) next.horizontal = new Map(previous.horizontal)
}

// Carry a body hit or saved position only through this client navigation.
// The link itself remains shareable and contains no search query.
export function followNoteMatch(href: string, target: string | ReadingPosition) {
  const destination = new URL(href, location.href)
  const path = destination.pathname
  if (path !== location.pathname) {
    pendingMatch = target ? { path, target } : null
    return false
  }
  if (
    location.href !== destination.href ||
    // Resuming an unheaded note dismisses the hit at the same URL.
    // Back should still be able to return to the highlighted passage.
    (typeof target !== "string" && savedPosition()?.match) ||
    (typeof target === "string" && (scrollOffset() > 0 || target))
  )
    pushNoteHistory(href)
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

function restorePosition(root: Window | HTMLElement, entry?: PagePosition, sameArticle = false) {
  const previous = entry?.top
  const article = document.getElementById("main-content")
  if (article && (sameArticle || entry?.horizontal?.size)) {
    if (sameArticle) restoreCodeWrapping(article)
    const panes = article.querySelectorAll<HTMLElement>(readingPanes)
    // Same-page history reuses the live table. A missing offset means the
    // reader was at the first column before following the search result.
    panes.forEach((pane, index) => {
      const left = entry?.horizontal?.get(index) ?? 0
      if (pane.scrollLeft !== left) pane.scrollLeft = left
    })
  }
  if (article && entry?.reading) {
    const { position, width, font } = entry.reading
    if (
      (article.clientWidth !== width || getComputedStyle(article).fontSize !== font) &&
      revealMatch(position)
    )
      return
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
    if (document.getElementById("main-content")) pushNoteHistory(hash)
    else history.pushState(null, "", hash)
    window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: location.href }))
  }
  const target = fragmentTarget(hash)
  target?.scrollIntoView({ block: "start" })
  // Keep keyboard navigation in the chapter after its outline popover closes.
  if (target && !focusChapter(target)) target.focus({ preventScroll: true })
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
      restorePosition(desktop.matches ? scrollRoot : window, entry, true)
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
    scrollRoot.addEventListener("scroll", rememberPosition, { passive: true })
    window.addEventListener("scroll", rememberPosition, { passive: true })
    // Keep one listener across routes so even a quick Back is marked before layout runs.
    window.addEventListener("popstate", markHistoryNavigation, true)

    return () => {
      window.removeEventListener("click", navigate)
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
        // The list restores its own scroll only after its filters have rendered.
        if (history.state?.journalList?.url === location.href || history.state?.noteFolder) return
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
