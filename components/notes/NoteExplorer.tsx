"use client"

import Link from "next/link"
import { ChevronDown, ChevronRight, Folder, Search } from "lucide-react"
import { useCallback, useMemo, useRef, useState } from "react"

import type { NoteSearchRecord, NoteSection, NoteTreeNode } from "@/lib/notes/types"

type SearchDocument = NoteSearchRecord & { id: number }
type SearchIndex = {
  add(document: SearchDocument): unknown
  search(query: string, options: { limit: number }): Array<{ result: Array<number | string> }>
}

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
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] font-semibold text-[var(--site-ink)] transition-colors hover:bg-[var(--site-accent)]/10 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0 transition-transform group-open/folder:rotate-90"
            aria-hidden="true"
          />
          <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--site-muted)]" aria-hidden="true" />
          <span className="truncate">{node.title}</span>
        </summary>
        <ul className="ml-[0.9rem] border-l border-[var(--site-line)] pl-2">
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
        className={`flex items-start gap-1.5 rounded-md px-2 py-1.5 text-[13px] leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--site-accent)] md:text-sm md:leading-6 ${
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

function ExplorerPanel({
  section,
  tree,
  currentPath,
  idPrefix,
}: {
  section: NoteSection
  tree: NoteTreeNode[]
  currentPath: string
  idPrefix: string
}) {
  const sectionTitle = section === "blog" ? "笔记" : "杂谈"
  const [query, setQuery] = useState("")
  const [searchData, setSearchData] = useState<{
    records: NoteSearchRecord[]
    index: SearchIndex
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const loadingRef = useRef<Promise<void> | null>(null)

  const ensureSearch = useCallback(async () => {
    if (searchData) return
    if (loadingRef.current) return loadingRef.current

    setLoading(true)
    setLoadError(false)
    loadingRef.current = Promise.all([
      import("flexsearch"),
      fetch(`/quartz-assets/search/${section}.json`).then((response) => {
        if (!response.ok) throw new Error(`Search data returned ${response.status}`)
        return response.json() as Promise<NoteSearchRecord[]>
      }),
    ])
      .then(([module, searchRecords]) => {
        const FlexSearch = module.default
        const index = new FlexSearch.Document<SearchDocument>({
          document: {
            id: "id",
            index: [
              { field: "title", tokenize: "full" },
              { field: "text", tokenize: "forward" },
              { field: "tags", tokenize: "full" },
            ],
          },
        }) as SearchIndex

        searchRecords.forEach((record, id) => index.add({ ...record, id }))
        setSearchData({ records: searchRecords, index })
      })
      .catch(() => setLoadError(true))
      .finally(() => {
        loadingRef.current = null
        setLoading(false)
      })

    return loadingRef.current
  }, [section, searchData])

  const results = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("zh-CN")
    if (!normalized || !searchData) return []
    const { records, index } = searchData

    const directMatches = records.filter((record) =>
      `${record.title} ${record.tags.join(" ")}`.toLocaleLowerCase("zh-CN").includes(normalized),
    )
    const ids = index
      .search(normalized, { limit: 10 })
      .flatMap((group) => group.result)
      .map(Number)
      .filter(Number.isInteger)
    const indexedMatches = ids.map((id) => records[id]).filter(Boolean)
    return [...directMatches, ...indexedMatches]
      .filter(
        (record, index, all) => all.findIndex((item) => item.route === record.route) === index,
      )
      .slice(0, 10)
  }, [query, searchData])

  function handleQuery(value: string) {
    setQuery(value)
    void ensureSearch()
  }

  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[var(--site-ink)] [font-family:var(--journal-hand)]">
            {sectionTitle}目录
          </h2>
        </div>
        <span className="text-[11px] text-[var(--site-muted)] md:text-xs">
          {searchData?.records.length || ""}
        </span>
      </div>

      <label className="relative mt-3 block" htmlFor={`${idPrefix}-note-search`}>
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--site-muted)]"
          aria-hidden="true"
        />
        <span className="sr-only">搜索当前{sectionTitle}</span>
        <input
          id={`${idPrefix}-note-search`}
          type="search"
          value={query}
          onFocus={() => void ensureSearch()}
          onChange={(event) => handleQuery(event.target.value)}
          placeholder={`搜索${sectionTitle}`}
          autoComplete="off"
          className="h-11 w-full border-b border-[var(--site-line)] pl-9 pr-3 text-base md:text-sm text-[var(--core-ink)] outline-none transition-colors placeholder:text-[var(--core-muted)] focus:border-[var(--site-accent)] focus:shadow-[0_1px_var(--site-accent)]"
        />
      </label>

      <div className="mt-3 max-h-[calc(100dvh-14rem)] overflow-y-auto overscroll-contain pr-1 [scrollbar-color:var(--site-muted)_transparent] [scrollbar-width:thin]">
        {loadError ? (
          <p className="rounded-lg border border-[var(--site-line)] px-3 py-2 text-xs leading-5 text-[var(--site-muted)]">
            搜索暂时不可用，目录仍可正常浏览。
          </p>
        ) : query ? (
          loading ? (
            <p className="px-2 py-2 text-xs text-[var(--site-muted)]">正在搜索…</p>
          ) : results.length > 0 ? (
            <ul className="space-y-1" aria-label={`${sectionTitle}搜索结果`}>
              {results.map((result) => (
                <li key={result.route}>
                  <Link
                    href={result.route}
                    className="block rounded-lg border border-transparent px-2.5 py-2 text-sm text-[var(--site-ink)] transition-colors hover:border-[var(--site-line)] hover:bg-[var(--site-recess)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--site-accent)]"
                  >
                    <span className="block font-bold leading-5">{result.title}</span>
                    {result.tags.length > 0 && (
                      <span className="mt-1 block truncate text-[11px] text-[var(--site-muted)] md:text-xs">
                        {result.tags.join(" · ")}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 py-2 text-xs text-[var(--site-muted)]">没有匹配的笔记。</p>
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
  const [mobileOpen, setMobileOpen] = useState(false)
  return (
    <>
      <aside
        className="hidden min-w-0 lg:block"
        aria-label={section === "blog" ? "笔记探索栏" : "杂谈探索栏"}
      >
        <div className="sticky top-24 pt-3">
          <ExplorerPanel
            section={section}
            tree={tree}
            currentPath={currentPath}
            idPrefix="desktop"
          />
        </div>
      </aside>

      <details
        onToggle={(event) => setMobileOpen(event.currentTarget.open)}
        className="group min-w-0 px-2 open:rounded-md open:bg-[var(--site-surface)] open:pb-3 lg:hidden"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-[var(--site-accent)] [&::-webkit-details-marker]:hidden">
          <Search size={16} aria-hidden="true" />
          {section === "blog" ? "搜索与浏览笔记" : "搜索与浏览杂谈"}
          <ChevronDown size={16} aria-hidden="true" className="ml-auto group-open:rotate-180" />
        </summary>
        <div className="border-t border-[var(--site-line)] pt-4">
          {mobileOpen && (
            <ExplorerPanel
              section={section}
              tree={tree}
              currentPath={currentPath}
              idPrefix="mobile"
            />
          )}
        </div>
      </details>
    </>
  )
}
