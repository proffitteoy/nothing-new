"use client"

import Link from "next/link"
import Image from "next/image"
import { useMemo, useState } from "react"
import { ArrowUpRight, FolderOpen, Search, X } from "lucide-react"
import {
  useImageLoadingPolicy,
  useNearViewport,
  type ImageLoadingPolicy,
} from "@/lib/image-loading"
import type { ChatterItem } from "@/lib/notes/chatter"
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
  const [searchQuery, setSearchQuery] = useState("")
  const [category, setCategory] = useState<"all" | ChatterItem["kind"]>("all")
  const loadingPolicy = useImageLoadingPolicy("chatter")

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase("zh-CN")
    let imageIndex = 0
    return items
      .filter(
        (item) =>
          (category === "all" || category === item.kind) &&
          (!query || item.title.toLocaleLowerCase("zh-CN").includes(query)),
      )
      .map((item) => ({ item, imageIndex: item.kind === "note" ? imageIndex++ : -1 }))
  }, [items, searchQuery, category])

  const folders = items.filter((item) => item.kind === "folder").length

  return (
    <main data-page-palette="chatter" className="journal-page" aria-labelledby="chatter-title">
      <header className="journal-river">
        <h1 id="chatter-title" className="journal-title">
          杂谈
        </h1>
        <p>研究之外的观察与随想</p>
      </header>
      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label="筛选杂谈">
          {(
            [
              ["all", "全部", items.length],
              ["note", "随笔", items.length - folders],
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
        <div className={`journal-search ${styles.search}`} role="search" aria-label="杂谈搜索">
          <Search size={17} aria-hidden="true" />
          <label className="sr-only" htmlFor="chatter-search">
            搜索杂谈
          </label>
          <input
            id="chatter-search"
            type="search"
            placeholder="搜索随笔与项目"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
          {searchQuery && (
            <button type="button" aria-label="清空搜索" onClick={() => setSearchQuery("")}>
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <span role="status" className="sr-only">
        找到 {filteredItems.length} 条
      </span>
      {filteredItems.length > 0 ? (
        <div className={styles.entries}>
          {filteredItems.map(({ item, imageIndex }) => (
            <ChatterCard
              key={item.route}
              item={item}
              imageIndex={imageIndex}
              loadingPolicy={loadingPolicy}
            />
          ))}
        </div>
      ) : (
        <div className={styles.empty}>
          <h2>没有找到符合当前搜索的内容。</h2>
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("")
                setCategory("all")
              }}
            >
              清空搜索，查看全部记录 <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </main>
  )
}

function ChatterCard({
  item,
  imageIndex,
  loadingPolicy,
}: {
  item: ChatterItem
  imageIndex: number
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
      <Link href={item.route} className={styles.card}>
        <div className={styles.cover}>
          {shouldLoad && item.cover && !imageFailed ? (
            optimized ? (
              <Image
                src={item.cover}
                alt=""
                fill
                sizes="(max-width: 639px) 30vw, 248px"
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
          {item.kind === "note" && item.excerptHtml ? (
            <div
              className={styles.excerpt}
              dangerouslySetInnerHTML={{ __html: item.excerptHtml }}
            />
          ) : item.excerpt ? (
            <p className={styles.excerpt}>{item.excerpt}</p>
          ) : null}
        </div>
      </Link>
    </article>
  )
}
