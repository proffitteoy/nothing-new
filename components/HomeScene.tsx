"use client"

import Link from "next/link"
import Image from "next/image"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"
import {
  BookOpen,
  Box,
  Clapperboard,
  Feather,
  Folder,
  Link2,
  Mail,
  MessageCircle,
  MoveRight,
  NotebookPen,
  UserRound,
  Waves,
} from "lucide-react"
import { navigationLinks, resolveNavigationHref } from "../siteConfig"
import { STUDIO_PRINT } from "../lib/home-scene"
import CloudPlayer from "./CloudPlayer"
import LyricBar from "./LyricBar"
import ProfileActions from "./ProfileActions"
import { ToastProvider } from "./ToastProvider"
import HomeScenePoster from "./HomeScenePoster"
import { useHomeProjectState } from "./HomeProjectNavigation"
import styles from "./HomeScene.module.css"
import projectsPreview from "../public/page-previews/projects.webp"
import animePreview from "../public/page-previews/anime.webp"
import chatterPreview from "../public/page-previews/chatter.webp"
import blogPreview from "../public/page-previews/blog.webp"
import papersPreview from "../public/page-previews/papers.webp"
import friendsPreview from "../public/page-previews/friends.webp"
import aboutPreview from "../public/page-previews/about.webp"

// Static imports give regenerated screenshots content-based URLs instead of stale image caches.
const pagePreviews = {
  "/projects": { icon: Folder, preview: projectsPreview },
  "/anime": { icon: Clapperboard, preview: animePreview },
  "/chatter": { icon: MessageCircle, preview: chatterPreview },
  "/blog": { icon: NotebookPen, preview: blogPreview },
  "/papers": { icon: BookOpen, preview: papersPreview },
  "/friends": { icon: Link2, preview: friendsPreview },
  "/about": { icon: UserRound, preview: aboutPreview },
}
const pageEntries = navigationLinks.map((link) => ({
  ...link,
  id: link.href.slice(1),
  ...pagePreviews[link.href],
}))
const rails = [
  { side: "left", entries: pageEntries.slice(0, 4) },
  {
    side: "right",
    entries: [
      ...pageEntries.slice(4),
      { id: "contact", name: "联系", href: null, icon: Mail, preview: null },
    ],
  },
]

