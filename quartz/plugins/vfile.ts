import type { Root as HtmlRoot } from "hast"
import type { Root as MdRoot } from "mdast"
import type { Data, VFile } from "vfile"
import type { FilePath, FullSlug } from "../util/path"

declare module "vfile" {
  interface DataMap {
    filePath: FilePath
    relativePath: FilePath
    slug: FullSlug
  }
}

export type QuartzPluginData = Data
export type MarkdownContent = [MdRoot, VFile]
export type ProcessedContent = [HtmlRoot, VFile]
