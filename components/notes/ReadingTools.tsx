"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { BookOpen, Columns2, Link2, Check, ALargeSmall, Minus, Plus, List } from "lucide-react"
import { saveTrail } from "@/lib/notes/search"

export default function ReadingTools({ route, children }: { route: string; children: ReactNode }) {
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
    const progress = tools.current!.querySelector<HTMLElement>("[data-percent]")!
    const root = document.getElementById("app-scroll-root")!
    const headings = Array.from(
      article.querySelectorAll<HTMLElement>("h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]"),
    )
    const links = Array.from(
      shell.querySelectorAll<HTMLAnchorElement>("[data-outline] a[href^='#']"),
    )
    let frame = 0
    let active: string | undefined
    let saved: string | undefined
    function measure() {
      frame = 0
      const rect = article.getBoundingClientRect()
      const percent = Math.min(
        1,
        Math.max(0, (95 - rect.top) / Math.max(1, rect.height - window.innerHeight + 130)),
      )
      bar.style.transform = "scaleX(" + percent + ")"
      const value = String(Math.round(percent * 100))
      if (bar.getAttribute("aria-valuenow") !== value) {
        bar.setAttribute("aria-valuenow", value)
        progress.textContent = value + "%"
      }
      const heading = headings.findLast((h) => h.getBoundingClientRect().top < 146)
      anchor.current = heading?.id ?? ""
      if (active !== anchor.current) {
        active = anchor.current
        const name = tools.current?.querySelector("[data-section]")
        if (name) name.textContent = heading?.innerText || (children ? "本页目录" : "")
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
      if (rect.top < 0 && saved !== anchor.current) {
        saved = anchor.current
        saveTrail(route, saved, heading?.innerText.slice(0, 80) ?? "")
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
      window.clearTimeout(timer.current)
      observer.disconnect()
      root.removeEventListener("scroll", refresh)
      window.removeEventListener("scroll", refresh)
      window.removeEventListener("resize", refresh)
    }
  }, [route, children])
  useEffect(() => {
    function exit(e: KeyboardEvent) {
      if (
        e.key === "Escape" &&
        !document.querySelector("dialog[open],[role=dialog],[popover]:popover-open")
      )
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
      {children ? (
        <>
          <button
            type="button"
            className="reader-chapter"
            popoverTarget="reader-outline"
            aria-label="本页目录"
            title="本页目录"
          >
            <List size={17} aria-hidden />
            <span data-section>本页目录</span>
          </button>
          <nav
            id="reader-outline"
            aria-label="本页目录"
            popover="auto"
            onToggle={(event) => {
              if (event.newState !== "open") return
              const pane = event.currentTarget
              const link = pane.querySelector<HTMLElement>('[aria-current="location"]')
              pane.scrollTop = link ? link.offsetTop - Math.max(52, pane.clientHeight / 3) : 0
            }}
            onClick={(event) => {
              if ((event.target as Element).closest("a")) event.currentTarget.hidePopover()
            }}
          >
            <div className="reader-outline-head">
              <strong>本页目录</strong>
              <button
                type="button"
                aria-label="关闭目录"
                popoverTarget="reader-outline"
                popoverTargetAction="hide"
              >
                关闭
              </button>
            </div>
            {children}
          </nav>
        </>
      ) : (
        <span data-section aria-hidden="true" />
      )}
      <span data-percent aria-hidden="true">
        0%
      </span>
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