export default function HomeScene({ blogHref }: { blogHref: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const [showPhoto, setShowPhoto] = useState(true)
  const [draggingMusic, setDraggingMusic] = useState(false)
  const navigation = useHomeProjectState()
  const interact = (target: "water" | "bird") =>
    document
      .getElementById("app-scroll-root")
      ?.dispatchEvent(new CustomEvent("home-interact", { detail: target }))
  const controls = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (controls.current)
      controls.current.inert = navigation.enabled && Math.abs(navigation.progress.current) >= 0.18
  }, [navigation])
  useEffect(() => {
    const finish = () => setDraggingMusic(false)
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", finish)
    window.addEventListener("blur", finish)
    return () => {
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", finish)
      window.removeEventListener("blur", finish)
    }
  }, [])
  const root = useRef<HTMLElement>(null)
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pinned = useRef(false)
  const keyboardSide = useRef<string | null>(null)
  const clear = () => {
    clearTimeout(openTimer.current)
    clearTimeout(closeTimer.current)
  }
  const close = (restore = false) => {
    clear()
    if (restore && open)
      root.current
        ?.querySelector<HTMLElement>(`[data-edge-trigger="${open}"]`)
        ?.focus({ preventScroll: true })
    pinned.current = false
    keyboardSide.current = null
    setOpen(null)
  }
  const scheduleClose = (id: string) => {
    clearTimeout(openTimer.current)
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => {
      if (pinned.current || document.querySelector("dialog[open]")) return
      const hovered = root.current?.querySelector(
        `[data-edge-trigger="${id}"]:hover, [data-home-preview="${id}"]:hover`,
      )
      const focused = (document.activeElement as Element | null)?.closest(
        `[data-home-edge="${id}"]`,
      )
      if (!hovered && !(keyboardSide.current === id && focused))
        setOpen((current) => (current === id ? null : current))
    }, 120)
  }

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Element
      if (!target.closest("[data-home-edge], dialog")) {
        clearTimeout(openTimer.current)
        clearTimeout(closeTimer.current)
        pinned.current = false
        setOpen(null)
      }
    }
    document.addEventListener("pointerdown", outside)
    return () => {
      clearTimeout(openTimer.current)
      clearTimeout(closeTimer.current)
      document.removeEventListener("pointerdown", outside)
    }
  }, [])

  return (
    <ToastProvider>
      <main
        ref={root}
        className={styles.scene}
        data-page-palette="home"
        data-home-scene
        data-unified={navigation.enabled}
        data-home-music-dragging={draggingMusic}
        aria-label="Nothing New 山湖观景窗"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !(event.target as Element).closest("dialog")) {
            close(true)
          }
        }}
      >
        <h1 className="sr-only">阿の宝藏之地 · Nothing New</h1>
        <HomeScenePoster />
        <div ref={controls} data-home-ui style={{ opacity: "var(--home-navigation-opacity, 1)" }}>
          {rails.map(({ side, entries }) => (
            <nav
              key={side}
              className={`${styles.rail} ${side === "left" ? styles.left : styles.right}`}
              aria-label={`首页${side === "left" ? "左" : "右"}侧导航`}
              data-home-rail={side}
            >
              {entries.map(({ id, name, href, icon: Icon, preview }) => {
                const expanded = open === id
                const triggerProps = {
                  className: styles.tab,
                  "data-edge-trigger": id,
                  "data-home-ink": "navigation",
                  "aria-expanded": expanded,
                  "aria-controls": `home-${id}-panel`,
                  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => {
                    if (event.pointerType !== "mouse") return
                    clearTimeout(openTimer.current)
                    openTimer.current = setTimeout(() => {
                      pinned.current = false
                      setOpen(id)
                    }, 350)
                  },
                  onPointerLeave: () => scheduleClose(id),
                  onFocus: (event: FocusEvent<HTMLElement>) => {
                    clear()
                    keyboardSide.current = event.currentTarget.matches(":focus-visible") ? id : null
                    setOpen(id)
                  },
                }
                const label = (
                  <>
                    <Icon size={17} aria-hidden />
                    <span>{name}</span>
                  </>
                )
                return (
                  <aside
                    key={id}
                    className={styles.edge}
                    data-home-edge={id}
                    data-open={expanded}
                    onPointerEnter={(event) => {
                      if (
                        event.pointerType !== "mouse" ||
                        (event.target as Element).closest("dialog")
                      )
                        return
                      keyboardSide.current = null
                      clearTimeout(closeTimer.current)
                    }}
                    onPointerLeave={() => scheduleClose(id)}
                    onBlur={(event) => {
                      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
                      if ((event.relatedTarget as Element | null)?.closest("dialog")) return
                      if (!document.querySelector("dialog[open]")) pinned.current = false
                      scheduleClose(id)
                    }}
                  >
                    {href ? (
                      <Link
                        {...triggerProps}
                        href={resolveNavigationHref(href, blogHref)}
                        prefetch={expanded ? null : false}
                      >
                        {label}
                      </Link>
                    ) : (
                      <button
                        {...triggerProps}
                        type="button"
                        aria-label={`${expanded ? "收起" : "展开"}${name}`}
                        onClick={() => {
                          clear()
                          // Pointer focus may already have opened this preview.
                          if (pinned.current && expanded) close()
                          else {
                            pinned.current = true
                            setOpen(id)
                          }
                        }}
                      >
                        {label}
                      </button>
                    )}
                    <div
                      id={`home-${id}-panel`}
                      className={styles.preview}
                      data-home-preview={id}
                      data-open={expanded}
                      inert={!expanded}
                      aria-hidden={!expanded ? true : undefined}
                      onPointerDownCapture={(event) => {
                        if ((event.target as Element).closest("[data-edge-summary]"))
                          keyboardSide.current = null
                      }}
                      onKeyDownCapture={(event) => {
                        if (
                          (event.key === "Enter" || event.key === " ") &&
                          (event.target as Element).closest("[data-edge-summary]")
                        )
                          keyboardSide.current = id
                      }}
                    >
                      {href && preview ? (
                        <Link
                          href={resolveNavigationHref(href, blogHref)}
                          prefetch={false}
                          className={styles.previewLink}
                          data-edge-summary
                          aria-label={`进入${name}`}
                        >
                          <span className={styles.summaryArt}>
                            {expanded && (
                              <Image
                                src={preview}
                                alt={`${name}页面预览`}
                                fill
                                loading="eager"
                                placeholder="blur"
                                className="object-cover"
                                sizes="(max-width: 1023px) 216px, (max-width: 1440px) 21vw, 304px"
                              />
                            )}
                          </span>
                          <span className={styles.caption} aria-hidden="true">
                            <span className={`journal-title ${styles.label}`}>{name}</span>
                            <MoveRight size={24} strokeWidth={1.4} />
                          </span>
                        </Link>
                      ) : (
                        <div className={styles.contactPanel} data-edge-summary>
                          <span className={`journal-title ${styles.label}`}>联系</span>
                          <ProfileActions />
                        </div>
                      )}
                    </div>
                  </aside>
                )
              })}
            </nav>
          ))}
          <div className={styles.windowSill} data-home-sill>
            {showPhoto && (
              <Link
                href="/about"
                prefetch={false}
                className={styles.photo}
                data-home-photo
                title="关于阿"
                aria-label="从窗台照片进入关于页"
              >
                <Image
                  src={STUDIO_PRINT}
                  alt=""
                  width={460}
                  height={368}
                  unoptimized
                  onError={() => setShowPhoto(false)}
                />
              </Link>
            )}
            {navigation.enabled && navigation.sceneStatus !== "error" && (
              <div className={styles.sceneActions}>
                {navigation.sceneStatus === "ready" ? (
                  <>
                    <span className={styles.forecast} title="每天北京时间零点更新">
                      今日 · <output data-home-weather />
                    </span>
                    <button
                      type="button"
                      onClick={() => interact("water")}
                      title="也可以直接点击或拖过水面"
                    >
                      <Waves size={18} aria-hidden />
                      拨动湖水
                    </button>
                    <button
                      type="button"
                      onClick={() => interact("bird")}
                      title="试试把鼠标移近小鸟，再点点它"
                    >
                      <Feather size={17} aria-hidden />
                      逗逗小鸟
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-enter-scene
                    onClick={navigation.requestScene}
                    disabled={navigation.sceneStatus === "loading"}
                    aria-live="polite"
                  >
                    <Box size={17} aria-hidden />
                    {navigation.sceneStatus === "loading" ? "正在加载 3D…" : "开启 3D"}
                  </button>
                )}
              </div>
            )}
            <p className={styles.signature} data-home-ink="signature" aria-hidden="true">
              阿の宝藏之地
            </p>
            <div
              className={styles.musicDock}
              data-home-music
              data-home-ink="music"
              onPointerDownCapture={(event) => {
                if ((event.target as Element).closest('input[type="range"]')) setDraggingMusic(true)
              }}
            >
              <CloudPlayer dock className={styles.sillPlayer} />
              <LyricBar className={styles.lyrics} />
            </div>
            <a
              className={styles.artCredit}
              href="/home-river/NOTICE.txt"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="景观来源与许可：TheDailyNathan、Hike395，CC BY-SA 3.0，已改编"
            >
              景观来源
            </a>
          </div>
        </div>
      </main>
    </ToastProvider>
  )
}
