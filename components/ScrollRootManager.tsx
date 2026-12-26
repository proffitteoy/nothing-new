"use client"

import { useEffect, useLayoutEffect, useRef } from "react"
import { usePathname } from "next/navigation"

const DESKTOP_QUERY = "(min-width: 768px)"
const SCROLL_ROOT_ID = "app-scroll-root"
const scrollPositions = new Map<string, number>()

function fragmentTarget(hash: string) {
  if (!hash) return null
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)))
  } catch {
    return null
  }
}

function scrollOffset(root: Window | HTMLElement) {
  return root instanceof Window ? root.scrollY : root.scrollTop
}

function restorePosition(root: Window | HTMLElement, previous?: number) {
  // Unseen excerpts have estimated heights. On return, anchor to the link
  // the reader actually followed, even if the viewport changed in the article.
  const saved = history.state?.noteFolder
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
  } else {
    root.scrollTo({ top: previous ?? 0, behavior: "instant" })
  }
}

// A native fragment navigation creates an entry without App Router state.
// Keep Back working after leaving the page, including for anchors in Quartz HTML.
export function followFragment(hash: string) {
  if (location.hash !== hash) {
    const oldURL = location.href
    history.pushState(null, "", hash)
    window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: location.href }))
  }
  const target = fragmentTarget(hash)
  target?.scrollIntoView({ block: "start" })
  target?.focus({ preventScroll: true })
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
      scrollPositions.set(location.href, desktop.matches ? scrollRoot.scrollTop : window.scrollY)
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
      restorePosition(desktop.matches ? scrollRoot : window, scrollPositions.get(location.href))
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
    if (initial && (!location.hash || !document.getElementById("main-content"))) return

    const desktop = window.matchMedia(DESKTOP_QUERY).matches
    const scrollRoot = desktop ? document.getElementById(SCROLL_ROOT_ID) : window
    if (!scrollRoot) return

    const previous =
      historyPath.current === pathname ? scrollPositions.get(location.href) : undefined
    historyPath.current = ""
    if (!desktop && previous === undefined && !location.hash) return

    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        if (
          document.documentElement.dataset.homeProjectNavigation === "true" &&
          (pathname === "/" || pathname === "/projects")
        )
          return
        restorePosition(scrollRoot, previous)
      })
    })

    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
    }
  }, [pathname])

  return null
}
