"use client"

import Link from "next/link"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Search,
  X,
} from "lucide-react"
import {
  buildPaperLibrary,
  paperByline,
  paperSearchRef,
  paperCitation,
  paperLinks,
  weeklyPapers,
  yearlyPapers,
  type LibraryPaper,
  type PublicPaperNote,
  type ZoteroPaper,
} from "@/lib/paper-library"
import type { PaperReport } from "@/lib/papers"
import { getCachedPaperReports, loadPaperReports } from "@/lib/paper-reports-client"
import reading from "./PaperReports.module.css"
import styles from "./PaperLibrary.module.css"
import PaperFolderGraph from "./PaperFolderGraph"
import { createHighlighter } from "@/components/SearchMatch"
import { observeReadingOverflow } from "@/components/notes/article"
import { focusNewResult, useListHistory } from "@/components/ScrollRootManager"
import { isCompositionKey } from "@/lib/search"

function Badges({ paper, weekly = false }: { paper: LibraryPaper; weekly?: boolean }) {
  return (
    <span className={styles.badges}>
      {paper.readingStatus === "read" && (
        <span className={styles.read}>
          <Check size={12} aria-hidden /> 已读
        </span>
      )}
      {paper.readingStatus === "reading" && <span className={styles.read}>阅读中</span>}
      {!!paper.notes.length && (
        <span className={styles.noted}>
          <BookOpen size={12} aria-hidden /> 有笔记
        </span>
      )}
      {!weekly && !!paper.reports.length && <span>周报收录</span>}
    </span>
  )
}

function CopyPaperText({ paper }: { paper: LibraryPaper }) {
  const [action, setAction] = useState<{
    label: string
    status: "copying" | "copied" | "manual"
    content: string
    button: HTMLButtonElement
  } | null>(null)

  async function copy(label: string, button: HTMLButtonElement) {
    if (action?.status === "copying" && button === action.button) return
    const content =
      label === "链接"
        ? new URL("/papers#paper=" + encodeURIComponent(paper.id), location.origin).href
        : paperCitation(paper)
    const focused = document.activeElement
    const pending = { label, content, button, status: "copying" } as const
    setAction(pending)
    try {
      await navigator.clipboard.writeText(content)
      setAction((current) => (current === pending ? { ...pending, status: "copied" } : current))
    } catch {
      const fallback =
        document.activeElement === focused ? { ...pending, status: "manual" as const } : null
      setAction((current) => (current === pending ? fallback : current))
    }
  }
  return (
    <>
      {["引用", "链接"].map((label) => {
        const status = action?.label === label ? action.status : null
        return (
          <button
            key={label}
            className={styles.copy}
            type="button"
            aria-live="polite"
            aria-disabled={status === "copying"}
            onClick={(event) => copy(label, event.currentTarget)}
          >
            {status === "copied" ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
            {status === "copied"
              ? label + "已复制"
              : status === "copying"
                ? "复制中…"
                : label === "链接"
                  ? "复制站内链接"
                  : "复制引用"}
          </button>
        )
      })}
      {action?.status === "manual" && (
        <label className={styles.manual}>
          无法访问剪贴板，请手动复制{action.label}
          <textarea
            key={action.label}
            readOnly
            autoFocus
            value={action.content}
            onFocus={(event) => {
              event.currentTarget.select()
              event.currentTarget.scrollIntoView({ block: "nearest" })
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || isCompositionKey(event.nativeEvent)) return
              event.preventDefault()
              event.stopPropagation()
              setAction(null)
              action.button.focus()
            }}
          />
        </label>
      )}
    </>
  )
}

