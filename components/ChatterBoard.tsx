"use client"

import Link from "next/link"
import Image from "next/image"
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowUpRight, FolderOpen, Search, X, List, Images, ChevronDown } from "lucide-react"
import {
  useImageLoadingPolicy,
  useNearViewport,
  type ImageLoadingPolicy,
} from "@/lib/image-loading"
import { searchChatter, type ChatterItem } from "@/lib/notes/chatter"
import { isCompositionKey } from "@/lib/search"
import styles from "./ChatterBoard.module.css"

function isSiteImage(src: string) {
  return src.startsWith("/") && !src.startsWith("//")
}

function isNextOptimizableFolderCover(src: string) {
  if (isSiteImage(src)) return true
  try {
    const url = new URL(src)
    return url.protocol === "https:" && url.hostname === "bu.dusays.com"
  } catch {
    return false
  }
}

export default function ChatterBoard({ items }: { items: ChatterItem[] }) {
  const [compact, setCompact] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [category, setCategory] = useState<"all" | ChatterItem["kind"]>("all")
  const loadingPolicy = useImageLoadingPolicy("chatter")

  const input = useRef<HTMLInputElement>(null)
  const [expanded, setExpanded] = useState<string[]>([])
  const hits = useMemo(() => searchChatter(items, searchQuery), [items, searchQuery])
  const filteredItems = hits.filter(({ item }) => category === "all" || category === item.kind)
  const folders = hits.filter(({ item }) => item.kind === "folder").length
  let imageIndex = 0

  // Keep a return trip local to this history entry, without putting queries in shared URLs.
  useLayoutEffect(() => {
    const saved = history.state?.chatter
    if (!saved) return
    const frame = requestAnimationFrame(() => {
      if (Array.isArray(saved.expanded)) setExpanded(saved.expanded)
      setCompact(saved.compact === true)
      setCategory(saved.category === "note" || saved.category === "folder" ? saved.category : "all")
      if (typeof saved.query === "string") setSearchQuery(saved.query)
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  function clearSearch() {
    setSearchQuery("")
    input.current?.focus()
  }

  return (
    <main data-page-palette="chatter" className="journal-page" aria-labelledby="chatter-title">
      <header className={`journal-river ${styles.river}`} data-compact={compact}>
        <h1 id="chatter-title" className="journal-title">
          杂谈
        </h1>
        <p>研究之外的观察与随想</p>
      </header>
      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label="筛选杂谈">
          {(
            [
              ["all", "全部", hits.length],
              ["note", "随笔", hits.length - folders],
              ["folder", "项目", folders],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              aria-pressed={category === key}
              onClick={() => setCategory(key)}
            >
              {label} <span>{count}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className={styles.layout}
          aria-label={compact ? "图文" : "时间轴"}
          title={compact ? "切换到图文" : "切换到时间轴"}
          onClick={() => setCompact(!compact)}
        >
          {compact ? <Images size={17} aria-hidden /> : <List size={17} aria-hidden />}
          {compact ? "图文" : "时间轴"}
        </button>
        <div className={`journal-search ${styles.search}`} role="search" aria-label="杂谈搜索">
          <Search size={17} aria-hidden="true" />
          <label className="sr-only" htmlFor="chatter-search">
            搜索杂谈
          </label>
          <input
            ref={input}
            id="chatter-search"
            type="search"
            placeholder="搜索随笔、项目与篇名"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !searchQuery || isCompositionKey(event.nativeEvent))
                return
              event.preventDefault()
              clearSearch()
            }}
          />
          {searchQuery && (
            <button type="button" aria-label="清空搜索" onClick={clearSearch}>
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <span role="status" className="sr-only">
        找到 {filteredItems.length} 条
      </span>
      {filteredItems.length > 0 ? (
        <div
          className={styles.entries}
          data-compact={compact}
          onClickCapture={(event) => {
            if (!(event.target as Element).closest("a")) return
            history.replaceState(
              { ...history.state, chatter: { compact, category, query: searchQuery, expanded } },
              "",
            )
          }}
        >
          {filteredItems.map(({ item, matches }) => (
            <ChatterCard
              key={item.route}
              item={item}
              matches={matches}
              compact={compact}
              browsing={!searchQuery.trim()}
              expanded={expanded.includes(item.route)}
              onExpand={(open) =>
                setExpanded((routes) =>
                  routes.includes(item.route) === open
                    ? routes
                    : open
                      ? [...routes, item.route]
                      : routes.filter((route) => route !== item.route),
                )
              }
              imageIndex={item.kind === "note" ? imageIndex++ : -1}
              loadingPolicy={loadingPolicy}
            />
          ))}
        </div>
      ) : (
        <div className={styles.empty}>
          <h2>没有找到符合当前搜索的内容。</h2>
          {hits.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setCategory("all")
                input.current?.focus()
              }}
            >
              在全部分类中查看 {hits.length} 条匹配
            </button>
          ) : (
            searchQuery && (
              <button
                type="button"
                onClick={() => {
                  clearSearch()
                  setCategory("all")
                }}
              >
                清空搜索，查看全部记录 <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            )
          )}
        </div>
      )}
    </main>
  )
}

function ChatterCard({
  item,
  matches,
  imageIndex,
  compact,
  browsing,
  expanded,
  onExpand,
  loadingPolicy,
}: {
  item: ChatterItem
  matches: { title: string; route: string }[]
  imageIndex: number
  compact: boolean
  browsing: boolean
  expanded: boolean
  onExpand: (open: boolean) => void
  loadingPolicy: ImageLoadingPolicy
}) {
  const [imageFailed, setImageFailed] = useState(false)
  const immediate = item.kind === "note" && imageIndex < loadingPolicy.immediateBudget
  const { elementRef, shouldLoad } = useNearViewport<HTMLElement>(
    immediate,
    loadingPolicy.nearViewportMarginPx,
  )
  const lowPriorityImmediate = immediate && imageIndex > 0
  const folder = item.kind === "folder"
  const optimized = folder ? isNextOptimizableFolderCover(item.cover) : isSiteImage(item.cover)
  return (
    <article ref={elementRef} className={styles.article} data-kind={item.kind}>
      <Link href={item.route} prefetch={false} className={styles.card}>
        {!compact && (
          <div className={styles.cover}>
            {shouldLoad && item.cover && !imageFailed ? (
              optimized ? (
                <Image
                  src={item.cover}
                  alt=""
                  fill
                  sizes="(max-width: 639px) 31vw, (max-width: 1080px) 38vw, 408px"
                  loading={immediate ? "eager" : "lazy"}
                  fetchPriority={lowPriorityImmediate ? "low" : undefined}
                  decoding="async"
                  className={styles.image}
                  onError={() => setImageFailed(true)}
                />
              ) : (
                // Unknown third-party and legacy covers keep their URL and referrer policy.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.cover}
                  alt=""
                  loading={immediate ? "eager" : "lazy"}
                  fetchPriority={lowPriorityImmediate ? "low" : undefined}
                  decoding="async"
                  referrerPolicy={isSiteImage(item.cover) ? undefined : "no-referrer"}
                  className={styles.image}
                  onError={() => setImageFailed(true)}
                />
              )
            ) : (
              <span className={styles.placeholder} aria-hidden="true">
                {folder ? (
                  <FolderOpen size={28} />
                ) : (
                  <span className={styles.placeholderMark}>杂</span>
                )}
                <span>{imageFailed || !item.cover ? "封面暂缺 · 内容仍在" : "随笔与项目"}</span>
              </span>
            )}
          </div>
        )}
        <div className={styles.caption}>
          <div className={styles.meta}>
            <span>
              {folder ? (
                <>
                  <FolderOpen size={14} aria-hidden="true" />
                  项目 · {item.noteCount} 篇
                </>
              ) : (
                "随笔"
              )}
            </span>
            {item.modified && (
              <time dateTime={item.modified}>
                {item.modified.slice(0, 10).replaceAll("-", ".")}
              </time>
            )}
          </div>
          <h2 className={styles.cardTitle}>
            {item.title}
            <ArrowUpRight className={styles.readArrow} size={18} aria-hidden="true" />
          </h2>
          {!compact &&
            (item.kind === "note" && item.excerptHtml ? (
              <div
                className={styles.excerpt}
                dangerouslySetInnerHTML={{ __html: item.excerptHtml }}
              />
            ) : item.excerpt && !matches.length ? (
              <p className={styles.excerpt}>{item.excerpt}</p>
            ) : null)}
        </div>
      </Link>
      {item.kind === "folder" && browsing && item.notes.length > 0 && (
        <details
          className={styles.contents}
          data-folder={item.route}
          open={expanded}
          onToggle={(event) => onExpand(event.currentTarget.open)}
        >
          <summary>
            <ChevronDown size={15} aria-hidden />
            <span>展开篇目</span>
            <span>收起篇目</span>
          </summary>
          <div>
            {item.notes.map((note, i) => (
              <Link key={note.route} href={note.route} prefetch={false}>
                <span>{String(i + 1).padStart(2, "0")}</span>
                {note.title}
              </Link>
            ))}
          </div>
        </details>
      )}
      {matches.length > 0 && (
        <ul className={styles.matches} aria-label={`${item.title} 中匹配的文章`}>
          {matches.map((note) => (
            <li key={note.route}>
              <Link href={note.route} prefetch={false}>
                {note.title}
                <ArrowUpRight size={15} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
