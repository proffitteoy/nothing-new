"use client"

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { ArrowDown, ChevronDown, Clapperboard, Play, RotateCcw, Search, Star } from "lucide-react"
import {
  ANIME_BATCH_SIZE,
  getAnimeTitle,
  type AnimeItem,
  type AnimeSnapshot,
} from "../../lib/anime/schema"
import { useImageLoadingPolicy } from "../../lib/image-loading"
import AnimeCoverImage from "./AnimeCoverImage"
import AnimeLoading from "./loading"
import { loadAnimeSnapshot } from "../../lib/anime/client"
import { groupAnimeByScore, searchAnime, sortAnimeByScore } from "./collection"
import {
  animeSubjectId,
  foldSearchText,
  isCompositionKey,
  matchingDetails,
  searchTerms,
} from "@/lib/search"
import { createHighlighter, focusNewResult } from "@/components/SearchMatch"
import { focusListRow, listLink, useListHistory } from "@/components/useListHistory"
import { scrollOffset, pageScroller, nextHistoryId } from "@/lib/page-scroll"

function useProgressiveCount(total: number) {
  const [count, setCount] = useState(ANIME_BATCH_SIZE)
  const sentinelRef = useRef<HTMLDivElement>(null)

  const loadMore = useCallback(() => {
    setCount((current) => Math.min(total, current + ANIME_BATCH_SIZE))
  }, [total])

  useEffect(() => {
    const element = sentinelRef.current
    if (!element || count >= total || typeof IntersectionObserver === "undefined") return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) loadMore()
      },
      { rootMargin: "320px 0px" },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [count, loadMore, total])

  return {
    count,
    remaining: Math.max(0, total - count),
    sentinelRef,
    loadMore,
    setCount,
    reset: () => setCount(ANIME_BATCH_SIZE),
  }
}

export default function AnimeShelf() {
  const [snapshot, setSnapshot] = useState<AnimeSnapshot | null>(null)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true

    void loadAnimeSnapshot()
      .then((data) => {
        if (active) setSnapshot(data)
      })
      .catch((loadError) => {
        if (!active) return
        console.error(
          "[AnimeShelf] failed to load anime data:",
          loadError instanceof Error ? loadError.message : "unknown error",
        )
        setError(true)
      })

    return () => {
      active = false
    }
  }, [reloadKey])

  if (!snapshot) {
    return error ? (
      <ShelfState
        title="番剧数据暂时不可用"
        action={() => {
          setError(false)
          setSnapshot(null)
          setReloadKey((key) => key + 1)
        }}
      />
    ) : (
      <AnimeLoading />
    )
  }

  return <AnimeShelfContent snapshot={snapshot} retried={reloadKey > 0} />
}

