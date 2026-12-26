import { unified } from "unified"
import remarkParse from "remark-parse"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import remarkRehype from "remark-rehype"
import rehypeKatex from "rehype-katex"
import rehypeStringify from "rehype-stringify"
import { toString } from "mdast-util-to-string"
import { visit } from "unist-util-visit"
import type { Root, RootContent, Definition } from "mdast"
import type { Root as HtmlRoot } from "hast"
import { renderToString } from "katex"
import { normalizePaperRef } from "./paper-library"

export type PaperReport = {
  date: string
  introduction: string
  conclusion: string
  papers: {
    title: string
    priority: string
    url: string | null
    html: string
    authors?: string[]
    year?: string
  }[]
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath)

// Strip prose punctuation but retain balanced brackets inside a URL or formula.
function tokenEnd(value: string, end = value.length) {
  while (/[.,;:!?]/.test(value.charAt(end - 1))) end--
  if (!/[)\]]/.test(value.charAt(end - 1))) return end
  let extra = 0
  for (let i = 0; i < end; i++) {
    if (value[i] === ")" || value[i] === "]") extra++
    if (value[i] === "(" || value[i] === "[") extra--
  }
  while (extra > 0 && /[)\]]/.test(value.charAt(end - 1))) {
    end--
    extra--
  }
  return end
}

