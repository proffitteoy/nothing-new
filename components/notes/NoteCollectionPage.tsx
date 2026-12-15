import Link from "next/link"
import { ArrowRight, FolderOpen, Hash } from "lucide-react"

import type { NoteArtifact, NoteSection } from "@/lib/notes/types"
import PageTransition from "../PageTransition"

function formatDate(value?: string) {
  if (!value) return null
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(value))
}

export default function NoteCollectionPage({
  section,
  title,
  description,
  notes,
  folderRoute,
}: {
  section: NoteSection
  title: string
  description?: string
  notes: NoteArtifact[]
  folderRoute?: string
}) {
  const sectionTitle = section === "blog" ? "笔记" : "杂谈"

  return (
    <div data-page-palette={section} className="relative min-h-screen pb-20">
      {/* React 19 deduplicates the generated Quartz stylesheet across readers and collections. */}
      {/* eslint-disable-next-line @next/next/no-css-tags */}
      <link rel="stylesheet" href="/quartz-assets/note.css" precedence="default" />
      <PageTransition>
        <main className="journal-page max-w-5xl">
          <header className="journal-plate mb-0!">
            <div className="min-w-0">
              <h1 className="journal-title text-balance">{title}</h1>
              <div className="journal-heading">
                <span>{notes.length} 篇</span>
                {folderRoute && (
                  <Link href={`/${section}`}>
                    <FolderOpen size={16} aria-hidden="true" />
                    返回{sectionTitle}根目录
                  </Link>
                )}
              </div>
            </div>
            <span className="journal-sketch sm:max-w-48" aria-hidden="true" />
          </header>
          {description && <p className="mb-6 leading-7 text-[var(--site-muted)]">{description}</p>}
          <h2 className="sr-only">{folderRoute ? "文件夹内容" : "全部笔记"}</h2>
          {notes.length > 0 ? (
            <ul className="divide-y divide-dashed divide-[var(--site-line)]">
              {notes.map((note) => {
                const displayDate = formatDate(note.dates.modified ?? note.dates.created)
                return (
                  <li key={note.route}>
                    <Link
                      href={note.route}
                      className="group block py-6 focus-visible:outline-2 focus-visible:outline-[var(--site-accent)]"
                    >
                      {displayDate && (
                        <time className="mb-2 block text-sm text-[var(--journal-rust)]">
                          {displayDate}
                        </time>
                      )}
                      <h3 className="flex items-center justify-between gap-4 text-2xl font-semibold leading-snug text-[var(--page-heading)] group-hover:text-[var(--site-accent)] [font-family:var(--journal-display)] [overflow-wrap:anywhere]">
                        {note.title}
                        <ArrowRight
                          className="h-4 w-4 shrink-0 text-[var(--site-accent)] transition-transform duration-300 group-hover:translate-x-1"
                          aria-hidden="true"
                        />
                      </h3>
                      {note.descriptionHtml ? (
                        <div className="quartz-note contents!">
                          <div
                            className="note-card-excerpt mt-3 text-base leading-7 [font-family:var(--journal-display)] text-[var(--site-muted)]"
                            dangerouslySetInnerHTML={{ __html: note.descriptionHtml }}
                          />
                        </div>
                      ) : note.description ? (
                        <p className="mt-3 line-clamp-3 text-base leading-7 [font-family:var(--journal-display)] text-[var(--site-muted)]">
                          {note.description}
                        </p>
                      ) : null}
                      {note.tags.length > 0 && (
                        <ul
                          className="mt-3 flex flex-wrap gap-1.5"
                          aria-label={`${note.title} 标签`}
                        >
                          {note.tags.slice(0, 3).map((tag) => (
                            <li
                              key={tag}
                              className="inline-flex items-center gap-1 text-xs text-[var(--site-muted)]"
                            >
                              <Hash className="h-2.5 w-2.5" aria-hidden="true" />
                              {tag}
                            </li>
                          ))}
                        </ul>
                      )}
                    </Link>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="mt-5 rounded-md bg-[var(--page-surface)] p-10 text-center text-sm font-medium text-[var(--page-muted)]">
              这个文件夹暂时没有公开笔记。
            </div>
          )}
        </main>
      </PageTransition>
    </div>
  )
}
