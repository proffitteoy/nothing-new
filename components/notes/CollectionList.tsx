"use client"

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { List, Search, Text, X } from "lucide-react"
import { foldSearchText, isCompositionKey, searchTerms } from "../../lib/search"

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
  const counts = new Map<string, number>()
  for (const entry of entries) {
    for (const label of new Set(entry.tags)) counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  const tags = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"))
  const terms = searchTerms(query)
  const results = children.filter((_, index) => {
    const entry = entries[index]
    if (tag && !entry.tags.includes(tag)) return false
    if (!terms.length) return true
    const text = foldSearchText([entry.title, ...entry.tags].join(" "))
    return terms.every((term) => text.includes(term))
  })

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const label = new URLSearchParams(location.search).get("tag")
      if (label && entries.some((entry) => entry.tags.includes(label))) setTag(label)
      const saved = history.state?.noteFolder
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
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !isCompositionKey(event.nativeEvent)) setQuery("")
              }}
            />
            {query && (
              <button
                type="button"
                className="grid size-11 shrink-0 cursor-pointer place-items-center"
                aria-label="清除搜索"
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
              <option value="">全部标签</option>
              {tags.map(([name, count]) => (
                <option key={name} value={name}>
                  {name}（{count}）
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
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
        onClickCapture={(event) => {
          if (
            event.button ||
            event.ctrlKey ||
            event.shiftKey ||
            event.metaKey ||
            event.altKey ||
            !(event.target instanceof Element)
          )
            return
          const link = event.target.closest<HTMLAnchorElement>("li > a")
          if (!link || link.target) return
          const noteFolder = { query, compact, href: link.href, top: link.getBoundingClientRect().top }
          history.replaceState({ ...history.state, noteFolder }, "", location.href)
        }}
        data-compact={compact}
        className="note-collection divide-y divide-dashed divide-[var(--site-line)]"
      >
        {results}
      </ul>
      {!results.length && (
        <p className="py-8 text-[var(--site-muted)]">
          本目录中没有符合条件的文章。
          <button
            type="button"
            className="min-h-11 cursor-pointer text-[var(--site-accent)] underline"
            onClick={() => {
              setQuery("")
              choose("")
              input.current?.focus()
            }}
          >
            清除筛选
          </button>
        </p>
      )}
    </>
  )
}
