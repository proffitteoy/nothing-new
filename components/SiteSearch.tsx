"use client"

import { useEffect, useLayoutEffect, useRef, useState, useMemo } from "react"
import Link from "next/link"
import { ArrowUpRight, Search, History, ChevronRight } from "lucide-react"
import { navigationLinks } from "../siteConfig"
import { loadNoteSearch, searchNotes } from "@/lib/notes/search"
import { readingTrail, saveTrail, type ReadingPosition } from "@/lib/notes/reading"
import { foldSearchText, isCompositionKey, searchTerms, siteSearchLink } from "@/lib/search"
import { createHighlighter } from "./SearchMatch"
import { requestTimeout } from "@/lib/request-timeout"
import { loadAnimeSnapshot } from "@/lib/anime/client"
import { paperSearchRef } from "@/lib/paper-library"
import { animeSubjectId } from "@/app/anime/collection"
import { getAnimeTitle } from "@/lib/anime/schema"
import { followFragment, followNoteMatch, focusNewResult } from "./ScrollRootManager"
import styles from "./Navbar.module.css"

type Hit = {
  title: string
  label: string
  info: string
  href: string
  refs?: string[]
  originalName?: string
  matchedName?: boolean
  bodyTerm?: string
  position?: ReadingPosition
}
type Notes = Awaited<ReturnType<typeof loadNoteSearch>>
const groups = ["全部", "笔记", "杂谈", "论文", "番剧", "友链", "项目", "关于"]
const pageSize = 24
let index: Promise<Hit[]> | undefined
let expires = 0
function loadDirectory() {
  if (!index || Date.now() >= expires) {
    expires = Date.now() + 60000
    index = fetch("/api/search-index", { signal: requestTimeout(12000) })
      .then(async (response) => {
        if (!response.ok) throw Error("Search unavailable")
        const rows = await response.json()
        if (
          !Array.isArray(rows) ||
          !rows.every(
            (row) =>
              typeof row?.label === "string" &&
              groups.includes(row.label) &&
              typeof row.title === "string" &&
              typeof row.info === "string" &&
              (row.label !== "论文" ||
                (Array.isArray(row.refs) &&
                  row.refs.every((ref: unknown) => typeof ref === "string"))) &&
              typeof row.href === "string" &&
              /^\/(papers|friends|projects|about)#/.test(row.href),
          )
        )
          throw Error("Invalid index")
        return rows
      })
      .catch((error) => {
        index = undefined
        throw error
      })
  }
  return index
}

