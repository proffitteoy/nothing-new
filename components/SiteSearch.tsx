"use client"

import { useEffect, useRef, useState, useMemo } from "react"
import Link from "next/link"
import { ArrowUpRight, Search, X, History, ChevronRight } from "lucide-react"
import { navigationLinks } from "../siteConfig"
import { loadNoteSearch, searchNotes, readingTrail, saveTrail } from "@/lib/notes/search"
import { foldSearchText, searchTerms } from "@/lib/search"
import { loadAnimeSnapshot } from "@/lib/anime/client"
import { paperSearchRef } from "@/lib/paper-library"
import { animeSubjectId } from "@/app/anime/collection"
import { getAnimeTitle } from "@/lib/anime/schema"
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
  const [active, setActive] = useState(0)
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
    return () => {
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
  // Highlight literal matches without rewriting the displayed spelling.
  const pattern = searchTerms(query)
    .slice(0, 12)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")
  const matcher = pattern ? new RegExp("(" + pattern + ")", "iu") : null
  function highlighted(text: string) {
    return matcher
      ? text.split(matcher).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
      : text
  }
  const filtered =
    !typed || scope === "全部" ? matches : matches.filter((hit) => hit.label === scope)
  const displayed = typed ? filtered.slice(0, limit) : trail
  const selected = Math.min(active, displayed.length - 1)
  function reset() {
    setActive(0)
    setLimit(24)
    box.current?.querySelector("ol")?.scrollTo(0, 0)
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
            placeholder="搜索全站"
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
              if (e.nativeEvent.isComposing || selected < 0) return
              const anchors = box.current?.querySelectorAll<HTMLAnchorElement>("ol a")
              if (e.key === "Enter") {
                e.preventDefault()
                anchors?.[selected]?.click()
              }
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault()
                const next =
                  (selected + (e.key === "ArrowUp" ? -1 : 1) + displayed.length) % displayed.length
                setActive(next)
                anchors?.[next]?.scrollIntoView({ block: "nearest" })
              }
            }}
          />
          <button type="button" title="关闭 (Esc)" aria-label="关闭站内搜索" onClick={close}>
            <X size={21} />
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
                  onClick={() => {
                    setScope(g)
                    reset()
                    input.current?.focus()
                  }}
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
            最近读到
            <button
              type="button"
              onClick={() => {
                saveTrail("", "", "")
                setRecent([])
              }}
            >
              清除
            </button>
          </div>
        )}
        <ol aria-label={typed ? "站内搜索结果" : "最近阅读"}>
          {displayed.map(({ href, title, label, info }, i) => (
            <li key={href}>
              <Link
                prefetch={false}
                href={href}
                data-current={i === selected}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  const target = event.currentTarget
                  if (target.pathname === location.pathname && target.hash) {
                    event.preventDefault()
                    if (location.hash === target.hash)
                      document
                        .getElementById(decodeURIComponent(target.hash.slice(1)))
                        ?.scrollIntoView()
                    else location.hash = target.hash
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
          {typed && filtered.length > limit && (
            <li>
              <button type="button" onClick={() => setLimit((prev) => prev + 24)}>
                再看 {Math.min(filtered.length - limit, 24)} 条
              </button>
            </li>
          )}
        </ol>
        <div role="status" className={styles.finderStatus}>
          {typed
            ? waiting
              ? "正在查找…"
              : filtered.length
                ? "找到 " + filtered.length + " 条"
                : "没有匹配结果"
            : ""}
          {errors.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setErrors([])
                setWaiting(true)
                setAttempt((n) => n + 1)
              }}
            >
              重新加载{errors.join("、")}
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}