function subjectQuery(hash: string) {
  const id = Number(hash.match(/^#subject=(\d+)$/)?.[1])
  return Number.isSafeInteger(id) && id > 0 ? "#" + id : ""
}

// A list can be several Back steps away, even after this shelf unmounts.
// Distinguish visits to the same URL without putting a search in the fragment.
const savedLists = new Map<
  string,
  {
    query: string
    filter: string
    year: string
    top: number
    watching: number
    watched: number
    href?: string
    field?: string | null
    selection?: [number | null, number | null, string | null]
  }
>()

function identifyList(editSubject = false) {
  const key = history.state?.animeList
  if (!editSubject && typeof key === "string" && key.startsWith("list-")) return key
  const animeList = "list-" + nextHistoryId()
  if (editSubject) history.replaceState({ animeList }, "", location.pathname + location.search)
  else history.replaceState({ ...history.state, animeList }, "", location.href)
  return animeList
}

function shelfEntry(): string {
  if (typeof window === "undefined") return ""
  const entry = history.state?.animeList
  return location.hash || (typeof entry === "string" && entry.startsWith("list-") ? entry : "")
}

function airYear(item: AnimeItem) {
  return item.airDate?.match(/^\d{4}(?=-|$)/)?.[0] ?? "年份不详"
}

function matchesFilter(item: AnimeItem, filter: string) {
  return (
    filter === "all" ||
    item.status === filter ||
    (item.status === "watched" && String(item.score ?? "unrated") === filter)
  )
}

const shelfItems = ":is(#watching, #watched) :is(a, button)"

function adjacentCover(shelf: HTMLElement, active: HTMLElement, key: string) {
  // Score groups may end in short rows. Use the rendered row and column
  // rather than assuming a fixed number of covers at each breakpoint.
  const cards = Array.from(shelf.querySelectorAll<HTMLElement>(shelfItems))
  const i = cards.indexOf(active)
  const step = ["ArrowLeft", "ArrowUp", "Home"].includes(key) ? -1 : 1
  let next: HTMLElement | undefined
  if (key === "ArrowLeft" || key === "ArrowRight") next = cards[i + step]
  else {
    const edge = key === "Home" || key === "End"
    const current = active.getBoundingClientRect()
    let row: number | undefined
    let distance = Infinity
    for (let j = i + step; cards[j]; j += step) {
      const rect = cards[j].getBoundingClientRect()
      if (edge) {
        if (rect.top !== current.top) break
        next = cards[j]
      } else {
        if (rect.top === current.top) continue
        row ??= rect.top
        if (rect.top !== row) break
        const delta = Math.abs(rect.left - current.left)
        if (delta < distance) {
          next = cards[j]
          distance = delta
        }
      }
    }
  }
  return next
}

function AnimeShelfContent({ snapshot, retried }: { snapshot: AnimeSnapshot; retried: boolean }) {
  const loadingPolicy = useImageLoadingPolicy("anime")
  const [viewKey, setViewKey] = useState(shelfEntry)
  const listKey = useRef("")
  const invalidSubject = viewKey.startsWith("#subject=") && !subjectQuery(viewKey)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (retried && document.activeElement === document.body) input.current?.focus()
  }, [retried])
  const [query, setQuery] = useState(() => subjectQuery(viewKey))
  const [filter, setFilter] = useState("all")
  const [year, setYear] = useState("")
  const filtering = invalidSubject || !!query.trim() || filter !== "all" || !!year
  const years = useMemo(
    () =>
      [...new Set(snapshot.items.map(airYear))].sort((a, b) => (Number(b) || 0) - (Number(a) || 0)),
    [snapshot.items],
  )
  const scores = useMemo(
    () => groupAnimeByScore(snapshot.items.filter((item) => item.status === "watched")),
    [snapshot.items],
  )
  const results = useMemo(
    () => (invalidSubject ? [] : searchAnime(snapshot.items, query)),
    [snapshot.items, query, invalidSubject],
  )
  const aired = useMemo(
    () => (year ? results.filter((item) => airYear(item) === year) : results),
    [results, year],
  )
  const counts = useMemo(() => {
    const groups =
      aired === snapshot.items
        ? scores
        : groupAnimeByScore(aired.filter((item) => item.status === "watched"))
    return new Map(groups.map(({ score, items }) => [score, items.length]))
  }, [aired, scores, snapshot.items])
  const peak = Math.max(1, ...counts.values())
  const matches = useMemo(
    () => (filter === "all" ? aired : aired.filter((item) => matchesFilter(item, filter))),
    [aired, filter],
  )
  // When two filters conflict, offer only changes that will return a result.
  const suggestions = []
  if (!matches.length && !invalidSubject && (year || filter !== "all")) {
    if (!results.length && query.trim()) {
      const count = snapshot.items.filter(
        (item) => (!year || airYear(item) === year) && matchesFilter(item, filter),
      ).length
      if (count) suggestions.push({ label: "清空关键词", count, query: "", filter, year })
    } else if (year && filter !== "all") {
      const label = filter === "watching" || filter === "watched" ? "取消状态" : "取消评分"
      if (aired.length) suggestions.push({ label, count: aired.length, query, filter: "all", year })
      const count = results.filter((item) => matchesFilter(item, filter)).length
      if (count) suggestions.push({ label: "取消年份", count, query, filter, year: "" })
    }
    if (!suggestions.length && results.length)
      suggestions.push({ label: "取消筛选", count: results.length, query, filter: "all", year: "" })
  }
  const watching = matches.filter((item) => item.status === "watching")
  const watched = useMemo(
    () => sortAnimeByScore(matches.filter((item) => item.status === "watched")),
    [matches],
  )
  const watchingBatch = useProgressiveCount(watching.length)
  const watchedBatch = useProgressiveCount(watched.length)
  useListHistory(
    { query, filter, year, watching: watchingBatch.count, watched: watchedBatch.count },
    (saved) => {
      setQuery(saved.query)
      setFilter(saved.filter)
      setYear(saved.year)
      watchingBatch.setCount(saved.watching)
      watchedBatch.setCount(saved.watched)
    },
  )
  const visibleWatching = watching.slice(0, watchingBatch.count)
  const visibleWatched = watched.slice(0, watchedBatch.count)
  const watchedGroups = useMemo(() => groupAnimeByScore(visibleWatched), [visibleWatched])
  const watchedGroupsWithOffsets = useMemo(
    () =>
      watchedGroups.map((group, index) => ({
        group,
        offset: watchedGroups
          .slice(0, index)
          .reduce((count, previousGroup) => count + previousGroup.items.length, 0),
      })),
    [watchedGroups],
  )
  const prioritizeWatched = !watching.length || (viewKey === "#watched" && watched.length > 0)

  function update(nextQuery: string, nextFilter: string, nextYear = year) {
    if (location.hash.startsWith("#subject=")) {
      listKey.current = identifyList(true)
      setViewKey(listKey.current)
    }
    setQuery(nextQuery)
    setFilter(nextFilter)
    setYear(nextYear)
    watchingBatch.reset()
    watchedBatch.reset()
  }

  function reset() {
    update("", "all", "")
    input.current?.focus()
  }

  const followSubject = useEffectEvent(() => {
    if (location.pathname !== "/anime") return
    const next = shelfEntry()
    if (next === viewKey) return
    setViewKey(next)
    const fromSubject = viewKey.startsWith("#subject=")
    const toSubject = next.startsWith("#subject=")
    if (!fromSubject && (toSubject || next.startsWith("list-") || viewKey.startsWith("list-"))) {
      const active = document.activeElement
      savedLists.set(listKey.current, {
        watching: watchingBatch.count,
        watched: watchedBatch.count,
        field: active?.closest(".anime-filters") ? active.getAttribute("aria-label") : undefined,
        selection:
          active instanceof HTMLInputElement && active === input.current
            ? [active.selectionStart, active.selectionEnd, active.selectionDirection]
            : undefined,
        query,
        filter,
        year,
        top: scrollOffset(),
        href:
          active instanceof HTMLAnchorElement && active.matches("#watching a, #watched a")
            ? active.href
            : undefined,
      })
      if (savedLists.size > 100) savedLists.delete(savedLists.keys().next().value!)
    }
    listKey.current = toSubject ? "" : identifyList()
    const restore = savedLists.get(listKey.current)
    if (!fromSubject && !toSubject && !restore) return
    if (restore) {
      watchingBatch.setCount(restore.watching)
      watchedBatch.setCount(restore.watched)
    }
    setQuery(restore?.query ?? subjectQuery(next))
    setFilter(restore?.filter ?? "all")
    setYear(restore?.year ?? "")
  })
  useEffect(() => {
    if (!location.hash.startsWith("#subject=")) listKey.current = identifyList()
    const updateEntry = () => followSubject()
    window.addEventListener("hashchange", updateEntry)
    window.addEventListener("popstate", updateEntry)
    return () => {
      window.removeEventListener("hashchange", updateEntry)
      window.removeEventListener("popstate", updateEntry)
    }
  }, [])

  useEffect(() => {
    if (viewKey.startsWith("#subject=")) {
      const item = document.querySelector<HTMLAnchorElement>("#watching a, #watched a")
      const target = item ?? input.current
      target?.scrollIntoView({ block: "center" })
      target?.focus({ preventScroll: true })
      return
    }
    const previous = savedLists.get(listKey.current)
    if (previous) {
      savedLists.delete(listKey.current)
      pageScroller().scrollTo({ top: previous.top, behavior: "instant" })
      const target = previous.field
        ? document.querySelector<HTMLElement>(
            `.anime-filters [aria-label="${CSS.escape(previous.field)}"]`,
          )
        : listLink(previous.href)
      if (target) focusListRow(target, null, previous.selection)
      return
    }
    if (viewKey !== "#watched" && viewKey !== "#watching") return
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(viewKey.slice(1))?.scrollIntoView()
      document.getElementById(viewKey.slice(1) + "-title")?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [viewKey])

  return (
    <main
      data-page-palette="anime"
      className="journal-page"
      onKeyDown={(event) => {
        const active = event.target
        if (
          !(active instanceof HTMLElement) ||
          !active.matches(shelfItems) ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          isCompositionKey(event.nativeEvent)
        )
          return
        if (event.key === "Escape") {
          event.preventDefault()
          input.current?.focus({ preventScroll: true })
          input.current?.scrollIntoView({ block: "center" })
          return
        }
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key))
          return
        const next = adjacentCover(event.currentTarget, active, event.key)
        if (!next && event.key !== "Home" && event.key !== "End") return
        event.preventDefault()
        if (next) focusListRow(next)
      }}
    >
      <header className="journal-plate anime-masthead">
        <div>
          <h1 className="journal-title">番剧</h1>
          <div className="journal-heading">
            <span role="status">
              {filtering ? `找到 ${matches.length} 部` : `${snapshot.items.length} 部`}
            </span>
            {watched.length > 0 && (
              <a
                href="#watched"
                onClick={() => {
                  if (viewKey === "#watched")
                    document.getElementById("watched-title")?.focus({ preventScroll: true })
                }}
              >
                看过的 {watched.length} 部 <ArrowDown size={16} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
        {scores.length > 0 && (
          <div className="anime-scores" role="group" aria-label="看过的番剧评分分布">
            {scores.map(({ score }) => {
              const count = counts.get(score) ?? 0
              const value = String(score ?? "unrated")
              const label = (score === null ? "未评分" : score + " 分") + "，" + count + " 部"
              return (
                <button
                  key={value}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={filter === value}
                  disabled={!count && filter !== value}
                  onClick={() => update(query, filter === value ? "all" : value)}
                >
                  <span>{count}</span>
                  <i
                    style={{
                      height: count ? `max(3px, var(--score-height, 52px) * ${count / peak})` : 0,
                    }}
                  />
                  <strong>{score ?? "未评"}</strong>
                </button>
              )
            })}
          </div>
        )}
        <span aria-hidden="true" className="journal-sketch" />
      </header>
      <div
        role="search"
        aria-label="番剧筛选"
        className="anime-filters mb-6 flex flex-wrap items-center gap-x-5 gap-y-2"
      >
        <label className="journal-search">
          <Search size={17} aria-hidden />
          <input
            ref={input}
            type="search"
            aria-label="搜索番剧"
            enterKeyHint="search"
            placeholder="片名、标签、年份或条目链接"
            value={query}
            onChange={(event) => update(event.target.value, filter)}
            onKeyDown={(event) => {
              if (isCompositionKey(event.nativeEvent) || !filtering) return
              if (event.key === "Enter") {
                // Keep rating groups in order, but take an exact title to its
                // own cover even when a higher-rated sequel also matches.
                const phrase = searchTerms(query).join(" ")
                const exact = (item: AnimeItem) =>
                  foldSearchText(item.name) === phrase ||
                  foldSearchText(getAnimeTitle(item)) === phrase
                const item =
                  watching.find(exact) ?? watched.find(exact) ?? watching[0] ?? watched[0]
                if (!item) return
                event.preventDefault()
                const find = () =>
                  document
                    .getElementById(item.status)
                    ?.querySelector<HTMLAnchorElement>(`a[href$="/subject/${item.id}"]`)
                const cover = find()
                if (cover) {
                  cover.focus({ preventScroll: true })
                  cover.scrollIntoView({ block: "center" })
                } else {
                  const playing = item.status === "watching"
                  const index = (playing ? watching : watched).indexOf(item)
                  const batch = playing ? watchingBatch : watchedBatch
                  batch.setCount((Math.floor(index / ANIME_BATCH_SIZE) + 1) * ANIME_BATCH_SIZE)
                  focusNewResult(find)
                }
              } else if (event.key === "Escape") {
                event.preventDefault()
                reset()
              }
            }}
          />
        </label>
        <select
          aria-label="观看状态或评分"
          value={filter}
          onChange={(event) => update(query, event.target.value)}
          className="min-h-11 border-b border-[var(--site-line)] bg-transparent text-sm text-[var(--site-accent)]"
        >
          <option value="all">全部番剧</option>
          <option value="watching">正在看</option>
          <option value="watched">全部看过</option>
          <optgroup label="看过的评分">
            {scores.map(({ score }) => (
              <option key={score ?? "unrated"} value={score ?? "unrated"}>
                {score === null ? "未评分" : `${score} 分`}
              </option>
            ))}
          </optgroup>
        </select>
        <select
          aria-label="播出年份"
          value={year}
          onChange={(event) => update(query, filter, event.target.value)}
          className="min-h-11 border-b border-[var(--site-line)] bg-transparent text-sm text-[var(--site-accent)]"
        >
          <option value="">全部年份</option>
          {years.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        {filtering && (
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1 text-sm text-[var(--site-accent)] hover:underline"
            onClick={reset}
          >
            <RotateCcw size={15} aria-hidden />
            重置筛选
          </button>
        )}
      </div>
      {filtering && !matches.length && (
        <EmptyShelf
          message={
            invalidSubject
              ? "番剧链接中的条目编号无效，请重新搜索。"
              : results.length
                ? "当前筛选下没有匹配的番剧。"
                : "没有匹配的番剧，试试其他片名或条目编号。"
          }
        >
          {!!suggestions.length && (
            <div className="mt-2 flex flex-wrap justify-center gap-x-5">
              {suggestions.map((option) => (
                <button
                  type="button"
                  key={option.label}
                  className="min-h-11 text-sm text-[var(--site-accent)] underline underline-offset-4"
                  onClick={() => {
                    update(option.query, option.filter, option.year)
                    input.current?.focus()
                  }}
                >
                  {option.label}，查看 {option.count} 部番剧
                </button>
              ))}
            </div>
          )}
        </EmptyShelf>
      )}
      {(!filtering || watching.length > 0) && (
        <section
          id="watching"
          aria-labelledby="watching-title"
          className="scroll-mt-18 md:scroll-mt-8"
        >
          <SectionHeading id="watching-title" title="正在看" icon="play" />
          {visibleWatching.length > 0 ? (
            <AnimeGrid
              items={visibleWatching}
              query={query}
              immediateCount={prioritizeWatched ? 0 : loadingPolicy.immediateBudget}
              nearViewportMarginPx={loadingPolicy.nearViewportMarginPx}
            />
          ) : (
            <EmptyShelf message="这里暂时没有正在看的故事" />
          )}
          <LoadMoreControl
            containerRef={watchingBatch.sentinelRef}
            remaining={watchingBatch.remaining}
            onLoadMore={watchingBatch.loadMore}
          />
        </section>
      )}

      {(!filtering || watched.length > 0) && (
        <section
          id="watched"
          aria-labelledby="watched-title"
          className="scroll-mt-18 md:scroll-mt-8"
        >
          <SectionHeading id="watched-title" title="看过" icon="star" />
          {watchedGroups.length > 0 ? (
            <div className="space-y-12">
              {watchedGroupsWithOffsets.map(({ group, offset }) => {
                const groupId =
                  group.score === null ? "anime-unrated" : `anime-rating-${group.score}`
                return (
                  <section key={groupId} aria-labelledby={groupId}>
                    <div className="mb-4 flex items-center gap-4">
                      <h3 id={groupId} className="text-lg font-semibold text-[var(--site-accent)]">
                        {group.score === null ? "未评分" : `${group.score} 分`}
                      </h3>
                      <span aria-hidden="true" className="h-px flex-1 bg-[var(--site-accent)]/25" />
                    </div>
                    <AnimeGrid
                      items={group.items}
                      query={query}
                      immediateCount={
                        prioritizeWatched ? Math.max(0, loadingPolicy.immediateBudget - offset) : 0
                      }
                      nearViewportMarginPx={loadingPolicy.nearViewportMarginPx}
                    />
                  </section>
                )
              })}
            </div>
          ) : (
            <EmptyShelf message="这里暂时没有已经看过的故事" />
          )}
          <LoadMoreControl
            containerRef={watchedBatch.sentinelRef}
            remaining={watchedBatch.remaining}
            onLoadMore={watchedBatch.loadMore}
          />
        </section>
      )}
    </main>
  )
}

function SectionHeading({ id, title, icon }: { id: string; title: string; icon: "play" | "star" }) {
  const Icon = icon === "play" ? Play : Star
  return (
    <h2
      id={id}
      tabIndex={-1}
      className="mb-5 flex items-center gap-2 text-[22px] font-semibold tracking-wide [font-family:var(--journal-display)]"
    >
      <Icon size={19} className="text-[var(--journal-rust)]" aria-hidden="true" />
      {title}
    </h2>
  )
}

function AnimeGrid({
  items,
  query,
  immediateCount = 0,
  nearViewportMarginPx,
}: {
  items: AnimeItem[]
  query: string
  immediateCount?: number
  nearViewportMarginPx: number
}) {
  const terms = searchTerms(query)
  const subjectId = animeSubjectId(terms)
  const highlight = createHighlighter(subjectId === null ? query : "#" + subjectId)
  return (
    <div
      className={`grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 sm:gap-5 md:grid-cols-5 lg:grid-cols-6 lg:gap-6 ${terms.length ? "anime-results" : ""}`}
    >
      {items.map((anime, index) => {
        const title = getAnimeTitle(anime)
        const detail =
          subjectId === null
            ? matchingDetails(terms, title, [anime.name, anime.airDate, ...(anime.tags ?? [])])
            : "#" + subjectId
        return (
          <a
            key={anime.id}
            id={subjectId === anime.id ? "subject=" + anime.id : undefined}
            href={`https://bgm.tv/subject/${anime.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="group min-w-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--site-accent)]"
          >
            <span className="relative block aspect-[3/4] overflow-hidden border-3 border-[var(--site-surface)] bg-[var(--site-recess)] shadow-[0_2px_8px_rgba(36,57,52,0.16)] transition-transform motion-safe:group-hover:-translate-y-1 sm:border-5">
              <AnimeCoverImage
                src={anime.cover}
                title={title}
                year={anime.airDate?.slice(0, 4)}
                subject={anime.id}
                immediate={index < immediateCount}
                nearViewportMarginPx={nearViewportMarginPx}
              />
              {anime.status === "watched" && (
                <span className="absolute right-0 bottom-2 border-l-2 border-dashed border-[#f7dcc4] bg-[var(--journal-rust)] px-2 py-1 text-xs font-medium text-white">
                  {anime.score === undefined ? "未评" : `${anime.score} 分`}
                </span>
              )}
            </span>
            <span
              title={title}
              className={`mt-2.5 ${terms.length ? "block" : "line-clamp-2"} text-sm leading-5 font-semibold [overflow-wrap:anywhere] [font-family:var(--journal-display)] text-[var(--site-ink)] transition-colors group-hover:text-[var(--site-accent)] sm:text-[15px] sm:leading-6`}
            >
              {highlight(title)}
            </span>
            {detail && (
              <span className="mt-1 block text-[13px] leading-5 text-[var(--site-muted)] [overflow-wrap:anywhere]">
                {highlight(detail)}
              </span>
            )}
          </a>
        )
      })}
    </div>
  )
}

function EmptyShelf({ message, children }: { message: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-md bg-[var(--site-surface)] px-6 py-3 text-center sm:py-9">
      <Clapperboard
        className="mx-auto mb-4 hidden h-8 w-8 text-[var(--site-accent)] sm:block"
        aria-hidden="true"
      />
      <p className="text-sm font-black text-[var(--site-ink)]">{message}</p>
      {children}
    </div>
  )
}

function LoadMoreControl({
  containerRef,
  remaining,
  onLoadMore,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>
  remaining: number
  onLoadMore: () => void
}) {
  if (remaining <= 0) return null
  return (
    <div ref={containerRef} className="relative mt-8 flex flex-col items-center">
      <button
        type="button"
        onClick={(event) => {
          const section = event.currentTarget.closest("section")
          const firstNew = section?.querySelectorAll("a").length ?? 0
          onLoadMore()
          focusNewResult(() => section?.querySelectorAll("a")[firstNew])
        }}
        className="inline-flex min-h-11 items-center gap-2 text-sm text-[var(--site-accent)] hover:underline"
      >
        <ChevronDown className="h-4 w-4" aria-hidden="true" />
        继续展开 · 还有 {remaining} 部
      </button>
    </div>
  )
}

function ShelfState({ title, action }: { title: string; action: () => void }) {
  return (
    <main data-page-palette="anime" className="journal-page">
      <header className="journal-plate">
        <h1 className="journal-title">番剧</h1>
        <span aria-hidden="true" className="journal-sketch" />
      </header>
      <div className="flex flex-wrap items-center gap-4 rounded-md bg-[var(--site-surface)] p-6 sm:p-9">
        <Clapperboard className="text-[var(--site-accent)]" size={28} aria-hidden="true" />
        <p role="status" className="mr-auto">
          {title}
        </p>
        <button
          type="button"
          onClick={action}
          className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[var(--site-accent)] px-5 text-sm text-white hover:bg-[var(--core-hover)]"
        >
          <RotateCcw size={16} aria-hidden="true" />
          重试
        </button>
      </div>
    </main>
  )
}
