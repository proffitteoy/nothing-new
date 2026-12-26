"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Crosshair, Minus, Plus, Sigma, X } from "lucide-react"
import { isCompositionKey } from "@/lib/search"
import styles from "./NoteViewer.module.css"

type Preview = { items: HTMLElement[]; index: number }

// All formulas share one keyboard entry point. A long note can contain hundreds
// of inline symbols, so tabbing through them individually would trap the reader.
function openFormula(article: HTMLElement, target?: HTMLElement): Preview | null {
  const items = Array.from(article.querySelectorAll<HTMLElement>(".katex")).filter((item) =>
    item.querySelector("annotation"),
  )
  if (!items.length) return null
  // A search can select an inline expression beside a larger display.
  // Follow that hit only while it is still in the reading area.
  if (!target) {
    const hit = article.querySelector<HTMLElement>(".katex[data-note-match]")
    if (hit) {
      const rect = hit.getBoundingClientRect()
      const toolbar = article.closest(".note-native-shell")?.querySelector(".reading-tools")
      if (rect.bottom > (toolbar?.getBoundingClientRect().bottom ?? 118) && rect.top < innerHeight)
        target = hit
    }
  }
  if (target) {
    const index = items.indexOf(target)
    return index < 0 ? null : { items, index }
  }
  const first = items.findIndex((item) => item.getBoundingClientRect().bottom > 118)
  if (first < 0) return { items, index: items.length - 1 }
  for (let index = first; index < items.length; index++) {
    if (items[index].getBoundingClientRect().top >= window.innerHeight) break
    if (items[index].parentElement?.classList.contains("katex-display")) return { items, index }
  }
  return { items, index: first }
}

