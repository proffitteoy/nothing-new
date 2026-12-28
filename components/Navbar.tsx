"use client"

import Link from "next/link"
import dynamic from "next/dynamic"
import { useState, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { usePathname } from "next/navigation"
import { pagePaletteForPath } from "../lib/site-palette"
import contours from "../data/opening-contours.json"
import {
  motion,
  AnimatePresence,
  useMotionValue,
  useSpring,
  useTransform,
  useReducedMotion,
  PanInfo,
} from "framer-motion"
import { navigationLinks, resolveNavigationHref, siteConfig } from "../siteConfig"
import styles from "./Navbar.module.css"
import EulerBridgeMark from "./EulerBridgeMark"
import { Menu, Monitor, Search, X } from "lucide-react"
import { isMobileHomeClient } from "../lib/home-scene"
import { isCompositionKey } from "../lib/search"

const SiteSearch = dynamic(() => import("./SiteSearch"), { ssr: false })
const subscribe = () => () => {}
const clientDevice = () => (isMobileHomeClient() ? "mobile" : "desktop")

const getMobileDragConstraints = (inRoom: boolean) => {
  if (typeof window === "undefined") return { top: 0, bottom: 0 }
  if (!inRoom) return { top: 0, bottom: Math.max(0, window.innerHeight - 60) }
  return { top: -(window.innerHeight / 2) + 80, bottom: window.innerHeight / 2 - 80 }
}

export default function Navbar({ blogHref = "/blog" }: { blogHref?: string }) {
  const pathname = usePathname()
  useLayoutEffect(() => {
    document.documentElement.dataset.pagePalette = pagePaletteForPath(pathname)
  }, [pathname])
  return pathname === "/" ? null : <PageNavbar blogHref={blogHref} pathname={pathname} />
}

function PageNavbar({ blogHref, pathname }: { blogHref: string; pathname: string }) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [showDesktopNotice, setShowDesktopNotice] = useState(() => {
    try {
      return sessionStorage.getItem("journal-desktop-notice") !== "dismissed"
    } catch {
      return true
    }
  })
  const device = useSyncExternalStore<"mobile" | "desktop" | null>(
    subscribe,
    clientDevice,
    () => null,
  )
  const mobileDevice = device === "mobile"
  const inRoom = pathname === "/projects"
  const reducedMotion = useReducedMotion()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const desktopLinks = useRef<HTMLElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const triggerDragged = useRef(false)
  const wheelDragged = useRef(false)

  const wheelRef = useRef<HTMLDivElement>(null)
  const rawRotation = useMotionValue(0)
  const smoothRotation = useSpring(rawRotation, { stiffness: 200, damping: 25 })
  const rotation = reducedMotion ? rawRotation : smoothRotation
  const inverseRotation = useTransform(rotation, (r) => -r)

  const handlePan = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (!wheelRef.current) return
    const rect = wheelRef.current.getBoundingClientRect()
    const centerX = rect.left + rect.width / 2
    const centerY = rect.top + rect.height / 2
    const prevAngle = Math.atan2(
      info.point.y - info.delta.y - centerY,
      info.point.x - info.delta.x - centerX,
    )
    const currAngle = Math.atan2(info.point.y - centerY, info.point.x - centerX)
    let deltaAngle = (currAngle - prevAngle) * (180 / Math.PI)
    if (deltaAngle > 180) deltaAngle -= 360
    if (deltaAngle < -180) deltaAngle += 360
    rawRotation.set(rawRotation.get() + deltaAngle)
  }

  const dragY = useMotionValue(0)
  const [constraints, setConstraints] = useState(() => getMobileDragConstraints(inRoom))

  // Crossing the breakpoint hides one set of links. Carry only its keyboard
  // focus across, without moving focus away from a form or opening the wheel.
  function transferFocus(event: React.FocusEvent<HTMLElement>) {
    const nav = desktopLinks.current
    if (!nav || event.relatedTarget || event.currentTarget.getClientRects().length) return
    const href = event.target.closest("a")?.href
    const next =
      event.currentTarget === nav
        ? triggerRef.current
        : (Array.from(nav.querySelectorAll("a")).find((link) => link.href === href) ??
          nav.querySelector<HTMLAnchorElement>('a[aria-current="page"]') ??
          nav.querySelector("a"))
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) next?.focus({ preventScroll: true })
    })
  }

  useEffect(() => {
    const resize = () => {
      const next = getMobileDragConstraints(inRoom)
      setConstraints(next)
      dragY.set(Math.max(next.top, Math.min(next.bottom, dragY.get())))
      if (window.innerWidth >= 768) setIsMobileMenuOpen(false)
    }
    dragY.set(0)
    resize()
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  }, [dragY, inRoom, pathname])

  useEffect(() => {
    if (!isMobileMenuOpen) return
    rawRotation.set(0)
    closeRef.current?.focus({ preventScroll: true })
    const trigger = triggerRef.current
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMobileMenuOpen(false)
      if (event.key !== "Tab") return
      const controls = dialogRef.current?.querySelectorAll<HTMLElement>("a[href], button")
      if (!controls?.length) return
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      document.body.style.overflow = previousOverflow
      trigger?.focus({ preventScroll: true })
    }
  }, [isMobileMenuOpen, rawRotation])

  const navLinks = navigationLinks.filter((link) => !mobileDevice || link.href !== "/projects")
  // The static 404 shell sees /_not-found on the server and the requested
  // path on the client. Wait for hydration before adding the active marker.
  const isCurrent = (link: (typeof navigationLinks)[number]) =>
    device !== null && (pathname === link.href || pathname.startsWith(`${link.href}/`))

  const [finding, setFinding] = useState(false)
  useEffect(() => {
    function dismiss() {
      setFinding(false)
      setIsMobileMenuOpen(false)
    }
    function find(event: KeyboardEvent) {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "k" ||
        event.altKey ||
        isCompositionKey(event)
      )
        return
      if (
        !document.documentElement.classList.contains("splash-seen") ||
        isMobileMenuOpen ||
        (document.querySelector("dialog[open],[role=dialog][aria-modal=true]") && !finding)
      )
        return
      event.preventDefault()
      if (!event.repeat) setFinding(!finding)
    }
    window.addEventListener("keydown", find)
    window.addEventListener("popstate", dismiss)
    return () => {
      window.removeEventListener("keydown", find)
      window.removeEventListener("popstate", dismiss)
    }
  }, [finding, isMobileMenuOpen])
  const finder = finding ? (
    <SiteSearch close={() => setFinding(false)} mobile={mobileDevice} />
  ) : null
  const searchButton = (
    <button
      type="button"
      data-site-ui
      className={styles.openSearch}
      aria-label="站内搜索"
      disabled={device === null}
      aria-haspopup="dialog"
      title="站内搜索 (Ctrl K)"
      aria-keyshortcuts="Control+k Meta+k"
      onClick={() => setFinding(true)}
    >
      <Search size={19} aria-hidden />
    </button>
  )
  const notice = mobileDevice && showDesktopNotice && (
    <aside role="status" data-site-ui className={`${styles.visualScope} ${styles.desktopNotice}`}>
      <Monitor size={20} aria-hidden="true" />
      <p>观景窗与项目书房可在电脑上打开。</p>
      <button
        type="button"
        aria-label="关闭电脑访问提示"
        onClick={() => {
          setShowDesktopNotice(false)
          try {
            sessionStorage.setItem("journal-desktop-notice", "dismissed")
          } catch {}
        }}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </aside>
  )
  return (
    <>
      {finder}
      <header
        data-site-ui
        data-room={inRoom || undefined}
        className={`${styles.visualScope} ${styles.header}`}
      >
        <div className={styles.desktopInner}>
          <Link
            href={mobileDevice ? blogHref : "/"}
            prefetch={false}
            className={styles.brand}
            title={mobileDevice ? "进入笔记" : "回到观景窗"}
          >
            <EulerBridgeMark className={styles.fieldMark} />
            <span>
              {siteConfig.navTitle || siteConfig.authorName}
              <span className={styles.brandAccent}>{siteConfig.navSuffix || "の"}</span>
              {siteConfig.navAfter || "宝藏之地"}
            </span>
            <span className={styles.lake} aria-hidden="true">
              <svg
                viewBox="0 110 1672 620"
                preserveAspectRatio="none"
                fill="none"
                stroke="currentColor"
              >
                <path d={contours.ridge} strokeWidth="7" />
                <path d={contours.folds.join(" ")} strokeWidth="4" opacity=".65" />
                <path d={contours.shore} strokeWidth="6" />
                <path d={contours.water} strokeWidth="4" />
                <path
                  d={contours.ridge}
                  transform="translate(0 825) scale(1 -.5)"
                  strokeWidth="6"
                  opacity=".35"
                />
              </svg>
            </span>
          </Link>
          {notice}
          <nav
            aria-label="主导航"
            ref={desktopLinks}
            onBlur={transferFocus}
            className={styles.desktopLinks}
          >
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={resolveNavigationHref(link.href, blogHref)}
                prefetch={false}
                aria-current={isCurrent(link) ? "page" : undefined}
                className={styles.desktopLink}
              >
                {link.name}
                {isCurrent(link) && (
                  <motion.span
                    className={styles.activeLine}
                    layoutId="navigation-active-line"
                    transition={{ duration: reducedMotion ? 0 : 0.3, ease: "easeInOut" }}
                    aria-hidden="true"
                  >
                    <svg viewBox="0 0 40 5" preserveAspectRatio="none" fill="none">
                      <path d="M1 4Q20 -2 39 4" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  </motion.span>
                )}
              </Link>
            ))}
          </nav>
          {searchButton}
        </div>
      </header>
      {notice}

      <div className={`${styles.visualScope} ${styles.mobile}`} data-site-ui onBlur={transferFocus}>
        <motion.button
          ref={triggerRef}
          type="button"
          aria-label="打开导航"
          aria-expanded={isMobileMenuOpen}
          aria-controls="mobile-nav-wheel"
          drag="y"
          dragConstraints={constraints}
          dragElastic={0.1}
          dragMomentum={false}
          style={{ y: dragY }}
          onPointerDown={() => {
            triggerDragged.current = false
          }}
          onDragStart={() => {
            triggerDragged.current = true
          }}
          onClick={(event) => {
            if (event.detail === 0 || !triggerDragged.current) setIsMobileMenuOpen(true)
          }}
          className={`${styles.trigger} ${inRoom ? "" : styles.menuTrigger}`}
        >
          {inRoom ? (
            <EulerBridgeMark className={styles.fieldMark} />
          ) : (
            <>
              <Menu size={19} aria-hidden="true" />
              导航
            </>
          )}
        </motion.button>

        <AnimatePresence>
          {isMobileMenuOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.18 }}
                aria-hidden="true"
                onClick={() => setIsMobileMenuOpen(false)}
                className={styles.backdrop}
              />
              <motion.div
                ref={dialogRef}
                initial={reducedMotion ? false : { scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: reducedMotion ? 1 : 0.92, opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.3, ease: "easeOut" }}
                id="mobile-nav-wheel"
                role="dialog"
                aria-modal="true"
                aria-label="移动导航"
                className={styles.wheelDialog}
              >
                <p className={styles.wheelCaption}>站点导航</p>
                <motion.div
                  ref={wheelRef}
                  style={{ rotate: rotation }}
                  onPointerDownCapture={() => {
                    wheelDragged.current = false
                  }}
                  onPanStart={() => {
                    wheelDragged.current = true
                  }}
                  onPan={handlePan}
                  onClickCapture={(event) => {
                    // A rotation gesture ending over a link must not navigate.
                    if (event.detail !== 0 && wheelDragged.current) {
                      event.preventDefault()
                      event.stopPropagation()
                    }
                  }}
                  className={styles.wheel}
                >
                  <motion.button
                    ref={closeRef}
                    type="button"
                    aria-label="关闭导航"
                    onClick={() => setIsMobileMenuOpen(false)}
                    style={{ rotate: inverseRotation }}
                    className={styles.wheelCenter}
                  >
                    <EulerBridgeMark className={styles.fieldMark} />
                    <span>关闭</span>
                  </motion.button>
                  {navLinks.map((link, index) => {
                    const angle = index * (360 / navLinks.length)
                    return (
                      <div
                        key={link.href}
                        className={styles.wheelItem}
                        style={{
                          transform: `rotate(${angle}deg) translateY(calc(var(--wheel-size) * -0.35)) rotate(${-angle}deg)`,
                        }}
                      >
                        <motion.div
                          style={{ rotate: inverseRotation }}
                          className={styles.counterRotation}
                        >
                          <Link
                            href={resolveNavigationHref(link.href, blogHref)}
                            prefetch={false}
                            onClick={() => setIsMobileMenuOpen(false)}
                            aria-current={isCurrent(link) ? "page" : undefined}
                            className={styles.wheelLink}
                          >
                            {link.name}
                          </Link>
                        </motion.div>
                      </div>
                    )
                  })}
                </motion.div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    </>
  )
}
