"use client"

import { useEffect, useLayoutEffect, useRef, useState, useMemo } from "react"
import Link from "next/link"
import { ArrowUpRight, Search, History, ChevronRight } from "lucide-react"
import { navigationLinks } from "../siteConfig"
import { loadNoteSearch, type NoteSearch } from "@/lib/notes/search"
import { readingTrail, saveTrail } from "@/lib/notes/reading"
import { isCompositionKey } from "@/lib/search"
import { createHighlighter, focusNewResult } from "./SearchMatch"
import { loadAnimeSnapshot } from "@/lib/anime/client"
import type { AnimeItem } from "@/lib/anime/schema"
import {
  loadDirectory,
  prepareDirectory,
  searchSite,
  searchGroups,
  type DirectoryItem,
  type SearchHit,
} from "@/lib/site-search"
import { followFragment, followNoteMatch } from "./ScrollRootManager"
import styles from "./Navbar.module.css"

const pageSize = 24
const sources = ["笔记", "杂谈", "番剧", "栏目索引"]

function sourceFor(group: string) {
  return sources.includes(group) ? group : "栏目索引"
}

function fitCompactSearch(dialog: HTMLDialogElement) {
  for (const title of dialog.querySelectorAll("[data-cut]")) title.removeAttribute("data-cut")
  if (!dialog.hasAttribute("data-compact")) return
  // The keyboard can turn two rows of scopes into one scrolling strip.
  // Keep the chosen scope in view as the result counts change width.
  const scopes = dialog.querySelector('[role="group"]')
  const scope = scopes?.querySelector(":focus") ?? scopes?.querySelector('[aria-pressed="true"]')
  scope?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" })
  const clipped = Array.from(
    dialog.querySelectorAll("[data-title-prefix]"),
    (prefix) => prefix.parentElement!,
  ).filter(
    (title) =>
      title.querySelector("mark")!.getBoundingClientRect().bottom >
      title.getBoundingClientRect().bottom + 1,
  )
  for (const title of clipped) title.setAttribute("data-cut", "")
}

