import type { Root as HtmlRoot } from "hast"
import type { Root as MdRoot } from "mdast"
import type { Data, VFile } from "vfile"

export type QuartzPluginData = Data
export type MarkdownContent = [MdRoot, VFile]
export type ProcessedContent = [HtmlRoot, VFile]