function fitTitles(dialog: HTMLDialogElement) {
  for (const title of dialog.querySelectorAll("[data-cut]")) title.removeAttribute("data-cut")
  if (!dialog.hasAttribute("data-compact")) return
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
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState("全部")
  const [active, setActive] = useState("")
  const [limit, setLimit] = useState(pageSize)
  const [recent, setRecent] = useState(readingTrail)
  const previousFocus = useRef<HTMLElement | null>(null)
  const [blog, setBlog] = useState<Notes>([])
  const [chatter, setChatter] = useState<Notes>([])
  const [library, setLibrary] = useState<Hit[]>([])
  const [anime, setAnime] = useState<Hit[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [waiting, setWaiting] = useState(true)
  const [attempt, setAttempt] = useState(0)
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
      if (!event || event.type === "resize") fitTitles(el)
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
    const fail = (name: string) => {
      if (current) setErrors((old) => [...old, name])
    }
    const sources = [
      loadNoteSearch("blog")
        .then((rows) => {
          if (current) setBlog(rows)
        })
        .catch(() => fail("笔记")),
      loadNoteSearch("chatter")
        .then((rows) => {
          if (current) setChatter(rows)
        })
        .catch(() => fail("杂谈")),
      loadDirectory()
        .then((rows) => {
          if (current) setLibrary(rows)
        })
        .catch(() => fail("栏目索引")),
      loadAnimeSnapshot()
        .then(({ items }) => {
          if (current)
            setAnime(
              items.map((item) => {
                const title = getAnimeTitle(item)
                return {
                  label: "番剧",
                  href: "/anime#subject=" + item.id,
                  title,
                  originalName: item.name,
                  info: [item.name !== title && item.name, item.airDate, ...(item.tags ?? [])]
                    .filter(Boolean)
                    .join(" · "),
                }
              }),
            )
        })
        .catch(() => fail("番剧")),
    ]
    void Promise.all(sources).then(() => {
      if (current) setWaiting(false)
    })
    return () => {
      current = false
    }
  }, [attempt])
  const directory = useMemo(
    () =>
      [...library, ...anime]
        .filter((row) => !mobile || row.label !== "项目")
        .map((row) => ({
          row,
          name: foldSearchText(row.title),
          info: foldSearchText(row.info),
        })),
    [library, anime, mobile],
  )
  const matches = useMemo(() => {
    const words = searchTerms(query)
    if (!words.length) return []
    const phrase = words.join(" ")
    const link = siteSearchLink(query)
    const ref = paperSearchRef(query, link)
    const subject = animeSubjectId(words)
    const records: (Hit & { rank: number })[] = []
    for (const { row, name, info } of directory) {
      if (row.label === "论文" && ref) {
        if (row.refs?.includes(ref)) records.push({ ...row, rank: 0 })
      } else if (row.label === "番剧" && subject !== null) {
        if (row.href === "/anime#subject=" + subject) records.push({ ...row, rank: 0 })
      } else if (link) {
        if (row.href === link.route + link.hash) records.push({ ...row, rank: 0 })
      } else if (words.every((word) => name.includes(word) || info.includes(word))) {
        // Whole author names and original titles take precedence over
        // unrelated substrings in different fields ("Li" in "Linear").
        const matchedName =
          name !== phrase &&
          (row.label === "论文"
            ? row.info
                .split("　", 1)[0]
                .split(" · ")
                .some((author) => foldSearchText(author) === phrase)
            : !!row.originalName && foldSearchText(row.originalName) === phrase)
        const rank =
          name === phrase || matchedName ? 0 : words.every((word) => name.includes(word)) ? 1 : 2
        records.push({ ...row, rank, matchedName })
      }
    }
    for (const [label, rows] of [
      ["笔记", blog],
      ["杂谈", chatter],
    ] as const) {
      for (const item of searchNotes(rows, query)) {
        records.push({
          title: item.title,
          label,
          info:
            item.excerpt || item.tags.join(" · ") || item.route.split("/").slice(2, -1).join(" / "),
          href: encodeURI(item.route) + item.hash,
          bodyTerm: item.bodyTerm,
          rank: item.rank,
        })
      }
    }
    return records.sort((a, b) => a.rank - b.rank)
  }, [query, directory, blog, chatter])
  const trail = useMemo<Hit[]>(() => {
    const notes = [...blog, ...chatter]
    return recent.flatMap((item) => {
      const hit = notes.find((note) => note.route === item.route)
      if (!hit) return []
      return [
        {
          title: hit.title,
          info: [item.position && item.position.percent + "%", item.heading]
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
  const highlighted = createHighlighter(query)
  const paperRef = paperSearchRef(query)
  const words = searchTerms(query)
  const highlightName = createHighlighter([words.join(" ")])
  const subjectId = animeSubjectId(words)
  const highlightId = createHighlighter(
    paperRef?.slice(paperRef.indexOf(":") + 1) ?? (subjectId === null ? "" : "#" + subjectId),
  )
  const filtered =
    !typed || scope === "全部" ? matches : matches.filter((hit) => hit.label === scope)
  const results = typed ? filtered : trail
  const unavailable = (group: string) =>
    group === "全部"
      ? errors.length === 4
      : errors.includes(["笔记", "杂谈", "番剧"].includes(group) ? group : "栏目索引")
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
  const end = Math.max(selectedEnd, Math.min(limit, selectedEnd + pageSize))
  const start = Math.max(0, end - 2 * pageSize)
  const displayed = results.slice(start, end)
  useLayoutEffect(() => {
    if (box.current) fitTitles(box.current)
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
    if (active)
      box.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: "nearest" })
  }, [selected, active])
  function reset() {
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

  return (
    <dialog
      ref={box}
      className={styles.finder}
      aria-label="站内搜索"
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
            onChange={(e) => {
              setQuery(e.target.value)
              if (!e.target.value.trim()) setScope("全部")
              reset()
            }}
            onKeyDown={(e) => {
              if (
                isCompositionKey(e.nativeEvent) ||
                e.altKey ||
                e.metaKey ||
                e.ctrlKey ||
                e.shiftKey
              )
                return
              // A search input otherwise consumes the first Escape, even when
              // the dialog advertises Escape as its close shortcut.
              if (e.key === "Escape") {
                e.preventDefault()
                e.stopPropagation()
                close()
                return
              }
              if (selected < 0) return
              if (e.key === "Enter") {
                e.preventDefault()
                box.current?.querySelector<HTMLAnchorElement>('a[data-current="true"]')?.click()
                return
              }
              let next: number
              if (e.key === "PageUp" || e.key === "PageDown") {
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
              selectResult(next)
            }}
          />
          <button type="button" title="关闭 (Esc)" aria-label="关闭站内搜索" onClick={close}>
            关闭
          </button>
        </header>
        {typed ? (
          <div className={styles.scopes} role="group" aria-label="搜索范围">
            {groups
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
        {selected >= 0 && (
          <span className="sr-only" aria-live="polite" id="finder-selection">
            {selected + 1} / {results.length}，{results[selected].label}，{results[selected].title}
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
                    previousFocus.current = null
                    box.current?.close()
                    followFragment(target.hash)
                  }
                  close()
                }}
              >
                <small>{label}</small>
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
                    <span title={info}>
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
              <button type="button" onClick={() => selectResult(end, true)}>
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
                setErrors([])
                setWaiting(true)
                setAttempt((n) => n + 1)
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
