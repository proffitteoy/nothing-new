import type { KatexOptions } from "katex"
import type { Root } from "mdast"
import rehypeKatex from "rehype-katex"
import remarkMath from "remark-math"
import { visit } from "unist-util-visit"

import type { QuartzTransformerPlugin } from "../types"

interface Options {
  renderEngine: "katex"
  customMacros: Record<string, string>
  katexOptions: Omit<KatexOptions, "macros" | "output">
}

export const Latex: QuartzTransformerPlugin<Partial<Options>> = (options) => {
  const macros = options?.customMacros ?? {}
  return {
    name: "Latex",
    markdownPlugins() {
      return [
        remarkMath,
        () => (tree: Root) => {
          // In these Obsidian notes the opening $$ can share a line with the
          // expression. remark-math otherwise treats that line as metadata.
          visit(tree, "math", (node, index, parent) => {
            if (node.meta) {
              node.value = node.value ? node.meta + "\n" + node.value : node.meta
              node.meta = null
              const code = node.data?.hChildren?.[0]
              if (code?.type === "element") code.children = [{ type: "text", value: node.value }]
            }
            if (!node.value.trim() && parent && index !== undefined) {
              parent.children.splice(index, 1)
              return index
            }
          })
        },
      ]
    },
    htmlPlugins() {
      // The visible HTML is aria-hidden. MathML also carries the original TeX annotation.
      return [[rehypeKatex, { output: "htmlAndMathml", macros, ...(options?.katexOptions ?? {}) }]]
    },
  }
}
