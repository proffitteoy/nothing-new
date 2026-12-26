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
  return (
    note.cover?.trim() ||
    note.assets.find((asset) => /\.(avif|gif|jpe?g|png|webp)$/i.test(asset.split(/[?#]/, 1)[0]))
  )
}

function noteDate(note: NoteArtifact) {
  return [note.dates.modified, note.dates.created, note.dates.published].find(
    (value) => value && Number.isFinite(Date.parse(value)),
  )
}

function time(value?: string) {
  return value ? Date.parse(value) : -Infinity
}

export function buildChatterItems(
  chatterNotes: readonly NoteArtifact[],
  chatterTree: readonly NoteTreeNode[],
  defaultCover: string,
): ChatterItem[] {
  const miscNotes = chatterNotes.filter((note) => note.sourcePath.startsWith("misc/"))
  // Collect descendants once, including notes nested below a project subfolder.
  const byFolder = new Map<string, { note: NoteArtifact; timestamp: number }[]>()
  for (const node of chatterTree) if (node.type === "folder") byFolder.set(node.path, [])
  for (const note of chatterNotes) {
    if (note.sourcePath.startsWith("misc/")) continue
    const entry = { note, timestamp: time(noteDate(note)) }
    const route = note.route
    for (let i = route.lastIndexOf("/"); i > 0; i = route.lastIndexOf("/", i - 1))
      byFolder.get(route.slice(0, i))?.push(entry)
  }
  const noteItems: ChatterItem[] = miscNotes.map((note) => ({
    kind: "note",
    route: note.route,
    title: note.title,
    modified: noteDate(note),
    cover: firstImage(note) || defaultCover,
    coverDimensions: note.cover?.trim() ? note.coverDimensions : undefined,
    excerptHtml: note.descriptionHtml?.trim() || undefined,
    excerpt: note.descriptionHtml?.trim() ? undefined : note.description?.trim(),
  }))
  const folderItems: ChatterItem[] = chatterTree
    .filter((node) => node.type === "folder")
    .flatMap((node) => {
      const folderNotes = (byFolder.get(node.path) ?? [])
        .sort(
          (a, b) =>
            b.timestamp - a.timestamp ||
            (Number.isFinite(a.timestamp) && Number.isFinite(b.timestamp)
              ? a.note.title.localeCompare(b.note.title, "zh-CN")
              : 0),
        )
        .map((item) => item.note)
      if (!folderNotes.length) return []
      let cover = defaultCover
      for (const note of folderNotes) {
        const image = firstImage(note)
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
      time(right.modified) - time(left.modified) || left.title.localeCompare(right.title, "zh-CN"),
  )
}
