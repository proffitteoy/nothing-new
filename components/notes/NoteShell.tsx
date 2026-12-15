import Image from "next/image"
import Link from "next/link"
import { ChevronDown, CornerUpLeft, Hash, List } from "lucide-react"

import { getNoteManifest } from "@/lib/notes/server"
import type { NoteArtifact } from "@/lib/notes/types"
import PageTransition from "../PageTransition"
import NoteExplorer from "./NoteExplorer"

function formatDate(value?: string) {
  if (!value) return null
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(value))
}

export default async function NoteShell({ note }: { note: NoteArtifact }) {
  const sectionTitle = note.section === "blog" ? "笔记" : "杂谈"
  const sectionRoute = `/${note.section}`
  const displayDate = formatDate(note.dates.modified ?? note.dates.created)
  const cover =
    note.section === "chatter" && note.cover?.startsWith("/chatter-covers/") ? note.cover : null
  const manifest = await getNoteManifest()

  const toc = note.toc.length > 0 && (
    <ol className="space-y-2 text-sm leading-6 text-[var(--site-muted)] [overflow-wrap:anywhere]">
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
            <Link className="hover:text-[var(--site-accent)] hover:underline" href={backlink.route}>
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
          <NoteExplorer
            section={note.section}
            tree={manifest.trees[note.section]}
            currentPath={note.route}
          />

          <section className="min-w-0 px-2 pb-10 sm:px-7 lg:border-x lg:border-[var(--site-line)] xl:px-9">
            <header className="journal-entry-head">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-[var(--site-muted)]">
                  <Link
                    href={sectionRoute}
                    className="font-semibold tracking-widest text-[var(--journal-rust)] hover:underline"
                  >
                    {sectionTitle}
                  </Link>
                  {displayDate && (
                    <time dateTime={note.dates.modified ?? note.dates.created}>{displayDate}</time>
                  )}
                  {note.tags.length > 0 && (
                    <ul className="flex flex-wrap gap-x-3 gap-y-1" aria-label="笔记标签">
                      {note.tags.map((tag) => (
                        <li key={tag} className="flex items-center gap-1 [overflow-wrap:anywhere]">
                          <Hash size={13} aria-hidden="true" />
                          {tag}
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

            {toc && (
              <details className="group border-b border-[var(--site-line)] open:pb-4 lg:hidden">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-[var(--site-accent)] [&::-webkit-details-marker]:hidden">
                  <List size={16} aria-hidden="true" />
                  本页目录
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className="ml-auto group-open:rotate-180"
                  />
                </summary>
                {toc}
              </details>
            )}

            <div className="quartz-note page !w-full !min-h-0 min-w-0 !max-w-full !bg-transparent pt-5 sm:pt-7">
              <article
                id="main-content"
                className="popover-hint min-w-0 max-w-full overflow-x-hidden [overflow-wrap:anywhere] [&_.table-container]:max-w-full [&_.table-container]:overflow-x-auto [&_pre]:max-w-full [&_pre]:overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: note.html }}
              />
            </div>

            {backlinks && <div className="mt-8 lg:hidden">{backlinks}</div>}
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
