import { paperSearchText, type LibraryPaper, type ZoteroPaper } from "@/lib/paper-library"
import type { KGNode, KGLink } from "./types"

export function papersByFolder(papers: LibraryPaper[], collections: ZoteroPaper["collections"]) {
  const parents = new Map(collections.map(({ id, parentId }) => [id, parentId]))
  const folders = new Map(collections.map(({ id }) => [id, [] as LibraryPaper[]]))
  for (const paper of papers) {
    // Walk each ancestor once per paper, including when two branches share a parent.
    for (const collection of paper.collections) {
      let id: string | null | undefined = collection.id
      while (id) {
        const group = folders.get(id)
        if (!group || group.at(-1) === paper) break
        group.push(paper)
        id = parents.get(id)
      }
    }
  }
  return folders
}

// The graph contains actual folder hierarchy and membership, never inferred citations.
export function buildPaperFolderData(
  papers: LibraryPaper[],
  collections: ZoteroPaper["collections"],
) {
  const byFolder = papersByFolder(papers, collections)
  const byId = new Map(collections.map((collection) => [collection.id, collection]))
  const roots = collections.filter(
    (collection) => !collection.parentId || !byId.has(collection.parentId),
  )
  const rootOf = (id: string) => {
    let current = byId.get(id)
    const visited = new Set<string>()
    while (current?.parentId && byId.has(current.parentId) && !visited.has(current.id)) {
      visited.add(current.id)
      current = byId.get(current.parentId)
    }
    return current?.id ?? id
  }
  const colors = new Map(roots.map((collection, index) => [collection.id, index % 8]))
  const rootIds = new Map(collections.map(({ id }) => [id, rootOf(id)]))
  const nodes: KGNode[] = collections.map((collection) => ({
    id: `c:${collection.id}`,
    tier: colors.has(collection.id) ? "category" : "tag",
    name: collection.name,
    colorIndex: colors.get(rootIds.get(collection.id)!) ?? 0,
    categoryId: `c:${rootIds.get(collection.id)}`,
    value: byFolder.get(collection.id)?.length ?? 0,
  }))
  const links: KGLink[] = []
  for (const collection of collections) {
    if (collection.parentId && byId.has(collection.parentId)) {
      links.push({
        source: `c:${collection.parentId}`,
        target: `c:${collection.id}`,
        kind: colors.has(collection.parentId) ? "category-tag" : "tag-tag",
        value: 1,
      })
    }
  }
  for (const paper of papers) {
    const memberships = new Set<string>()
    let root: string | undefined
    for (const { id } of paper.collections) {
      if (!byId.has(id) || memberships.has(id)) continue
      memberships.add(id)
      root ??= rootIds.get(id)
      links.push({
        source: `c:${id}`,
        target: `p:${paper.id}`,
        kind: colors.has(id) ? "category-post" : "tag-post",
        value: 1,
      })
    }
    nodes.push({
      id: `p:${paper.id}`,
      tier: "post",
      name: paper.title,
      colorIndex: root ? (colors.get(root) ?? 0) : -1,
      categoryId: `c:${root ?? "unfiled"}`,
      value: 0,
      postId: paper.id,
      searchText: paperSearchText(paper),
    })
  }
  return { nodes, links, byFolder }
}
