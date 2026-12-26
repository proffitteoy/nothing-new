import { rememberOffset, scrollOffset } from "@/lib/page-scroll"

// Work on a copy. Changing the live Range would move the reader's selection.
function copyMath(event: ClipboardEvent, article: HTMLElement) {
  const selection = window.getSelection()
  if (
    !selection?.rangeCount ||
    selection.isCollapsed ||
    (event.target instanceof Element &&
      event.target.closest("input, textarea, [contenteditable]")) ||
    !event.clipboardData ||
    event.defaultPrevented
  )
    return
  const range = selection.getRangeAt(0).cloneRange()
  if (!article.contains(range.commonAncestorContainer)) return
  const formula = (node: Node) =>
    (node instanceof Element ? node : node.parentElement)?.closest(".katex-display, .katex")
  const start = formula(range.startContainer)
  const end = formula(range.endContainer)
  if (start) range.setStartBefore(start.parentElement?.closest(".katex-display") ?? start)
  if (end) range.setEndAfter(end.parentElement?.closest(".katex-display") ?? end)

  const copy = document.createElement("div")
  copy.append(range.cloneContents())
  if (!copy.querySelector(".katex-mathml")) return
  copy
    .querySelectorAll("[data-code-tools], a[data-heading-link], .external-icon")
    .forEach((el) => el.remove())
  for (const link of copy.querySelectorAll("a[href]")) {
    if (link instanceof HTMLAnchorElement) link.setAttribute("href", link.href)
  }
  // The destination rarely has KaTeX CSS. Send the native MathML once, so
  // pasting doesn't show the semantic and visual trees side by side.
  for (const math of copy.querySelectorAll(".katex-mathml > math")) {
    math.closest(".katex")?.replaceWith(math)
  }
  event.clipboardData.setData("text/html", copy.innerHTML)
  for (const math of copy.querySelectorAll("math")) {
    const tex = math.querySelector("annotation")?.textContent
    if (!tex) continue
    const delimiter = math.closest(".katex-display") ? "$$" : "$"
    math.replaceWith(delimiter + tex + delimiter)
  }
  for (const title of copy.querySelectorAll(".callout-title")) {
    title.replaceWith(title.textContent.trim())
  }
  for (const br of copy.querySelectorAll("br")) {
    if (br.nextSibling?.nodeValue?.startsWith("\n")) br.remove()
    else br.replaceWith("\n")
  }
  for (const cell of copy.querySelectorAll("td + td, th + th")) cell.before("\t")
  event.clipboardData.setData("text/plain", copy.textContent.replace(/^\n+|\n+$/g, ""))
  event.preventDefault()
}

// Quartz scrolls a table wrapper and the inner code node. In a paper
// preview the table and pre themselves can be the scroll containers.
export const readingPanes =
  ".table-container, table, pre, pre > code, .katex-display, .katex:not(.katex-display > .katex, a *)"

export function observeReadingOverflow(article: HTMLElement) {
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const frame = target as HTMLElement
      // Italic glyphs in short inline formulas can overhang their box by
      // two pixels. They should not add a Tab stop for each symbol.
      const tolerance = frame.classList.contains("katex") ? 3 : 1
      const wide =
        frame.scrollWidth > frame.clientWidth + tolerance &&
        getComputedStyle(frame).overflowX === "auto"
      if (frame.matches(".table-container, table")) {
        const label = wide && frame.querySelector<HTMLElement>("tr > :first-child")
        // Don't freeze a long label or a spanning header over the data.
        const pin =
          label &&
          label.offsetWidth <= frame.clientWidth * 0.45 &&
          !frame.querySelector("[colspan], [rowspan]")
        frame.toggleAttribute("data-pin-label", !!pin)
        frame.style.scrollPaddingInlineStart = pin ? label.offsetWidth + "px" : ""
      }
      if (wide) {
        frame.tabIndex = 0
        if (frame.classList.contains("table-container")) {
          frame.setAttribute("role", "region")
          frame.setAttribute("aria-label", "可横向滚动的表格")
        }
      } else if (frame.tabIndex === 0) {
        frame.removeAttribute("tabindex")
        if (frame.classList.contains("table-container")) {
          frame.removeAttribute("role")
          frame.removeAttribute("aria-label")
        }
      }
    }
  })
  const panes = Array.from(article.querySelectorAll<HTMLElement>(readingPanes))
  panes.forEach((frame) => observer.observe(frame))
  return { panes, disconnect: () => observer.disconnect() }
}

// Keep controls inside each pre so the block positions used by reading history
// remain stable for both plain and syntax-highlighted Markdown fences.
export function enhanceArticle(article: HTMLElement) {
  const copy = (event: ClipboardEvent) => copyMath(event, article)
  if (article.querySelector(".katex-mathml")) document.addEventListener("copy", copy)
  const observer = observeReadingOverflow(article)
  // Keep only the ordinal and offset, never a DOM node from a previous page.
  const rememberPane = (event: Event) => {
    const pane = event.target
    if (!(pane instanceof HTMLElement)) return
    const index = observer.panes.indexOf(pane)
    if (index < 0) return
    const entry = rememberOffset(scrollOffset())
    if (pane.scrollLeft) {
      entry.horizontal ??= new Map()
      entry.horizontal.set(index, pane.scrollLeft)
    } else entry.horizontal?.delete(index)
  }
  article.addEventListener("scroll", rememberPane, true)
  const bars = Array.from(article.querySelectorAll<HTMLElement>("pre > code")).map((code) => {
    const bar = document.createElement("span")
    bar.dataset.codeTools = code.dataset.language || "text"
    const wrap = document.createElement("button")
    wrap.type = "button"
    wrap.textContent = "换行"
    wrap.setAttribute("aria-pressed", "false")
    wrap.onclick = () => {
      const active = code.toggleAttribute("data-wrap")
      wrap.setAttribute("aria-pressed", String(active))
    }
    const button = document.createElement("button")
    button.type = "button"
    button.textContent = "复制"
    button.setAttribute("aria-live", "polite")
    let timer = 0
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code.textContent ?? "")
        if (!button.isConnected) return
        button.textContent = "已复制"
      } catch {
        if (!button.isConnected) return
        const range = document.createRange()
        range.selectNodeContents(code)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
        button.textContent = "请手动复制"
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        button.textContent = "复制"
      }, 2400)
    }
    bar.append(wrap, button)
    code.before(bar)
    return () => {
      window.clearTimeout(timer)
      code.removeAttribute("data-wrap")
      bar.remove()
    }
  })
  return () => {
    document.removeEventListener("copy", copy)
    article.removeEventListener("scroll", rememberPane, true)
    observer.disconnect()
    bars.forEach((remove) => remove())
  }
}