export default function SiteSearch({ close, mobile }: { close: () => void; mobile: boolean }) {
  const box = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const pendingEnter = useRef(false)
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState("全部")
  const [active, setActive] = useState("")
  const [limit, setLimit] = useState(pageSize)
  const [nextHref, setNextHref] = useState("")
  const [recent, setRecent] = useState(readingTrail)
  const previousFocus = useRef<HTMLElement | null>(null)
  const [blog, setBlog] = useState<NoteSearch>([])
  const [chatter, setChatter] = useState<NoteSearch>([])
  const [library, setLibrary] = useState<DirectoryItem[]>([])
  const [anime, setAnime] = useState<AnimeItem[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [pending, setPending] = useState(sources)
  const waiting = scope === "全部" ? pending.length > 0 : pending.includes(sourceFor(scope))
  const [requested, setRequested] = useState(sources)
  useEffect(() => {
    const el = box.current!
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    el.showModal()
    input.current?.focus()
    const viewport = window.visualViewport
    const fitKeyboard = (event?: Event) => {
      if (!viewport || viewport.scale !== 1) return
      el.toggleAttribute("data-compact", viewport.height < 380)
      // Recent reading and a failed index can both need a row above the keyboard.
      el.toggleAttribute("data-short", viewport.height < 260)
      el.style.setProperty("--available-height", viewport.height + "px")
      el.style.setProperty("--viewport-top", viewport.offsetTop + "px")
      if (!event || event.type === "resize") fitCompactSearch(el)
      if (event?.type === "resize") {
        el.querySelector('[data-current="true"]')?.scrollIntoView({ block: "nearest" })
      }
    }
    fitKeyboard()
    viewport?.addEventListener("resize", fitKeyboard)
    viewport?.addEventListener("scroll", fitKeyboard)
    return () => {
      viewport?.removeEventListener("resize", fitKeyboard)
      viewport?.removeEventListener("scroll", fitKeyboard)
      el.close()
      previousFocus.current?.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    let current = true
    // A scoped lookup only needs its own index. All-scope ranking needs all four.
    async function load<T>(name: string, request: Promise<T>, accept: (value: T) => void) {
      try {
        const data = await request
        if (current) accept(data)
      } catch {
        if (current) setErrors((old) => [...old, name])
      } finally {
        if (current) setPending((old) => old.filter((source) => source !== name))
      }
    }
    if (requested.includes("笔记")) void load("笔记", loadNoteSearch("blog"), setBlog)
    if (requested.includes("杂谈")) void load("杂谈", loadNoteSearch("chatter"), setChatter)
    if (requested.includes("栏目索引")) void load("栏目索引", loadDirectory(), setLibrary)
    if (requested.includes("番剧"))
      void load("番剧", loadAnimeSnapshot(), ({ items }) => setAnime(items))
    return () => {
      current = false
    }
  }, [requested])
  const directory = useMemo(
    () => prepareDirectory(library, anime, mobile),
    [library, anime, mobile],
  )
  const { matches, words, paperRef, subjectId } = useMemo(
    () => searchSite(directory, blog, chatter, query),
    [directory, blog, chatter, query],
  )
  const trail = useMemo<SearchHit[]>(() => {
    const notes = [...blog, ...chatter]
    return recent.flatMap((item) => {
      const hit = notes.find((note) => note.route === item.route)
      if (!hit) return []
      const section = hit.chapters.find((chapter) => chapter.slug === item.anchor)
      return [
        {
          title: hit.title,
          info: [item.position && item.position.percent + "%", section?.name || item.heading]
            .filter(Boolean)
            .join(" · "),
          position: item.position,
          label: "续读",
          href: encodeURI(hit.route) + (item.anchor ? "#" + encodeURIComponent(item.anchor) : ""),
        },
      ]
    })
  }, [recent, blog, chatter])
  const sections = navigationLinks.filter((x) => !mobile || x.href !== "/projects")
  const typed = !!query.trim()
  const highlighted = createHighlighter(words)
  const highlightName = createHighlighter([words.join(" ")])
  const highlightId = createHighlighter(
    paperRef?.slice(paperRef.indexOf(":") + 1) ?? (subjectId === null ? "" : "#" + subjectId),
  )
  const filtered =
    !typed || scope === "全部" ? matches : matches.filter((hit) => hit.label === scope)
  const results = typed ? filtered : trail
  const unavailable = (group: string) =>
    group === "全部" ? errors.length === sources.length : errors.includes(sourceFor(group))
  const failed = unavailable(scope)
  // Late responses can insert higher-ranked hits above the keyboard selection.
  const selected = results.length
    ? Math.max(
        0,
        results.findIndex((hit) => hit.href === active),
      )
    : -1
  // Keep the selected page and at most one neighbour. Wrapping from the first
  // result to the last shouldn't render every intervening article and cover.
  const selectedEnd = Math.ceil((selected + 1) / pageSize) * pageSize
  // While the reader is on “再看”, a late, higher-ranked result can push
  // the selection onto the next page. Keep the same first unseen link.
  const boundary = nextHref ? results.findIndex((hit) => hit.href === nextHref) : -1
  const end =
    boundary > 0 ? boundary : Math.max(selectedEnd, Math.min(limit, selectedEnd + pageSize))
  const start = Math.max(0, end - 2 * pageSize)
  const displayed = results.slice(start, end)
  const current = results[selected]
  const titles = new Set<string>()
  const duplicates = new Set<string>()
  for (const { label, title } of results) {
    const key = label + "/" + title
    if (titles.has(key)) duplicates.add(key)
    titles.add(key)
  }
  const announceInfo =
    current?.info && (!typed || duplicates.has(current.label + "/" + current.title))
  // A compact author match can leave two editions indistinguishable.
  const paperYears = useMemo(() => {
    const years = new Map<string, string>()
    for (const row of library) {
      if (row.label !== "论文") continue
      const year = row.info.split("　").find((field) => /^\d{4}$/.test(field))
      if (year) years.set(row.href, year)
    }
    return years
  }, [library])
  function edition(title: string, href: string) {
    return duplicates.has("论文/" + title) ? paperYears.get(href) : undefined
  }
  useLayoutEffect(() => {
    if (box.current) fitCompactSearch(box.current)
  }, [matches, scope, start, end])
  function selectResult(index: number, focusLink = false) {
    const pageEnd = Math.ceil((index + 1) / pageSize) * pageSize
    if (index >= end) setLimit(pageEnd)
    else if (index < start) setLimit(index === 0 ? pageSize : pageEnd + pageSize)
    setActive(results[index].href)
    if (focusLink)
      focusNewResult(() => box.current?.querySelector<HTMLAnchorElement>('a[data-current="true"]'))
  }
  useEffect(() => {
    if (active && !nextHref)
      box.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: "nearest" })
  }, [selected, active, nextHref])
  // With no visible choice, wait for the final ranking. An edit or focus
  // change cancels the submission, including a switch to another scope.
  useEffect(() => {
    if (waiting || !pendingEnter.current) return
    pendingEnter.current = false
    if (document.activeElement === input.current)
      box.current?.querySelector<HTMLAnchorElement>('a[data-current="true"]')?.click()
  }, [waiting])
  function reset() {
    pendingEnter.current = false
    setNextHref("")
    setActive("")
    setLimit(pageSize)
    box.current?.querySelector("ol")?.scrollTo(0, 0)
  }
  function selectScope(label: string) {
    setScope(label)
    reset()
    if (label === "全部") box.current?.querySelector('[role="group"]')?.scrollTo(0, 0)
    input.current?.focus()
  }
  function navigate(e: React.KeyboardEvent<HTMLDialogElement>) {
    pendingEnter.current = false
    if (isCompositionKey(e.nativeEvent) || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
    const target = e.target as HTMLElement
    const group = target.closest("nav, [role=group]")
    if (group) {
      const items = Array.from(group.querySelectorAll<HTMLElement>("button, a"))
      const index = items.indexOf(target)
      if (index < 0) return
      let next: number
      if (e.key === "Home") next = 0
      else if (e.key === "End") next = items.length - 1
      else if (e.key === "ArrowRight" || e.key === "ArrowLeft")
        next = (index + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length
      else return
      e.preventDefault()
      items[next].focus()
      return
    }
    const field = target === input.current
    // With no results, the same keys can reach the recovery action without
    // tabbing past every scope. Enter stays inert until a button is focused.
    if (typed && selected < 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const actions = Array.from(
        e.currentTarget.querySelectorAll<HTMLElement>(
          `.${styles.finderEmpty} button, .${styles.finderStatus} button`,
        ),
      )
      const index = actions.indexOf(target)
      if (!actions.length || (!field && index < 0)) return
      e.preventDefault()
      const step = e.key === "ArrowDown" ? 1 : -1
      const next = field ? (step > 0 ? actions[0] : actions.at(-1)) : actions[index + step]
      if (next) next.focus()
      else input.current?.focus()
      return
    }
    if (!field && !target.matches("ol a")) return
    // Search inputs can consume the first Escape. Links use native activation.
    if (field && e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      close()
      return
    }
    if (field && e.key === "Enter") {
      e.preventDefault()
      if (selected < 0) pendingEnter.current = typed && waiting
      else box.current?.querySelector<HTMLAnchorElement>('a[data-current="true"]')?.click()
      return
    }
    if (selected < 0) return
    let next: number
    // Keep text editing keys in the field. After loading another batch the
    // reader is on a real link and can jump to either end of the whole list.
    if (!field && e.key === "Home") next = 0
    else if (!field && e.key === "End") next = results.length - 1
    else if (e.key === "PageUp" || e.key === "PageDown") {
      const list = box.current?.querySelector("ol")
      const row = list?.querySelector('[data-current="true"]')
      if (!list || !row?.clientHeight) return
      const step = Math.max(1, Math.floor(list.clientHeight / row.clientHeight))
      const offset = e.key === "PageUp" ? -step : step
      next = Math.min(results.length - 1, Math.max(0, selected + offset))
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const offset = e.key === "ArrowUp" ? -1 : 1
      next = (selected + offset + results.length) % results.length
    } else return
    e.preventDefault()
    selectResult(next, !field)
  }

  return (
    <dialog
      ref={box}
      className={styles.finder}
      aria-label="站内搜索"
      onKeyDown={navigate}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div>
        <header>
          <Search size={21} aria-hidden />
          <input
            type="search"
            aria-label="搜索全站"
            placeholder="标题、作者、标签或编号"
            aria-describedby={selected >= 0 ? "finder-selection" : undefined}
            maxLength={2048}
            ref={input}
            value={query}
            autoComplete="off"
            spellCheck={false}
            onBlur={() => {
              pendingEnter.current = false
            }}
            onCompositionStart={() => {
              pendingEnter.current = false
            }}
            onCompositionEnd={(e) => {
              if (!e.currentTarget.value.trim()) setScope("全部")
            }}
            onChange={(e) => {
              setQuery(e.target.value)
              // Replacing selected text with an IME may briefly empty the field.
              if (!e.target.value.trim() && !(e.nativeEvent as InputEvent).isComposing)
                setScope("全部")
              reset()
            }}
          />
          <button type="button" title="关闭 (Esc)" aria-label="关闭站内搜索" onClick={close}>
            关闭
          </button>
        </header>
        {typed ? (
          <div className={styles.scopes} role="group" aria-label="搜索范围">
            {searchGroups
              .filter((g) => !mobile || g !== "项目")
              .map((g) => (
                <button
                  type="button"
                  key={g}
                  aria-pressed={scope === g}
                  onClick={() => selectScope(g)}
                >
                  {g}
                  <small>
                    {unavailable(g) ? (
                      <span aria-label="未加载">—</span>
                    ) : g === "全部" ? (
                      matches.length
                    ) : pending.includes(sourceFor(g)) ? (
                      <span aria-label="正在查找">…</span>
                    ) : (
                      matches.filter((row) => row.label === g).length
                    )}
                  </small>
                </button>
              ))}
          </div>
        ) : (
          <nav aria-label="前往栏目" className={styles.scopes}>
            {sections.map((n) => (
              <Link key={n.href} href={n.href} prefetch={false} onClick={close}>
                {n.name}
              </Link>
            ))}
          </nav>
        )}
        {!typed && trail.length > 0 && (
          <div className={styles.recent}>
            <History size={16} />
            <span>最近读到</span>
            <button
              type="button"
              onClick={() => {
                saveTrail("", "", "")
                setRecent([])
                reset()
                input.current?.focus()
              }}
            >
              清除
            </button>
          </div>
        )}
        {current && (
          <span className="sr-only" aria-live="polite" id="finder-selection">
            {selected + 1} / {results.length}，{current.label}，{current.title}
            {edition(current.title, current.href) && "，" + edition(current.title, current.href)}
            {announceInfo && "，" + Array.from(current.info).slice(0, 100).join("")}
          </span>
        )}
        <ol aria-label={typed ? "站内搜索结果" : "最近阅读"}>
          {start > 0 && (
            <li>
              <button type="button" onClick={() => selectResult(start - 1, true)}>
                往前看 {pageSize} 条
              </button>
            </li>
          )}
          {displayed.map(({ href, title, label, info, bodyTerm, position, matchedName }, i) => (
            <li key={href} aria-posinset={start + i + 1} aria-setsize={results.length}>
              <Link
                prefetch={false}
                href={href}
                data-current={start + i === selected}
                onFocus={() => setActive(href)}
                onNavigate={(event) => {
                  const target = position ?? bodyTerm
                  if (target !== undefined && followNoteMatch(href, target)) event.preventDefault()
                }}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  const target = event.currentTarget
                  if (!position && target.pathname === location.pathname && target.hash) {
                    event.preventDefault()
                    // Closing a live dialog can collapse the original input's selection
                    // before the fragment handler takes its history snapshot.
                    const field = previousFocus.current
                    const range =
                      field instanceof HTMLInputElement && field.selectionStart !== null
                        ? ([
                            field.selectionStart,
                            field.selectionEnd,
                            field.selectionDirection,
                          ] as const)
                        : null
                    previousFocus.current = null
                    box.current?.close()
                    if (
                      field instanceof HTMLInputElement &&
                      field === document.activeElement &&
                      range
                    )
                      field.setSelectionRange(range[0], range[1], range[2] ?? "none")
                    followFragment(target.hash)
                  }
                  close()
                }}
              >
                <small>
                  {label} {edition(title, href)}
                </small>
                <div>
                  <strong title={title}>{matchedName ? title : highlighted(title, "title")}</strong>
                  {label === "论文" && paperRef ? (
                    <span>
                      {highlightId(paperRef.replace(/^arxiv:/, "arXiv ").replace(/^doi:/, "DOI "))}
                    </span>
                  ) : label === "番剧" && subjectId !== null ? (
                    <span>
                      {highlightId("#" + subjectId)} · {info}
                    </span>
                  ) : info ? (
                    <span
                      title={info}
                      data-duplicate={duplicates.has(label + "/" + title) || undefined}
                    >
                      {(matchedName ? highlightName : highlighted)(info, "excerpt")}
                    </span>
                  ) : null}
                </div>
                {typed ? <ArrowUpRight size={16} /> : <ChevronRight size={16} />}
              </Link>
            </li>
          ))}
          {typed && filtered.length > end && (
            <li>
              <button
                type="button"
                onFocus={() => setNextHref(results[end].href)}
                onBlur={() => setNextHref("")}
                onClick={() => {
                  setNextHref("")
                  selectResult(end, true)
                }}
              >
                再看 {Math.min(filtered.length - end, pageSize)} 条
              </button>
            </li>
          )}
        </ol>
        {typed && !waiting && !filtered.length && (
          <div className={styles.finderEmpty}>
            {failed && !matches.length ? (
              <p role="alert">
                {scope === "全部" ? "搜索数据加载失败，请重试。" : scope + "暂时无法搜索，请重试。"}
              </p>
            ) : matches.length ? (
              <button type="button" onClick={() => selectScope("全部")}>
                查看全部 {matches.length} 条匹配
                <ChevronRight size={16} aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setQuery("")
                  selectScope("全部")
                }}
              >
                清空搜索，浏览栏目
              </button>
            )}
          </div>
        )}
        <div role="status" className={styles.finderStatus}>
          {typed
            ? waiting
              ? "正在查找…"
              : filtered.length
                ? "找到 " + filtered.length + " 条"
                : failed
                  ? ""
                  : scope === "全部" && errors.length
                    ? "已加载的栏目中没有匹配结果"
                    : scope === "全部"
                      ? "没有匹配结果"
                      : scope + "中没有匹配结果"
            : ""}
          {typed && filtered.length > 0 && !errors.length && (
            <span className={styles.keys}>↑ ↓ 选择　回车打开　Esc 关闭</span>
          )}
          {errors.length > 0 && (
            <button
              type="button"
              aria-label={"重新加载" + errors.join("、")}
              onClick={() => {
                input.current?.focus()
                // Rejoin outstanding requests without reloading successful sources.
                const retry = [...pending, ...errors]
                setErrors([])
                setPending(retry)
                setRequested(retry)
              }}
            >
              <span>重新加载{errors.join("、")}</span>
              <span className={styles.shortRetry} aria-hidden>
                重试
              </span>
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}
