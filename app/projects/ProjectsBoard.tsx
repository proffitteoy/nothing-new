"use client"

import Link from "next/link"
import { useEffect, useRef } from "react"
import {
  ArrowUpRight,
  Headphones,
  List,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  Rotate3D,
  X,
} from "lucide-react"
import { useMusic } from "../../components/MusicProvider"
import CabinSounds from "../../components/CabinSounds"
import { useHomeProjectState } from "../../components/HomeProjectNavigation"
import { projects, type RoomTarget } from "./projects"
import { sampleSpectralFamily, spectralParameterAt } from "../../lib/spectral-field"
import styles from "./room.module.css"

// A frozen sample of the site's spectral family: artwork only, with no new render loop.
const archiveCurves = Array.from({ length: 3 }, (_, index) =>
  Array.from({ length: 160 }, (_, step) => {
    const point = sampleSpectralFamily(spectralParameterAt(index + 8), step * 0.07, 2)
    return `${step ? "L" : "M"}${(158 + point.x * 140).toFixed(2)},${(84 + point.y * 96).toFixed(2)}`
  }).join(" "),
)

export default function ProjectsBoard() {
  const { sceneStatus, mode, setFreeView, returnWindow, requestScene, choose, panelOpen } =
    useHomeProjectState()
  const status = sceneStatus === "idle" ? "loading" : sceneStatus
  const free = mode === "free"
  useEffect(() => {
    if (!free || panelOpen) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      returnWindow(350)
    }
    window.addEventListener("keydown", escape)
    return () => window.removeEventListener("keydown", escape)
  }, [free, panelOpen, returnWindow])

  return (
    <main data-page-palette="projects" className={styles.page}>
      <section className={styles.stage} aria-labelledby="study-title" data-room-status={status}>
        <h1 id="study-title" className="sr-only">
          研究小屋
        </h1>
        <picture className={styles.poster} data-visible={status !== "ready"}>
          <source media="(max-width: 767px)" srcSet="/projects-room/mobile.webp" />
          <img
            src="/projects-room/day.webp"
            width={1440}
            height={1000}
            alt="自然窗光照亮胡桃木工作桌，两块副屏向内倾斜，右后方是研究白板，两侧延伸着书籍与阅读角。"
            fetchPriority="high"
          />
        </picture>
        {status === "error" && (
          <div className={styles.toolbar}>
            <details open className={styles.directory}>
              <summary className={styles.directoryToggle}>
                <List size={16} /> 项目目录 <span>{String(projects.length).padStart(2, "0")}</span>
              </summary>
              <div className={styles.directoryBody}>
                {[false, true].map((contribution) => (
                  <section
                    key={String(contribution)}
                    aria-label={contribution ? "开源贡献" : "代表作品"}
                  >
                    <h2>{contribution ? "02 / 开源贡献" : "01 / 代表作品"}</h2>
                    {projects
                      .filter((project) => project.contribution === contribution)
                      .map((project) => (
                        <article className={styles.directoryRow} key={project.id}>
                          <button type="button" onClick={() => choose(project.id)}>
                            <strong>{project.label}</strong>
                            <small>{project.object}</small>
                          </button>
                          <a
                            href={project.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${project.name} GitHub 仓库`}
                          >
                            <ArrowUpRight size={17} />
                          </a>
                          <p>{project.description}</p>
                        </article>
                      ))}
                  </section>
                ))}
                <div className={styles.directoryLife}>
                  <Link href="/blog">笔记</Link>
                  <button type="button" onClick={() => choose("headphones")}>
                    音乐
                  </button>
                  <Link href="/anime">番剧</Link>
                </div>
              </div>
            </details>
            <button type="button" className={styles.staticButton} onClick={requestScene}>
              进入 3D
            </button>
          </div>
        )}
        {status === "ready" ? (
          <div className={styles.sceneTools} data-home-project-controls>
            <CabinSounds disabled={panelOpen} />
            <button
              type="button"
              disabled={panelOpen}
              aria-pressed={free}
              onClick={() => (free ? returnWindow(350) : setFreeView(true))}
            >
              <Rotate3D size={15} />
              <span>{free ? "结束自由查看" : "自由查看"}</span>
            </button>
          </div>
        ) : (
          <p className={styles.hint} role="status">
            {status === "loading" ? (
              <>
                <LoaderCircle size={15} className={styles.spinner} /> 正在加载小屋…
              </>
            ) : (
              "小屋暂未加载，项目目录仍可浏览。"
            )}
          </p>
        )}
      </section>
    </main>
  )
}

// The same panel can open while the camera is turning, before /projects mounts.
export function RoomDetail({ target, closePanel }: { target: RoomTarget; closePanel: () => void }) {
  const { currentSong, isPlaying, togglePlay, musicStatus, retryMusic, initializeMusic } =
    useMusic()
  const selected = projects.find((project) => project.id === target)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (target === "headphones") initializeMusic()
    panel.current?.focus({ preventScroll: true })
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        closePanel()
      }
    }
    window.addEventListener("keydown", escape)
    return () => window.removeEventListener("keydown", escape)
  }, [target, initializeMusic, closePanel])
  return (
    <aside
      ref={panel}
      className={styles.panel}
      role="dialog"
      aria-modal="false"
      aria-labelledby="room-detail-title"
      tabIndex={-1}
    >
      <button type="button" className={styles.close} onClick={closePanel} aria-label="关闭详情">
        <X size={20} />
      </button>
      {selected ? (
        <>
          <p className={styles.eyebrow}>{selected.contribution ? "开源协作" : "项目"}</p>
          <div className={styles.detailIllustration} aria-hidden="true">
            <svg className={styles.archiveMotif} viewBox="0 0 320 168" fill="none">
              {archiveCurves.map((path, index) => (
                <path key={index} d={path} />
              ))}
            </svg>
            <span>{String(projects.indexOf(selected) + 1).padStart(2, "0")}</span>
            <small>{selected.object}</small>
          </div>
          <p className={styles.category}>{selected.category}</p>
          <h2 id="room-detail-title">{selected.name}</h2>
          <p className={styles.description}>{selected.description}</p>
          <ul className={styles.tags} aria-label="技术标签">
            {selected.tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
          {selected.contribution && (
            <p className={styles.contributionNote}>
              这里记录我参与的工作，完整项目由上游社区维护。
            </p>
          )}
          <a
            className={styles.primaryLink}
            href={selected.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {selected.contribution ? "查看上游仓库" : "打开项目仓库"}
            <ArrowUpRight size={17} />
          </a>
          <p className={styles.panelFoot}>窗边的一项工作 · 持续记录中</p>
        </>
      ) : (
        <>
          <p className={styles.eyebrow}>日常</p>
          <div className={styles.detailIllustration} aria-hidden="true">
            <Headphones size={58} strokeWidth={1} />
          </div>
          <h2 id="room-detail-title">桌边的音乐</h2>
          <p className={styles.description}>
            {musicStatus === "loading"
              ? "正在加载音乐…"
              : musicStatus === "error"
                ? "音乐暂时无法加载"
                : currentSong?.title || "暂无可播放音乐"}
          </p>
          {musicStatus === "ready" && currentSong?.artist && (
            <p className={styles.category}>{currentSong.artist}</p>
          )}
          {musicStatus === "ready" && (
            <button type="button" className={styles.primaryLink} onClick={togglePlay}>
              {isPlaying ? <Pause size={17} /> : <Play size={17} />}
              {isPlaying ? "暂停播放" : "继续播放"}
            </button>
          )}
          {(musicStatus === "error" || musicStatus === "empty") && (
            <button type="button" className={styles.primaryLink} onClick={retryMusic}>
              <RotateCcw size={17} /> 重试
            </button>
          )}
        </>
      )}
    </aside>
  )
}
