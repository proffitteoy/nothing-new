"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import {
  HOME_LAKE,
  HOME_ROOM,
  homeOpeningRevealPath,
  homeWindowProjection,
  isMobileHomeClient,
} from "../lib/home-scene"
import contours from "../data/opening-contours.json"
import styles from "./SplashScreen.module.css"
import homeStyles from "./HomeScene.module.css"

type Phase = "loading" | "preparing" | "exiting" | "ready"

// Contours use the existing artwork's 1672×877 coordinates. Display them through
// the same window projection as the homepage; colour comes from that live scene.
const ridgePoints = contours.ridge
  .slice(1)
  .split(" L")
  .map((point) => point.split(" ").map(Number))
export default function SplashScreen() {
  const [phase, setPhase] = useState<Phase>("loading")
  const [opening, setOpening] = useState<"animated" | "static" | null>(null)
  const surface = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState([1600, 1000])
  const maskId = useId().replace(/:/g, "")
  const [width, height] = size
  const view = homeWindowProjection(width, height)
  const lakeTransform = `translate(${view.lake.x} ${view.lake.y}) scale(${view.lake.width / HOME_LAKE.width})`
  const signatureY = view.room.y + (view.room.height * HOME_ROOM.sillCenterY) / HOME_ROOM.height
  const pathname = usePathname()
  const entryPath = useRef(pathname)
  const changePhase = useCallback((next: Phase) => {
    document.documentElement.dataset.startupPhase = next
    performance.mark(`site:${next}`)
    window.dispatchEvent(new Event("site-startup-phase"))
    setPhase(next)
  }, [])
  const reveal = useCallback(() => {
    document.documentElement.classList.add("splash-seen")
    document.querySelectorAll<HTMLElement>("[data-startup-inert]").forEach((element) => {
      element.inert = false
      element.removeAttribute("data-startup-inert")
    })
    if (document.documentElement.dataset.startupPhase !== "ready") changePhase("ready")
    else setPhase("ready")
  }, [changePhase])
  const finishOpening = useRef(reveal)

  useEffect(() => {
    if (pathname !== entryPath.current) finishOpening.current()
  }, [pathname])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let finished = false
    let exiting = false
    let frame = 0
    let timelineTimer: number | undefined
    const homeEntry = entryPath.current === "/"
    const root = document.documentElement
    if (!homeEntry || isMobileHomeClient() || root.classList.contains("splash-seen")) {
      queueMicrotask(() => {
        if (!signal.aborted) reveal()
      })
      return () => controller.abort()
    }
    const viewport = document.getElementById("app-scroll-root")
    const resize = () =>
      setSize([viewport?.clientWidth ?? innerWidth, viewport?.clientHeight ?? innerHeight])
    queueMicrotask(() => {
      if (!signal.aborted) resize()
    })
    const observer = new ResizeObserver(resize)
    if (viewport) observer.observe(viewport)
    window.addEventListener("resize", resize)
    const stop = () => {
      controller.abort()
      cancelAnimationFrame(frame)
      window.clearTimeout(timelineTimer)
      window.clearTimeout(deadlineTimer)
      window.removeEventListener("home-artwork-change", checkHome)
      window.removeEventListener("site-startup-phase", onPhase)
      window.removeEventListener("resize", resize)
      observer.disconnect()
    }
    const finish = () => {
      if (finished) return
      finished = true
      stop()
      reveal()
    }
    const onPhase = () => {
      if (document.documentElement.dataset.startupPhase === "ready") finish()
    }
    finishOpening.current = finish
    window.addEventListener("site-startup-phase", onPhase)
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection
    const constrained = connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? "")
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")
    const animateHome =
      matchMedia("(min-width: 768px)").matches && !reducedMotion.matches && !constrained

    queueMicrotask(() => {
      if (signal.aborted) return
      changePhase(animateHome ? "loading" : "preparing")
      setOpening(animateHome ? "animated" : "static")
    })
    const exit = () => {
      if (signal.aborted || exiting) return
      exiting = true
      cancelAnimationFrame(frame)
      window.clearTimeout(timelineTimer)
      window.removeEventListener("home-artwork-change", checkHome)
      window.clearTimeout(deadlineTimer)
      document.querySelectorAll<HTMLElement>("#app-mount-root").forEach((element) => {
        if (element.inert) return
        element.inert = true
        element.setAttribute("data-startup-inert", "")
      })
      changePhase("exiting")
      const wash = surface.current?.querySelector<SVGPathElement>("[data-opening-wash]")
      if (wash) {
        const started = performance.now()
        const advance = (now: number) => {
          if (signal.aborted) return
          if (animateHome && reducedMotion.matches) {
            finish()
            return
          }
          const progress = animateHome ? Math.min(1, (now - started) / 1550) : 1
          wash.setAttribute("d", homeOpeningRevealPath(progress, ridgePoints))
          wash.setAttribute("data-reveal-progress", String(progress))
          if (progress < 1) frame = requestAnimationFrame(advance)
        }
        advance(started)
      }
      if (!signal.aborted) timelineTimer = window.setTimeout(finish, animateHome ? 1550 : 150)
    }
    // Subscribe after the minimum drawing time, then sample once in case
    // both images decoded before we began listening.
    function checkHome() {
      const artwork = document.querySelector<HTMLElement>("[data-home-artwork-kind]")?.dataset
        .homeArtwork
      if (artwork === "ready" || artwork === "error") exit()
    }
    const start = () => {
      if (signal.aborted || exiting) return
      const svg = surface.current?.querySelector("svg")
      if (!svg || !surface.current) {
        frame = requestAnimationFrame(start)
        return
      }
      surface.current.dataset.started = "true"
      performance.mark("site:opening")
      timelineTimer = window.setTimeout(
        () => {
          window.addEventListener("home-artwork-change", checkHome)
          checkHome()
        },
        animateHome ? 850 : 0,
      )
    }
    // Reserve the 1.55s scene reveal inside the same absolute 4.75s bound.
    const deadlineTimer = window.setTimeout(exit, animateHome ? 3200 : 2500)
    frame = requestAnimationFrame(start)

    return () => {
      stop()
      if (exiting && !finished) reveal()
    }
  }, [changePhase, reveal])

  if (pathname !== "/") return null
  return (
    <>
      {phase !== "ready" && (
        <div
          ref={surface}
          data-startup-overlay
          data-startup-loading
          data-opening-mode={opening ?? undefined}
          className={styles.opening}
        >
          {opening && (
            <>
              <svg className={styles.stage} width="100%" height="100%" aria-hidden="true">
                <defs>
                  <clipPath id={`${maskId}-window`}>
                    <rect
                      data-opening-window
                      x={view.opening.x}
                      y={view.opening.y}
                      width={view.opening.width}
                      height={view.opening.height}
                    />
                  </clipPath>
                  <filter
                    id={`${maskId}-feather`}
                    filterUnits="userSpaceOnUse"
                    x="-64"
                    y="-64"
                    width="1800"
                    height="1005"
                  >
                    <feGaussianBlur stdDeviation="12" />
                  </filter>
                  <mask
                    id={`${maskId}-paper`}
                    maskUnits="userSpaceOnUse"
                    x="0"
                    y="0"
                    width={width}
                    height={height}
                  >
                    <rect width={width} height={height} fill="white" />
                    <g clipPath={`url(#${maskId}-window)`}>
                      <g transform={lakeTransform}>
                        <path
                          className={styles.wash}
                          data-opening-wash
                          d={homeOpeningRevealPath(0, ridgePoints)}
                          fill="black"
                          filter={`url(#${maskId}-feather)`}
                        />
                      </g>
                    </g>
                  </mask>
                </defs>
                <rect
                  className={styles.paper}
                  width="100%"
                  height="100%"
                  fill="var(--journal-canvas)"
                  mask={`url(#${maskId}-paper)`}
                />
                <g className={styles.lines} mask={`url(#${maskId}-paper)`}>
                  <g clipPath={`url(#${maskId}-window)`}>
                    <g className={styles.ink} data-opening-lake transform={lakeTransform}>
                      <path
                        className={styles.ridge}
                        data-opening-ridge
                        pathLength={1}
                        d={contours.ridge}
                      />
                      {contours.folds.map((d, i) => (
                        <path key={i} className={styles.fold} pathLength={1} d={d} />
                      ))}
                      <path className={styles.shore} pathLength={1} d={contours.shore} />
                      <path className={styles.water} d={contours.water} />
                    </g>
                  </g>
                </g>
              </svg>
              <p
                className={homeStyles.signature}
                style={{ left: Math.max(64, view.opening.x + 18), top: signatureY }}
              >
                阿の宝藏之地
              </p>
            </>
          )}
        </div>
      )}
      {phase !== "ready" && (
        <div data-startup-overlay className={styles.actions}>
          <button type="button" onClick={() => finishOpening.current()}>
            跳过开场
          </button>
        </div>
      )}
    </>
  )
}
