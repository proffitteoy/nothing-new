import Image from "next/image"
import Link from "next/link"
import { CornerUpLeft, Hash, List } from "lucide-react"

import { getNoteManifest, noteNeighbors } from "@/lib/notes/server"
import type { NoteArtifact } from "@/lib/notes/types"
import PageTransition from "../PageTransition"
import NoteExplorer from "./NoteExplorer"
import ReadingTools from "./ReadingTools"
import NoteDate from "./NoteDate"

export default async function NoteShell({ note }: { note: NoteArtifact }) {
  const sectionTitle = note.section === "blog" ? "笔记" : "杂谈"
  const sectionRoute = `/${note.section}`
  const parent = note.route.slice(0, note.route.lastIndexOf("/"))
  const cover =
    note.section === "chatter" && note.cover?.startsWith("/chatter-covers/") ? note.cover : null
  const manifest = await getNoteManifest()
  const inFolder = manifest.folders[note.section].includes(parent)
  const { previous, next } = noteNeighbors(manifest.trees[note.section], note.route)

  const toc = note.toc.length > 0 && (
    <ol
      data-outline
      className="space-y-2 text-sm leading-6 text-[var(--site-muted)] [overflow-wrap:anywhere]"
    >
      {note.toc.map((entry) => (
        <li key={entry.slug} style={{ paddingLeft: entry.depth * 7 }}>
          <a
            className="hover:text-[var(--site-accent)] hover:underline"
            href={`#${entry.slug}`}
            aria-label={entry.mathHtml ? entry.text : undefined}
          >
            {entry.mathHtml ? (
              <span
                className="quartz-note contents!"
                dangerouslySetInnerHTML={{ __html: entry.mathHtml }}
              />
            ) : (
              entry.text
            )}
          </a>
        </li>
      ))}
    </ol>
  )
  const backlinks = note.backlinks.length > 0 && (
    <section className="border-t border-[var(--site-line)] pt-5">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">
        <CornerUpLeft size={16} className="text-[var(--site-accent)]" aria-hidden="true" />
        反向链接
      </h2>
      <ul className="space-y-2 text-sm leading-6 text-[var(--site-muted)] [overflow-wrap:anywhere]">
        {note.backlinks.map((backlink) => (
          <li key={backlink.route}>
            <Link
              className="hover:text-[var(--site-accent)] hover:underline"
              href={backlink.route}
              prefetch={false}
            >
              {backlink.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )

  return (
    <div data-page-palette={note.section} className="note-native-shell min-h-screen pb-16">
      {/* Quartz generates this stylesheet outside the Next.js module graph. */}
      {/* eslint-disable-next-line @next/next/no-css-tags */}
      <link rel="stylesheet" href="/quartz-assets/note.css" precedence="default" />
      <PageTransition>
        <main className="mx-auto grid max-w-[90rem] grid-cols-[minmax(0,1fr)] gap-3 px-3 pt-2 [font-family:var(--journal-ui)] md:gap-4 md:px-5 md:pt-24 lg:grid-cols-[17%_minmax(0,1fr)_16%] lg:gap-6 xl:px-8">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-20 focus:left-4 focus:z-50 focus:rounded-md focus:bg-[var(--site-surface)] focus:p-3 focus:text-[var(--site-accent)] focus:shadow-md"
          >
            跳至正文
          </a>
          <NoteExplorer
            section={note.section}
            tree={manifest.trees[note.section]}
            currentPath={note.route}
          />

          <section className="min-w-0 px-1 pb-10 sm:px-7 lg:border-x lg:border-[var(--site-line)] xl:px-9">
            <header className="journal-entry-head">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-[var(--site-muted)]">
                  <Link
                    href={sectionRoute}
                    prefetch={false}
                    className="font-semibold tracking-widest text-[var(--journal-rust)] hover:underline"
                  >
                    {sectionTitle}
                  </Link>
                  {inFolder && (
                    <Link
                      href={parent}
                      prefetch={false}
                      className="inline-flex min-w-0 items-center gap-1 text-[var(--site-accent)] hover:underline [overflow-wrap:anywhere]"
                    >
                      <CornerUpLeft size={14} aria-hidden />
                      {parent.split("/").at(-1)}
                    </Link>
                  )}
                  <NoteDate dates={note.dates} />
                  {note.tags.length > 0 && (
                    <ul className="flex flex-wrap gap-x-3 gap-y-1" aria-label="笔记标签">
                      {note.tags.map((tag) => (
                        <li key={tag} className="flex items-center gap-1 [overflow-wrap:anywhere]">
                          <Hash size={13} aria-hidden="true" />
                          {inFolder ? (
                            <Link
                              className="hover:underline"
                              prefetch={false}
                              href={parent + "?tag=" + encodeURIComponent(tag)}
                            >
                              {tag}
                            </Link>
                          ) : (
                            tag
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <h1 className="mt-3 text-balance text-[clamp(1.65rem,3vw,2.6rem)] leading-snug font-bold tracking-tight text-[var(--page-heading)] [font-family:var(--journal-display)] [overflow-wrap:anywhere]">
                  {note.title}
                </h1>
              </div>
              {cover ? (
                <div className="journal-photo">
                  <Image
                    src={cover}
                    alt=""
                    fill
                    sizes="(max-width: 639px) 80px, 152px"
                    className="object-cover"
                  />
                </div>
              ) : (
                <span className="journal-sketch" aria-hidden="true" />
              )}
            </header>
            <ReadingTools key={note.route} route={note.route}>
              {toc}
            </ReadingTools>

            {/* Neither wrapper should scroll vertically when a chapter comes into view. */}
            <div className="quartz-note page !w-full !min-h-0 min-w-0 !max-w-full overflow-x-clip! !bg-transparent pt-5 sm:pt-7">
              <article
                id="main-content"
                tabIndex={-1}
                className="popover-hint flow-root min-w-0 max-w-full overflow-x-clip [overflow-wrap:anywhere] [&_.table-container]:max-w-full [&_.table-container]:overflow-x-auto [&_pre]:max-w-full [&_pre]:overflow-x-auto"
                dangerouslySetInnerHTML={{
                  __html: note.html.trim() ? note.html : "<p>这篇笔记暂时没有正文。</p>",
                }}
              />
            </div>

            {backlinks && <div className="mt-8 lg:hidden">{backlinks}</div>}
            {(previous || next) && (
              <nav
                aria-label="同目录文章"
                className="mt-10 grid gap-4 border-t border-[var(--site-line)] pt-5 sm:grid-cols-2"
              >
                {(
                  [
                    ["prev", "上一篇", previous],
                    ["next", "下一篇", next],
                  ] as const
                ).map(
                  ([rel, label, entry]) =>
                    entry && (
                      <Link
                        key={rel}
                        rel={rel}
                        prefetch={false}
                        href={entry.path}
                        className={`min-w-0 text-[var(--site-accent)] [overflow-wrap:anywhere] hover:underline ${rel === "next" ? "text-right sm:col-start-2" : ""}`}
                      >
                        <span className="mb-1 block text-xs text-[var(--site-muted)]">{label}</span>
                        {entry.title}
                      </Link>
                    ),
                )}
              </nav>
            )}
          </section>

          <aside className="hidden min-w-0 lg:block" aria-label="笔记辅助信息">
            <div className="sticky top-24 max-h-[calc(100dvh-7rem)] space-y-6 overflow-y-auto py-3 pr-1">
              {toc && (
                <nav aria-label="本页目录">
                  <h2 className="mb-4 flex items-center gap-2 text-xl font-semibold [font-family:var(--journal-hand)]">
                    <List size={17} className="text-[var(--journal-rust)]" aria-hidden="true" />
                    本页目录
                  </h2>
                  {toc}
                </nav>
              )}
              {backlinks}
            </div>
          </aside>
        </main>
      </PageTransition>
    </div>
  )
}
