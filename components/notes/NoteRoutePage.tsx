import type { Metadata } from "next"
import { notFound, permanentRedirect } from "next/navigation"

import {
  decodeNotePath,
  getCanonicalRoute,
  getFolderNotes,
  getNoteManifest,
  getNoteByRoute,
  isFolderRoute,
} from "@/lib/notes/server"
import type { NoteSection } from "@/lib/notes/types"
import { siteConfig } from "@/siteConfig"
import NoteCollectionPage from "./NoteCollectionPage"
import NoteShell from "./NoteShell"

export async function getNoteMetadata(section: NoteSection, path: string[]): Promise<Metadata> {
  const decodedPath = decodeNotePath(path)
  const route = `/${section}/${decodedPath.join("/")}`
  const canonicalRoute = await getCanonicalRoute(route)
  const note = await getNoteByRoute(canonicalRoute)
  if (note) {
    return {
      title: `${note.title} | ${siteConfig.title}`,
      description: note.description,
      alternates: { canonical: note.route },
      openGraph: {
        type: "article",
        title: note.title,
        siteName: siteConfig.title,
        url: note.route,
        locale: "zh_CN",
        description: note.description,
        tags: note.tags,
      },
    }
  }
  if (await isFolderRoute(section, route)) {
    const sectionTitle = section === "blog" ? "笔记" : "杂谈"
    const title = decodedPath.at(-1) ?? sectionTitle
    return {
      title: `${title} | ${sectionTitle} | ${siteConfig.title}`,
      alternates: { canonical: canonicalRoute },
    }
  }
  return { title: `未找到笔记 | ${siteConfig.title}` }
}

export default async function NoteRoutePage({
  section,
  path,
}: {
  section: NoteSection
  path: string[]
}) {
  const decodedPath = decodeNotePath(path)
  const route = `/${section}/${decodedPath.join("/")}`
  const canonicalRoute = await getCanonicalRoute(route)
  if (canonicalRoute !== route) permanentRedirect(encodeURI(canonicalRoute))

  const note = await getNoteByRoute(route)
  if (note) return <NoteShell note={note} />

  if (await isFolderRoute(section, route)) {
    const notes = await getFolderNotes(section, route)
    const title = decodedPath.at(-1) ?? (section === "blog" ? "笔记" : "杂谈")
    const { folders } = await getNoteManifest()
    return (
      <NoteCollectionPage
        section={section}
        title={title}
        notes={notes}
        folderRoute={route}
        folders={folders[section]}
      />
    )
  }

  notFound()
}
