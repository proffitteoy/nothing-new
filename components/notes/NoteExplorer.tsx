"use client"

import Link from "next/link"
import { ChevronDown, ChevronRight, Folder, Search } from "lucide-react"
import { useLayoutEffect, useMemo, useRef, useState } from "react"

import { loadNoteSearch, searchNotes } from "@/lib/notes/search"
import { rememberOffset, savedPosition, scrollOffset } from "@/lib/page-scroll"
import { isCompositionKey } from "@/lib/search"
import { focusListRow } from "../useListHistory"
import { createHighlighter, focusNewResult } from "../SearchMatch"
import { followFragment, followNoteMatch } from "../ScrollRootManager"
import type { NoteSection, NoteTreeNode } from "@/lib/notes/types"

function containsPath(node: NoteTreeNode, currentPath: string) {
  return node.path === currentPath || currentPath.startsWith(`${node.path}/`)
}

function ExplorerFolder({ node, currentPath }: { node: NoteTreeNode; currentPath: string }) {
  const containsCurrent = containsPath(node, currentPath)
  const [open, setOpen] = useState(containsCurrent)

  return (
    <li>
      <details
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
        className="group/folder"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold text-[var(--site-ink)] transition-colors hover:bg-[var(--site-accent)]/10 lg:min-h-0 lg:text-[13px] [&::-webkit-details-marker]:hidden">
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0 transition-transform group-open/folder:rotate-90"
            aria-hidden="true"
          />
          <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--site-muted)]" aria-hidden="true" />
          <span className="truncate">{node.title}</span>
        </summary>
        <ul className="ml-2.5 border-l border-[var(--site-line)] pl-1 lg:ml-[0.9rem] lg:pl-2">
          {!open && (
            <noscript>
              <li>
                <a href={node.path} className="inline-block py-2 text-[var(--site-accent)]">
                  浏览{node.title}目录
                </a>
              </li>
            </noscript>
          )}
          {open &&
            node.children?.map((child) => (
              <ExplorerNode
                key={`${child.type}-${child.path}-${currentPath}`}
                node={child}
                currentPath={currentPath}
              />
            ))}
        </ul>
      </details>
    </li>
  )
}

function ExplorerNode({ node, currentPath }: { node: NoteTreeNode; currentPath: string }) {
  if (node.type === "folder") {
    return <ExplorerFolder node={node} currentPath={currentPath} />
  }

  const active = node.path === currentPath
  return (
    <li>
      <Link
        href={node.path}
        prefetch={false}
        aria-current={active ? "page" : undefined}
        className={`flex min-h-11 items-center gap-1.5 rounded-md px-2 py-1.5 text-sm leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--site-accent)] md:leading-6 lg:min-h-0 ${
          active
            ? "bg-[var(--site-recess)] font-bold text-[var(--journal-rust)]"
            : "text-[var(--site-muted)] hover:bg-[var(--site-accent)]/8 hover:text-[var(--site-accent)]"
        }`}
      >
        <span className="[overflow-wrap:anywhere]">{node.title}</span>
      </Link>
    </li>
  )
}

const wideExplorer = "(min-width: 64rem)"
const explorerActions = "a, summary, button"

function forgetExplorerReturn() {
  const entry = savedPosition()
  if (entry) delete entry.explorer
}

