import type { Metadata } from "next"
import PaperLibrary from "./PaperLibrary"
import snapshot from "@/data/paper-library.json"
import noteLinks from "@/data/paper-note-links.json"
import { renderPaperMarkdown } from "@/lib/papers"
import { getInitialPaperReports } from "@/lib/paper-reports-server"
import { publicPaperNote, type ZoteroPaper } from "@/lib/paper-library"
import { getPaperNotes } from "@/lib/notes/server"
import { siteConfig } from "@/siteConfig"

export const metadata: Metadata = {
  title: `论文 | ${siteConfig.title}`,
  description: "论文收藏、阅读笔记与 TDA 论文周报。",
  alternates: { canonical: "/papers" },
}

export const revalidate = 60

export default async function PapersPage() {
  const mappedPaths = new Set(Object.values(noteLinks as Record<string, string[]>).flat())
  const [initial, notes, papers] = await Promise.all([
    getInitialPaperReports(),
    getPaperNotes(mappedPaths),
    Promise.all(
      snapshot.papers.map(async ({ abstract, ...paper }) => {
        const abstractHtml = abstract && (await renderPaperMarkdown(abstract))
        // Send only the rendered abstract, retaining plain text if rendering produced no HTML.
        return abstractHtml ? { ...paper, abstractHtml } : { ...paper, abstract }
      }),
    ),
  ])
  return (
    <PaperLibrary
      papers={papers as ZoteroPaper[]}
      collections={snapshot.collections}
      initialReports={initial.reports}
      initialReportsUpdatedAt={initial.updatedAt}
      notes={notes.map(publicPaperNote)}
      noteLinks={noteLinks}
    />
  )
}
