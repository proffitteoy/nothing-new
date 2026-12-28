"use client"

import { createContext, useContext, useSyncExternalStore } from "react"
import type { RoomTarget } from "../app/projects/projects"
import { isMobileHomeClient } from "../lib/home-scene"

const subscribe = () => () => {}
const clientDevice = () => (isMobileHomeClient() ? "mobile" : "desktop")
export function useHomeDevice() {
  return useSyncExternalStore<"mobile" | "desktop" | null>(subscribe, clientDevice, () => null)
}

// Navigation owns the state. Lazy scene and panel chunks only consume it.
export type Mode = "narrative" | "free" | "returning"
export type SceneStatus = "idle" | "loading" | "ready" | "error"
const noop = () => {}
export const HomeProjectContext = createContext({
  enabled: false,
  progress: { current: 0 },
  riverStatus: { current: "idle" as SceneStatus },
  mode: "narrative" as Mode,
  setFreeView: noop as (free: boolean) => void,
  returnWindow: noop as (delay?: number) => void,
  sceneStatus: "idle" as SceneStatus,
  roomStatus: "idle" as SceneStatus,
  requestScene: noop,
  choose: noop as (id: RoomTarget) => void,
  panelOpen: false,
})
export const useHomeProjectState = () => useContext(HomeProjectContext)
