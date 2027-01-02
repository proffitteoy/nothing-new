"use client"

import Link from "next/link"
import dynamic from "next/dynamic"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { usePathname, useRouter } from "next/navigation"
import {
  dampWorldProgress,
  HOME_UI_END,
  homeProjectProgress,
  homeProjectScroll,
  LAKE_LOADING_LIMIT,
  LAKE_SCREENS,
} from "../lib/home-scene"
import type { RoomTarget } from "../app/projects/projects"
import {
  HomeProjectContext,
  useHomeDevice,
  type Mode,
  type SceneStatus,
} from "./HomeProjectContext"

const RoomDetail = dynamic(
  () => import("../app/projects/ProjectsBoard").then((module) => module.RoomDetail),
  { ssr: false },
)

type Stage = "window" | "room" | "landscape" | "transition"
const smooth = (value: number) => {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}

// The shared layout owns one renderer, scene and camera across both URLs.
export default function HomeProjectNavigator({
  children,
  blogHref,
}: {
  children: ReactNode
  blogHref: string
}) {
  const pathname = usePathname(),
    router = useRouter()
  const device = useHomeDevice()
  const sceneRoute = pathname === "/" || pathname === "/projects"
  const active = device === "desktop" && sceneRoute
  const redirect = device === "mobile" && sceneRoute
  useEffect(() => {
    if (redirect) location.replace("/blog")
  }, [redirect])
  const progress = useRef(pathname === "/projects" ? -1 : 0)
  const modeRef = useRef<Mode>("narrative")
  const [mode, updateMode] = useState<Mode>("narrative")
  const returnFocus = useRef<HTMLElement | null>(null)
  const [preview, setPreview] = useState<RoomTarget | null>(null)
  const closePreview = useCallback(() => {
    if (location.hash.startsWith("#project="))
      history.replaceState(null, "", location.pathname + location.search)
    setPreview(null)
    const target = returnFocus.current
    requestAnimationFrame(() => {
      if (target?.isConnected && !target.hidden && !target.closest("details:not([open])"))
        target.focus({ preventScroll: true })
      else
        document
          .querySelector<HTMLElement>("[data-room-status] summary")
          ?.focus({ preventScroll: true })
    })
  }, [])
  const choose = useCallback(
    (id: RoomTarget) => {
      if (id === "notes" || id === "anime") router.push(id === "notes" ? "/blog" : "/anime")
      else {
        const origin = document.activeElement
        if (!origin?.closest('dialog,[role="dialog"]'))
          returnFocus.current =
            origin instanceof HTMLElement && origin !== document.body
              ? origin
              : document.querySelector<HTMLElement>(`[data-room-hotspot="${id}"]`)
        setPreview(id)
      }
    },
    [router],
  )
  const [sceneStatus, setSceneStatus] = useState<SceneStatus>("idle")
  const [roomStatus, setRoomStatus] = useState<SceneStatus>("idle")
  if (!active && sceneStatus !== "idle") setSceneStatus("idle")
  if (!active && roomStatus !== "idle") setRoomStatus("idle")
  if (!active && preview) setPreview(null)
  const statusRef = useRef(sceneStatus)
  const roomRef = useRef(roomStatus)
  const riverStatus = useRef<SceneStatus>("idle")
  const syncStatus = useRef<() => void>(null)
  const requestRoom = useCallback(() => {
    if (roomRef.current === "loading" || roomRef.current === "ready") return
    setRoomStatus("loading")
  }, [])
  const requestScene = useCallback(() => {
    if (progress.current < 0 || roomRef.current === "error") requestRoom()
    if (statusRef.current === "loading" || statusRef.current === "ready") return
    setSceneStatus("loading")
  }, [requestRoom])
  const ready = useCallback(() => setSceneStatus("ready"), [])
  useLayoutEffect(() => {
    statusRef.current = sceneStatus
    roomRef.current = roomStatus
    if (sceneStatus === "idle" || sceneStatus === "error") riverStatus.current = "idle"
    if (sceneStatus !== "idle") syncStatus.current?.()
  }, [sceneStatus, roomStatus])
  const height = useRef(1),
    frame = useRef(0),
    lockUntil = useRef(0)
  const automatic = useRef<string | null>(null),
    previous = useRef<string | null>(null),
    restoring = useRef(false)
  const navigating = useRef(false)
  const currentPath = useRef(pathname)
  useLayoutEffect(() => {
    currentPath.current = pathname
  })
  const setMode = useCallback((next: Mode) => {
    modeRef.current = next
    updateMode(next)
    const root = document.getElementById("app-scroll-root")
    if (root) {
      root.dataset.homeProjectMode = next
      root.dispatchEvent(new Event("home-project-mode"))
    }
  }, [])
  const cancelReturn = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    lockUntil.current = 0
    if (modeRef.current === "returning") setMode("narrative")
  }, [setMode])
  const setFreeView = useCallback(
    (free: boolean) => {
      cancelReturn()
      setMode(free ? "free" : "narrative")
    },
    [cancelReturn, setMode],
  )
  const failed = useCallback(() => {
    setFreeView(false)
    setRoomStatus("idle")
    setSceneStatus("error")
  }, [setFreeView])
  // The opening already covers loading. Mount as soon as the chunk arrives
  // without waiting for a second Suspense fallback to finish displaying.
  const [UnifiedScene, setScene] = useState<
    typeof import("../app/projects/RoomScene").UnifiedScene | null
  >(null)
  useEffect(() => {
    if (sceneStatus !== "loading" || UnifiedScene) return
    let cancelled = false
    void import("../app/projects/RoomScene").then(
      (module) => {
        if (!cancelled) setScene(() => module.UnifiedScene)
      },
      () => {
        if (!cancelled) failed()
      },
    )
    return () => {
      cancelled = true
    }
  }, [sceneStatus, UnifiedScene, failed])
  useEffect(() => {
    if (sceneStatus !== "loading" && roomStatus !== "loading") return
    // Allow the study's 60 s download plus first draw. Hidden tabs suspend
    // animation frames, so only wait for a draw while the tab is visible.
    let timeout: number
    const arm = () => {
      window.clearTimeout(timeout)
      if (!document.hidden)
        timeout = window.setTimeout(failed, roomStatus === "loading" ? 75000 : 15000)
    }
    arm()
    document.addEventListener("visibilitychange", arm)
    return () => {
      window.clearTimeout(timeout)
      document.removeEventListener("visibilitychange", arm)
    }
  }, [sceneStatus, roomStatus, failed])
  const returnWindow = useCallback(
    (delay = 0) => {
      if (document.querySelector('dialog[open],[role="dialog"]')) return
      document
        .querySelectorAll<HTMLDetailsElement>("[data-home-project-controls] details[open]")
        .forEach((item) => {
          item.open = false
        })
      cancelReturn()
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
      const started = performance.now() + (reduced ? 0 : delay),
        from = progress.current
      lockUntil.current = started
      setMode("returning")
      const tick = (now: number) => {
        if (document.hidden) {
          cancelReturn()
          return
        }
        const root = document.getElementById("app-scroll-root")
        if (!root) return
        if (now < started) {
          frame.current = requestAnimationFrame(tick)
          return
        }
        const t = reduced ? 1 : Math.min(1, (now - started) / 1200)
        root.style.overflowY = "auto"
        root.scrollTop = homeProjectScroll(from * (1 - smooth(t)), height.current)
        root.dispatchEvent(new Event("scroll"))
        if (t < 1) frame.current = requestAnimationFrame(tick)
        else {
          frame.current = 0
          setMode("narrative")
        }
      }
      frame.current = requestAnimationFrame(tick)
    },
    [cancelReturn, setMode],
  )

  useEffect(() => {
    const pop = () => {
      if (!location.hash.startsWith("#project=")) setPreview(null)
      restoring.current = true
      cancelReturn()
    }
    window.addEventListener("popstate", pop)
    return () => window.removeEventListener("popstate", pop)
  }, [cancelReturn])

  useLayoutEffect(() => {
    navigating.current = false
    if (!active) {
      previous.current = null
      cancelReturn()
      return
    }
    const root = document.getElementById("app-scroll-root")!
    const sceneHandoff = !restoring.current && automatic.current === pathname
    height.current = root.clientHeight || innerHeight
    const saved = history.state?.homeProjectCheckpoint
    if (
      (restoring.current || previous.current === null) &&
      saved?.path === pathname &&
      Number.isFinite(saved.progress)
    ) {
      progress.current = Math.max(-1, Math.min(1, saved.progress))
      setMode("narrative")
    } else if (previous.current !== pathname && automatic.current !== pathname) {
      cancelReturn()
      progress.current = pathname === "/projects" ? -1 : 0
      setMode("narrative")
    }
    requestScene()
    previous.current = pathname
    restoring.current = false
    automatic.current = null
    if (!sceneHandoff) root.scrollTop = homeProjectScroll(progress.current, height.current)
    root.dispatchEvent(new Event("scroll"))
  }, [active, pathname, cancelReturn, setMode, requestScene])

  useLayoutEffect(() => {
    if (!active) return
    const root = document.getElementById("app-scroll-root")!
    const old = { height: root.style.height, flex: root.style.flex }
    root.style.height = "100dvh"
    root.style.flex = "none"
    document.documentElement.dataset.homeProjectNavigation = "true"
    return () => {
      root.style.height = old.height
      root.style.flex = old.flex
      delete document.documentElement.dataset.homeProjectNavigation
    }
  }, [active])

  useEffect(() => {
    if (!active) return
    const root = document.getElementById("app-scroll-root")!
    const oldOverflow = root.style.overflowY
    let motionFrame = 0,
      previousTime = 0
    let publishedProgress: number | undefined
    const reduced = matchMedia("(prefers-reduced-motion: reduce)")
    let savedRiverProgress = Math.max(0, progress.current)
    let pendingScroll = 0
    const inputBlocked = () =>
      navigating.current ||
      modeRef.current === "free" ||
      performance.now() < lockUntil.current ||
      !!root.querySelector(
        '[data-home-preview][data-open="true"],dialog[open],[role="dialog"],[popover]:popover-open,details[open],[data-project-navigation-blocked="true"],[data-home-music-dragging="true"]',
      ) ||
      !document.documentElement.classList.contains("splash-seen")
    const blocked = () => inputBlocked() || statusRef.current !== "ready"
    const updateLock = () => {
      const locked = blocked()
      root.style.overflowY = locked ? "hidden" : "auto"
      if (!locked && pendingScroll) {
        root.scrollTop += pendingScroll
        pendingScroll = 0
      }
      if (locked && frame.current && performance.now() >= lockUntil.current) cancelReturn()
      if (!locked && !motionFrame) motionFrame = requestAnimationFrame(sync)
    }
    const statusChanged = () => {
      if (statusRef.current === "error") {
        // Reset only after blocking motion. A queued frame could otherwise
        // restore the old scroll target and hide the fallback links again.
        cancelAnimationFrame(motionFrame)
        progress.current = currentPath.current === "/projects" ? -1 : 0
        automatic.current = null
        savedRiverProgress = pendingScroll = 0
        root.scrollTop = homeProjectScroll(progress.current, height.current)
        sync()
      }
      updateLock()
    }
    function publish(p: number) {
      if (p === publishedProgress) return
      publishedProgress = p
      const stage: Stage =
        p <= -0.999
          ? "room"
          : p >= 0.999
            ? "landscape"
            : Math.abs(p) < 0.002
              ? "window"
              : "transition"
      root.dataset.homeProjectStage = stage
      root.dataset.homeProjectProgress = p.toFixed(5)
      root.dataset.homeProjectMode = modeRef.current
      root.toggleAttribute("data-home-outdoor", p >= HOME_UI_END)
      const outside = smooth(Math.abs(p) / HOME_UI_END)
      root.style.setProperty("--home-navigation-opacity", String(1 - outside))
      const controls = root.querySelector<HTMLElement>("[data-home-ui]")
      if (controls && controls.inert !== (outside === 1)) controls.inert = outside === 1
      root.dispatchEvent(new Event("home-project-frame"))
    }
    const sync = (now = performance.now()) => {
      motionFrame = 0
      // A Link owns the next URL once clicked, including while its RSC response is pending.
      if (
        navigating.current ||
        (currentPath.current !== "/" && currentPath.current !== "/projects")
      )
        return
      let target = homeProjectProgress(root.scrollTop, height.current)
      // Keep the scroll destination while the study loads, but don't turn
      // through an empty room. A reverse gesture can still cancel the trip.
      if (target < 0 && roomRef.current !== "ready" && progress.current >= 0) {
        if (roomRef.current === "idle" && statusRef.current === "ready") requestRoom()
        target = 0
      }
      const river = riverStatus.current
      const ready = river === "ready"
      if (!ready && target > 0) {
        target = Math.min(target, LAKE_LOADING_LIMIT)
        if (river === "idle" && statusRef.current === "ready")
          root.dispatchEvent(new Event("home-river-request"))
      }
      const dt = previousTime ? Math.min((now - previousTime) / 1000, 0.05) : 1 / 60
      previousTime = now
      // A checkpoint in the valley can be restored before the GLB arrives.
      const current = ready ? progress.current : Math.min(progress.current, LAKE_LOADING_LIMIT)
      const locked = blocked()
      const p = locked ? current : reduced.matches ? target : dampWorldProgress(current, target, dt)
      progress.current = p
      publish(p)
      if (
        p === target &&
        !savedRiverProgress &&
        location.pathname === currentPath.current &&
        automatic.current === null
      ) {
        const checkpoint = history.state?.homeProjectCheckpoint
        if (checkpoint?.path !== location.pathname || checkpoint.progress !== p)
          history.replaceState(
            { ...history.state, homeProjectCheckpoint: { path: location.pathname, progress: p } },
            "",
          )
      }
      const destination = p === -1 ? "/projects" : p > -0.999 ? "/" : currentPath.current
      if (
        destination !== currentPath.current &&
        automatic.current !== destination &&
        statusRef.current === "ready"
      ) {
        automatic.current = destination
        router.replace(destination, { scroll: false })
      }
      if (p !== target && !locked && !document.hidden) motionFrame = requestAnimationFrame(sync)
      else previousTime = 0
    }
    const scroll = () => {
      if (blocked()) {
        root.scrollTop = homeProjectScroll(progress.current, height.current)
        return
      }
      if (!motionFrame) motionFrame = requestAnimationFrame(sync)
    }
    const outdoorReady = () => {
      if (savedRiverProgress > 0) {
        root.scrollTop = homeProjectScroll(savedRiverProgress, height.current)
        savedRiverProgress = 0
      }
      scroll()
    }
    const travel = (amount: number) => {
      cancelReturn()
      savedRiverProgress = 0
      if (statusRef.current === "ready") {
        // Reverse from the visible camera, not an unreachable queued destination.
        const target = homeProjectProgress(root.scrollTop, height.current)
        if (
          (amount < 0 && target > LAKE_LOADING_LIMIT && riverStatus.current !== "ready") ||
          (amount > 0 && target < 0 && roomRef.current !== "ready")
        )
          root.scrollTop = homeProjectScroll(progress.current, height.current)
        root.scrollTop += amount
        if (amount > 0 && root.scrollTop > 2 * height.current && riverStatus.current === "error")
          root.dispatchEvent(new Event("home-river-request"))
      } else if (statusRef.current === "idle" || statusRef.current === "loading") {
        // Remember one gesture without accumulating a trackpad's entire momentum.
        if (
          Math.sign(amount) !== Math.sign(pendingScroll) ||
          Math.abs(amount) > Math.abs(pendingScroll)
        )
          pendingScroll = amount
        requestScene()
      }
    }
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      const target = event.target as Element
      if (target.closest("[popover]:popover-open")) return
      if (target.closest("[data-home-music],[data-home-project-controls]")) {
        event.preventDefault()
        return
      }
      if (modeRef.current === "free") return
      if (inputBlocked()) {
        if (!target.closest('dialog,[role="dialog"],details[open],[data-home-preview]'))
          event.preventDefault()
        return
      }
      // Wheel and keyboard input share the same native scroll target.
      if (!event.deltaY) return
      event.preventDefault()
      travel(
        event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height.current : 1),
      )
    }
    const keyboard = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || inputBlocked()) return
      if (
        (event.target as Element).closest(
          'a,button,input,textarea,select,summary,dialog,[role="dialog"],[contenteditable="true"]',
        )
      )
        return
      const amount =
        event.key === "PageUp" || (event.key === " " && event.shiftKey)
          ? -0.85 * height.current
          : event.key === "PageDown" || event.key === " "
            ? 0.85 * height.current
            : event.key === "ArrowUp"
              ? -48
              : event.key === "ArrowDown"
                ? 48
                : 0
      if (amount) {
        event.preventDefault()
        travel(amount)
      }
    }
    const resize = () => {
      const target = homeProjectProgress(root.scrollTop, height.current)
      height.current = root.clientHeight
      root.scrollTop = homeProjectScroll(target, height.current)
    }
    const visibility = () => {
      if (document.hidden) cancelReturn()
      previousTime = 0
      if (document.hidden) {
        cancelAnimationFrame(motionFrame)
        motionFrame = 0
      } else updateLock()
    }
    const navigate = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]")
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return
      const destination = new URL(link.href)
      if (destination.origin !== location.origin || destination.pathname === currentPath.current)
        return
      navigating.current = true
      pendingScroll = 0
      savedRiverProgress = 0
      cancelReturn()
      cancelAnimationFrame(motionFrame)
      motionFrame = 0
    }
    const observer = new MutationObserver(updateLock)
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "open",
        "data-open",
        "data-project-navigation-blocked",
        "data-home-music-dragging",
      ],
    })
    const lifetime = new AbortController()
    const { signal } = lifetime
    root.addEventListener("toggle", updateLock, { capture: true, signal })
    root.addEventListener("scroll", scroll, { passive: true, signal })
    root.addEventListener("click", navigate, { signal })
    root.addEventListener("wheel", wheel, { passive: false, signal })
    root.addEventListener("home-project-mode", updateLock, { signal })
    syncStatus.current = statusChanged
    root.addEventListener("home-river-ready", outdoorReady, { signal })
    window.addEventListener("keydown", keyboard, { signal })
    window.addEventListener("resize", resize, { signal })
    window.addEventListener("site-startup-phase", updateLock, { signal })
    document.addEventListener("visibilitychange", visibility, { signal })
    root.scrollTop = homeProjectScroll(progress.current, height.current)
    sync()
    updateLock()
    return () => {
      lifetime.abort()
      syncStatus.current = null
      observer.disconnect()
      cancelReturn()
      cancelAnimationFrame(motionFrame)
      root.style.overflowY = oldOverflow
      root.style.removeProperty("--home-navigation-opacity")
      delete root.dataset.homeProjectStage
      delete root.dataset.homeProjectProgress
      delete root.dataset.homeProjectMode
      root.removeAttribute("data-home-outdoor")
    }
  }, [active, router, cancelReturn, requestScene, requestRoom])
  const value = useMemo(
    () => ({
      enabled: active,
      progress,
      riverStatus,
      mode,
      setFreeView,
      returnWindow,
      sceneStatus,
      roomStatus,
      requestScene,
      choose,
      panelOpen: preview !== null,
    }),
    [
      active,
      mode,
      setFreeView,
      returnWindow,
      sceneStatus,
      roomStatus,
      requestScene,
      choose,
      preview,
    ],
  )

  if (redirect) {
    return (
      <main
        aria-label="阿の宝藏之地"
        className="min-h-dvh grid place-content-center gap-6 text-center"
      >
        <h1>阿の宝藏之地</h1>
        <Link href={blogHref}>进入笔记</Link>
        <Link href="/about">关于</Link>
      </main>
    )
  }
  return (
    <HomeProjectContext.Provider value={value}>
      {active ? (
        <div
          data-home-project-track
          style={{ height: `${(3 + LAKE_SCREENS) * 100}dvh`, position: "relative", flexShrink: 0 }}
        >
          <div
            style={{
              position: "sticky",
              top: 0,
              height: "100dvh",
              isolation: "isolate",
            }}
          >
            {UnifiedScene && (sceneStatus === "loading" || sceneStatus === "ready") && (
              <UnifiedScene
                paused={!!preview}
                onReady={ready}
                onError={failed}
                onRoomStatus={setRoomStatus}
                onChoose={choose}
              />
            )}
            {children}
            {preview && (
              <div data-project-navigation-blocked="true">
                <RoomDetail target={preview} closePanel={closePreview} />
              </div>
            )}
            {roomStatus === "loading" && pathname === "/" && (
              <p
                className="fixed bottom-4 inset-x-0 z-30 pointer-events-none text-center text-sm"
                role="status"
              >
                正在加载书房…
              </p>
            )}
            {(sceneStatus === "error" || roomStatus === "error") && pathname === "/" && (
              <div
                data-home-project-controls
                className="fixed bottom-2 left-3 z-30 flex items-center gap-3 bg-[var(--site-surface)] px-3 text-sm text-[var(--site-ink)] sm:bottom-4 sm:left-5"
                role="status"
              >
                <span className="hidden sm:inline">暂时无法加载山湖小屋。</span>
                <button
                  type="button"
                  className="min-h-11 cursor-pointer text-[var(--site-accent)] underline underline-offset-4"
                  onClick={requestScene}
                >
                  重试 3D
                </button>
                <Link
                  href="/projects"
                  className="flex min-h-11 items-center text-[var(--site-accent)]"
                >
                  项目目录
                </Link>
              </div>
            )}
          </div>
        </div>
      ) : (
        children
      )}
    </HomeProjectContext.Provider>
  )
}
