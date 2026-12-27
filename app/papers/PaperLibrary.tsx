"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowUpRight, BookOpen, ChevronDown, Search } from "lucide-react"
import {
  buildPaperLibrary,
  paperByline,
  paperSearchRef,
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
import PaperPreview, { Badges, type Preview } from "./PaperPreview"
import { createHighlighter, focusNewResult } from "@/components/SearchMatch"
import { focusListRow, revealListFilter, useListHistory } from "@/components/useListHistory"
import { isCompositionKey } from "@/lib/search"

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
  const pendingRow = useRef<"first" | "last" | null>(null)
  const [year, setYear] = useState("")
  const [folder, setFolder] = useState("")
  const [showGraph, setShowGraph] = useState(false)
  const [expanded, setExpanded] = useState(() => new Set<string>())
  const byYear = tab === "years"
  const [searchThisIssue, setSearchThisIssue] = useState(false)
  const [date, setDate] = useState(initialReports[0]?.date ?? "")
  const [limit, setLimit] = useState(30)
  // Freeze the preview and its report versions until it closes, even during a refresh.
  const [preview, setPreview] = useState<Preview | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const filters = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const linkedId = useRef("")
  const [missingPaper, setMissingPaper] = useState(false)
  const chosenDate = useRef(false)
  const listState = { query, year, folder, expanded, showGraph, tab, date, searchThisIssue, limit }
  useListHistory(listState, (saved) => {
    chosenDate.current = true
    setQuery(saved.query)
    setYear(saved.year)
    setFolder(saved.folder)
    setExpanded(saved.expanded)
    setShowGraph(saved.showGraph)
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
  // Reserve the full result count's digit width before the next batch appears.
  const numberWidth = Math.max(2, String(entries.length).length) + "ch"
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [search, issueDate, year, tab])

  useLayoutEffect(() => {
    const pane = filters.current
    if (!pane) return
    const reveal = () => revealListFilter(pane)
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [tab, issueDate, year, reports])

  function focusResult(pane: Element, row: HTMLButtonElement | undefined, index: number) {
    if (row) focusListRow(row, pane)
    else {
      setLimit(Math.ceil((index + 1) / 30) * 30)
      focusNewResult(() => pane.querySelectorAll<HTMLButtonElement>("[data-paper-id]")[index])
    }
  }

  // The latest issue can be searchable before the full archive is available.
  useLayoutEffect(() => {
    if (!pendingRow.current || (allIssues && status === "loading")) return
    const edge = pendingRow.current
    pendingRow.current = null
    const pane = list.current
    if (!pane || !allIssues || status !== "ready" || !entries.length) return
    if (document.activeElement !== searchInput.current) return
    const index = edge === "first" ? 0 : entries.length - 1
    focusResult(pane, pane.querySelectorAll<HTMLButtonElement>("[data-paper-id]")[index], index)
  }, [allIssues, status, entries.length])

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
    // A latest-only response says nothing about the issue the reader left.
    // Keep cached back issues until the full archive can replace them.
    const archive = getCachedPaperReports("all")
    function applyLatest(reports: PaperReport[]) {
      const day = reports[0].date
      if (!archive) applyReports(reports)
      else if (archive[0].date > day) applyReports(archive)
      else applyReports([...reports, ...archive.filter((issue) => issue.date < day)])
    }
    void (async () => {
      let latestAvailable = true
      try {
        const cached = getCachedPaperReports()
        if (cached) applyLatest(cached)
        else if (archive) applyReports(archive)
        applyLatest(await latest)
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

  function restoreFocus() {
    if (trigger.current?.isConnected) {
      if (trigger.current.hasAttribute("data-paper-id"))
        trigger.current.scrollIntoView({ block: "nearest" })
      trigger.current.focus({ preventScroll: true })
    } else if (linkedId.current) {
      const row = document.querySelector<HTMLElement>(
        `[data-paper-id="${CSS.escape(linkedId.current)}"]`,
      )
      const target =
        row ?? document.querySelector<HTMLElement>('[aria-label="论文视图"] [aria-pressed="true"]')
      target?.scrollIntoView({ block: "nearest" })
      target?.focus({ preventScroll: true })
    }
    linkedId.current = ""
    trigger.current = null
  }

  function changeTab(value: string) {
    if (missingPaper) close()
    setTab(value)
    if (value !== "read") {
      setFolder("")
      setExpanded(new Set())
    }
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
            data-list-field="other-papers"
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
          data-list-field="relax-papers"
          onClick={() => {
            if (!total) setQuery("")
            setSearchThisIssue(false)
            if (total && byYear) setYear("")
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
        if (event) {
          setPreview(null)
          // A same-page search can see a newer issue. Recheck through the
          // shared cache once per navigation, never on a report render.
          if (id) {
            setStatus("loading")
            setRetry((attempt) => attempt + 1)
          }
        }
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
    if (location.hash.startsWith("#paper=")) {
      // Closing the preview leaves two adjacent /papers entries. Keep the
      // destination's list as well, so Forward can return to the linked paper.
      const url = location.origin + location.pathname + location.search
      const journalList = { url, filters: listState, paper: linkedId.current }
      history.replaceState({ journalList }, "", url)
    }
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

  function move(index: number) {
    if (!preview) return
    if (location.hash.startsWith("#paper=")) {
      const next = preview.entries[index].paper
      linkedId.current = next.id
      setLimit((limit) => Math.max(limit, index + 1))
      history.replaceState(null, "", "#paper=" + encodeURIComponent(next.id))
    }
    setPreview({ ...preview, index })
  }

  return (
    <main data-page-palette="papers" className={`${reading.panel} ${styles.page}`}>
      <section
        className={styles.catalogue}
        aria-label="论文目录"
        onKeyDown={(event) => {
          const current = event.target
          const field = current === searchInput.current
          const filter = current instanceof HTMLButtonElement && filters.current?.contains(current)
          pendingRow.current = null
          const targets = `[data-paper-id], .${styles.empty} button`
          if (
            (!field &&
              !filter &&
              (!(current instanceof HTMLButtonElement) || !current.matches(targets))) ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.shiftKey ||
            isCompositionKey(event.nativeEvent)
          )
            return
          if (!field && event.key === "Escape") {
            event.preventDefault()
            searchInput.current?.focus({ preventScroll: true })
            searchInput.current?.scrollIntoView({ block: "center" })
            return
          }
          if (filter && filters.current) {
            const key = event.key
            const previous = key === "ArrowLeft" || key === "ArrowUp"
            if (!previous && !["ArrowRight", "ArrowDown", "Home", "End"].includes(key)) return
            event.preventDefault()
            const options = Array.from(filters.current.querySelectorAll("button"))
            const index = options.indexOf(current)
            const next =
              key === "Home"
                ? options[0]
                : key === "End"
                  ? options.at(-1)
                  : options[index + (previous ? -1 : 1)]
            if (next) focusListRow(next, filters.current)
            return
          }
          const enter = field && event.key === "Enter" && search
          if (
            !enter &&
            event.key !== "ArrowDown" &&
            event.key !== "ArrowUp" &&
            (field || (event.key !== "Home" && event.key !== "End"))
          )
            return
          const pane = event.currentTarget.querySelector("[data-list-scroll]")
          if (!pane) return
          const rows = Array.from(pane.querySelectorAll<HTMLButtonElement>(targets))
          if (!rows.length) {
            if (field && allIssues && status === "loading") {
              event.preventDefault()
              pendingRow.current = event.key === "ArrowUp" ? "last" : "first"
            }
            return
          }
          if (enter && !rows[0].hasAttribute("data-paper-id")) return
          const total = entries.length || rows.length
          let next = rows.findIndex((row) => row === current)
          if (field) next = event.key === "ArrowUp" ? total - 1 : 0
          else if (event.key === "Home") next = 0
          else if (event.key === "End") next = total - 1
          else next += event.key === "ArrowDown" ? 1 : -1
          event.preventDefault()
          if (next < 0 || next >= total) return
          focusResult(pane, rows[next], next)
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
                data-list-field={`paper-view-${value}`}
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
              onBlur={() => {
                pendingRow.current = null
              }}
              onCompositionStart={() => {
                if (missingPaper) close()
                pendingRow.current = null
              }}
              onCompositionEnd={(event) => {
                if (!event.currentTarget.value.trim()) setSearchThisIssue(false)
              }}
              placeholder="题名、作者、编号"
              title="按题名、作者、DOI 或 arXiv 编号搜索"
              value={query}
              onChange={(event) => {
                // A late issue must not open over a new search.
                if (missingPaper) close()
                pendingRow.current = null
                setQuery(event.target.value)
                if (!event.target.value.trim() && !(event.nativeEvent as InputEvent).isComposing)
                  setSearchThisIssue(false)
                setLimit(30)
              }}
            />
          </label>
        </header>
        {missingPaper && !preview && status !== "loading" && (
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
            {status === "partial" && reports.length === 1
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
            expanded={expanded}
            setExpanded={setExpanded}
            showGraph={showGraph}
            setShowGraph={setShowGraph}
            query={query}
            onOpen={openPaper}
            emptyActions={emptyActions}
          />
        ) : (
          <div className={styles.weeklyWorkspace}>
            {byYear ? (
              <nav
                ref={filters}
                className={styles.issues}
                aria-label="发表年份"
                onBlur={(event) => {
                  if (!event.relatedTarget && event.target.isConnected && !event.target.offsetWidth)
                    focusListRow(event.target, event.currentTarget)
                }}
              >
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
                  data-list-field="years-all"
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
                    data-list-field={`year-${key}`}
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
              <nav ref={filters} className={styles.issues} aria-label="周报期数">
                <h2>周报期数</h2>
                {search && (
                  <button
                    type="button"
                    data-list-field="issues-all"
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
                    data-list-field={`issue-${report.date}`}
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
                        <summary data-list-field={`overview-${issue.date}`}>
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
                      <span className={styles.number} style={{ width: numberWidth }}>
                        {String(index + 1).padStart(2, "0")}
                      </span>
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
                    {byYear && year
                      ? "所选年份没有匹配的论文"
                      : byYear || status === "ready"
                        ? "没有找到论文"
                        : "已加载的周报中没有匹配结果"}
                  </h2>
                  {emptyActions()}
                </div>
              )}
              {entries.length > limit && (
                <button
                  type="button"
                  className={styles.more}
                  data-list-field="more-papers"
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

      <PaperPreview preview={preview} close={close} onMove={move} restoreFocus={restoreFocus} />
    </main>
  )
}
