"use client"

import Image from "next/image"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { homeWindowProjection, HOME_LAKE, HOME_ROOM } from "../lib/home-scene"
import { sceneImageUrl } from "../lib/scene-preload"
import { useHomeProjectState } from "./HomeProjectContext"
import styles from "./HomeScene.module.css"

// The native links and the renderer share one projection. Only WebGL failure
// mounts the image fallback. Decoded textures can't signal a drawn frame.
export default function HomeScenePoster() {
  const { sceneStatus } = useHomeProjectState()
  const fallback = sceneStatus === "error"
  const artwork = useRef<HTMLDivElement>(null)
  const [posterStatus, setPosterStatus] = useState<"loading" | "ready" | "error">("loading")
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!fallback) return
    let active = true
    const finish = (status: "ready" | "error") => {
      if (!active) return
      active = false
      window.clearTimeout(timeout)
      setPosterStatus(status)
    }
    const timeout = window.setTimeout(() => finish("error"), 15000)
    const images = Array.from(artwork.current?.querySelectorAll("img") ?? [])
    // The poster may be hidden by the startup CSS. Visibility is not evidence
    // that its two images have downloaded or decoded.
    void Promise.all(images.map((image) => image.decode())).then(
      () => finish(images.length === 2 ? "ready" : "error"),
      () => finish("error"),
    )
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [retry, fallback])
  const status = fallback ? posterStatus : sceneStatus === "ready" ? "ready" : "loading"
  // Release the overlay in the same paint that exposes the live scene.
  useLayoutEffect(() => {
    if (status !== "loading") window.dispatchEvent(new Event("home-artwork-change"))
  }, [status])
  useEffect(() => {
    const stage = artwork.current?.closest<HTMLElement>("[data-home-scene]")
    if (!stage) return
    const viewport = document.getElementById("app-scroll-root")
    const resize = () => {
      const width = viewport?.clientWidth ?? innerWidth
      const height = viewport?.clientHeight ?? innerHeight
      const view = homeWindowProjection(width, height)
      stage.style.setProperty("--home-viewport-width", `${width}px`)
      stage.style.setProperty("--room-x", `${view.room.x}px`)
      stage.style.setProperty("--room-y", `${view.room.y}px`)
      stage.style.setProperty("--room-width", `${view.room.width}px`)
      stage.style.setProperty("--room-height", `${view.room.height}px`)
      stage.style.setProperty("--view-x", `${view.opening.x}px`)
      stage.style.setProperty("--view-y", `${view.opening.y}px`)
      stage.style.setProperty("--view-width", `${view.opening.width}px`)
      stage.style.setProperty("--view-height", `${view.opening.height}px`)
      const frameScale = view.room.width / HOME_ROOM.width
      const [frameX, , frameWidth] = HOME_ROOM.frame
      const [openingX, , openingWidth] = HOME_ROOM.opening
      stage.style.setProperty(
        "--left-rail",
        `${view.room.x + ((frameX + openingX) / 2) * frameScale}px`,
      )
      stage.style.setProperty(
        "--right-rail",
        `${width - (view.room.x + ((frameX + frameWidth + openingX + openingWidth) / 2) * frameScale)}px`,
      )
      const [x, y, w, h] = HOME_LAKE.crop
      const panoramaWidth = view.lake.width / w
      const panoramaHeight = view.lake.height / h
      stage.style.setProperty("--lake-x", `${view.lake.x - view.opening.x - x * panoramaWidth}px`)
      stage.style.setProperty("--lake-y", `${view.lake.y - view.opening.y - y * panoramaHeight}px`)
      stage.style.setProperty("--lake-width", `${panoramaWidth}px`)
      stage.style.setProperty("--lake-height", `${panoramaHeight}px`)
      stage.style.setProperty(
        "--music-y",
        `${view.room.y + (view.room.height * HOME_ROOM.sillCenterY) / HOME_ROOM.height}px`,
      )
    }
    resize()
    const observer = new ResizeObserver(resize)
    if (viewport) observer.observe(viewport)
    window.addEventListener("resize", resize)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", resize)
    }
  }, [])
  return (
    <div
      ref={artwork}
      className={styles.poster}
      hidden={sceneStatus === "ready"}
      data-home-artwork={status}
      data-home-artwork-kind={fallback ? "static-fallback" : "scene"}
    >
      {fallback ? (
        <>
          <div className={styles.windowViewport} data-home-viewport>
            <Image
              className={styles.landscapeImage}
              src={sceneImageUrl(`/home-window/${HOME_LAKE.image}`, retry)}
              width={2172}
              height={724}
              crossOrigin="anonymous"
              loading="eager"
              alt="蓝天下的雪山与湖水"
              fetchPriority="high"
              unoptimized
              sizes="100vw"
            />
          </div>
          <Image
            className={styles.roomImage}
            data-home-room
            src={sceneImageUrl(`/home-window/${HOME_ROOM.image}`, retry)}
            width={HOME_ROOM.width}
            height={HOME_ROOM.height}
            crossOrigin="anonymous"
            loading="eager"
            alt="从明亮室内透过浅木观景窗望向山湖"
            fetchPriority="high"
            unoptimized
            sizes="100vw"
          />
          {posterStatus === "error" && (
            <div className={styles.artworkError} role="status">
              暂时无法显示窗景。
              <button
                type="button"
                onClick={() => {
                  setPosterStatus("loading")
                  setRetry((value) => value + 1)
                }}
              >
                重新加载图片
              </button>
            </div>
          )}
        </>
      ) : (
        <span className={styles.loading} role="status">
          正在绘制窗景…
        </span>
      )}
    </div>
  )
}
