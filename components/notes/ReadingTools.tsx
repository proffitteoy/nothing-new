"use client"

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import {
  BookOpen,
  Columns2,
  Link2,
  Check,
  ALargeSmall,
  Minus,
  Plus,
  List,
  Search,
  ChevronUp,
  ChevronDown,
  X,
} from "lucide-react"
import {
  dismissArticleMatch,
  realignArticleMatch,
  stepArticleMatch,
  useArticleMatch,
} from "./article-match"
import { pageScroller, rememberReadingBlock, SCROLL_ROOT_ID } from "@/lib/page-scroll"
import NoteViewer from "./NoteViewer"
import { enhanceArticle } from "./article"
import { readingBounds, readingMarker, saveTrail } from "@/lib/notes/reading"
import {
  foldSearchText,
  isCompositionKey,
  searchTerms,
  siteSearchLink,
  wikiLink,
} from "@/lib/search"
import type { NoteTocEntry } from "@/lib/notes/types"

function showCurrentChapter(pane: HTMLElement) {
  const link = pane.querySelector<HTMLElement>('[data-outline] a[aria-current="location"]')
  const top = parseFloat(getComputedStyle(pane).scrollPaddingTop) || 0
  pane.scrollTop = link ? link.offsetTop - Math.max(top, pane.clientHeight / 3) : 0
}