export default function PaperLibrary({
  papers,
  collections,
  initialReports,
  initialReportsUpdatedAt = 0,
  notes,
  noteLinks,
}: {
  papers: ZoteroPaper[]
  collections: ZoteroPaper["collections"]
  initialReports: PaperReport[]
  initialReportsUpdatedAt?: number
  notes: PublicPaperNote[]
  noteLinks: Record<string, string[]>
}) {
  const [reports, setReports] = useState(initialReports)
  const [status, setStatus] = useState<"loading" | "ready" | "partial" | "error">("loading")
  const [retry, setRetry] = useState(0)
  const [tab, setTab] = useState("weekly")
  const [query, setQuery] = useState("")
  const searchInput = useRef<HTMLInputElement>(null)
  const [year, setYear] = useState("")
  const [folder, setFolder] = useState("")
  const byYear = tab === "years"
  const [searchThisIssue, setSearchThisIssue] = useState(false)
  const [date, setDate] = useState(initialReports[0]?.date ?? "")
  const [limit, setLimit] = useState(30)
  // Freeze the preview and its report versions until it closes, even during a refresh.
  const [preview, setPreview] = useState<{
    entries: { paper: LibraryPaper; date?: string }[]
    index: number
    reports: PaperReport[]
  } | null>(null)
  const selected = preview?.entries[preview.index]
  const links = selected && paperLinks(selected.paper)
  const showing = !!preview
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const linkedId = useRef("")
  const previewOffsets = useRef(
    new Map<
      string,
      {
        top: number
        width: number
        block: number
        fraction: number
        expanded: boolean[]
      }
    >(),
  )
  const [missingPaper, setMissingPaper] = useState(false)
  const chosenDate = useRef(false)
  useListHistory({ query, year, folder, tab, date, searchThisIssue, limit }, (saved) => {
    chosenDate.current = true
    setQuery(saved.query)
    setYear(saved.year)
    setFolder(saved.folder)
    setTab(saved.tab)
    setDate(saved.date)
    setSearchThisIssue(saved.searchThisIssue)
    setLimit(saved.limit)
  })
  const library = useMemo(
    () => buildPaperLibrary(papers, reports, notes, noteLinks),
    [papers, reports, notes, noteLinks],
  )
  const readPapers = useMemo(
    () => library.filter((paper) => paper.readingStatus === "read"),
    [library],
  )
  const issue = reports.find((report) => report.date === date) ?? reports[0]
  const search = query.trim()
  const highlight = useMemo(
    () => createHighlighter(paperSearchRef(query)?.replace(/^(arxiv|doi):/, "") ?? query),
    [query],
  )
  const allIssues = tab === "weekly" && !!search && !searchThisIssue
  const issueDate = allIssues ? undefined : issue?.date
  const { entries, counts, total } = useMemo(
    () =>
      byYear
        ? yearlyPapers(readPapers, search, year)
        : weeklyPapers(tab === "weekly" ? library : [], search, issueDate),
    [library, readPapers, byYear, year, tab, search, issueDate],
  )

  const peak = Math.max(1, ...counts.values())
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [search, issueDate, year, tab])

  useEffect(() => {
    let subscribed = true
    const applyReports = (nextReports: PaperReport[]) => {
      if (!subscribed) return
      setReports(nextReports)
      setDate((current) =>
        chosenDate.current && nextReports.some((report) => report.date === current)
          ? current
          : nextReports[0].date,
      )
    }
    const latest = loadPaperReports(initialReports, initialReportsUpdatedAt)
    void (async () => {
      let latestAvailable = true
      try {
        const cached = getCachedPaperReports()
        if (cached) applyReports(cached)
        applyReports(await latest)
      } catch {
        // The full archive also contains the latest issue and may still be available.
        latestAvailable = false
      }
      if (!subscribed) return
      try {
        applyReports(await loadPaperReports(undefined, 0, "all"))
        if (subscribed) setStatus("ready")
      } catch {
        if (subscribed) setStatus(latestAvailable ? "partial" : "error")
      }
    })()
    return () => {
      subscribed = false
    }
  }, [initialReports, initialReportsUpdatedAt, retry])

  useEffect(() => {
    if (!showing) return
    const element = dialog.current
    element?.showModal()
    closeButton.current?.focus({ preventScroll: true })
    const roots = [document.body, document.getElementById("app-scroll-root")].filter(
      (item): item is HTMLElement => !!item,
    )
    const overflow = roots.map((item) => item.style.overflowY)
    roots.forEach((item) => {
      item.style.overflowY = "hidden"
    })
    return () => {
      element?.close()
      roots.forEach((item, index) => {
        item.style.overflowY = overflow[index]
      })
      if (trigger.current?.isConnected) {
        if (trigger.current.hasAttribute("data-paper-id"))
          trigger.current.scrollIntoView({ block: "nearest" })
        trigger.current.focus({ preventScroll: true })
      } else if (linkedId.current) {
        const row = document.querySelector<HTMLElement>(
          `[data-paper-id="${CSS.escape(linkedId.current)}"]`,
        )
        const target =
          row ??
          document.querySelector<HTMLElement>('[aria-label="论文视图"] [aria-pressed="true"]')
        target?.scrollIntoView({ block: "nearest" })
        target?.focus({ preventScroll: true })
      }
      linkedId.current = ""
      trigger.current = null
    }
  }, [showing])

  useEffect(() => {
    const article = dialog.current?.querySelector("article")
    if (!selected || !article) return
    const observer = observeReadingOverflow(article)
    article.querySelectorAll<HTMLAnchorElement>('a[href]:not([href^="#"])').forEach((link) => {
      link.target = "_blank"
      link.rel = "noopener noreferrer"
    })
    return () => observer.disconnect()
  }, [selected])

  // Preserve each article's scroll position only during this preview session.
  useLayoutEffect(() => {
    const article = dialog.current?.querySelector("article")
    const positions = previewOffsets.current
    if (!selected || !article) {
      positions.clear()
      return
    }
    const id = selected.paper.id
    const sections = Array.from(article.querySelectorAll("details"))
    const blocks = Array.from(
      article.querySelectorAll("h2,h3,h4,h5,h6,p,dt,summary,li,tr,pre,blockquote"),
    )
    const saved = positions.get(id)
    if (saved)
      sections.forEach((section, i) => {
        section.open = saved.expanded[i] ?? section.open
      })
    article.scrollTop = saved?.top ?? 0

    // A different column width invalidates pixel offsets. Follow the same
    // paragraph in both the active article and previously visited issues.
    let width = saved?.width ?? article.clientWidth
    const remember = () => {
      if (!width || width !== article.clientWidth) return
      const line = article.getBoundingClientRect().top + 40
      const block = blocks.findIndex((el) => el.getBoundingClientRect().bottom > line)
      const rect = blocks[block]?.getBoundingClientRect()
      positions.set(id, {
        top: article.scrollTop,
        width,
        block,
        fraction: rect?.height ? Math.max(0, (line - rect.top) / rect.height) : 0,
        expanded: sections.map((entry) => entry.open),
      })
    }
    const reflow = () => {
      if (!article.clientWidth || article.clientWidth === width) return
      width = article.clientWidth
      const position = positions.get(id)
      if (position?.top) {
        const rect = blocks[position.block]?.getBoundingClientRect()
        if (rect?.height)
          article.scrollTop +=
            rect.top + position.fraction * rect.height - article.getBoundingClientRect().top - 40
      }
      remember()
    }
    reflow()
    const observer = new ResizeObserver(reflow)
    observer.observe(article)
    article.addEventListener("scroll", remember, { passive: true })
    article.addEventListener("toggle", remember, true)
    return () => {
      observer.disconnect()
      article.removeEventListener("scroll", remember)
      article.removeEventListener("toggle", remember, true)
    }
  }, [selected])

  function changeTab(value: string) {
    setTab(value)
    if (value !== "read") setFolder("")
    setLimit(30)
  }

  function emptyActions() {
    if (!search) return null
    const weekly = tab === "weekly"
    const otherMatches = total
      ? 0
      : weekly
        ? yearlyPapers(readPapers, search, "").total
        : weeklyPapers(library, search).total
    return (
      <>
        {otherMatches > 0 && (
          <button
            className={styles.more}
            type="button"
            onClick={() => {
              setSearchThisIssue(false)
              changeTab(weekly ? "read" : "weekly")
              searchInput.current?.focus()
            }}
          >
            在{weekly ? "读过的论文" : "周报"}中查看 {otherMatches} 篇
          </button>
        )}
        <button
          type="button"
          className={styles.more}
          onClick={() => {
            if (!total) setQuery("")
            setSearchThisIssue(false)
            setYear("")
            setLimit(30)
            searchInput.current?.focus()
          }}
        >
          {total ? `查看全部${byYear ? "年份" : "期数"}的 ${total} 篇匹配` : "清空搜索"}
        </button>
      </>
    )
  }
  // Stable links open the same preview as the catalogue. Keep the selected
  // snapshot intact when the weekly report refreshes in the background.
  useEffect(() => {
    function followPaper(event?: HashChangeEvent) {
      if (!location.hash.startsWith("#paper=")) {
        setMissingPaper(false)
        if (event && new URL(event.oldURL).hash.startsWith("#paper=")) {
          // Browser Back restores the outgoing list. An explicit close still
          // reveals the linked paper in its own collection.
          if (history.state?.journalList?.url === location.href) linkedId.current = ""
          setPreview(null)
        }
        return
      }
      const id =
        paperSearchRef(location.href) ?? new URLSearchParams(location.hash.slice(1)).get("paper")
      const paper = id && library.find((p) => p.id === id || p.refs.includes(id))
      if (!paper || (paper.readingStatus !== "read" && !paper.reports.length)) {
        if (event) setPreview(null)
        setMissingPaper(true)
        return
      }
      setMissingPaper(false)
      if (!event && linkedId.current === paper.id) return
      const read = paper.readingStatus === "read"
      const day = paper.reports[0]?.date
      const ordered = read
        ? readPapers.map((paper) => ({ paper, date: paper.reports[0]?.date }))
        : weeklyPapers(library, "", day).entries
      const index = ordered.findIndex((entry) => entry.paper === paper)
      if (index < 0) return
      linkedId.current = paper.id
      trigger.current = null
      setQuery("")
      setSearchThisIssue(false)
      setYear("")
      setFolder("")
      setLimit(Math.ceil((index + 1) / 30) * 30)
      if (!read && day) {
        chosenDate.current = true
        setDate(day)
      }
      setTab(read ? "read" : "weekly")
      setPreview((old) =>
        old?.entries[old.index].paper.id === paper.id ? old : { entries: ordered, index, reports },
      )
    }
    // A native fragment change has no router state. Sync it immediately so
    // a pending preview close cannot replace the new URL before hashchange.
    function syncPaperLink(event: PopStateEvent) {
      if (event.state === null && location.hash.startsWith("#paper="))
        history.replaceState(null, "", location.href)
    }
    const frame = requestAnimationFrame(() => followPaper())
    window.addEventListener("popstate", syncPaperLink)
    window.addEventListener("hashchange", followPaper)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("popstate", syncPaperLink)
      window.removeEventListener("hashchange", followPaper)
    }
  }, [library, readPapers, reports])
  const close = () => {
    if (location.hash.startsWith("#paper="))
      history.replaceState(null, "", location.pathname + location.search)
    setMissingPaper(false)
    setPreview(null)
  }
  function openPaper(paper: LibraryPaper, target: HTMLElement, folderPapers?: LibraryPaper[]) {
    if (missingPaper) close()
    trigger.current = target
    if (tab === "weekly") chosenDate.current = true
    const ordered = folderPapers
      ? folderPapers.map((item) => ({ paper: item, date: item.reports[0]?.date }))
      : entries
    const index = ordered.findIndex((entry) => entry.paper === paper)
    setPreview(
      index < 0
        ? { entries: [{ paper, date: paper.reports[0]?.date }], index: 0, reports }
        : { entries: ordered, index, reports },
    )
  }

  function move(delta: number) {
    if (!preview?.entries[preview.index + delta]) return
    const article = dialog.current?.querySelector("article")
    if (location.hash.startsWith("#paper=")) {
      const next = preview.entries[preview.index + delta].paper
      linkedId.current = next.id
      setLimit((limit) => Math.max(limit, preview.index + delta + 1))
      history.replaceState(null, "", "#paper=" + encodeURIComponent(next.id))
    }
    // A focused link in the outgoing article disappears on navigation.
    if (article?.contains(document.activeElement)) {
      closeButton.current?.focus({ preventScroll: true })
    }
    setPreview((current) => {
      if (!current || !current.entries[current.index + delta]) return current
      return { ...current, index: current.index + delta }
    })
  }

  return (
    <main data-page-palette="papers" className={`${reading.panel} ${styles.page}`}>
      <section
        className={styles.catalogue}
        aria-label="论文目录"
        onKeyDown={(event) => {
          if (event.key === "Escape" && (event.target as Element).matches("[data-paper-id]")) {
            event.preventDefault()
            searchInput.current?.focus({ preventScroll: true })
            searchInput.current?.scrollIntoView({ block: "center" })
          }
        }}
      >
        <header className={`journal-head ${styles.toolbar}`}>
          <div className={styles.masthead}>
            <h1 className="journal-title">论文</h1>
            <span aria-hidden="true" className="journal-sketch" />
          </div>
          <div className={styles.tabs} role="group" aria-label="论文视图">
            {[
              ["weekly", "TDA 周报"],
              ["read", "读过的论文"],
              ["years", "年份索引"],
            ].map(([value, label]) => (
              <button
                type="button"
                key={value}
                aria-pressed={tab === value}
                onClick={() => changeTab(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="journal-search">
            <Search size={16} aria-hidden />
            <input
              ref={searchInput}
              type="search"
              aria-label="搜索论文"
              enterKeyHint="search"
              onKeyDown={(event) => {
                if (event.key !== "Enter" || isCompositionKey(event.nativeEvent) || !search) return
                const first = event.currentTarget
                  .closest("section")
                  ?.querySelector<HTMLElement>("[data-paper-id]")
                if (!first) return
                event.preventDefault()
                first.focus({ preventScroll: true })
                first.scrollIntoView({ block: "center" })
              }}
              placeholder="题名、作者、编号"
              title="按题名、作者、DOI 或 arXiv 编号搜索"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setYear("")
                if (!event.target.value.trim()) setSearchThisIssue(false)
                setLimit(30)
              }}
            />
          </label>
        </header>
        {missingPaper && !showing && status !== "loading" && (
          <p className={styles.status} role="status">
            {status === "ready" ? "未找到链接中的论文。" : "已加载的论文中没有这个条目。"}
            <button
              type="button"
              onClick={() => {
                close()
                searchInput.current?.focus()
              }}
            >
              搜索其他论文
            </button>
          </p>
        )}
        {tab === "weekly" && (status === "partial" || status === "error") && (
          <p className={styles.status} role="status">
            {status === "partial"
              ? "往期周报暂不可用，正在展示最新一期。"
              : "周报更新暂不可用，正在展示已保存的内容。"}
            <button
              type="button"
              onClick={() => {
                setStatus("loading")
                setRetry((attempt) => attempt + 1)
                searchInput.current?.focus()
              }}
            >
              重试加载周报
            </button>
          </p>
        )}
        {tab === "read" ? (
          <PaperFolderGraph
            papers={readPapers}
            collections={collections}
            folder={folder}
            setFolder={setFolder}
            query={query}
            onOpen={openPaper}
            emptyActions={emptyActions}
          />
        ) : (
          <div className={styles.weeklyWorkspace}>
            {byYear ? (
              <nav className={styles.issues} aria-label="发表年份">
                <h2>发表年份</h2>
                <select
                  className={styles.yearSelect}
                  aria-label="选择发表年份"
                  value={year}
                  onChange={(event) => {
                    setYear(event.target.value)
                    setLimit(30)
                  }}
                >
                  <option value="">全部年份 · {total} 篇</option>
                  {Array.from(counts, ([key, count]) => (
                    <option key={key} value={key}>
                      {key} · {count} 篇
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-pressed={!year}
                  onClick={() => {
                    setYear("")
                    setLimit(30)
                  }}
                >
                  全部年份<small>{total} 篇</small>
                </button>
                {Array.from(counts, ([key, count]) => (
                  <button
                    className={styles.year}
                    key={key}
                    type="button"
                    aria-pressed={year === key}
                    onClick={() => {
                      setYear(year === key ? "" : key)
                      setLimit(30)
                    }}
                  >
                    <span>{key}</span>
                    <i aria-hidden style={{ width: (count / peak) * 100 + "%" }} />
                    <small>{count} 篇</small>
                  </button>
                ))}
              </nav>
            ) : (
              <nav className={styles.issues} aria-label="周报期数">
                <h2>周报期数</h2>
                {search && (
                  <button
                    type="button"
                    aria-pressed={allIssues}
                    onClick={() => {
                      setSearchThisIssue(false)
                      setLimit(30)
                    }}
                  >
                    全部期数 <small>{total} 篇</small>
                  </button>
                )}
                {reports.map((report) => (
                  <button
                    type="button"
                    key={report.date}
                    aria-pressed={issueDate === report.date}
                    onClick={() => {
                      chosenDate.current = true
                      setDate(report.date)
                      setSearchThisIssue(!!search)
                      setLimit(30)
                    }}
                  >
                    <time dateTime={report.date}>{report.date}</time>
                    <small>{counts.get(report.date) ?? 0} 篇</small>
                  </button>
                ))}
              </nav>
            )}
            <div ref={list} data-list-scroll className={styles.paperListScroll}>
              {byYear ? (
                <div className={`${styles.issue} ${styles.issueHeading}`}>
                  <h2>{year || "读过的论文"}</h2>
                  <span role="status">
                    {entries.length} 篇{!year && counts.size > 0 && " · " + counts.size + " 组"}
                  </span>
                </div>
              ) : search ? (
                <div className={`${styles.issue} ${styles.issueHeading}`}>
                  <h2>周报搜索结果</h2>
                  <span role="status">
                    {issueDate ?? "全部期数"} · {entries.length} 篇
                    {status === "loading" && " · 正在加载往期…"}
                  </span>
                </div>
              ) : (
                issue && (
                  <section className={styles.issue} aria-label="本期周报">
                    <div className={styles.issueHeading}>
                      <h2>TDA 每周新论文报告</h2>
                      <span>
                        {issue.date} · {issue.papers.length} 篇选读
                      </span>
                    </div>
                    {(issue.introduction || issue.conclusion) && (
                      <details
                        className={`${reading.overview} ${styles.reportOverview}`}
                        key={issue.date}
                      >
                        <summary>
                          本期导读与综合判断 <ChevronDown size={18} aria-hidden="true" />
                        </summary>
                        <div className={reading.overviewBody}>
                          {issue.introduction && (
                            <div
                              className={reading.prose}
                              dangerouslySetInnerHTML={{ __html: issue.introduction }}
                            />
                          )}
                          {issue.conclusion && (
                            <div
                              className={reading.prose}
                              dangerouslySetInnerHTML={{ __html: issue.conclusion }}
                            />
                          )}
                        </div>
                      </details>
                    )}
                  </section>
                )
              )}
              <ol className={styles.list}>
                {entries.slice(0, limit).map(({ paper, date }, index) => (
                  <li key={paper.id}>
                    {byYear && !year && entries[index - 1]?.paper.year !== paper.year && (
                      <h3 className={styles.yearBreak}>{paper.year || "年份不详"}</h3>
                    )}
                    <button
                      type="button"
                      className={styles.entry}
                      data-paper-id={paper.id}
                      aria-haspopup="dialog"
                      aria-controls="paper-library-preview"
                      onClick={(event) => openPaper(paper, event.currentTarget)}
                    >
                      <span className={styles.number}>{String(index + 1).padStart(2, "0")}</span>
                      <span className={styles.entryBody}>
                        {allIssues && (
                          <span className={styles.issueDate}>
                            <time dateTime={date}>{date}</time>
                            {paper.reports.length > 1 && ` · 共 ${paper.reports.length} 期`}
                          </span>
                        )}
                        <span className={styles.paperTitle}>{highlight(paper.title)}</span>
                        {(search || paper.authors.length > 0 || paper.year) && (
                          <span className={styles.byline}>
                            {highlight(paperByline(paper, search))}
                          </span>
                        )}
                        <Badges paper={paper} weekly={!byYear} />
                      </span>
                      <ArrowUpRight size={17} aria-hidden className={styles.arrow} />
                    </button>
                  </li>
                ))}
              </ol>
              {!entries.length && (byYear || status !== "loading") && (
                <div className={styles.empty}>
                  <BookOpen size={25} aria-hidden />
                  <h2>
                    {byYear || status === "ready" ? "没有找到论文" : "已加载的周报中没有匹配结果"}
                  </h2>
                  {emptyActions()}
                </div>
              )}
              {entries.length > limit && (
                <button
                  type="button"
                  className={styles.more}
                  onClick={() => {
                    setLimit(limit + 30)
                    focusNewResult(
                      () => list.current?.querySelectorAll<HTMLButtonElement>("ol button")[limit],
                    )
                  }}
                >
                  再看 {Math.min(entries.length - limit, 30)} 篇
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <dialog
        ref={dialog}
        id="paper-library-preview"
        className={`${reading.dialog} ${reading.paperDialog} ${styles.preview}`}
        aria-labelledby="library-paper-title"
        onCancel={close}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
          if (
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            isCompositionKey(event.nativeEvent) ||
            !window.getSelection()?.isCollapsed ||
            (event.target as HTMLElement).closest(
              "input, textarea, select, [contenteditable], pre, code, table, .katex, .katex-display",
            )
          )
            return
          event.preventDefault()
          move(event.key === "ArrowLeft" ? -1 : 1)
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close()
        }}
      >
        {selected && preview && (
          <div className={reading.window}>
            <header className={reading.windowHeader}>
              <span>论文预览</span>
              {preview.entries.length > 1 && (
                <div className={styles.pager}>
                  <button
                    className={reading.iconButton}
                    type="button"
                    aria-label="上一篇论文"
                    title="上一篇（←）"
                    aria-disabled={preview.index === 0}
                    onClick={() => move(-1)}
                  >
                    <ChevronLeft size={20} aria-hidden />
                  </button>
                  <span role="status">
                    {preview.index + 1} / {preview.entries.length}
                  </span>
                  <button
                    className={reading.iconButton}
                    type="button"
                    aria-label="下一篇论文"
                    title="下一篇（→）"
                    aria-disabled={preview.index === preview.entries.length - 1}
                    onClick={() => move(1)}
                  >
                    <ChevronRight size={20} aria-hidden />
                  </button>
                </div>
              )}
              <button
                type="button"
                className={reading.iconButton}
                aria-label="关闭论文预览"
                onClick={close}
                ref={closeButton}
              >
                <X size={20} aria-hidden />
              </button>
            </header>
            <article key={selected.paper.id} className={reading.reading}>
              <div className={reading.articleContent}>
                <h2
                  id="library-paper-title"
                  aria-live="polite"
                  className={`${reading.paperTitle} ${styles.previewTitle}`}
                >
                  {selected.paper.title}
                </h2>
                <p className={styles.byline}>
                  {[selected.paper.authors.join(" · "), selected.paper.year]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <Badges paper={selected.paper} />
                <dl className={styles.identifiers}>
                  {selected.paper.doi && (
                    <>
                      <dt>DOI</dt>
                      <dd>
                        {links?.doi ? (
                          <a
                            className={reading.source}
                            href={links.doi}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {selected.paper.doi}
                          </a>
                        ) : (
                          selected.paper.doi
                        )}
                      </dd>
                    </>
                  )}
                  {selected.paper.arxiv && (
                    <>
                      <dt>arXiv</dt>
                      <dd>
                        {links?.arxiv ? (
                          <a
                            className={reading.source}
                            href={links.arxiv}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {selected.paper.arxiv}
                          </a>
                        ) : (
                          selected.paper.arxiv
                        )}
                      </dd>
                    </>
                  )}
                  {!!selected.paper.collections.length && (
                    <>
                      <dt>分类</dt>
                      <dd>{selected.paper.collections.map((item) => item.name).join(" / ")}</dd>
                    </>
                  )}
                </dl>
                <div className={styles.actions}>
                  {selected.paper.url && (
                    <a
                      className={reading.source}
                      href={selected.paper.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      阅读原文 <ArrowUpRight size={14} aria-hidden />
                    </a>
                  )}
                  <CopyPaperText paper={selected.paper} />
                </div>
                {(selected.paper.abstractHtml || selected.paper.abstract) && (
                  <section className={styles.previewSection}>
                    <h3>摘要</h3>
                    {selected.paper.abstractHtml ? (
                      <div
                        className={reading.prose}
                        dangerouslySetInnerHTML={{ __html: selected.paper.abstractHtml }}
                      />
                    ) : (
                      <p className={reading.prose}>{selected.paper.abstract}</p>
                    )}
                  </section>
                )}
                {selected.paper.notes.length > 0 && (
                  <section className={styles.previewSection}>
                    <h3>个人阅读笔记</h3>
                    {selected.paper.notes.map((note) => (
                      <div key={note.route} className={styles.note}>
                        <Link
                          href={encodeURI(note.route)}
                          prefetch={false}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {note.title}
                          <ArrowUpRight size={14} aria-hidden />
                        </Link>
                        {(note.dates.modified || note.dates.created) && (
                          <time dateTime={note.dates.modified ?? note.dates.created}>
                            {(note.dates.modified ?? note.dates.created)?.slice(0, 10)}
                          </time>
                        )}
                        {note.html ? (
                          <div
                            className={`${reading.prose} ${styles.noteBody}`}
                            dangerouslySetInnerHTML={{ __html: note.html }}
                          />
                        ) : note.description ? (
                          <p>{note.description}</p>
                        ) : null}
                      </div>
                    ))}
                  </section>
                )}
                {selected.paper.reports.length > 0 && (
                  <section className={styles.previewSection}>
                    <h3>周报收录</h3>
                    {selected.paper.reports.map((entry) => {
                      const paper = preview.reports.find((report) => report.date === entry.date)
                        ?.papers[entry.index]
                      return paper ? (
                        <details
                          className={reading.overview}
                          key={`${entry.date}-${entry.index}`}
                          open={entry.date === selected.date}
                        >
                          <summary>
                            {entry.date} {paper.priority && ` · 阅读优先级 ${paper.priority}`}
                            <ChevronDown size={18} aria-hidden="true" />
                          </summary>
                          <div className={reading.overviewBody}>
                            <div
                              className={reading.prose}
                              dangerouslySetInnerHTML={{ __html: paper.html }}
                            />
                          </div>
                        </details>
                      ) : null
                    })}
                  </section>
                )}
              </div>
            </article>
          </div>
        )}
      </dialog>
    </main>
  )
}
