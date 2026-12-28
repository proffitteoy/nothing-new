"use client"

import Link from "next/link"
import { useEffect, useRef } from "react"
import {
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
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
import { useHomeProjectState } from "../../components/HomeProjectContext"
import { projects, type ProjectId, type RoomTarget } from "./projects"
import styles from "./room.module.css"

// Small, symbolic studies of the six subjects, not measurements or project data.
function ProjectSketch({ id }: { id: ProjectId }) {
  return (
    <svg viewBox="0 0 220 144" fill="none" className={styles.archiveMotif} aria-hidden>
      {id === "rumor" && (
        <>
          <path d="M30 68Q65 68 86 27L143 14M86 27L141 48 189 32M30 68L102 84 141 48M102 84L158 94 192 73M30 68Q63 110 79 118L158 94 189 122" />
          {[
            [30, 68],
            [86, 27],
            [143, 14],
            [141, 48],
            [189, 32],
            [102, 84],
            [158, 94],
            [192, 73],
            [79, 118],
            [189, 122],
          ].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i === 0 ? 9 : 5} />
          ))}
        </>
      )}
      {id === "topp" && (
        <>
          <path strokeDasharray="3 4" d="M37 128 157 8M37 8V128H200" />
          {[
            [56, 56, 76, 44],
            [50, 100, 59, 91],
            [112, 28, 127, 19],
            [84, 69, 98, 55],
            [74, 24, 88, 25],
            [110, 47, 115, 42],
          ].map(([x, y, a, b], i) => (
            <g key={i}>
              <path d={`M${x} ${y}L${a} ${b}`} />
              <circle cx={x} cy={y} r="4.5" />
              <rect x={a - 4} y={b - 4} width="8" height="8" />
            </g>
          ))}
        </>
      )}
      {id === "iris" && (
        <>
          <rect x="36" y="23" width="152" height="99" rx="6" />
          <path d="M36 44H188M52 60 62 69 52 78M68 78H85M52 98H105" />
          {[51, 61, 71].map((x) => (
            <circle key={x} cx={x} cy="34" r="1.8" />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <ellipse
              key={i}
              rx="29"
              ry="11"
              cx="145"
              cy="82"
              transform={`rotate(${30 * i} 145 82)`}
            />
          ))}
        </>
      )}
      {id === "competitions" && (
        <>
          <path d="M23 121H196M38 121V84H83V54H131V98H181V121M83 84V121M131 98V121" />
          <path d="M106 8 111 19 124 20 114 29 117 41 106 35 95 41 98 29 88 20 101 19Z" />
          <circle cx="60" cy="66" r="8" />
          <circle cx="155" cy="80" r="8" />
        </>
      )}
      {id === "gudhi" && (
        <>
          <path d="M29 88 64 31 123 17 185 58 170 120 94 125Z M29 88 94 54 64 31M94 54 123 17 150 66 185 58M150 66 116 101 170 120M116 101 94 125 94 54 150 66M29 88 116 101" />
          {[
            [29, 88],
            [64, 31],
            [123, 17],
            [185, 58],
            [170, 120],
            [94, 125],
            [94, 54],
            [150, 66],
            [116, 101],
          ].map(([x, y]) => (
            <circle key={x + "-" + y} cx={x} cy={y} r="4.7" />
          ))}
        </>
      )}
      {id === "animeko" && (
        <>
          {Array.from({ length: 49 }, (_, i) => (
            <rect
              key={i}
              width="9"
              height="9"
              x={28 + (i % 7) * 12}
              y={31 + Math.floor(i / 7) * 12}
              opacity={0.19 + 0.74 * Math.sin(i * 0.5) ** 2}
            />
          ))}
          <path d="M122 26V118M137 38 191 56M137 106 191 88M137 38 191 88M137 72 191 56M137 72 191 88M137 106 191 56" />
          {[38, 72, 106].map((y) => (
            <circle key={y} cx="137" cy={y} r="6" />
          ))}
          {[56, 88].map((y) => (
            <circle key={y} cx="191" cy={y} r="6" />
          ))}
        </>
      )}
    </svg>
  )
}

