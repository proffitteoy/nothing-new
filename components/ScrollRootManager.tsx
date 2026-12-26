"use client"

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { usePathname } from "next/navigation"
import { highlightRanges } from "@/lib/search"
import { readingBounds, type ReadingPosition } from "@/lib/notes/reading"

const DESKTOP_QUERY = "(min-width: 768px)"
const SCROLL_ROOT_ID = "app-scroll-root"
// Only the entry key goes into browser history. Store offsets and search
// selections in this tab, and live DOM ranges for the mounted article alone.
type PagePosition = {
  top: number
  reading?: { position: ReadingPosition; width: number; font: string }
  match?: { term: string; index: number; top: number }
}
const scrollPositions = new Map<string, PagePosition>()
type ArticleMatch = { term: string; ranges: Range[]; index: number }
let activeMatch: ArticleMatch | null = null

function subscribeMatch(refresh: () => void) {
  window.addEventListener("note-match", refresh)
  return () => window.removeEventListener("note-match", refresh)
}

export function useArticleMatch() {
  return useSyncExternalStore(
    subscribeMatch,
    () => activeMatch,
    () => null,
  )
}

function clearMatch() {
  CSS.highlights?.delete("note-match")
  if (!activeMatch) return
  const range = activeMatch.ranges[activeMatch.index]
  range.startContainer.parentElement?.closest(".katex")?.removeAttribute("data-note-match")
  const selection = window.getSelection()
  if (selection?.rangeCount && selection.getRangeAt(0) === range) selection.removeAllRanges()
  activeMatch = null
  window.dispatchEvent(new Event("note-match"))
}

function positionKey(): string {
  return history.state?.journalNote ?? location.href
}

function rememberOffset(top: number): PagePosition {
  const key = positionKey()
  const entry = { ...scrollPositions.get(key), top }
  scrollPositions.delete(key)
  scrollPositions.set(key, entry)
  if (scrollPositions.size > 100) scrollPositions.delete(scrollPositions.keys().next().value!)
  return entry
}

export function rememberReadingBlock(article: HTMLElement, position: ReadingPosition) {
  const entry = scrollPositions.get(positionKey())
  if (entry)
    entry.reading = {
      position,
      width: article.clientWidth,
      font: getComputedStyle(article).fontSize,
    }
}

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
  const root = matchMedia(DESKTOP_QUERY).matches ? document.getElementById(SCROLL_ROOT_ID) : window
  const top = root ? scrollOffset(root) : 0
  if (location.href !== destination.href || (typeof target === "string" && (top > 0 || target))) {
    rememberOffset(top)
    history.pushState({ journalNote: String(Date.now()) }, "", href)
  }
  requestAnimationFrame(() => {
    if (location.href !== destination.href) return
    if (!revealMatch(target)) fragmentTarget(location.hash)?.scrollIntoView()
  })
  return true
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
  const pattern = new RegExp(
    term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" ", "\\s+"),
    "gu",
  )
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

function showMatch(match: ArticleMatch, action: "open" | "step" | "restore") {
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
  if (focus) block.focus({ preventScroll: true })
  if (action !== "restore") {
    const root = matchMedia(DESKTOP_QUERY).matches
      ? document.getElementById(SCROLL_ROOT_ID)
      : window
    root?.scrollBy({ top: bounds.top - Math.max(130, innerHeight * 0.36), behavior: "instant" })
    // Repeating a search at the same position creates a new history entry
    // but emits no scroll event. Back must still find the selected passage.
    if (root) {
      const top = scrollOffset(root)
      rememberOffset(top).match = { term, index, top }
    }
  }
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

export function stepArticleMatch(delta: number) {
  if (!activeMatch) return
  const { term, ranges, index } = activeMatch
  clearMatch()
  showMatch({ term, ranges, index: (index + delta + ranges.length) % ranges.length }, "step")
}

export function dismissArticleMatch() {
  if (!activeMatch) return
  const range = activeMatch.ranges[activeMatch.index]
  if (document.activeElement?.closest(".reader-matches")) {
    const parent = range.startContainer.parentElement
    const block = parent?.closest<HTMLElement>(".katex") ?? parent
    block?.focus({ preventScroll: true })
  }
  const entry = scrollPositions.get(positionKey())
  if (entry) delete entry.match
  clearMatch()
}

function revealMatch(term: string | ReadingPosition): boolean {
  const article = document.getElementById("main-content")
  if (!article) return false
  clearMatch()
  const desktop = matchMedia(DESKTOP_QUERY).matches
  const root = desktop ? document.getElementById(SCROLL_ROOT_ID) : window
  if (term === "") {
    root?.scrollTo({ top: 0, behavior: "instant" })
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
    root?.scrollBy({
      top: bounds.top + term.fraction * bounds.height - (desktop ? 128 : 110),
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

function scrollOffset(root: Window | HTMLElement) {
  return root instanceof Window ? root.scrollY : root.scrollTop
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

function restoreArticleMatch(entry?: PagePosition) {
  const article = document.getElementById("main-content")
  if (!article || !entry?.match) return
  const { term, index, top } = entry.match
  // A reader may have continued scrolling after finding the passage.
  showMatch(
    { term, index, ranges: matchRanges(article, term) },
    Math.abs(entry.top - top) < 3 ? "open" : "restore",
  )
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
      document.getElementById("main-content") ? { journalNote: String(Date.now()) } : null,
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
      const entry = scrollPositions.get(key)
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
      history.replaceState({ ...history.state, journalNote: String(Date.now()) }, "", location.href)
    if (initial && (!location.hash || !document.getElementById("main-content"))) return

    const desktop = window.matchMedia(DESKTOP_QUERY).matches
    const scrollRoot = desktop ? document.getElementById(SCROLL_ROOT_ID) : window
    if (!scrollRoot) return

    const previous =
      historyPath.current === pathname ? scrollPositions.get(positionKey()) : undefined
    historyPath.current = ""
    if (!desktop && previous === undefined && !location.hash && !match) return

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
