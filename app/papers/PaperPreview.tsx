import Link from "next/link"
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  X,
} from "lucide-react"
import { paperCitation, paperLinks, type LibraryPaper } from "@/lib/paper-library"
import type { PaperReport } from "@/lib/papers"
import { observeReadingOverflow, readingPanes } from "@/components/notes/article"
import { isCompositionKey } from "@/lib/search"
import { SCROLL_ROOT_ID, scrollPreview } from "@/lib/page-scroll"
import reading from "./PaperReports.module.css"
import styles from "./PaperLibrary.module.css"

export type Preview = {
  entries: { paper: LibraryPaper; date?: string }[]
  index: number
  reports: PaperReport[]
}

export function Badges({ paper, weekly = false }: { paper: LibraryPaper; weekly?: boolean }) {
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
      // Scrolling into the report can leave keyboard focus on the copy button.
      // A delayed denial must not pull the reader back to an offscreen field.
      const pane = button.closest("article")?.getBoundingClientRect()
      const rect = button.getBoundingClientRect()
      const fallback =
        document.activeElement === focused &&
        pane &&
        rect.bottom > pane.top &&
        rect.top < pane.bottom
          ? { ...pending, status: "manual" as const }
          : null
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
              const pane = action.button.closest("article")
              const close = pane
                ?.closest("dialog")
                ?.querySelector<HTMLButtonElement>('button[aria-label="关闭论文预览"]')
              setAction(null)
              if (
                !pane ||
                !close ||
                event.currentTarget.getBoundingClientRect().bottom >=
                  pane.getBoundingClientRect().top
              ) {
                action.button.focus()
                return
              }
              // The dismissed field was above the current paragraph.
              const remaining = pane.scrollHeight - pane.scrollTop
              close.focus({ preventScroll: true })
              requestAnimationFrame(() => {
                if (pane.isConnected && document.activeElement === close)
                  pane.scrollTop = pane.scrollHeight - remaining
              })
            }}
          />
        </label>
      )}
    </>
  )
}

export default function PaperPreview({
  preview,
  close,
  onMove,
  restoreFocus,
}: {
  preview: Preview | null
  close: () => void
  onMove: (index: number) => void
  restoreFocus: () => void
}) {
  const selected = preview?.entries[preview.index]
  const links = selected && paperLinks(selected.paper)
  const showing = !!preview
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const savePosition = useRef<(() => void) | null>(null)
  const previewOffsets = useRef(
    new Map<
      string,
      {
        top: number
        width: number
        height: number
        block: number
        fraction: number
        expanded: boolean[]
        horizontal?: number[]
      }
    >(),
  )
  const returnFocus = useEffectEvent(restoreFocus)

  useEffect(() => {
    if (!showing) return
    const element = dialog.current
    element?.showModal()
    closeButton.current?.focus({ preventScroll: true })
    const roots = [document.body, document.getElementById(SCROLL_ROOT_ID)].filter(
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
      returnFocus()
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
    const panes = article.querySelectorAll<HTMLElement>(readingPanes)
    saved?.horizontal?.forEach((left, i) => {
      if (left && panes[i]) panes[i].scrollLeft = left
    })

    // A rotation or the disappearance of a manual copy field can move a
    // paragraph. Reuse pixel offsets only while the layout is unchanged.
    let width = saved?.width ?? article.clientWidth
    const remember = () => {
      if (!width || width !== article.clientWidth) return
      const line = article.getBoundingClientRect().top + 40
      const block = blocks.findIndex((el) => el.getBoundingClientRect().bottom > line)
      const rect = blocks[block]?.getBoundingClientRect()
      positions.set(id, {
        top: article.scrollTop,
        width,
        height: article.scrollHeight,
        block,
        fraction: rect?.height ? Math.max(0, (line - rect.top) / rect.height) : 0,
        expanded: sections.map((entry) => entry.open),
      })
    }
    const reflow = () => {
      const position = positions.get(id)
      if (!article.clientWidth) return
      if (article.clientWidth === width && (!position || article.scrollHeight === position.height))
        return
      width = article.clientWidth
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
    savePosition.current = () => {
      remember()
      const position = positions.get(id)
      if (position) position.horizontal = Array.from(panes, (pane) => pane.scrollLeft)
    }
    article.addEventListener("scroll", remember, { passive: true })
    article.addEventListener("toggle", remember, true)
    return () => {
      savePosition.current = null
      observer.disconnect()
      article.removeEventListener("scroll", remember)
      article.removeEventListener("toggle", remember, true)
    }
  }, [selected])

  function move(delta: number) {
    if (!preview) return
    const index = preview.index + delta
    if (!preview.entries[index]) return
    // A pager key can arrive before the last scroll or details toggle event.
    savePosition.current?.()
    // A focused link in the outgoing article disappears on navigation.
    if (dialog.current?.querySelector("article")?.contains(document.activeElement))
      closeButton.current?.focus({ preventScroll: true })
    onMove(index)
  }

  return (
    <dialog
      ref={dialog}
      id="paper-library-preview"
      className={`${reading.dialog} ${reading.paperDialog} ${styles.preview}`}
      aria-labelledby="library-paper-title"
      onCancel={close}
      onKeyDown={(event) => {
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
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault()
          move(event.key === "ArrowLeft" ? -1 : 1)
          return
        }
        // The initial focus and both pager buttons are outside the scrollable
        // article. Leave native keys alone once focus has entered the text.
        if (!(event.target as HTMLElement).closest("header")) return
        const article = event.currentTarget.querySelector("article")
        if (article && scrollPreview(article, event.key)) event.preventDefault()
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
  )
}
