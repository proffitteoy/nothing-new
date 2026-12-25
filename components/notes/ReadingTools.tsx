"use client"

import { useEffect, useRef, useState } from "react"
import { BookOpen, Columns2, Link2, Check, ALargeSmall, Minus, Plus } from "lucide-react"
import { saveTrail } from "@/lib/notes/search"

export default function ReadingTools({ route }: { route: string }) {
  const tools = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState(false)
  const [size, setSize] = useState(0)
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState("")
  const anchor = useRef("")
  const timer = useRef(0)
  function change(next: boolean, step: number) {
    const shell = tools.current?.closest<HTMLElement>(".note-native-shell")
    if (!shell) return
    const section = Array.from(shell.querySelectorAll<HTMLElement>("#main-content > *")).find(
      (node) => node.getBoundingClientRect().bottom > 135,
    )
    const top = section?.getBoundingClientRect().top ?? 0
    shell.toggleAttribute("data-reading", next)
    shell.style.setProperty("--reader-size", step + "px")
    if (section && top <= 146) {
      const scroller = window.matchMedia("(min-width:768px)").matches
        ? document.getElementById("app-scroll-root")
        : window
      scroller?.scrollBy({ top: section.getBoundingClientRect().top - top, behavior: "instant" })
    }
    setFocus(next)
    setSize(step)
    try {
      sessionStorage.setItem("journal-type", String(step))
    } catch {}
  }
  useEffect(() => {
    const shell = tools.current!.closest<HTMLElement>(".note-native-shell")!
    const article = shell.querySelector<HTMLElement>("#main-content")!
    const bar = tools.current!.querySelector<HTMLElement>("[role=progressbar]")!
    const root = document.getElementById("app-scroll-root")!
    const headings = Array.from(
      article.querySelectorAll<HTMLElement>("h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]"),
    )
    const links = Array.from(
      shell.querySelectorAll<HTMLAnchorElement>("[data-outline] a[href^='#']"),
    )
    let frame = 0,
      save = 0,
      active: string | undefined
    function measure() {
      frame = 0
      const rect = article.getBoundingClientRect()
      const percent = Math.min(
        1,
        Math.max(0, (95 - rect.top) / Math.max(1, rect.height - window.innerHeight + 130)),
      )
      bar.style.transform = "scaleX(" + percent + ")"
      bar.setAttribute("aria-valuenow", String(Math.round(percent * 100)))
      const heading = headings.findLast((h) => h.getBoundingClientRect().top < 146)
      anchor.current = heading?.id ?? ""
      if (active !== anchor.current) {
        active = anchor.current
        const name = tools.current?.querySelector("span[data-section]")
        if (name) name.textContent = heading?.innerText ?? ""
        for (const link of links) {
          if (link.getAttribute("href") === "#" + active) {
            link.setAttribute("aria-current", "location")
            const pane = link.closest<HTMLElement>("aside>div")
            if (pane) {
              const delta = link.getBoundingClientRect().top - pane.getBoundingClientRect().top
              if (delta < 0 || delta > pane.clientHeight - link.offsetHeight)
                pane.scrollTop += delta - 32
            }
          } else link.removeAttribute("aria-current")
        }
      }
      if (rect.top < 0) {
        window.clearTimeout(save)
        save = window.setTimeout(
          () => saveTrail(route, anchor.current, heading?.innerText.slice(0, 80) ?? ""),
          280,
        )
      }
    }
    const refresh = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    try {
      const step = Number(sessionStorage.getItem("journal-type"))
      if ([-2, 2, 4, 6].includes(step)) {
        shell.style.setProperty("--reader-size", step + "px")
        requestAnimationFrame(() => setSize(step))
      }
    } catch {}
    const observer = new ResizeObserver(refresh)
    observer.observe(article)
    root.addEventListener("scroll", refresh, { passive: true })
    window.addEventListener("scroll", refresh, { passive: true })
    window.addEventListener("resize", refresh)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(save)
      window.clearTimeout(timer.current)
      observer.disconnect()
      root.removeEventListener("scroll", refresh)
      window.removeEventListener("scroll", refresh)
      window.removeEventListener("resize", refresh)
    }
  }, [route])
  useEffect(() => {
    function exit(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector("dialog[open],[popover]:popover-open"))
        change(false, size)
    }
    if (focus) window.addEventListener("keydown", exit)
    return () => window.removeEventListener("keydown", exit)
  }, [focus, size])
  async function copy() {
    const url = new URL(location.href)
    url.hash = anchor.current
    try {
      await navigator.clipboard.writeText(url.href)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setManual(url.href)
    }
  }
  return (
    <div ref={tools} className="reading-tools">
      <span role="progressbar" aria-label="阅读进度" aria-valuemin={0} aria-valuemax={100} />
      <span data-section aria-hidden="true" />
      <button
        type="button"
        title={focus ? "退出专注阅读 (Esc)" : "专注阅读"}
        aria-label="专注阅读"
        aria-pressed={focus}
        onClick={() => change(!focus, size)}
      >
        {focus ? <Columns2 size={18} /> : <BookOpen size={18} />}
      </button>
      <button type="button" aria-label="字号" title="字号" popoverTarget="reader-type">
        <ALargeSmall size={20} />
      </button>
      <div id="reader-type" popover="auto">
        <button
          type="button"
          disabled={size <= -2}
          aria-label="减小字号"
          onClick={() => change(focus, size - 2)}
        >
          <Minus size={15} />
        </button>
        <button type="button" onClick={() => change(focus, 0)}>
          默认
        </button>
        <button
          type="button"
          disabled={size >= 6}
          aria-label="放大字号"
          onClick={() => change(focus, size + 2)}
        >
          <Plus size={15} />
        </button>
      </div>
      <button
        type="button"
        aria-label={copied ? "已复制" : "复制当前章节链接"}
        title="复制当前章节链接"
        onClick={copy}
      >
        {copied ? <Check size={17} /> : <Link2 size={17} />}
      </button>
      {manual && (
        <input
          aria-label="当前章节链接"
          readOnly
          value={manual}
          ref={(node) => node?.select()}
          onBlur={() => setManual("")}
        />
      )}
    </div>
  )
}