export default function NoteViewer() {
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const source = useRef<HTMLTextAreaElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [zoom, setZoom] = useState(0)
  const [status, setStatus] = useState("")
  const [manual, setManual] = useState("")
  const item = preview?.items[preview.index]
  const original = item?.dataset.original
  const anchor = original ? item.id : item?.closest(".katex-display")?.id
  const tex = item?.querySelector("annotation")?.textContent

  useEffect(() => {
    const article = dialog
      .current!.closest(".note-native-shell")!
      .querySelector<HTMLElement>("#main-content")!
    const images = Array.from(
      article.querySelectorAll<HTMLImageElement>(
        "img[data-original]:not(a img,button img,[usemap],[role],[tabindex],[aria-label])",
      ),
    )
    const unlabelled = images.filter((image) => !image.alt)
    images.forEach((image, index) => {
      image.tabIndex = 0
      image.setAttribute("role", "button")
      image.setAttribute("aria-haspopup", "dialog")
      image.setAttribute(
        "aria-label",
        "放大插图 " + (index + 1) + (image.alt ? " · " + image.alt : ""),
      )
      if (!image.alt) image.alt = "插图 " + (index + 1)
    })
    function inspect(event: MouseEvent | KeyboardEvent) {
      if (
        !(event.target instanceof Element) ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        event.target.closest("a,button")
      )
        return
      const index = images.indexOf(event.target as HTMLImageElement)
      if (event instanceof KeyboardEvent) {
        if (index < 0 || isCompositionKey(event) || !["Enter", " "].includes(event.key)) return
        event.preventDefault()
      } else if (event.button || window.getSelection()?.isCollapsed === false) return
      if (index >= 0) setPreview({ items: images, index })
      else {
        const math = event.target.closest<HTMLElement>(".katex")
        if (math) setPreview(openFormula(article, math))
      }
    }
    article.addEventListener("click", inspect)
    article.addEventListener("keydown", inspect)
    return () => {
      article.removeEventListener("click", inspect)
      article.removeEventListener("keydown", inspect)
      for (const image of unlabelled) image.alt = ""
      for (const image of images) {
        for (const attr of ["role", "tabindex", "aria-haspopup", "aria-label"])
          image.removeAttribute(attr)
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (!item) return
    const panel = dialog.current!
    if (!panel.open) panel.showModal()
    const frame = stage.current!
    const content = item.cloneNode(true) as HTMLElement
    for (const attr of ["id", "role", "tabindex", "aria-haspopup", "aria-label", "data-note-match"])
      content.removeAttribute(attr)
    if (content instanceof HTMLImageElement && original) {
      content.removeAttribute("srcset")
      content.removeAttribute("sizes")
      content.loading = "eager"
      content.draggable = false
      content.onerror = () => {
        content.onerror = null
        content.src = (item as HTMLImageElement).currentSrc
        setStatus("原图加载失败，已切回正文图片")
      }
      content.src = original
    }
    frame.replaceChildren(content)
    frame.scrollTo({ left: 0, top: 0, behavior: "instant" })
    return () => {
      if (content instanceof HTMLImageElement) content.onerror = null
      content.remove()
    }
  }, [item, original])

  useLayoutEffect(() => {
    const frame = stage.current
    const content = frame?.firstElementChild as HTMLElement | undefined
    if (!frame || !content || !item) return
    const resize = () => {
      // Wrap at TeX breakpoints before scaling. Keep this width independent
      // of zoom, so enlarging the formula doesn't rearrange its lines.
      if (!(content instanceof HTMLImageElement))
        frame.style.setProperty("--formula-width", frame.clientWidth - 24 + "px")
      const width = content.offsetWidth
      if (!width) return
      const fit = Math.min(
        1,
        (frame.clientWidth - 24) / width,
        (frame.clientHeight - 24) / content.offsetHeight,
      )
      const next = zoom || fit
      if (Number(content.style.zoom) === next) return
      // Keep the same part of a board in view while zooming, even after a pan.
      const x = (frame.scrollLeft + frame.clientWidth / 2) / frame.scrollWidth
      const y = (frame.scrollTop + frame.clientHeight / 2) / frame.scrollHeight
      content.style.setProperty("zoom", String(next))
      if (zoom && content instanceof HTMLImageElement) {
        frame.scrollTo({
          left: x * frame.scrollWidth - frame.clientWidth / 2,
          top: y * frame.scrollHeight - frame.clientHeight / 2,
          behavior: "instant",
        })
      }
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(frame)
    observer.observe(content)
    return () => observer.disconnect()
  }, [zoom, item])

  function scale(factor: number) {
    const current = Number((stage.current?.firstElementChild as HTMLElement)?.style.zoom) || 1
    setZoom(Math.min(4, Math.max(0.1, current * factor)))
  }
  function move(step: number) {
    if (!preview || !preview.items[preview.index + step]) return
    setStatus("")
    setManual("")
    setZoom(0)
    setPreview({ items: preview.items, index: preview.index + step })
  }
  async function copy(link: boolean) {
    const focused = document.activeElement
    const content = stage.current?.firstElementChild
    const url = new URL(location.pathname, location.origin)
    url.hash = anchor ?? ""
    const value = link ? url.href : tex
    if (!value) return
    setManual("")
    setStatus("")
    try {
      await navigator.clipboard.writeText(value)
      if (stage.current?.firstElementChild === content) setStatus(link ? "链接已复制" : "已复制")
    } catch {
      if (stage.current?.firstElementChild !== content || document.activeElement !== focused) return
      if (link) setManual(value)
      else {
        source.current?.focus()
        source.current?.select()
      }
      setStatus("已选中，请手动复制")
    }
  }

  return (
    <>
      <button
        className={styles.trigger}
        type="button"
        title="查看公式与 LaTeX"
        aria-label="查看公式与 LaTeX"
        aria-haspopup="dialog"
        onClick={() => setPreview(openFormula(document.getElementById("main-content")!))}
      >
        <Sigma size={18} />
      </button>
      <dialog
        className={styles.viewer}
        ref={dialog}
        aria-label={original ? "查看插图" : "查看公式"}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}
        onClose={() => {
          setPreview(null)
          setZoom(0)
          setStatus("")
          setManual("")
        }}
        onKeyDown={(event) => {
          if (
            isCompositionKey(event.nativeEvent) ||
            event.target instanceof HTMLTextAreaElement ||
            (event.target === stage.current &&
              stage.current.scrollWidth > stage.current.clientWidth) ||
            event.altKey ||
            event.metaKey ||
            event.ctrlKey
          )
            return
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault()
            move(event.key === "ArrowLeft" ? -1 : 1)
          }
        }}
      >
        {preview && item && (
          <div className={styles.sheet}>
            <div className={styles.bar}>
              <strong aria-live="polite">
                {original ? "插图" : "公式"}　{preview.index + 1} / {preview.items.length}
              </strong>
              <button
                type="button"
                aria-label="上一项"
                aria-disabled={!preview.index}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={19} />
              </button>
              <button
                type="button"
                aria-label="下一项"
                aria-disabled={preview.index === preview.items.length - 1}
                onClick={() => move(1)}
              >
                <ChevronRight size={19} />
              </button>
              <button type="button" aria-label="关闭预览" onClick={() => dialog.current?.close()}>
                <X size={19} />
              </button>
            </div>
            <div
              ref={stage}
              data-zoomed={zoom ? "" : undefined}
              className={styles.stage + (original ? " " + styles.photo : " quartz-note")}
              tabIndex={0}
              role="region"
              aria-label={original ? "插图预览" : "公式预览"}
              onPointerDown={(event) => {
                if (original && zoom && event.pointerType === "mouse" && event.button === 0) {
                  event.currentTarget.setPointerCapture(event.pointerId)
                }
              }}
              onPointerMove={(event) => {
                const frame = event.currentTarget
                if (event.pointerType === "mouse" && frame.hasPointerCapture(event.pointerId)) {
                  frame.scrollLeft -= event.movementX
                  frame.scrollTop -= event.movementY
                }
              }}
            />
            <div className={styles.bar}>
              <button
                type="button"
                aria-label="缩小"
                aria-disabled={zoom > 0 && zoom <= 0.1}
                onClick={() => scale(0.8)}
              >
                <Minus size={17} />
              </button>
              <button
                type="button"
                title={zoom ? "适应窗口" : "原始大小"}
                onClick={() => setZoom(zoom ? 0 : 1)}
              >
                {zoom ? "适应" : "1:1"}
              </button>
              <button
                type="button"
                aria-label="放大"
                aria-disabled={zoom >= 4}
                onClick={() => scale(1.25)}
              >
                <Plus size={17} />
              </button>
              <span aria-live="polite">{zoom ? Math.round(zoom * 100) + "%" : ""}</span>
              <button
                type="button"
                className={styles.locate}
                onClick={() => {
                  dialog.current?.close()
                  item.scrollIntoView({ block: "center", inline: "nearest" })
                  if (!item.hasAttribute("tabindex")) item.setAttribute("tabindex", "-1")
                  item.focus({ preventScroll: true })
                }}
              >
                <Crosshair size={15} />
                定位原文
              </button>
            </div>
            <div className={styles.sources}>
              {tex && (
                <textarea
                  ref={source}
                  key={preview.index}
                  aria-label="LaTeX 源码"
                  readOnly
                  value={tex}
                  spellCheck={false}
                />
              )}
              {manual && (
                <textarea
                  aria-label="定位链接"
                  readOnly
                  value={manual}
                  ref={(node) => node?.select()}
                />
              )}
            </div>
            <div className={styles.bar + " " + styles.actions}>
              <span role="status">{status}</span>
              {anchor && (
                <button type="button" onClick={() => copy(true)}>
                  复制链接
                </button>
              )}
              {original ? (
                <a href={original} rel="noopener" target="_blank">
                  打开原图 ↗
                </a>
              ) : (
                <button type="button" onClick={() => copy(false)}>
                  复制 LaTeX
                </button>
              )}
            </div>
          </div>
        )}
      </dialog>
    </>
  )
}