// Imported abstracts and reports also contain TeX prose and formulas without dollar delimiters.
// Work on source ranges so code, existing math and explicit link destinations stay byte-for-byte intact.
export function normalizePaperMarkdown(markdown: string, tree = parser.parse(markdown)): string {
  const protectedRanges: [number, number][] = []
  visit(tree, (node) => {
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (start === undefined || end === undefined) return
    if (
      ["code", "inlineCode", "math", "inlineMath", "html", "definition"].includes(node.type) ||
      (["link", "image", "linkReference", "imageReference"].includes(node.type) &&
        /^[!\[<]/.test(markdown.charAt(start)))
    ) {
      protectedRanges.push([start, end])
    }
  })

  function formula(value: string, explicit = false, parenthesized = false): string | null {
    const math = value
      .trim()
      .replace(/^øverline(?=[A-Z])/, "\\overline ")
      .replace(
        /(?<![\\A-Za-z])(mathbb|mathcal|mathbf|mathrm|alpha|beta|gamma|delta|epsilon|theta|lambda|sigma|omega|xi|ln)\b/g,
        "\\$1",
      )
      .replace(/\^\(([^()\n]+)\)/g, "^{$1}")
      .replace(/_([A-Z]{2,3})\b/g, "_{$1}")
    if (!math || /[$\n]/.test(math)) return null
    if (/[=<>≤≥≠∈∉⊂⊆→←↦≈≃±×+*/^_]$/.test(math)) return null
    if (!explicit) {
      if (
        !/[\\_^=<>≤≥≠∈∉⊂⊆→←↦≈≃±×]/.test(math) &&
        !(parenthesized && /^(?:[A-Za-z](?:,\s*[A-Za-z])*|[[(][A-Za-z0-9,. /+-]+[)\]])$/.test(math))
      )
        return null
      const words = math.replace(/\\[A-Za-z]+|(?<=[_^])[A-Za-z]/g, "").match(/[A-Za-z]{2,}/g) ?? []
      if (words.some((word) => !/^(?:[A-Z]{2,3}|Re|dim|rank|vol|log|sin|cos|exp)$/.test(word)))
        return null
    }
    try {
      renderToString(math, { throwOnError: true, strict: "ignore", trust: false })
      return `$${math}$`
    } catch {
      // An unknown command or incomplete formula stays readable; never guess missing mathematics.
      return null
    }
  }

  function clean(text: string): string {
    text = text
      .replace(/\\(emph|textit|textbf)\{([^{}\n]+)\}/g, (_, command, value) =>
        command === "textbf" ? `**${value}**` : `*${value}*`,
      )
      .replace(/\{([^\x00-\x7f])\}/g, "$1")
      .replace(/([\p{Script=Han}])\r?\n(?=[\p{Script=Han}])/gu, "$1")
    let output = ""
    for (let index = 0; index < text.length; ) {
      const rest = text.slice(index)
      const url = /^https?:\/\/[^\s<>"，。；：、！？（）【】「」*]+/.exec(rest)?.[0]
      if (url) {
        const end = tokenEnd(url)
        output += `<${url.slice(0, end)}>`
        index += end
        continue
      }
      const legacy = /^\\\(([\s\S]{1,2000}?)\\\)|^\\\[([\s\S]{1,2000}?)\\\]/.exec(rest)
      if (legacy) {
        const rendered = formula((legacy[1] ?? legacy[2]).replace(/\r?\n/g, " "), true)
        output += rendered
          ? legacy[2] === undefined
            ? rendered
            : `\n\n$$\n${rendered.slice(1, -1)}\n$$\n\n`
          : legacy[0]
        index += legacy[0].length
        continue
      }
      if (/^\\[([]/.test(rest)) {
        const newline = rest.indexOf("\n")
        const end = newline === -1 ? rest.length : newline
        output += rest.slice(0, end)
        index += end
        continue
      }
      // Some imported TeX uses a lone backslash on each side of a symbol or expression.
      const wrapped = /^\\((?:[A-Za-z](?![A-Za-z])|øverline)[^\n]{0,300}?)\\(?=[\s,.;:]|$)/.exec(
        rest,
      )
      if (wrapped) {
        const rendered = formula(wrapped[1], true)
        if (rendered) {
          output += rendered
          index += wrapped[0].length
          continue
        }
      }
      if (text[index] === "(") {
        const enumeration = /^\((?:i|ii|iii|iv|v|vi|vii|viii|ix|x)\)(?=\s+[A-Za-z])/i.exec(rest)
        if (enumeration) {
          output += enumeration[0]
          index += enumeration[0].length
          continue
        }
        let depth = 1
        let end = index + 1
        for (; end < text.length && end - index < 400 && depth <= 16; end++) {
          if (text[end] === "\n") break
          if (/[({\[]/.test(text[end])) depth++
          if (/[)}\]]/.test(text[end]) && --depth === 0) break
        }
        if (depth === 0) {
          const rendered = formula(text.slice(index + 1, end), false, true)
          if (rendered) {
            output += rendered
            index = end + 1
            continue
          }
        }
      }
      if (rest.startsWith("\\ ")) {
        output += " "
        index += 2
        continue
      }
      const token =
        /^[\\A-Za-z0-9\p{Script=Greek}][\\A-Za-z0-9\p{Script=Greek}_^{}()[\]=<>≤≥≠∈∉⊂⊆→←↦≈≃±×+*/.,:;-]*/u.exec(
          rest,
        )?.[0]
      if (token) {
        const trailingSpace = token.endsWith("\\") && text[index + token.length] === " "
        const end = tokenEnd(token, trailingSpace ? token.length - 1 : token.length)
        const value = token.slice(0, end)
        // Flattened publisher MathML (e.g. ∑n=0∞) cannot be reconstructed from plain text.
        const adjacentMath =
          /[∑∏∞]/.test(text[index - 1] ?? "") || /[∑∏∞]/.test(text[index + end] ?? "")
        output += adjacentMath ? value : (formula(value) ?? value)
        index += end || 1
        continue
      }
      output += text[index++]
    }
    return output
  }

  let end = 0
  let output = ""
  for (const [start, next] of protectedRanges.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    if (start < end) continue
    output += clean(markdown.slice(end, start)) + markdown.slice(start, next)
    end = next
  }
  return output + clean(markdown.slice(end))
}
// Raw HTML is omitted. Explicitly filter URLs before rendering published Markdown.
const renderer = unified()
  .use(remarkRehype)
  .use(() => (tree: HtmlRoot) => {
    visit(tree, "element", (node) => {
      for (const key of ["href", "src"]) {
        const value = node.properties[key]
        if (typeof value !== "string") continue
        try {
          const protocol = new URL(value, "https://nothing-new.cn").protocol
          if (!["https:", "http:", "mailto:"].includes(protocol)) delete node.properties[key]
        } catch {
          delete node.properties[key]
        }
      }
      const href = node.properties.href
      if (node.tagName === "a" && typeof href === "string" && !href.startsWith("#")) {
        node.properties.target = "_blank"
        node.properties.rel = ["noopener", "noreferrer"]
      }
    })
  })
  .use(rehypeKatex)
  .use(rehypeStringify)

async function render(children: RootContent[]) {
  const html = await renderer.run({ type: "root", children } as Root)
  return renderer.stringify(html)
}

function parsePaperMarkdown(markdown: string) {
  const tree = parser.parse(markdown)
  const normalized = normalizePaperMarkdown(markdown, tree)
  return normalized === markdown ? tree : parser.parse(normalized)
}

export async function renderPaperMarkdown(markdown: string): Promise<string> {
  return render(parsePaperMarkdown(markdown).children)
}

function paperSource(children: RootContent[]) {
  let arxiv: string | null = null
  let fullText: string | null = null
  let doi: string | null = null
  visit({ type: "root", children } as Root, "link", (node) => {
    const url = node.url.replace(/^http:/i, "https:")
    if (!normalizePaperRef(url)) return
    if (!arxiv && /^https:\/\/(?:www\.)?arxiv\.org\/abs\//i.test(url)) arxiv = url
    else if (!fullText && /^https:\/\/(?:www\.)?arxiv\.org\/(?:pdf|html)\//i.test(url))
      fullText = url
    else if (!doi && /^https:\/\/(?:dx\.)?doi\.org\//i.test(url)) doi = url
  })
  return arxiv ?? fullText ?? doi
}

export async function compilePaperReports(payload: unknown): Promise<PaperReport[]> {
  if (!Array.isArray(payload) || payload.length === 0 || payload.length > 52) {
    throw new Error("Expected 1–52 reports")
  }
  const dates = new Set<string>()
  return Promise.all(
    payload.map(async (entry) => {
      if (!entry || typeof entry.path !== "string" || typeof entry.markdown !== "string") {
        throw new Error("Each report needs a path and Markdown")
      }
      const date = /^reports\/(\d{4}-\d{2}-\d{2})\.md$/.exec(entry.path)?.[1]
      if (
        !date ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date ||
        dates.has(date)
      ) {
        throw new Error("Invalid or duplicate report date")
      }
      dates.add(date)
      if (entry.markdown.length > 200_000) {
        throw new Error("Invalid report heading or report too large")
      }
      const markdown = entry.markdown.replace(/^\uFEFF/, "")
      if (markdown.split(/\r?\n/, 1)[0] !== `# TDA 每周新论文报告｜${date}`) {
        throw new Error("Invalid report heading or report too large")
      }

      const tree = parsePaperMarkdown(markdown)
      // Resolve references before splitting the report, since definitions may live in another section.
      const definitions = new Map<string, Definition>()
      visit(tree, "definition", (node) => {
        if (!definitions.has(node.identifier)) definitions.set(node.identifier, node)
      })
      visit(tree, (node, index, parent) => {
        if (node.type !== "imageReference" && node.type !== "linkReference") return
        const def = definitions.get(node.identifier)
        if (!def || !parent || index === undefined) return
        const { url, title } = def
        parent.children[index] =
          node.type === "linkReference"
            ? { type: "link", url, title, children: node.children }
            : { type: "image", url, title, alt: node.alt }
      })

      const introduction: RootContent[] = []
      const conclusion: RootContent[] = []
      const papers: { title: string; heading: RootContent; children: RootContent[] }[] = []
      let active: (typeof papers)[number] | null = null
      for (const node of tree.children) {
        if (
          node.type === "html" ||
          node.type === "definition" ||
          (node.type === "heading" && node.depth === 1)
        )
          continue
        const numbered =
          node.type === "heading" && node.depth === 3
            ? /^\d+[ \t]*[.、]\s*([\s\S]*)$/.exec(toString(node))
            : null
        if (numbered) {
          active = { title: numbered[1], heading: node, children: [] }
          papers.push(active)
        } else if (node.type === "heading" && node.depth === 2) {
          active = null
          // Group headings separate papers; preserve the actual concluding section.
          if (/综合|总结|结语/.test(toString(node))) conclusion.push(node)
        } else if (active) {
          active.children.push(node)
        } else {
          ;(papers.length ? conclusion : introduction).push(node)
        }
      }
      if (
        papers.length === 0 ||
        papers.some(
          (paper) =>
            !paper.title.trim() || !paper.children.some((node) => node.type !== "thematicBreak"),
        )
      ) {
        throw new Error("Report contains no readable numbered paper sections")
      }
      return {
        date,
        introduction: await render(introduction),
        conclusion: await render(conclusion),
        papers: await Promise.all(
          papers.map(async (paper) => {
            const text = paper.children
              .filter((node) => node.type !== "code")
              .flatMap((node) =>
                node.type === "list" ? node.children.map((item) => toString(item)) : toString(node),
              )
              .join("\n")
              .replace(
                /(?:^|[；;。\s])(?=(?:作者|首次提交|首次公告|原文|标识|分类|阅读优先级)[ \t]*[：:])/gu,
                "\n",
              )
            const url = paperSource([paper.heading]) ?? paperSource(paper.children)
            return {
              title: paper.title,
              priority:
                /(?:^|\n)阅读优先级[ \t]*[：:][ \t]*([^。；;\n]+)/.exec(text)?.[1]?.trim() ?? "",
              url,
              html: await render(paper.children),
              authors:
                /(?:^|\n)作者[ \t]*[：:][ \t]*([^。\n]+)/
                  .exec(text)?.[1]
                  ?.trim()
                  .split(/[、，；;]/)
                  .map((author) => author.trim())
                  .filter(Boolean) ?? [],
              year: /(?:^|\n)首次提交[ \t]*[：:][ \t]*(\d{4})(?!\d)/.exec(text)?.[1] ?? "",
            }
          }),
        ),
      }
    }),
  ).then((reports) => reports.sort((a, b) => b.date.localeCompare(a.date)))
}
