"use client"

import { useCallback, useState, useSyncExternalStore } from "react"

export type ImageListKind = "anime" | "chatter"

export type ImageLoadingEnvironment = {
  desktop: boolean
  saveData?: boolean
  effectiveType?: string
}

export type ImageLoadingPolicy = {
  immediateBudget: number
  nearViewportMarginPx: number
}

export type MusicCoverSize = 128 | 256

const NETEASE_MUSIC_IMAGE_HOST = /(^|\.)music\.126\.net$/i

function musicCoverUrl(src: string) {
  if (src.startsWith("/")) return null
  try {
    const url = new URL(src)
    return /^https?:$/.test(url.protocol) && NETEASE_MUSIC_IMAGE_HOST.test(url.hostname)
      ? url
      : null
  } catch {
    return null
  }
}

export function isNeteaseMusicCoverUrl(src: string) {
  return musicCoverUrl(src) !== null
}

export function getSizedMusicCoverUrl(src: string, size: MusicCoverSize) {
  const url = musicCoverUrl(src)
  if (!url) return src
  url.searchParams.set("param", `${size}y${size}`)
  return url.toString()
}

export function getImageLoadingPolicy(
  kind: ImageListKind,
  environment: ImageLoadingEnvironment,
): ImageLoadingPolicy {
  const constrained =
    environment.saveData || /^(?:slow-)?2g$/i.test(environment.effectiveType?.trim() ?? "")
  if (constrained) return { immediateBudget: kind === "chatter" ? 1 : 2, nearViewportMarginPx: 0 }
  return {
    immediateBudget: kind === "chatter" ? 2 : environment.desktop ? 6 : 4,
    nearViewportMarginPx: environment.desktop ? 320 : 256,
  }
}

type NavigatorWithConnection = Navigator & {
  connection?: EventTarget & {
    effectiveType?: string
    saveData?: boolean
    downlink?: number
    rtt?: number
  }
}

const DESKTOP_QUERY = "(min-width: 1024px)"
const SERVER_SNAPSHOT = "mobile|normal|"

export function getConnection() {
  try {
    return (navigator as NavigatorWithConnection).connection
  } catch {
    return undefined
  }
}

function getSnapshot() {
  if (typeof window === "undefined") return SERVER_SNAPSHOT
  const connection = getConnection()
  return [
    window.matchMedia?.(DESKTOP_QUERY)?.matches ? "desktop" : "mobile",
    connection?.saveData ? "save-data" : "normal",
    connection?.effectiveType ?? "",
  ].join("|")
}

function subscribe(onChange: () => void) {
  const media = window.matchMedia?.(DESKTOP_QUERY)
  const connection = getConnection()
  const modern =
    typeof media?.addEventListener === "function" &&
    typeof media?.removeEventListener === "function"
  const legacy =
    typeof media?.addListener === "function" && typeof media?.removeListener === "function"
  if (modern) media.addEventListener("change", onChange)
  else if (legacy) media.addListener(onChange)
  const network =
    typeof connection?.addEventListener === "function" &&
    typeof connection?.removeEventListener === "function"
  if (network) connection.addEventListener("change", onChange)
  return () => {
    if (modern) media.removeEventListener("change", onChange)
    else if (legacy) media.removeListener(onChange)
    if (network) connection.removeEventListener("change", onChange)
  }
}

export function useImageLoadingPolicy(kind: ImageListKind) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SNAPSHOT)
  const [viewport, dataMode, effectiveType] = snapshot.split("|")
  return getImageLoadingPolicy(kind, {
    desktop: viewport === "desktop",
    saveData: dataMode === "save-data",
    effectiveType,
  })
}

export function useNearViewport<T extends Element>(
  immediate: boolean,
  nearViewportMarginPx: number,
) {
  const [nearViewport, setNearViewport] = useState(immediate)

  // Budget/hash changes may promote a mounted card; keep that admission permanent.
  if (immediate && !nearViewport) setNearViewport(true)

  const elementRef = useCallback(
    (element: T | null) => {
      if (!element || immediate || nearViewport) return
      let active = true
      let observer: IntersectionObserver | undefined
      try {
        observer = new IntersectionObserver(
          (entries) => {
            if (active && entries.some((entry) => entry.isIntersecting)) {
              setNearViewport(true)
              observer?.disconnect()
            }
          },
          { rootMargin: nearViewportMarginPx + "px 0px" },
        )
        observer.observe(element)
        return () => {
          active = false
          observer?.disconnect()
        }
      } catch {
        observer?.disconnect()
        const timer = window.setTimeout(() => setNearViewport(true), 0)
        return () => window.clearTimeout(timer)
      }
    },
    [immediate, nearViewport, nearViewportMarginPx],
  )

  return {
    elementRef,
    shouldLoad: immediate || nearViewport,
  }
}