export function NoteOutline({
  entries,
  route,
  title,
}: {
  entries: NoteTocEntry[]
  route: string
  title: string
}) {
  const field = useRef<HTMLInputElement>(null)
  const outline = useRef<HTMLOListElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [query, setQuery] = useState("")
  const terms = searchTerms(query)
  const phrase = terms.join(" ")
  const wiki = wikiLink(phrase)
  const sameNote =
    !wiki?.note ||
    foldSearchText(title) === wiki.note ||
    foldSearchText(route).endsWith(wiki.suffix)
  const link = siteSearchLink(query)
  const hash = link?.route === route ? link.hash : query.trim().startsWith("#") ? query.trim() : ""
  let chapter = ""
  if (hash) {
    try {
      chapter = decodeURIComponent(hash.slice(1))
    } catch {
      // A partial escape during typing is still a text query.
    }
  }
  const parents: string[] = []
  // Repeated headings such as “工程应用” are distinct under different chapters.
  // A parent term can narrow a match, but should not return the entire subtree.
  const paths = terms.length
    ? entries.map(({ text, depth, slug }) => {
        parents.length = depth
        const path = parents.filter(Boolean).join(" / ")
        parents.push(text)
        if (chapter) return slug === chapter ? path : null
        const label = foldSearchText(text)
        const group = foldSearchText(path)
        if (wiki)
          return sameNote &&
            (wiki.path === label ||
              wiki.path === group + " / " + label ||
              wiki.heading === foldSearchText(slug))
            ? path
            : null
        if (group && phrase === group + " / " + label) return path
        return terms.some((t) => label.includes(t)) &&
          terms.every((t) => label.includes(t) || group.includes(t))
          ? path
          : null
      })
    : []
  const count = paths.filter((path) => path !== null).length
  useLayoutEffect(() => {
    // Clearing the filter unhides the current chapter in this render.
    if (!field.current || document.activeElement !== field.current) return
    const pane = field.current.closest<HTMLElement>("#reader-outline,aside > div")
    if (!pane) return
    if (query) pane.scrollTop = 0
    else showCurrentChapter(pane)
  }, [query])
  useEffect(() => {
    const menu = outline.current?.closest<HTMLElement>("[popover]")
    if (!menu || entries.length <= 5) return
    const viewport = window.visualViewport
    // Phone keyboards can pan the visual viewport without resizing the page.
    const fit = () => {
      if (!viewport || viewport.scale !== 1) return
      menu.style.top = viewport.offsetTop + viewport.height / 2 + "px"
      menu.style.setProperty("--outline-height", viewport.height + "px")
      menu.toggleAttribute("data-compact", viewport.height < 260)
      const active = document.activeElement
      if (active instanceof HTMLAnchorElement && menu.contains(active))
        active.scrollIntoView({ block: "nearest", behavior: "instant" })
      // Wrapping and short screens can make even a medium outline scroll.
      // Keep the field until close, including when a filter leaves one link.
      if (entries.length <= 14 && menu.scrollHeight > menu.clientHeight + 1) setOverflow(true)
    }
    const release = () => {
      viewport?.removeEventListener("resize", fit)
      viewport?.removeEventListener("scroll", fit)
      menu.style.removeProperty("top")
      menu.style.removeProperty("--outline-height")
      menu.removeAttribute("data-compact")
    }
    const toggle = () => {
      if (menu.matches(":popover-open")) {
        fit()
        viewport?.addEventListener("resize", fit)
        viewport?.addEventListener("scroll", fit)
      } else {
        release()
        setQuery("")
        setOverflow(false)
      }
    }
    menu.addEventListener("toggle", toggle)
    return () => {
      release()
      menu.removeEventListener("toggle", toggle)
    }
  }, [entries.length])
  return (
    <>
      {/* Fourteen 46px links fit in the largest outline. */}
      {(entries.length > 14 || overflow) && (
        <div className="outline-search">
          <Search size={16} aria-hidden />
          <input
            ref={field}
            type="search"
            aria-label="筛选本页目录"
            autoComplete="off"
            placeholder="查找章节"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (
                isCompositionKey(event.nativeEvent) ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                event.shiftKey
              )
                return
              if (event.key === "Escape" && query) {
                event.preventDefault()
                event.stopPropagation()
                setQuery("")
                return
              }
              if (event.key !== "Enter" && event.key !== "ArrowDown" && event.key !== "ArrowUp")
                return
              event.preventDefault()
              const links = event.currentTarget
                .closest("nav")
                ?.querySelectorAll<HTMLAnchorElement>("[data-outline] li:not([hidden]) a")
              if (!links?.length) return
              if (event.key === "Enter") links[0].click()
              else links[event.key === "ArrowUp" ? links.length - 1 : 0].focus()
            }}
          />
          <span role="status">{terms.length ? (count ? count + " 节" : "没有匹配") : ""}</span>
        </div>
      )}
      <ol
        ref={outline}
        data-outline
        className="space-y-2 text-sm leading-6 text-[var(--site-muted)] [overflow-wrap:anywhere]"
        onKeyDown={(event) => {
          if (
            !(event.target instanceof HTMLAnchorElement) ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            isCompositionKey(event.nativeEvent)
          )
            return
          if (event.key === "Escape" && field.current) {
            event.preventDefault()
            field.current.focus({ preventScroll: true })
            return
          }
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
          const links = Array.from(
            event.currentTarget.querySelectorAll<HTMLAnchorElement>("li:not([hidden]) a"),
          )
          const index = links.indexOf(event.target)
          let next = index + (event.key === "ArrowDown" ? 1 : -1)
          if (event.key === "Home") next = 0
          if (event.key === "End") next = links.length - 1
          event.preventDefault()
          const link = links[next]
          if (link) {
            link.focus({ preventScroll: true })
            link.scrollIntoView({ block: "nearest", behavior: "instant" })
          } else field.current?.focus({ preventScroll: true })
        }}
      >
        {entries.map((entry, i) => (
          <li
            key={entry.slug}
            hidden={paths[i] === null}
            style={{ paddingLeft: terms.length ? 0 : entry.depth * 7 }}
          >
            <a
              className="hover:text-[var(--site-accent)] hover:underline"
              href={`#${entry.slug}`}
              aria-label={
                entry.parent
                  ? entry.parent + " / " + entry.text
                  : entry.mathHtml
                    ? entry.text
                    : undefined
              }
            >
              {paths[i] && <small className="outline-parent">{paths[i]}</small>}
              {entry.mathHtml ? (
                <span
                  className="quartz-note contents!"
                  dangerouslySetInnerHTML={{ __html: entry.mathHtml }}
                />
              ) : (
                entry.text
              )}
            </a>
          </li>
        ))}
      </ol>
    </>
  )
}