export default function ProjectsBoard() {
  const {
    sceneStatus,
    roomStatus,
    mode,
    setFreeView,
    returnWindow,
    requestScene,
    choose,
    panelOpen,
  } = useHomeProjectState()
  const status = sceneStatus === "error" ? "error" : roomStatus === "idle" ? "loading" : roomStatus
  const free = mode === "free"
  useEffect(() => {
    function openProject() {
      if (!location.hash.startsWith("#project=")) return
      const selected = projects.find((project) => location.hash === "#project=" + project.id)
      if (selected) choose(selected.id)
    }
    openProject()
    window.addEventListener("hashchange", openProject)
    return () => window.removeEventListener("hashchange", openProject)
  }, [choose])
  useEffect(() => {
    if (!free || panelOpen) return
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector("[popover]:popover-open,dialog[open]")
      )
        return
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
        {status === "error" && (
          <picture className={styles.poster}>
            <source media="(max-width: 767px)" srcSet="/projects-room/mobile.webp" />
            <img
              src="/projects-room/day.webp"
              width={1440}
              height={1000}
              alt="自然窗光照亮胡桃木工作桌，两块副屏向内倾斜，右后方是研究白板，两侧延伸着书籍与阅读角。"
              fetchPriority="high"
            />
          </picture>
        )}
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
            <button
              type="button"
              disabled={panelOpen}
              aria-label={free ? "结束自由查看" : "自由查看"}
              title={free ? "结束自由查看" : "自由查看"}
              aria-pressed={free}
              onClick={() => (free ? returnWindow(350) : setFreeView(true))}
            >
              <Rotate3D size={20} aria-hidden />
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
  const { choose } = useHomeProjectState()
  const panel = useRef<HTMLDialogElement>(null)
  const index = selected ? projects.indexOf(selected) : -1
  function flip(delta: number) {
    if (!selected) return
    const next = projects[(index + delta + projects.length) % projects.length]
    if (location.hash.startsWith("#project=")) history.replaceState(null, "", "#project=" + next.id)
    choose(next.id)
  }
  useEffect(() => {
    if (target === "headphones") initializeMusic()
    const sheet = panel.current
    if (!sheet) return
    if (!sheet.open) sheet.showModal()
    sheet.scrollTop = 0
    sheet.focus({ preventScroll: true })
  }, [target, initializeMusic])
  return (
    <dialog
      ref={panel}
      className={styles.panel}
      aria-labelledby="room-detail-title"
      onCancel={(event) => {
        event.preventDefault()
        closePanel()
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        const r = event.currentTarget.getBoundingClientRect()
        if (
          event.clientX < r.left ||
          event.clientX > r.right ||
          event.clientY < r.top ||
          event.clientY > r.bottom
        )
          closePanel()
      }}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return
        if (selected && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
          event.preventDefault()
          flip(event.key === "ArrowLeft" ? -1 : 1)
        }
      }}
    >
      <div className={styles.eyebrow}>
        {selected ? (selected.contribution ? "开源协作" : "代表作品") : "日常"}
        {selected && <span>{selected.object}</span>}
        <button type="button" className={styles.close} onClick={closePanel} aria-label="关闭详情">
          <X size={20} />
        </button>
      </div>
      {selected ? (
        <>
          <div className={styles.detailIllustration} aria-hidden="true">
            <span>{String(index + 1).padStart(2, "0")}</span>
            <ProjectSketch id={selected.id} />
            <small>{selected.label}</small>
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
          <nav className={styles.panelFoot} aria-label="切换项目">
            <button type="button" aria-label="上一个项目" onClick={() => flip(-1)}>
              <ArrowLeft size={17} />
              上一项
            </button>
            <span>
              {index + 1} / {projects.length}
            </span>
            <button type="button" aria-label="下一个项目" onClick={() => flip(1)}>
              下一项
              <ArrowRight size={17} />
            </button>
          </nav>
        </>
      ) : (
        <>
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
    </dialog>
  )
}
