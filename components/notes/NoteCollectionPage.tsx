import Link from "next/link"
import { ArrowRight, FolderOpen, Hash } from "lucide-react"

import type { NoteArtifact, NoteSection } from "@/lib/notes/types"
import PageTransition from "../PageTransition"
import NoteDate from "./NoteDate"
import CollectionList from "./CollectionList"

export default function NoteCollectionPage({
  section,
  title,
  description,
  notes,
  folderRoute,
  folders = [],
}: {
  section: NoteSection
  title: string
  description?: string
  notes: NoteArtifact[]
  folderRoute?: string
  folders?: string[]
}) {
  const parent = folderRoute?.slice(0, folderRoute.lastIndexOf("/"))
  const children = folders.filter((route) => route.slice(0, route.lastIndexOf("/")) === folderRoute)

  return (
    <div data-page-palette={section} className="relative min-h-screen pb-20">
      {/* React 19 deduplicates the generated Quartz stylesheet across readers and collections. */}
      {/* eslint-disable-next-line @next/next/no-css-tags */}
      <link rel="stylesheet" href="/quartz-assets/note.css" precedence="default" />
      <PageTransition>
        <main className="journal-page note-directory max-w-5xl">
          <header className="journal-plate mb-0!">
            <div className="min-w-0">
              <h1 className="journal-title text-balance [overflow-wrap:anywhere]">{title}</h1>
              <div className="journal-heading">
                <span>{notes.length} 篇</span>
                {parent && parent !== `/${section}` && (
                  <Link href={parent} data-list-field="parent-folder" prefetch={false}>
                    <FolderOpen size={16} aria-hidden />
                    返回上级
                  </Link>
                )}
                {folderRoute && (
                  <Link href={`/${section}`} data-list-field="root-folder" prefetch={false}>
                    <FolderOpen size={16} aria-hidden="true" />
                    {section === "blog" ? "笔记首页" : "返回杂谈根目录"}
                  </Link>
                )}
              </div>
            </div>
            <span className="journal-sketch sm:max-w-48" aria-hidden="true" />
          </header>
          {children.length > 0 && (
            <nav
              aria-label="子文件夹"
              className="mt-3 flex flex-wrap gap-x-5 border-b border-[var(--site-line)] pb-3"
            >
              {children.map((route) => (
                <Link
                  key={route}
                  href={route}
                  data-list-field={route}
                  prefetch={false}
                  className="inline-flex min-h-11 min-w-0 items-center gap-2 text-sm text-[var(--site-accent)] hover:underline [overflow-wrap:anywhere]"
                >
                  <FolderOpen size={16} className="shrink-0" aria-hidden />
                  {route.split("/").at(-1)}
                </Link>
              ))}
            </nav>
          )}
          {description && <p className="mb-6 leading-7 text-[var(--site-muted)]">{description}</p>}
          <h2 className="sr-only">{folderRoute ? "文件夹内容" : "全部笔记"}</h2>
          {notes.length > 0 ? (
            <CollectionList
              key={folderRoute}
              entries={notes.map(({ title, tags }) => ({ title, tags }))}
            >
              {notes.map((note) => {
                return (
                  <li key={note.route}>
                    <Link
                      href={note.route}
                      prefetch={false}
                      className="group block py-6 focus-visible:outline-2 focus-visible:outline-[var(--site-accent)]"
                    >
                      <NoteDate
                        dates={note.dates}
                        className="mb-2 block text-sm text-[var(--journal-rust)]"
                      />
                      <h3 className="flex items-center justify-between gap-4 text-2xl font-semibold leading-snug text-[var(--page-heading)] group-hover:text-[var(--site-accent)] [font-family:var(--journal-display)] [overflow-wrap:anywhere]">
                        {note.title}
                        <ArrowRight
                          className="h-4 w-4 shrink-0 text-[var(--site-accent)] transition-transform duration-300 group-hover:translate-x-1"
                          aria-hidden="true"
                        />
                      </h3>
                      {note.descriptionHtml ? (
                        <div className="quartz-note">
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
                          {note.tags.map((tag) => (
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
            </CollectionList>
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
