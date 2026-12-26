import fs from "node:fs/promises"
import path from "node:path"
import { aboutSections } from "@/siteConfig"
import { projects } from "@/app/projects/projects"
import { friendsData } from "@/data/friends"
import snapshot from "@/data/paper-library.json"

import {
  buildPaperLibrary,
  publicPaperRefs,
  citationHeading,
  type ZoteroPaper,
} from "@/lib/paper-library"
import type { DirectoryItem } from "@/lib/site-search"
import { readPaperReports } from "@/lib/paper-reports-server"

// Use the same deduplication as the catalogue. Ship only public bylines, never
// the source library, abstracts, attachments or annotation bodies.
export const revalidate = 60
export async function GET() {
  // A failed regeneration must not replace the last complete index with a partial one.
  const reports = await readPaperReports()
  const library = buildPaperLibrary(snapshot.papers as ZoteroPaper[], reports)
  const about = await Promise.all(
    aboutSections.map<Promise<DirectoryItem>>(async (section) => {
      const markdown = await fs.readFile(
        path.join(process.cwd(), "app", "about", section.file),
        "utf8",
      )
      return {
        title: section.label,
        label: "关于",
        info: Array.from(markdown.matchAll(/^### (.+)$/gm), (match) => match[1].trim()).join(" · "),
        href: "/about#" + section.target,
      }
    }),
  )
  return Response.json([
    ...about,
    ...projects.map<DirectoryItem>(({ id, label, name, description, tags }) => ({
      title: label,
      label: "项目",
      info: [name, description, ...tags].join(" · "),
      href: "/projects#project=" + id,
    })),
    ...library
      .filter((p) => p.readingStatus === "read" || p.reports.length)
      .map<DirectoryItem>((paper) => ({
        title: paper.title,
        label: "论文",
        info: [paper.authors.join(" · "), paper.year, paper.doi, paper.arxiv]
          .filter(Boolean)
          .join("　"),
        href: "/papers#paper=" + encodeURIComponent(paper.id),
        refs: publicPaperRefs(paper),
        citation: citationHeading(paper),
      })),
    ...friendsData.map<DirectoryItem>(({ id, name, url, description }) => ({
      title: name,
      label: "友链",
      info: new URL(url).hostname + "　" + description,
      href: "/friends#friend-" + encodeURIComponent(id),
    })),
  ])
}