function ExplorerPanel({
  section,
  tree,
  currentPath,
}: {
  section: NoteSection
  tree: NoteTreeNode[]
  currentPath: string
}) {
  const sectionTitle = section === "blog" ? "笔记" : "杂谈"
  const [query, setQuery] = useState("")
  const [searchData, setSearchData] = useState<Awaited<ReturnType<typeof loadNoteSearch>> | null>(
    null,
  )
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [limit, setLimit] = useState(10)
  const input = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const search = query.trim()
  const highlight = useMemo(() => createHighlighter(query), [query])
  const results = useMemo(
    () => (searchData ? searchNotes(searchData, search) : []),
    [search, searchData],
  )

  // Preserve a single arrow key while the search index is loading. A later edit or blur cancels it.
  const pendingDirection = useRef<"ArrowUp" | "ArrowDown" | null>(null)
  function focusMenu(key: "ArrowUp" | "ArrowDown") {
    const actions = menu.current?.querySelectorAll<HTMLElement>(explorerActions)
    actions?.[key === "ArrowUp" ? actions.length - 1 : 0]?.focus()
  }
  useLayoutEffect(() => {
    if (loading || !pendingDirection.current) return
    const key = pendingDirection.current
    pendingDirection.current = null
    focusMenu(key)
  }, [loading])

  // Only remember a search when it actually opened another article. The index
  // is already cached in this tab, so Back needs just the query and clicked link.
  useLayoutEffect(() => {
    const saved = savedPosition()?.explorer
    if (!saved || saved.path !== currentPath) return
    const pane = menu.current!
    let disposed = false
    let frame = 0
    void loadNoteSearch(section)
      .then((data) => {
        if (disposed || savedPosition()?.explorer !== saved) return
        setSearchData(data)
        setQuery(saved.query)
        setLimit(saved.limit)
        const panel = pane.closest("details")
        if (panel) panel.open = true
        // The outer article scroll is restored on the second paint.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            if (
              savedPosition()?.explorer !== saved ||
              document.querySelector("dialog[open]") ||
              document.activeElement?.matches("input, button, select, textarea, summary, a")
            )
              return
            const link = Array.from(pane.querySelectorAll("a")).find(
              (row) => row.getAttribute("href") === saved.href,
            )
            if (!link || !link.getClientRects().length) return
            pane.scrollTop = saved.top
            focusListRow(link, pane)
          })
        })
      })
      .catch(() => {
        if (!disposed) setLoadError(true)
      })
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
    }
  }, [currentPath, section])

  async function ensureSearch() {
    if (searchData || loading) return
    setLoading(true)
    setLoadError(false)
    try {
      setSearchData(await loadNoteSearch(section))
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  function handleQuery(value: string) {
    forgetExplorerReturn()
    pendingDirection.current = null
    setQuery(value)
    setLimit(10)
    if (menu.current) menu.current.scrollTop = 0
    if (value.trim() && !loadError) void ensureSearch()
  }

  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[var(--site-ink)] [font-family:var(--journal-hand)]">
            {sectionTitle}目录
          </h2>
        </div>
        <span role="status" className="text-[11px] text-[var(--site-muted)] md:text-xs">
          {searchData && (search ? `找到 ${results.length} 篇` : `${searchData.length} 篇`)}
        </span>
      </div>

      <label className="relative mt-3 block" htmlFor="note-search">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--site-muted)]"
          aria-hidden="true"
        />
        <span className="sr-only">搜索当前{sectionTitle}</span>
        <input
          id="note-search"
          type="search"
          value={query}
          ref={input}
          onBlur={() => {
            pendingDirection.current = null
          }}
          onFocus={() => {
            if (!loadError) void ensureSearch()
          }}
          onKeyDown={(event) => {
            pendingDirection.current = null
            if (
              isCompositionKey(event.nativeEvent) ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey
            )
              return
            if (event.key === "Escape") {
              if (query) {
                event.preventDefault()
                handleQuery("")
              } else if (!matchMedia(wideExplorer).matches) {
                const panel = event.currentTarget.closest("details")
                if (!panel) return
                event.preventDefault()
                panel.open = false
                const trigger = panel.querySelector("summary")
                trigger?.focus({ preventScroll: true })
                trigger?.scrollIntoView({ block: "center", behavior: "instant" })
              }
              return
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault()
              if (loading && search) pendingDirection.current = event.key
              else focusMenu(event.key)
            } else if (event.key === "Enter" && search && results.length) {
              event.preventDefault()
              menu.current?.querySelector("a")?.click()
            }
          }}
          onChange={(event) => handleQuery(event.target.value)}
          placeholder={`搜索${sectionTitle}`}
          autoComplete="off"
          className="h-11 w-full border-b border-[var(--site-line)] pl-9 pr-3 text-base md:text-sm text-[var(--core-ink)] outline-none transition-colors placeholder:text-[var(--core-muted)] focus:border-[var(--site-accent)] focus:shadow-[0_1px_var(--site-accent)]"
        />
      </label>

      <div
        ref={menu}
        onKeyDown={(event) => {
          if (
            isCompositionKey(event.nativeEvent) ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey
          )
            return
          const target = event.target as HTMLElement
          if (event.key === "Escape") {
            event.preventDefault()
            if (query) handleQuery("")
            input.current?.focus()
          } else if (event.key === "ArrowRight" && target.matches("summary")) {
            event.preventDefault()
            const folder = target.closest("details")
            if (!folder) return
            if (folder.open)
              folder.querySelector<HTMLElement>(":scope > ul :is(summary, a)")?.focus()
            else folder.open = true
          } else if (event.key === "ArrowLeft" && target.closest("li")) {
            const folder = target.closest<HTMLDetailsElement>("li details[open]")
            if (!folder) return
            event.preventDefault()
            if (folder.firstElementChild === target) folder.open = false
            else folder.querySelector("summary")?.focus()
          } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            const options = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(explorerActions),
            )
            const index = options.indexOf(target)
            if (index < 0) return
            event.preventDefault()
            if (event.key === "Home") options[0].focus()
            else if (event.key === "End") options[options.length - 1].focus()
            else (options[index + (event.key === "ArrowDown" ? 1 : -1)] ?? input.current)?.focus()
          }
        }}
        className="mt-3 max-h-[max(8rem,calc(100dvh-14rem))] overflow-y-auto overscroll-contain pr-1 [scrollbar-color:var(--site-muted)_transparent] [scrollbar-width:thin]"
      >
        {loadError && (
          <p
            role="status"
            className="rounded-lg border border-[var(--site-line)] px-3 py-2 text-xs leading-5 text-[var(--site-muted)]"
          >
            搜索暂时不可用，目录仍可正常浏览。
            <button
              type="button"
              className="min-h-10 text-[var(--site-accent)] underline"
              onClick={() => {
                input.current?.focus()
                void ensureSearch()
              }}
            >
              重试搜索
            </button>
          </p>
        )}
        {search && !loadError ? (
          loading ? (
            <p role="status" className="px-2 py-2 text-xs text-[var(--site-muted)]">
              正在搜索…
            </p>
          ) : results.length > 0 ? (
            <ul className="space-y-1" aria-label={`${sectionTitle}搜索结果`}>
              {results.slice(0, limit).map((result) => (
                <li key={result.route}>
                  <Link
                    href={result.route + result.hash}
                    prefetch={false}
                    onNavigate={(event) => {
                      const panel = menu.current?.closest("details")
                      if (result.route !== currentPath && menu.current) {
                        rememberOffset(scrollOffset()).explorer = {
                          path: currentPath,
                          query,
                          limit,
                          href: result.route + result.hash,
                          top: menu.current.scrollTop,
                        }
                      }
                      if (panel && !matchMedia(wideExplorer).matches) panel.open = false
                      if (result.hash && result.route === currentPath) {
                        event.preventDefault()
                        followFragment(result.hash)
                      } else if (!result.hash && followNoteMatch(result.route, result.bodyTerm))
                        event.preventDefault()
                    }}
                    aria-current={result.route === currentPath ? "page" : undefined}
                    className="block rounded-lg border border-transparent px-2.5 py-2 text-sm text-[var(--site-ink)] transition-colors hover:border-[var(--site-line)] hover:bg-[var(--site-recess)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--site-accent)]"
                  >
                    <span className="block font-bold leading-5 [overflow-wrap:anywhere]">
                      {highlight(result.title)}
                    </span>
                    {result.excerpt && (
                      <span className="mt-1 line-clamp-3 text-[13px] leading-5 text-[var(--site-muted)] [overflow-wrap:anywhere] lg:text-xs">
                        {highlight(result.excerpt)}
                      </span>
                    )}
                    {result.tags.length > 0 && (
                      <span className="mt-1 block truncate text-[13px] text-[var(--site-muted)] lg:text-xs">
                        {highlight(result.tags.join(" · "))}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
              {limit < results.length && (
                <li>
                  <button
                    type="button"
                    className="min-h-11 px-2 text-sm text-[var(--site-accent)] hover:underline"
                    onClick={() => {
                      setLimit(limit + 10)
                      focusNewResult(() => menu.current?.querySelectorAll("a")[limit])
                    }}
                  >
                    继续查看 · 还有 {results.length - limit} 篇
                  </button>
                </li>
              )}
            </ul>
          ) : (
            <div className="px-2 py-2 text-sm text-[var(--site-muted)]">
              <p role="status">没有匹配的{sectionTitle}。</p>
              <button
                type="button"
                className="min-h-11 text-[var(--site-accent)] underline underline-offset-4"
                onClick={() => {
                  handleQuery("")
                  input.current?.focus()
                }}
              >
                清空搜索，浏览目录
              </button>
            </div>
          )
        ) : (
          <ul className="space-y-0.5" aria-label={`${sectionTitle}目录树`}>
            {tree.map((node) => (
              <ExplorerNode
                key={`${node.type}-${node.path}-${currentPath}`}
                node={node}
                currentPath={currentPath}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export default function NoteExplorer({
  section,
  tree,
  currentPath,
}: {
  section: NoteSection
  tree: NoteTreeNode[]
  currentPath: string
}) {
  const panel = useRef<HTMLDetailsElement>(null)
  useLayoutEffect(() => {
    const element = panel.current!
    const desktop = matchMedia(wideExplorer)
    // Use a single search field and results tree across screen sizes. Do not
    // close the narrow panel on someone who is typing or navigating the tree.
    const layout = () => {
      element.open = desktop.matches || element.contains(document.activeElement)
    }
    layout()
    // A result can retain DOM focus outside both the resized list and the page.
    let frame = 0
    const reveal = () => {
      const active = document.activeElement
      if (!active || !element.contains(active)) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (active === document.activeElement)
          active.scrollIntoView({ block: "nearest", behavior: "instant" })
      })
    }
    desktop.addEventListener("change", layout)
    window.addEventListener("resize", reveal)
    return () => {
      cancelAnimationFrame(frame)
      desktop.removeEventListener("change", layout)
      window.removeEventListener("resize", reveal)
    }
  }, [])
  return (
    <aside className="min-w-0" aria-label={section === "blog" ? "笔记探索栏" : "杂谈探索栏"}>
      <details
        ref={panel}
        className="group min-w-0 max-lg:px-2 max-lg:open:rounded-md max-lg:open:bg-[var(--site-surface)] max-lg:open:pb-3 lg:sticky lg:top-24 lg:pt-3"
      >
        {/* Explicitly closing the explorer returns priority to the article. A
            programmatic collapse while opening a result must keep its snapshot. */}
        <summary
          onClick={forgetExplorerReturn}
          className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-[var(--site-accent)] lg:group-open:hidden [&::-webkit-details-marker]:hidden"
        >
          <Search size={16} aria-hidden="true" />
          {section === "blog" ? "搜索与浏览笔记" : "搜索与浏览杂谈"}
          <ChevronDown size={16} aria-hidden="true" className="ml-auto group-open:rotate-180" />
        </summary>
        <div className="max-lg:border-t max-lg:border-[var(--site-line)] max-lg:pt-4">
          <ExplorerPanel key={section} section={section} tree={tree} currentPath={currentPath} />
        </div>
      </details>
    </aside>
  )
}
