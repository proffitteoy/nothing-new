import type { Metadata } from "next"

import NoteRoutePage, { getNoteMetadata } from "@/components/notes/NoteRoutePage"
import { getStaticNoteParams } from "@/lib/notes/server"

type BlogNotePageProps = {
  params: Promise<{ path: string[] }>
}

export const dynamicParams = false

export async function generateStaticParams() {
  return getStaticNoteParams("blog")
}

export async function generateMetadata({ params }: BlogNotePageProps): Promise<Metadata> {
  const { path } = await params
  return getNoteMetadata("blog", path)
}

export default async function BlogNotePage({ params }: BlogNotePageProps) {
  const { path } = await params
  return <NoteRoutePage section="blog" path={path} />
}
