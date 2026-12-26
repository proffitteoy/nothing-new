import { Root as HTMLRoot } from "hast"
import { toString } from "hast-util-to-string"
import { QuartzTransformerPlugin } from "../types"
import { escapeHTML } from "../../util/escape"

export interface Options {
  descriptionLength: number
  maxDescriptionLength: number
  replaceExternalLinks: boolean
}

const defaultOptions: Options = {
  descriptionLength: 150,
  maxDescriptionLength: 300,
  replaceExternalLinks: true,
}

const urlRegex = new RegExp(
  /(https?:\/\/)?(?<domain>([\da-z\.-]+)\.([a-z\.]{2,6})(:\d+)?)(?<path>[\/\w\.-]*)(\?[\/\w\.=&;-]*)?/,
  "g",
)

export const Description: QuartzTransformerPlugin<Partial<Options>> = (userOpts) => {
  const opts = { ...defaultOptions, ...userOpts }
  return {
    name: "Description",
    htmlPlugins() {
      return [
        () => {
          return async (tree: HTMLRoot, file) => {
            let frontMatterDescription = file.data.frontmatter?.description
            let text = toString(tree)

            if (opts.replaceExternalLinks) {
              frontMatterDescription = frontMatterDescription?.replace(
                urlRegex,
                "$<domain>" + "$<path>",
              )
              text = text.replace(urlRegex, "$<domain>" + "$<path>")
            }

            // The search index consumes escaped text. Next escapes metadata itself.
            file.data.text = escapeHTML(text)
            if (frontMatterDescription) {
              file.data.description = frontMatterDescription
              return
            }

            // Numbered headings ("1. 定理") and initials aren't sentence endings.
            const desc = text.replace(/\s+/g, " ").trim()
            let end = 0
            if (desc.length > opts.descriptionLength) {
              for (const match of desc.matchAll(/[。！？]|(?<=[^\d\sA-Z])[.!?](?=\s)/gu)) {
                if (end && match.index + 1 > opts.descriptionLength) break
                end = match.index + 1
                if (end >= opts.descriptionLength) break
              }
            }
            const summary = desc.slice(0, end || desc.length)
            file.data.description =
              summary.length > opts.maxDescriptionLength
                ? summary.slice(0, opts.maxDescriptionLength).trimEnd() + "…"
                : summary
          }
        },
      ]
    },
  }
}

declare module "vfile" {
  interface DataMap {
    description: string
    text: string
  }
}
