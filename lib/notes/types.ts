export type NoteSection = "blog" | "chatter"

export type NoteTocEntry = {
  depth: number
  text: string
  parent?: string
  mathHtml?: string
  slug: string
}

export type NoteReference = {
  slug: string
  route: string
  title: string
}

export type ImageDimensions = {
  width: number
  height: number
}

export type NoteArtifact = {
  version: 1
  slug: string
  section: NoteSection
  route: string
  sourcePath: string
  title: string
  description: string
  // Generated from rendered content only; explicit author descriptions stay plain text.
  descriptionHtml?: string
  cover?: string
  coverDimensions?: ImageDimensions
  dates: {
    created?: string
    modified?: string
    published?: string
  }
  tags: string[]
  paperRefs?: string[]
  toc: NoteTocEntry[]
  backlinks: NoteReference[]
  html: string
  textLength: number
  assets: string[]
}

export type NoteSearchRecord = {
  slug: string
  route: string
  section: NoteSection
  title: string
  text: string
  tags: string[]
  chapters?: Record<string, string>
  chapterParents?: Record<string, string>
}

export type NoteTreeNode = {
  name: string
  title: string
  path: string
  type: "folder" | "note"
  children?: NoteTreeNode[]
}

export type NoteManifest = {
  version: 2
  generatedAt: string
  artifacts: Record<string, { file: string; sourcePath: string; hasPaperRefs: boolean }>
  aliases: Record<string, string>
  folders: Record<NoteSection, string[]>
  trees: Record<NoteSection, NoteTreeNode[]>
}
