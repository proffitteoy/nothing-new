import { foldSearchText, searchTerms } from "../search"
import type { ImageDimensions, NoteArtifact, NoteTreeNode } from "./types"

export type ChatterItem =
  | {
      kind: "note"
      route: string
      title: string
      modified?: string
      cover: string
      coverDimensions?: ImageDimensions
      excerpt?: string
      excerptHtml?: string
    }
  | {
      kind: "folder"
      route: string
      title: string
      modified?: string
      noteCount: number
      notes: { title: string; route: string }[]
      excerpt?: string
      cover: string
    }

export function searchChatter(items: ChatterItem[], query: string) {
  const terms = searchTerms(query)
  if (!terms.length) return items.map((item) => ({ item, matches: [] }))
  return items.flatMap((item) => {
    const title = foldSearchText(item.title)
    const remaining = terms.filter((term) => !title.includes(term))
    const matches =
      item.kind === "folder" && remaining.length
        ? item.notes.filter((note) => {
            const text = foldSearchText(note.title)
            return remaining.every((term) => text.includes(term))
          })
        : []
    return !remaining.length || matches.length ? [{ item, matches }] : []
  })
}

function firstImage(note: NoteArtifact) {
  return note.assets.find((asset) => /\.(avif|gif|jpe?g|png|webp)$/i.test(asset))
}

function noteDate(note: NoteArtifact) {
  return note.dates.modified ?? note.dates.created ?? ""
}

export function buildChatterItems(
  chatterNotes: readonly NoteArtifact[],
  chatterTree: readonly NoteTreeNode[],
  defaultCover: string,
): ChatterItem[] {
  const miscNotes = chatterNotes.filter((note) => note.sourcePath.startsWith("misc/"))
  const projectNotes = chatterNotes.filter((note) => !note.sourcePath.startsWith("misc/"))
  const noteItems: ChatterItem[] = miscNotes.map((note) => ({
    kind: "note",
    route: note.route,
    title: note.title,
    modified: noteDate(note) || undefined,
    cover: note.cover ?? firstImage(note) ?? defaultCover,
    coverDimensions: note.coverDimensions,
    excerptHtml: note.descriptionHtml,
    excerpt: note.descriptionHtml ? undefined : note.description?.trim(),
  }))
  const folderItems: ChatterItem[] = chatterTree
    .filter((node) => node.type === "folder")
    .flatMap((node) => {
      const folderNotes = projectNotes
        .filter((note) => note.route.startsWith(`${node.path}/`))
        .sort((left, right) => noteDate(right).localeCompare(noteDate(left)))
      if (!folderNotes.length) return []
      let cover = defaultCover
      for (const note of folderNotes) {
        const image = note.cover || firstImage(note)
        if (image) {
          cover = image
          break
        }
      }
      return {
        kind: "folder" as const,
        route: node.path,
        title: node.title,
        modified: noteDate(folderNotes[0]),
        noteCount: folderNotes.length,
        notes: folderNotes.map(({ title, route }) => ({ title, route })),
        excerpt: folderNotes
          .slice(0, 3)
          .map((note) => note.title)
          .join("　·　"),
        cover,
      }
    })

  return [...noteItems, ...folderItems].sort(
    (left, right) =>
      (right.modified ?? "").localeCompare(left.modified ?? "") ||
      left.title.localeCompare(right.title, "zh-CN"),
  )
}
