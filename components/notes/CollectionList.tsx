"use client"

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { List, Search, Text, X } from "lucide-react"
import { foldSearchText, isCompositionKey, matchesTag, searchTerms } from "../../lib/search"
import { focusListRow, useListHistory } from "../useListHistory"

// The server owns the excerpts, including MathML. Only send the short fields
// used by these filters to the client, never the underlying article bodies.
export default function CollectionList({
  entries,
  children,
}: {
  entries: { title: string; tags: string[] }[]
  children: ReactNode[]
}) {
  const [query, setQuery] = useState("")
  const [tag, setTag] = useState("")
  const [compact, setCompact] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const empty = useRef<HTMLParagraphElement>(null)
  const counts = new Map<string, { total: number; matches: number }>()
  const terms = searchTerms(query)
  const phrase = terms.join(" ")
  const exact: ReactNode[] = []
  const others: ReactNode[] = []
  let available = 0
  children.forEach((child, index) => {
    const entry = entries[index]
    const text = terms.length ? foldSearchText([entry.title, ...entry.tags].join("\n")) : ""
    const matches = terms.every((term) => text.includes(term) || matchesTag(entry.tags, term))
    if (matches) available++
    for (const label of new Set(entry.tags)) {
      const count = counts.get(label) ?? { total: 0, matches: 0 }
      count.total++
      if (matches) count.matches++
      counts.set(label, count)
    }
    if (!matches || (tag && !entry.tags.includes(tag))) return
    if (phrase && foldSearchText(entry.title) === phrase) exact.push(child)
    else others.push(child)
  })
  // Enter opens the first card. Keep the directory order within each group.
  const results = exact.concat(others)
  // Keep tag order steady while typing, but show the count after switching.
  const tags = [...counts].sort(
    (a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0], "zh-CN"),
  )

  useListHistory({ query, compact }, (saved) => {
    setQuery(saved.query)
    setCompact(saved.compact)
  })
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const label = new URLSearchParams(location.search).get("tag")
      if (label && entries.some((entry) => entry.tags.includes(label))) setTag(label)
      const saved = !history.state?.journalList && history.state?.noteFolder
      if (typeof saved?.query === "string") setQuery(saved.query)
      if (saved?.compact) setCompact(true)
    })
    return () => cancelAnimationFrame(frame)
  }, [entries])

  function choose(label: string) {
    setTag(label)
    const url = new URL(location.href)
    if (label) url.searchParams.set("tag", label)
    else url.searchParams.delete("tag")
    history.replaceState(null, "", url)
  }

  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (
      isCompositionKey(event.nativeEvent) ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return
    const field = event.target === input.current
    if (event.key === "Escape") {
      if (field) setQuery("")
      else if (input.current) focusListRow(input.current)
      return
    }
    if (field && event.key === "Enter" && terms.length && results.length) {
      event.preventDefault()
      list.current?.querySelector<HTMLAnchorElement>(":scope > li > a")?.click()
      return
    }
    const down = event.key === "ArrowDown"
    const edge = !field && (event.key === "Home" || event.key === "End")
    const container = results.length ? list.current : empty.current
    if (!container || (!down && event.key !== "ArrowUp" && !edge)) return
    const rows = Array.from(container.querySelectorAll<HTMLElement>(":scope > li > a, button"))
    const next =
      field || edge
        ? down || event.key === "Home"
          ? rows[0]
          : rows.at(-1)
        : rows[rows.indexOf(event.target as HTMLElement) + (down ? 1 : -1)]
    if (!next) return
    event.preventDefault()
    focusListRow(next)
  }

  return (
    <>
      {(entries.length > 1 || tags.length > 0) && (
        <div
          data-collection-filters
          className="my-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[var(--site-accent)] [font-family:var(--journal-ui)]"
        >
          <div className="journal-search min-w-0 flex-1 basis-48">
            <Search size={17} aria-hidden />
            <input
              ref={input}
              aria-label="搜索本目录"
              placeholder="搜索标题或标签"
              enterKeyHint="go"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={navigate}
            />
            {query && (
              <button
                type="button"
                className="grid size-11 shrink-0 cursor-pointer place-items-center"
                aria-label="清除搜索"
                data-list-field="clear-collection"
                onClick={() => {
                  setQuery("")
                  input.current?.focus()
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>
          {tags.length > 0 && (
            <select
              aria-label="按标签筛选"
              className="min-h-11 max-w-full cursor-pointer bg-transparent text-sm"
              value={tag}
              onChange={(event) => choose(event.target.value)}
            >
              <option value="">{terms.length ? `全部标签（${available}）` : "全部标签"}</option>
              {tags.map(([name, count]) => (
                <option key={name} value={name}>
                  {name}（{count.matches}）
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            data-list-field="collection-display"
            className="flex min-h-11 cursor-pointer items-center gap-1.5 text-sm"
            onClick={() => setCompact(!compact)}
          >
            {compact ? <Text size={17} /> : <List size={17} />}
            {compact ? "显示摘要" : "只看标题"}
          </button>
          <span role="status" className="text-sm text-[var(--journal-rust)]">
            {query || tag ? results.length + " 篇符合" : ""}
          </span>
        </div>
      )}
      <ul
        ref={list}
        onKeyDown={navigate}
        data-compact={compact}
        className="note-collection divide-y divide-dashed divide-[var(--site-line)]"
      >
        {results}
      </ul>
      {!results.length && (
        <p ref={empty} onKeyDown={navigate} className="py-8 text-[var(--site-muted)]">
          本目录中没有符合条件的文章。
          {tag && available > 0 && (
            <button
              type="button"
              data-list-field="remove-tag"
              className="mr-4 min-h-11 cursor-pointer text-[var(--site-accent)] underline"
              onClick={() => {
                choose("")
                input.current?.focus()
              }}
            >
              取消标签，查看 {available} 篇
            </button>
          )}
          <button
            type="button"
            data-list-field="clear-keywords"
            className="min-h-11 cursor-pointer text-[var(--site-accent)] underline"
            onClick={() => {
              setQuery("")
              input.current?.focus()
            }}
          >
            {tag ? `清空关键词，查看 ${counts.get(tag)?.total} 篇` : "清除筛选"}
          </button>
        </p>
      )}
    </>
  )
}
