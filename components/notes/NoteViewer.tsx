"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Crosshair, Minus, Plus, Sigma, X } from "lucide-react"
import { isCompositionKey } from "@/lib/search"
import { scrollPreview } from "@/lib/page-scroll"
import styles from "./NoteViewer.module.css"

type Preview = { items: HTMLElement[]; index: number }

// Keep this ref stable. Zooming must not reselect the link or steal focus.
function selectLink(field: HTMLTextAreaElement | null) {
  field?.select()
}

function previewCenter(frame: HTMLElement) {
  const { clientWidth: width, clientHeight: height } = frame
  return {
    width,
    height,
    x: (frame.scrollLeft + width / 2) / frame.scrollWidth,
    y: (frame.scrollTop + height / 2) / frame.scrollHeight,
  }
}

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
  const copyLink = useRef<HTMLButtonElement>(null)
  const copyTex = useRef<HTMLButtonElement>(null)
  const retry = useRef<HTMLButtonElement>(null)
  const [failed, setFailed] = useState(false)
  const [thumbnail, setThumbnail] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [zoom, setZoom] = useState(0)
  const [fittedZoom, setFittedZoom] = useState(1)
  // A tall board can already fit at less than 10% in landscape.
  const minimum = Math.min(0.1, fittedZoom)
  const atMinimum = (zoom || fittedZoom) <= minimum
  const views = useRef(new Map<number, { zoom: number; x: number; y: number }>())
  const [status, setStatus] = useState("")
  const [manual, setManual] = useState("")
  const copyRequest = useRef(0)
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
    // A cloned responsive image can retain the previous srcset density even
    // after removing srcset, so the same original changes size on rotation.
    const content = original ? new Image() : (item.cloneNode(true) as HTMLElement)
    for (const attr of ["id", "role", "tabindex", "aria-haspopup", "aria-label", "data-note-match"])
      content.removeAttribute(attr)
    if (content instanceof HTMLImageElement && original) {
      content.alt = (item as HTMLImageElement).alt
      content.decoding = "async"
      content.draggable = false
      const image = item as HTMLImageElement
      let usingFallback = false
      content.onerror = () => {
        // A lazy thumbnail can still be waiting for its first request on open.
        const fallback = image.currentSrc || image.src
        if (!usingFallback && fallback && fallback !== content.src) {
          usingFallback = true
          content.src = fallback
          return
        }
        content.hidden = true
        setFailed(true)
      }
      content.onload = () => {
        setThumbnail(usingFallback)
        if (retry.current && document.activeElement === retry.current) frame.focus()
        setFailed(false)
      }
      content.src = original
    }
    frame.replaceChildren(content)
    frame.scrollTo({ left: 0, top: 0, behavior: "instant" })
    return () => {
      if (content instanceof HTMLImageElement) content.onload = content.onerror = null
      content.remove()
    }
  }, [item, original, attempt])

  useLayoutEffect(() => {
    const frame = stage.current
    const content = frame?.firstElementChild as HTMLElement | undefined
    if (!frame || !content || !item || !preview) return
    const index = preview.index
    const trackPan = zoom && content instanceof HTMLImageElement
    let center = previewCenter(frame)
    const pan = () => {
      // A rotation can clamp the scroll offset before ResizeObserver runs.
      if (center.width === frame.clientWidth && center.height === frame.clientHeight)
        center = previewCenter(frame)
    }
    const resize = () => {
      // Wrap at TeX breakpoints before scaling. Keep this width independent
      // of zoom, so enlarging the formula doesn't rearrange its lines.
      if (!(content instanceof HTMLImageElement))
        frame.style.setProperty("--formula-width", frame.clientWidth - 24 + "px")
      if (content instanceof HTMLImageElement && !content.naturalWidth) return
      const width = content.offsetWidth
      if (!width) return
      const fit = Math.min(
        1,
        (frame.clientWidth - 24) / width,
        (frame.clientHeight - 24) / content.offsetHeight,
      )
      setFittedZoom(fit)
      const next = zoom || fit
      const saved = views.current.get(index)
      if (!saved && !trackPan && Number(content.style.zoom) === next) return
      content.style.setProperty("zoom", String(next))
      if (saved || trackPan) {
        const { x, y } = saved ?? center
        frame.scrollTo({
          left: x * frame.scrollWidth - frame.clientWidth / 2,
          top: y * frame.scrollHeight - frame.clientHeight / 2,
          behavior: "instant",
        })
        center = previewCenter(frame)
        views.current.delete(index)
      }
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(frame)
    observer.observe(content)
    if (trackPan) frame.addEventListener("scroll", pan)
    return () => {
      observer.disconnect()
      frame.removeEventListener("scroll", pan)
    }
  }, [zoom, item, preview, attempt])

  // The native close event is queued and can arrive after a rapid reopen.
  function close() {
    dialog.current?.close()
    views.current.clear()
    setThumbnail(false)
    setFailed(false)
    setPreview(null)
    setZoom(0)
    setStatus("")
    setManual("")
  }
  function scale(factor: number) {
    if (factor < 1 && atMinimum) return
    setZoom(Math.min(4, Math.max(minimum, (zoom || fittedZoom) * factor)))
  }
  function move(step: number) {
    if (!preview || !preview.items[preview.index + step]) return
    // Inline formulas have no link button. Keep the next key press in the dialog.
    if (
      document.activeElement === copyLink.current &&
      !preview.items[preview.index + step].closest(".katex-display")?.id
    )
      copyTex.current?.focus({ preventScroll: true })
    // Remember each enlarged detail only while comparing items in this dialog.
    const frame = stage.current
    if (zoom && frame && !views.current.has(preview.index)) {
      views.current.set(preview.index, { zoom, ...previewCenter(frame) })
    }
    setStatus("")
    setManual("")
    setZoom(views.current.get(preview.index + step)?.zoom ?? 0)
    setThumbnail(false)
    setFailed(false)
    setPreview({ items: preview.items, index: preview.index + step })
  }
  async function copy(link: boolean) {
    const focused = document.activeElement
    const content = stage.current?.firstElementChild
    const url = new URL(location.pathname, location.origin)
    url.hash = anchor ?? ""
    const value = link ? url.href : tex
    if (!value) return
    // The link and TeX buttons share a status, even for overlapping requests.
    const request = ++copyRequest.current
    const current = () =>
      request === copyRequest.current && stage.current?.firstElementChild === content
    setManual("")
    setStatus("")
    try {
      await navigator.clipboard.writeText(value)
      if (current()) setStatus(link ? "链接已复制" : "已复制")
    } catch {
      if (!current() || document.activeElement !== focused) return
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
          if (event.target === event.currentTarget) close()
        }}
        onCancel={(event) => {
          event.preventDefault()
          close()
        }}
        onKeyDown={(event) => {
          if (
            isCompositionKey(event.nativeEvent) ||
            event.target instanceof HTMLTextAreaElement ||
            (event.target === stage.current &&
              stage.current.scrollWidth > stage.current.clientWidth) ||
            event.altKey ||
            event.metaKey ||
            event.shiftKey ||
            event.ctrlKey
          )
            return
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault()
            move(event.key === "ArrowLeft" ? -1 : 1)
          } else if (stage.current && event.target !== stage.current && zoom) {
            if (scrollPreview(stage.current, event.key)) event.preventDefault()
          }
        }}
      >
        {preview && item && (
          <div className={styles.sheet}>
            <div className={styles.bar}>
              <strong aria-live="polite">
                {original ? (thumbnail ? "正文图片" : "插图") : "公式"}　{preview.index + 1} /{" "}
                {preview.items.length}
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
              <button type="button" aria-label="关闭预览" onClick={close}>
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
              {failed ? (
                <>
                  <span role="alert">插图加载失败</span>
                  <button type="button" ref={retry} onClick={() => setAttempt((n) => n + 1)}>
                    重试加载
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    aria-label="缩小"
                    aria-disabled={atMinimum}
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
                </>
              )}
              <button
                type="button"
                className={styles.locate}
                onClick={() => {
                  close()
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
                <textarea aria-label="定位链接" readOnly value={manual} ref={selectLink} />
              )}
            </div>
            <div className={styles.bar + " " + styles.actions}>
              <span role="status">{status}</span>
              {anchor && (
                <button ref={copyLink} type="button" onClick={() => copy(true)}>
                  复制链接
                </button>
              )}
              {original ? (
                <a href={original} rel="noopener" target="_blank">
                  打开原图 ↗
                </a>
              ) : (
                <button ref={copyTex} type="button" onClick={() => copy(false)}>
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
