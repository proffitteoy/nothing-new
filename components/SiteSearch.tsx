"use client"

import { useEffect, useRef, useState, useMemo } from "react"
import Link from "next/link"
import { ArrowUpRight, Search, History, ChevronRight } from "lucide-react"
import { navigationLinks } from "../siteConfig"
import { loadNoteSearch, searchNotes, readingTrail, saveTrail } from "@/lib/notes/search"
import { foldSearchText, searchTerms } from "@/lib/search"
import { loadAnimeSnapshot } from "@/lib/anime/client"
import { paperSearchRef } from "@/lib/paper-library"
import { animeSubjectId } from "@/app/anime/collection"
import { getAnimeTitle } from "@/lib/anime/schema"
import { followFragment } from "./ScrollRootManager"
import styles from "./Navbar.module.css"

type Hit = { title: string; label: string; info: string; href: string; refs?: string[] }
type Notes = Awaited<ReturnType<typeof loadNoteSearch>>
const groups = ["全部", "笔记", "杂谈", "论文", "番剧", "友链", "项目", "关于"]
let index: Promise<Hit[]> | undefined
let expires = 0
function loadDirectory() {
  if (!index || Date.now() >= expires) {
    expires = Date.now() + 60000
    index = fetch("/api/search-index", { signal: AbortSignal.timeout(12000) })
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

export default function SiteSearch({ close, mobile }: { close: () => void; mobile: boolean }) {
  const box = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState("全部")
  const [active, setActive] = useState("")
  const [limit, setLimit] = useState(24)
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
    const fitKeyboard = () => {
      if (!viewport || viewport.scale !== 1) return
      el.toggleAttribute("data-compact", viewport.height < 380)
      // Recent reading and a failed index can both need a row above the keyboard.
      el.toggleAttribute("data-short", viewport.height < 260)
      el.style.setProperty("--available-height", viewport.height + "px")
      el.style.setProperty("--viewport-top", viewport.offsetTop + "px")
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
              items.map((item) => ({
                label: "番剧",
                href: "/anime#subject=" + item.id,
                title: getAnimeTitle(item),
                info: [item.name, item.airDate, ...(item.tags ?? [])].filter(Boolean).join(" · "),
              })),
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
    const ref = paperSearchRef(query)
    const subject = animeSubjectId(words)
    const records: (Hit & { rank: number })[] = []
    for (const { row, name, info } of directory) {
      if (row.label === "论文" && ref) {
        if (row.refs?.includes(ref)) records.push({ ...row, rank: 0 })
      } else if (row.label === "番剧" && subject !== null) {
        if (row.href === "/anime#subject=" + subject) records.push({ ...row, rank: 0 })
      } else if (words.every((word) => name.includes(word) || info.includes(word))) {
        const rank = name === phrase ? 0 : words.every((word) => name.includes(word)) ? 1 : 2
        records.push({ ...row, rank })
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
          href: encodeURI(item.route),
          rank: item.rank,
        })
      }
    }
    return records.sort((a, b) => a.rank - b.rank)
  }, [query, directory, blog, chatter])
  const trail = useMemo(() => {
    const notes = [...blog, ...chatter]
    return recent.flatMap((item) => {
      const hit = notes.find((note) => note.route === item.route)
      if (!hit) return []
      return [
        {
          title: hit.title,
          info: item.heading,
          label: "续读",
          href: encodeURI(hit.route) + (item.anchor ? "#" + encodeURIComponent(item.anchor) : ""),
        },
      ]
    })
  }, [recent, blog, chatter])
  const sections = navigationLinks.filter((x) => !mobile || x.href !== "/projects")
  const typed = !!query.trim()
  // Match the same accents and dashes as the index, keeping the original spelling.
  const pattern = searchTerms(query)
    .sort((a, b) => b.length - a.length)
    .slice(0, 12)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")
  const matcher = pattern ? new RegExp("(" + pattern + ")", "iu") : null
  function highlighted(text: string) {
    if (!matcher) return text
    const folded = foldSearchText(text)
    // A ligature may change length. Do not slice the original at shifted offsets.
    const source = folded.length === text.length ? folded : text
    let offset = 0
    return source.split(matcher).map((part, i) => {
      const original = text.slice(offset, offset + part.length)
      offset += part.length
      return i % 2 ? <mark key={i}>{original}</mark> : original
    })
  }
  const filtered =
    !typed || scope === "全部" ? matches : matches.filter((hit) => hit.label === scope)
  const results = typed ? filtered : trail
  // Late responses can insert higher-ranked hits above the keyboard selection.
  const selected = results.length
    ? Math.max(
        0,
        results.findIndex((hit) => hit.href === active),
      )
    : -1
  const displayed = results.slice(0, Math.max(limit, selected + 1))
  useEffect(() => {
    if (active)
      box.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: "nearest" })
  }, [selected, active])
  function reset() {
    setActive("")
    setLimit(24)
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
            maxLength={160}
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
                e.nativeEvent.isComposing ||
                selected < 0 ||
                e.altKey ||
                e.metaKey ||
                e.ctrlKey ||
                e.shiftKey
              )
                return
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
              if (next >= limit) setLimit(Math.ceil((next + 1) / 24) * 24)
              setActive(results[next].href)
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
                    {g === "全部"
                      ? matches.length
                      : matches.filter((row) => row.label === g).length}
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
            {selected + 1} / {results.length}，{displayed[selected].label}，
            {displayed[selected].title}
          </span>
        )}
        <ol aria-label={typed ? "站内搜索结果" : "最近阅读"}>
          {displayed.map(({ href, title, label, info }, i) => (
            <li key={href}>
              <Link
                prefetch={false}
                href={href}
                data-current={i === selected}
                onFocus={() => setActive(href)}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  const target = event.currentTarget
                  if (target.pathname === location.pathname && target.hash) {
                    event.preventDefault()
                    followFragment(target.hash)
                  }
                  close()
                }}
              >
                <small>{label}</small>
                <div>
                  <strong>{highlighted(title)}</strong>
                  {info && <span>{highlighted(info)}</span>}
                </div>
                {typed ? <ArrowUpRight size={16} /> : <ChevronRight size={16} />}
              </Link>
            </li>
          ))}
          {typed && filtered.length > displayed.length && (
            <li>
              <button
                type="button"
                onClick={() => {
                  setLimit(displayed.length + 24)
                  requestAnimationFrame(() =>
                    box.current
                      ?.querySelectorAll<HTMLAnchorElement>("ol a")
                      [displayed.length]?.focus(),
                  )
                }}
              >
                再看 {Math.min(filtered.length - displayed.length, 24)} 条
              </button>
            </li>
          )}
        </ol>
        {typed && !waiting && !filtered.length && (
          <div className={styles.finderEmpty}>
            {matches.length ? (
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
