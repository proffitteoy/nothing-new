"use client"

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  RotateCcw,
} from "lucide-react"
import {
  createPaperSearch,
  paperSearchText,
  type LibraryPaper,
  type ZoteroPaper,
} from "@/lib/paper-library"
import { buildPaperFolderData, papersByFolder } from "./graph/data"
import type { GraphController } from "./graph/types"
import styles from "./PaperLibrary.module.css"

export default function PaperFolderGraph({
  papers,
  collections,
  query,
  onOpen,
}: {
  papers: LibraryPaper[]
  collections: ZoteroPaper["collections"]
  query: string
  onOpen: (paper: LibraryPaper, trigger: HTMLElement, items: LibraryPaper[]) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const controller = useRef<GraphController | null>(null)
  const directory = useRef<HTMLDetailsElement>(null)
  const [showGraph, setShowGraph] = useState(false)
  const [folder, setFolder] = useState("")
  const [expanded, setExpanded] = useState(new Set<string>())
  const [failed, setFailed] = useState(false)
  const data = useMemo(() => buildPaperFolderData(papers, collections), [papers, collections])
  const results = useMemo(() => {
    if (!query.trim()) return papers
    const matches = createPaperSearch(query)
    return papers.filter((paper) => matches(paperSearchText(paper)))
  }, [papers, query])
  const byFolder = useMemo(
    () => (results === papers ? data.byFolder : papersByFolder(results, collections)),
    [results, papers, data, collections],
  )
  const filtered = byFolder.get(folder) ?? results
  const name = collections.find((collection) => collection.id === folder)?.name ?? "全部文件夹"

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 768px)")
    function layout() {
      setShowGraph(wide.matches)
      if (directory.current) directory.current.open = wide.matches
    }
    layout()
    wide.addEventListener("change", layout)
    return () => wide.removeEventListener("change", layout)
  }, [])

  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [query, folder])

  const open = useEffectEvent((paper: LibraryPaper, target: HTMLElement) =>
    onOpen(paper, target, filtered),
  )
  // The graph can be opened after choosing a folder or while a search is in flight.
  const restoreFilters = useEffectEvent((graph: GraphController) => {
    if (query) graph.patchFilters({ query })
    if (folder) graph.select("c:" + folder)
  })

  useEffect(() => {
    const element = root.current
    if (!element || !showGraph) return
    let disposed = false
    import("./graph/index")
      .then(({ mountKnowledgeGraph }) => {
        if (disposed) return
        controller.current = mountKnowledgeGraph(
          element,
          data,
          {
            loaded: "文件夹关系图已加载",
            tier: { category: "文件夹", tag: "子文件夹", post: "论文", heading: "笔记" },
            posts: "{count} 篇论文",
            sections: "{count} 篇笔记",
            relations: "关联 {count} 个节点",
          },
          (node, canvas) => {
            if (node?.tier !== "post") {
              setFolder(node?.id.slice(2) ?? "")
              return
            }
            const paper = papers.find((item) => item.id === node.postId)
            if (paper) open(paper, canvas)
          },
        )
        restoreFilters(controller.current)
      })
      .catch(() => {
        if (!disposed) setFailed(true)
      })
    return () => {
      disposed = true
      controller.current?.destroy()
      controller.current = null
    }
  }, [data, papers, showGraph])

  useEffect(() => {
    controller.current?.patchFilters({ query })
  }, [query])

  function selectFolder(id: string) {
    setFolder(id)
    controller.current?.select(id ? `c:${id}` : null)
    if (id) setExpanded((previous) => new Set(previous).add(id))
    if (directory.current && window.matchMedia("(max-width: 767px)").matches) {
      directory.current.open = false
      directory.current.querySelector("summary")?.focus({ preventScroll: true })
    }
  }

  function renderFolder(
    collection: ZoteroPaper["collections"][number],
    depth = 0,
  ): React.ReactNode {
    const children = collections.filter((item) => item.parentId === collection.id)
    const count = byFolder.get(collection.id)?.length ?? 0
    return (
      <li key={collection.id}>
        <div className={styles.folderRow} style={{ paddingLeft: `${depth * 14}px` }}>
          {children.length ? (
            <button
              type="button"
              className={styles.expandFolder}
              aria-label={`${expanded.has(collection.id) ? "收起" : "展开"}${collection.name}`}
              aria-expanded={expanded.has(collection.id)}
              onClick={() =>
                setExpanded((previous) => {
                  const next = new Set(previous)
                  if (next.has(collection.id)) next.delete(collection.id)
                  else next.add(collection.id)
                  return next
                })
              }
            >
              <ChevronRight
                size={13}
                style={{ transform: expanded.has(collection.id) ? "rotate(90deg)" : undefined }}
                aria-hidden
              />
            </button>
          ) : (
            <span className={styles.folderSpacer} />
          )}
          <button
            type="button"
            className={styles.folderName}
            aria-pressed={folder === collection.id}
            onClick={() => selectFolder(collection.id)}
          >
            {folder === collection.id ? (
              <FolderOpen size={14} aria-hidden />
            ) : (
              <Folder size={14} aria-hidden />
            )}
            <span>{collection.name}</span>
            <small>{count}</small>
          </button>
        </div>
        {expanded.has(collection.id) && children.length > 0 && (
          <ul>{children.map((child) => renderFolder(child, depth + 1))}</ul>
        )}
      </li>
    )
  }

  return (
    <div className={styles.readWorkspace}>
      <button
        type="button"
        className={styles.graphToggle}
        aria-expanded={showGraph}
        aria-controls="paper-folder-graph"
        onClick={() => setShowGraph(!showGraph)}
      >
        文件夹关系图 <ChevronDown size={16} aria-hidden />
      </button>
      <div className={styles.graph} ref={root} id="paper-folder-graph" hidden={!showGraph}>
        <div data-kg-surface className={styles.graphSurface}>
          <canvas
            data-kg-canvas
            tabIndex={0}
            role="application"
            aria-label="读过的论文文件夹关系图"
          />
          <p data-kg-status className={styles.graphStatus} role="status">
            {failed ? "关系图暂不可用，可以使用文件夹目录。" : "正在加载文件夹关系图…"}
          </p>
          <div data-kg-tooltip className={styles.graphTooltip} role="tooltip" hidden>
            <strong data-kg-tip-title />
            <span data-kg-tip-meta />
          </div>
        </div>
        <div className={styles.graphControls}>
          <button type="button" onClick={() => controller.current?.resetView()}>
            <RotateCcw size={15} aria-hidden />
            重置视图
          </button>
        </div>
        <div className={styles.graphLegend}>
          <span>● 文件夹</span>
          <span>· 论文</span>
        </div>
      </div>
      <aside className={styles.folderPanel} aria-label="按文件夹浏览已读论文">
        <details ref={directory} className={styles.folderDirectory}>
          <summary>
            文件夹 <span>{collections.length}</span>
          </summary>
          <div className={styles.folderTree}>
            <button
              type="button"
              className={styles.allFolders}
              aria-pressed={!folder}
              onClick={() => selectFolder("")}
            >
              全部文件夹 <small>{results.length}</small>
            </button>
            <ul>
              {collections
                .filter(
                  (collection) =>
                    !collection.parentId ||
                    !collections.some((item) => item.id === collection.parentId),
                )
                .map((collection) => renderFolder(collection))}
            </ul>
          </div>
        </details>
        <section className={styles.folderPapers} aria-label="文件夹内论文">
          <header>
            <h2>{name}</h2>
            <span role="status">{filtered.length} 篇</span>
          </header>
          <div ref={list} className={styles.folderPaperList}>
            {filtered.map((paper) => (
              <button
                key={paper.id}
                type="button"
                aria-haspopup="dialog"
                aria-controls="paper-library-preview"
                onClick={(event) => onOpen(paper, event.currentTarget, filtered)}
              >
                <span>{paper.title}</span>
                <small>{[paper.authors.join(" · "), paper.year].filter(Boolean).join(" · ")}</small>
                <ArrowUpRight size={14} aria-hidden />
              </button>
            ))}
            {!filtered.length && (
              <div className={styles.empty}>
                <p>此文件夹暂无符合条件的已读论文。</p>
                {folder && results.length > 0 && (
                  <button
                    className={styles.copy}
                    type="button"
                    onClick={() => {
                      selectFolder("")
                      requestAnimationFrame(() => list.current?.querySelector("button")?.focus())
                    }}
                  >
                    在全部文件夹中查看 {results.length} 篇
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      </aside>
    </div>
  )
}
