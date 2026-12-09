import type { Metadata } from "next"

import NoteRoutePage, { getNoteMetadata } from "@/components/notes/NoteRoutePage"
import { getStaticNoteParams } from "@/lib/notes/server"

type ChatterNotePageProps = {
  params: Promise<{ path: string[] }>
}

export const dynamicParams = false

export async function generateStaticParams() {
  return getStaticNoteParams("chatter")
}

export async function generateMetadata({ params }: ChatterNotePageProps): Promise<Metadata> {
  const { path } = await params
  return getNoteMetadata("chatter", path)
}

export default async function ChatterNotePage({ params }: ChatterNotePageProps) {
  const { path } = await params
  return <NoteRoutePage section="chatter" path={path} />
}