// Read each expression only once instead of combining MathML, TeX and visual glyphs.
function chapterLabel(heading: HTMLElement) {
  if (!heading.querySelector(".katex-mathml")) return heading.innerText
  const copy = heading.cloneNode(true) as HTMLElement
  for (const math of copy.querySelectorAll(".katex")) {
    const tex = math.querySelector("annotation")?.textContent
    if (tex) math.replaceWith(tex)
  }
  return copy.textContent?.trim() ?? ""
}

// A single outer block can contain many screens of proof steps or board photos.
// Reuse the last visible line even when the type popover obscures it.
function alignLine(line?: { element: Element; fraction: number }) {
  if (realignArticleMatch() || !line?.element.isConnected) return
  const scroller = pageScroller()
  const block = line.element.getBoundingClientRect()
  const top = block.top + line.fraction * block.height - readingMarker(scroller)
  scroller.scrollBy({ top, behavior: "instant" })
}

export default function ReadingTools({ route, children }: { route: string; children: ReactNode }) {
  const tools = useRef<HTMLDivElement>(null)
  const match = useArticleMatch()
  const [focus, setFocus] = useState(false)
  const [size, setSize] = useState(0)
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState("")
  const copyRequest = useRef(0)
  const anchor = useRef("")
  const line = useRef<{ element: Element; fraction: number } | undefined>(undefined)
  const timer = useRef(0)
  const copyButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const article = tools.current
      ?.closest(".note-native-shell")
      ?.querySelector<HTMLElement>("#main-content")
    if (article) return enhanceArticle(article)
  }, [route])
  function change(next: boolean, step: number) {
    const shell = tools.current?.closest<HTMLElement>(".note-native-shell")
    if (!shell) return
    const leavingFocus = !next && shell.hasAttribute("data-reading")
    shell.toggleAttribute("data-reading", next)
    shell.style.setProperty("--reader-size", step + "px")
    alignLine(line.current)
    if (leavingFocus) {
      // A chapter may have changed while the sidebar had no layout.
      const pane = shell.querySelector("aside [data-outline]")?.closest<HTMLElement>("aside>div")
      if (
        pane?.clientHeight &&
        !pane.querySelector(".outline-search input:not(:placeholder-shown)")
      )
        showCurrentChapter(pane)
    }
    setFocus(next)
    setSize(step)
    try {
      sessionStorage.setItem("journal-type", String(step))
    } catch {}
  }
  // Restore the type size before the scroll manager aligns a deep link.
  // A late reflow can otherwise move the chapter several screens away.
  useLayoutEffect(() => {
    const shell = tools.current!.closest<HTMLElement>(".note-native-shell")!
    try {
      const step = Number(sessionStorage.getItem("journal-type"))
      if ([-2, 2, 4, 6].includes(step)) {
        shell.style.setProperty("--reader-size", step + "px")
        const frame = requestAnimationFrame(() => setSize(step))
        return () => cancelAnimationFrame(frame)
      }
    } catch {}
  }, [route])
  useEffect(() => {
    const shell = tools.current!.closest<HTMLElement>(".note-native-shell")!
    const article = shell.querySelector<HTMLElement>("#main-content")!
    const bar = tools.current!.querySelector<HTMLElement>("[role=progressbar]")!
    const progress = tools.current!.querySelector<HTMLElement>("[data-percent]")!
    const root = document.getElementById(SCROLL_ROOT_ID)!
    const headings = Array.from(
      article.querySelectorAll<HTMLElement>("h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]"),
    )
    const links = Array.from(
      shell.querySelectorAll<HTMLAnchorElement>("[data-outline] a[href^='#']"),
    )
    let frame = 0
    let active: string | undefined
    let label = ""
    let saved: string | undefined
    let saveTimer = 0
    let movement = ""
    const blocks = Array.from(article.children)
    let width = window.innerWidth
    let height = window.innerHeight
    function measure() {
      frame = 0
      // Switching between the window and desktop scroller resets both offsets.
      // Carry the paragraph under the toolbar across reflow, including rotation.
      const marker = readingMarker(pageScroller())
      if (width !== window.innerWidth) alignLine(line.current)
      else if (height !== window.innerHeight) realignArticleMatch()
      width = window.innerWidth
      height = window.innerHeight
      const rect = article.getBoundingClientRect()
      const atLine = document.elementFromPoint(rect.left + rect.width / 2, marker)
      if (atLine && article.contains(atLine)) {
        const element =
          atLine.closest(".katex-display,img,p,li,h1,h2,h3,h4,h5,h6,pre,blockquote,tr,table") ??
          atLine
        const block = element.getBoundingClientRect()
        line.current = { element, fraction: (marker - block.top) / Math.max(1, block.height) }
      } else if (rect.top > marker || rect.bottom <= marker) line.current = undefined
      const fits = rect.height <= window.innerHeight - marker
      const percent = fits
        ? Number(rect.bottom <= window.innerHeight)
        : Math.min(
            1,
            Math.max(0, (marker - rect.top) / (rect.height - window.innerHeight + marker)),
          )
      bar.style.transform = "scaleX(" + percent + ")"
      const value = String(Math.round(percent * 100))
      if (bar.getAttribute("aria-valuenow") !== value) {
        bar.setAttribute("aria-valuenow", value)
        progress.textContent = value + "%"
      }
      // At the end of a note a short section cannot reach the sticky toolbar.
      const atEnd = rect.top < marker && rect.bottom <= window.innerHeight + 1
      const requested = atEnd && links.find((link) => link.hash === location.hash)
      const heading =
        (requested &&
          headings.find(
            (h) =>
              "#" + h.id === requested.getAttribute("href") &&
              h.getBoundingClientRect().top >= marker - 2,
          )) ||
        headings.findLast((h) => h.getBoundingClientRect().top < (atEnd ? window.innerHeight : 146))
      anchor.current = heading?.id ?? ""
      if (active !== anchor.current) {
        active = anchor.current
        // A pending permission or a selected fallback URL belongs to the
        // previous chapter, even if the reader scrolls back to it later.
        copyRequest.current++
        if (tools.current?.querySelector(":scope > input:focus"))
          copyButton.current?.focus({ preventScroll: true })
        if (timer.current) {
          window.clearTimeout(timer.current)
          timer.current = 0
          setCopied(false)
        }
        const name = tools.current?.querySelector<HTMLElement>("[data-section]")
        const outline = heading && links.find((link) => link.getAttribute("href") === "#" + active)
        label = outline?.getAttribute("aria-label") ?? (heading ? chapterLabel(heading) : "")
        if (name) {
          name.textContent = label || (children ? "本页目录" : "")
          name.title = label
        }
        for (const link of links) {
          if (link.getAttribute("href") === "#" + active) {
            link.setAttribute("aria-current", "location")
            const pane = link.closest<HTMLElement>("aside>div")
            if (
              pane &&
              !link.closest("[hidden]") &&
              !pane.querySelector(".outline-search input:not(:placeholder-shown)")
            ) {
              const delta = link.getBoundingClientRect().top - pane.getBoundingClientRect().top
              const top = parseFloat(getComputedStyle(pane).scrollPaddingTop) || 0
              if (delta < top || delta > pane.clientHeight - link.offsetHeight)
                pane.scrollTop += delta - Math.max(top, pane.clientHeight / 3)
            }
          } else link.removeAttribute("aria-current")
        }
      }
      // Resizing the screen (including keyboard dismissal) is not new reading.
      // Do not recreate a recent entry that the reader has just cleared.
      if (!movement) return
      const settled = movement !== "scroll"
      movement = ""
      window.clearTimeout(saveTimer)
      // A leaving route can report a zero-size article. Only save when the
      // reading line is actually inside this article, including its first block.
      if (rect.top < marker && rect.bottom > marker && !document.querySelector("dialog[open]")) {
        const current = anchor.current
        // Long sections can span many screens. Keep only a block-relative
        // position when scrolling settles, never paragraph text.
        const remember = () => {
          if (document.querySelector("dialog[open]")) return
          const index = blocks.findIndex((el) => el.getBoundingClientRect().bottom > marker)
          const block = index < 0 ? blocks.length - 1 : index
          const bounds = blocks[block] && readingBounds(blocks[block])
          const fraction = bounds
            ? Math.max(0, Math.min(1, (marker - bounds.top) / Math.max(1, bounds.height)))
            : 0
          const position = bounds ? { block, fraction, percent: Number(value) } : undefined
          if (position) rememberReadingBlock(article, position)
          saveTrail(route, current, label.slice(0, 80), position)
        }
        if (saved !== current || settled) remember()
        else if (!("onscrollend" in document)) saveTimer = window.setTimeout(remember, 140)
        saved = current
      }
    }
    const refresh = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const track = (event: Event) => {
      movement = event.type
      refresh()
    }
    const observer = new ResizeObserver(refresh)
    observer.observe(article)
    root.addEventListener("scroll", track, { passive: true })
    root.addEventListener("scrollend", track)
    window.addEventListener("scroll", track, { passive: true })
    window.addEventListener("scrollend", track)
    window.addEventListener("resize", refresh)
    window.addEventListener("hashchange", track)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(saveTimer)
      window.clearTimeout(timer.current)
      observer.disconnect()
      root.removeEventListener("scroll", track)
      root.removeEventListener("scrollend", track)
      window.removeEventListener("scroll", track)
      window.removeEventListener("scrollend", track)
      window.removeEventListener("resize", refresh)
      window.removeEventListener("hashchange", track)
    }
  }, [route, children])
  useEffect(() => {
    function navigate(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        isCompositionKey(e) ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        document.querySelector("dialog[open],[role=dialog],[popover]:popover-open") ||
        !(e.target instanceof HTMLElement) ||
        e.target.closest("input,textarea,select,[contenteditable=true]")
      )
        return
      if (e.key === "Escape") {
        if (match) dismissArticleMatch()
        else if (focus) change(false, size)
      } else if (
        match &&
        match.ranges.length > 1 &&
        e.key === "Enter" &&
        e.target.closest("#main-content") &&
        !e.target.closest("a, button, summary, [role=button]")
      ) {
        e.preventDefault()
        stepArticleMatch(e.shiftKey ? -1 : 1)
      }
    }
    if (focus || match) window.addEventListener("keydown", navigate)
    return () => window.removeEventListener("keydown", navigate)
  }, [focus, size, match])
  async function copy() {
    const request = ++copyRequest.current
    const focused = document.activeElement
    const chapter = anchor.current
    const url = new URL(location.href)
    url.hash = chapter
    try {
      await navigator.clipboard.writeText(url.href)
      if (request !== copyRequest.current || !tools.current || chapter !== anchor.current) return
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        timer.current = 0
        setCopied(false)
      }, 1800)
    } catch {
      // Clipboard permission can settle after the reader opens another tool.
      if (
        request !== copyRequest.current ||
        focused !== document.activeElement ||
        chapter !== anchor.current
      )
        return
      setCopied(false)
      setManual(url.href)
    }
  }
  return (
    <div ref={tools} className="reading-tools">
      <span role="progressbar" aria-label="阅读进度" aria-valuemin={0} aria-valuemax={100} />
      {children ? (
        <>
          <button
            type="button"
            className="reader-chapter"
            popoverTarget="reader-outline"
            aria-label="本页目录"
            aria-describedby="reading-section"
            title="本页目录"
          >
            <List size={17} aria-hidden />
            <span id="reading-section" data-section>
              本页目录
            </span>
          </button>
          <nav
            id="reader-outline"
            aria-label="本页目录"
            popover="auto"
            onToggle={(event) => {
              if (event.newState === "open") showCurrentChapter(event.currentTarget)
            }}
            onClick={(event) => {
              if ((event.target as Element).closest("a")) event.currentTarget.hidePopover()
            }}
          >
            <div className="reader-outline-head">
              <strong>本页目录</strong>
              <button
                type="button"
                aria-label="关闭目录"
                popoverTarget="reader-outline"
                popoverTargetAction="hide"
              >
                关闭
              </button>
            </div>
            {children}
          </nav>
        </>
      ) : (
        <span data-section aria-hidden="true" />
      )}
      <span data-percent aria-hidden="true">
        0%
      </span>
      <NoteViewer />
      <button
        type="button"
        title={focus ? "退出专注阅读 (Esc)" : "专注阅读"}
        aria-label="专注阅读"
        aria-pressed={focus}
        onClick={() => change(!focus, size)}
      >
        {focus ? <Columns2 size={18} /> : <BookOpen size={18} />}
      </button>
      <button type="button" aria-label="字号" title="字号" popoverTarget="reader-type">
        <ALargeSmall size={20} />
      </button>
      <div id="reader-type" popover="auto">
        <button
          type="button"
          aria-disabled={size <= -2}
          aria-label="减小字号"
          onClick={() => size > -2 && change(focus, size - 2)}
        >
          <Minus size={15} />
        </button>
        <button type="button" onClick={() => change(focus, 0)}>
          默认
        </button>
        <button
          type="button"
          aria-disabled={size >= 6}
          aria-label="放大字号"
          onClick={() => size < 6 && change(focus, size + 2)}
        >
          <Plus size={15} />
        </button>
      </div>
      <button
        ref={copyButton}
        type="button"
        aria-label={copied ? "已复制" : "复制当前章节链接"}
        title="复制当前章节链接"
        onClick={copy}
      >
        {copied ? <Check size={17} /> : <Link2 size={17} />}
      </button>
      {match && (
        <nav
          aria-label="正文匹配"
          className="reader-matches"
          data-single={match.ranges.length === 1 || undefined}
        >
          {match.ranges.length > 1 && (
            <>
              <span title={match.term}>{match.term}</span>
              <output aria-live="polite">
                {match.index + 1} / {match.ranges.length}
              </output>
              <button
                type="button"
                aria-label="上一处匹配"
                title="上一处匹配 (Shift + Enter)"
                onClick={() => stepArticleMatch(-1)}
              >
                <ChevronUp size={18} aria-hidden />
              </button>
              <button
                type="button"
                aria-label="下一处匹配"
                title="下一处匹配 (Enter)"
                onClick={() => stepArticleMatch(1)}
              >
                <ChevronDown size={18} aria-hidden />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label="关闭正文匹配"
            title="关闭正文匹配 (Esc)"
            onClick={dismissArticleMatch}
          >
            {match.ranges.length === 1 && <span>清除高亮</span>}
            <X size={17} aria-hidden />
          </button>
        </nav>
      )}
      {manual && (
        <input
          aria-label="当前章节链接"
          readOnly
          value={manual}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || isCompositionKey(event.nativeEvent)) return
            event.preventDefault()
            event.stopPropagation()
            copyButton.current?.focus({ preventScroll: true })
          }}
          ref={(node) => node?.select()}
          onBlur={() => setManual("")}
        />
      )}
    </div>
  )
}
