"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Check, ChevronUp, Volume2, VolumeX, X } from "lucide-react"
import { cabinAmbience } from "../lib/cabin-weather"
import { useMusic } from "./MusicProvider"
import styles from "../app/projects/room.module.css"

const clips = {
  water: ["/home-window/water.mp3", "/home-window/ripple.mp3"],
  bird: ["/home-window/bird.mp3", "/home-window/warble.mp3"],
  lamp: ["/projects-room/lamp.mp3"],
  coffee: ["/projects-room/coffee.mp3"],
  book: ["/projects-room/book.mp3"],
}

export type CabinSound = keyof typeof clips | "chime"
const nature = { leaves: "风过林梢", rain: "檐雨远雷", night: "夏夜蛙鸣", brook: "山涧流水" }
type Track = keyof typeof nature
type Choice = Track | "auto" | "off"

function preference(key: string, value?: string) {
  try {
    if (value !== undefined) localStorage.setItem(key, value)
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

// One struck glass shell. All inharmonic modes start together and decay
// independently. No audio file is requested for the bell.
function strike(ctx: AudioContext, output: GainNode) {
  const time = ctx.currentTime
  for (const [frequency, peak, duration] of [
    [1587, 0.047, 1.83],
    [2644, 0.018, 0.83],
    [4311, 0.009, 0.37],
    [6282, 0.004, 0.12],
  ]) {
    const mode = ctx.createOscillator()
    mode.frequency.value = frequency
    const decay = ctx.createGain()
    decay.gain.setValueAtTime(0, time)
    decay.gain.linearRampToValueAtTime(peak, time + 0.004)
    decay.gain.exponentialRampToValueAtTime(0.00001, time + duration)
    mode.connect(decay).connect(output)
    mode.start(time)
    mode.stop(time + duration + 0.01)
  }
}

// Both routes share one output. Cache short effects only. Leave the current
// loop running while the next environment loads.
export default function CabinSounds() {
  const { isPlaying } = useMusic()
  const [enabled, setEnabled] = useState(() => preference("home-sounds") !== "off")
  const [effects, setEffects] = useState(() => preference("cabin-effects") !== "off")
  const [choice, setChoice] = useState<Choice>(() => {
    const saved = preference("cabin-track")
    return saved && (saved === "off" || Object.hasOwn(nature, saved)) ? (saved as Choice) : "auto"
  })
  const [level, setLevel] = useState(() =>
    Math.min(100, Math.max(0, Number(preference("cabin-volume") ?? 45) || 0)),
  )
  const [environment, setEnvironment] = useState<Track>("leaves")
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [audio, setAudio] = useState<AudioContext | null>(null)
  const context = useRef<AudioContext | null>(null)
  const ambience = useRef<{
    source: AudioBufferSourceNode
    gain: GainNode
    filter: BiquadFilterNode
  } | null>(null)
  const effect = useRef<GainNode | null>(null)
  const track = choice === "auto" ? environment : choice
  const active = enabled && (effects || (track !== "off" && level > 0))
  const volume = isPlaying ? 0.32 : 1
  const effectVolume = useEffectEvent(() => volume)

  function unlock() {
    if (document.hidden || typeof AudioContext === "undefined") return
    try {
      if (!context.current) {
        context.current = new AudioContext()
        setAudio(context.current)
      }
      const ctx = context.current
      if (ctx.state === "suspended") void ctx.resume().catch(() => {})
    } catch {
      setFailed(true)
    }
  }

  // Calculate distance on the existing camera event, without rendering React
  // on each frame. Weather also changes while the camera is stationary.
  const mix = useEffectEvent(() => {
    const root = document.getElementById("app-scroll-root")
    const progress = Number(root?.dataset.homeProjectProgress ?? 0)
    const weather = root?.querySelector<HTMLElement>("[data-world-canvas]")?.dataset.weather ?? ""
    const next = cabinAmbience(weather, progress, Date.now())
    if (next !== environment) setEnvironment(next)
    const node = ambience.current?.gain
    const filter = ambience.current?.filter
    if (filter)
      filter.frequency.setTargetAtTime(
        18500 * Math.pow(0.128, Math.max(0, -progress)),
        filter.context.currentTime,
        0.19,
      )
    if (node) {
      const distance = 1 + 0.58 * Math.min(0, progress)
      node.gain.setTargetAtTime((level / 100) * volume * distance, node.context.currentTime, 0.17)
    }
    const fx = effect.current
    if (fx) fx.gain.setTargetAtTime(volume, fx.context.currentTime, 0.05)
  })
  useEffect(() => {
    const root = document.getElementById("app-scroll-root")
    const adjust = () => mix()
    const timer = window.setInterval(adjust, 60000)
    root?.addEventListener("home-project-frame", adjust)
    root?.addEventListener("cabin-weather", adjust)
    return () => {
      window.clearInterval(timer)
      root?.removeEventListener("home-project-frame", adjust)
      root?.removeEventListener("cabin-weather", adjust)
    }
  }, [])
  useEffect(() => {
    const frame = requestAnimationFrame(() => mix())
    return () => cancelAnimationFrame(frame)
  }, [level, volume])

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const { signal } = controller
    function gesture(event: Event) {
      if (event.target instanceof Element && event.target.closest("[data-cabin-audio]")) return
      if (event instanceof PointerEvent && event.button !== 0) return
      if (
        event instanceof KeyboardEvent &&
        (event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.repeat ||
          ["Tab", "Escape", "Shift"].includes(event.key))
      )
        return
      if (context.current?.state !== "running") unlock()
    }
    function visibility() {
      const ctx = context.current
      if (!ctx) return
      if (document.hidden) void ctx.suspend().catch(() => {})
      else {
        mix()
        unlock()
      }
    }
    for (const event of ["pointerdown", "pointerup", "keydown", "click"])
      window.addEventListener(event, gesture, { signal, capture: true })
    document.addEventListener("visibilitychange", visibility, { signal })
    // The visitor may already have used the opening screen before assets finished.
    if (navigator.userActivation?.hasBeenActive)
      queueMicrotask(() => {
        if (!signal.aborted) unlock()
      })
    return () => {
      controller.abort()
      void context.current?.close()
      context.current = null
      ambience.current = null
      effect.current = null
    }
  }, [active])

  const loop = active && level > 0 && track !== "off" ? track : null
  useEffect(() => {
    function fade() {
      const prev = ambience.current
      if (!prev) return
      const now = prev.gain.context.currentTime
      prev.gain.gain.setTargetAtTime(0, now, 0.1)
      prev.source.stop(now + 0.6)
      ambience.current = null
    }
    if (!loop) {
      fade()
      return
    }
    if (!audio || audio !== context.current) return
    const controller = new AbortController()
    const { signal } = controller
    async function start(ctx: AudioContext) {
      const response = await fetch(`/home-window/${loop}.mp3`, { signal })
      if (!response.ok) throw Error("Ambience unavailable")
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
      if (signal.aborted) return
      const source = ctx.createBufferSource()
      const gain = ctx.createGain()
      source.buffer = buffer
      source.loop = true
      gain.gain.value = 0
      const filter = ctx.createBiquadFilter()
      filter.type = "lowpass"
      filter.Q.value = -3
      filter.frequency.value = 18500
      source.connect(filter).connect(gain).connect(ctx.destination)
      source.start()
      fade()
      ambience.current = { source, gain, filter }
      mix()
      setFailed(false)
    }
    void start(audio).catch(() => {
      if (signal.aborted) return
      fade()
      setFailed(true)
    })
    return () => controller.abort()
  }, [audio, loop, retry])

  // A gust moves the paper and rings the same bell the visitor can touch.
  // Wait for a permitted audio session and stay quiet over music or reading.
  useEffect(() => {
    if (
      !enabled ||
      !effects ||
      !audio ||
      audio !== context.current ||
      choice !== "auto" ||
      !level ||
      isPlaying
    )
      return
    const root = document.getElementById("app-scroll-root")
    let timer: number
    function breeze() {
      if (
        !document.hidden &&
        audio?.state === "running" &&
        root?.dataset.homeProjectStage === "window" &&
        !document.querySelector(
          'dialog[open],[popover]:popover-open,[data-home-preview][data-open="true"]',
        )
      ) {
        root.dispatchEvent(new CustomEvent("home-interact", { detail: "chime" }))
      }
      timer = window.setTimeout(breeze, 48000 + Math.random() * 46000)
    }
    timer = window.setTimeout(breeze, 12000)
    return () => window.clearTimeout(timer)
  }, [enabled, effects, audio, choice, level, isPlaying])

  useEffect(() => {
    if (!enabled || !effects || typeof AudioContext === "undefined") return
    const controller = new AbortController()
    const { signal } = controller
    let latest: CustomEvent<CabinSound> | undefined
    let source: AudioBufferSourceNode | undefined
    let bell: GainNode | undefined
    let lastStrike = -Infinity
    const buffers = new Map<string, Promise<AudioBuffer>>()
    const next = new Map<CabinSound, number>()
    async function play(event: Event) {
      if (!(event instanceof CustomEvent) || document.hidden) return
      const name: CabinSound = event.detail
      if (name === "chime") {
        if (event.timeStamp - lastStrike < 480) return
        unlock()
        const ctx = context.current
        if (!ctx) return
        lastStrike = event.timeStamp
        if (!bell) {
          bell = ctx.createGain()
          bell.connect(ctx.destination)
        }
        bell.gain.value = effectVolume()
        strike(ctx, bell)
        return
      }
      if (typeof name !== "string" || !Object.hasOwn(clips, name)) return
      if (latest?.detail === name && event.timeStamp - latest.timeStamp < 300) return
      latest = event
      const index = next.get(name) ?? 0
      const url = clips[name][index]
      unlock()
      const ctx = context.current
      if (!ctx) return
      try {
        let buffer = buffers.get(url)
        if (!buffer) {
          buffer = fetch(url, { signal }).then(async (response) => {
            if (!response.ok) throw Error("Effect unavailable")
            return ctx.decodeAudioData(await response.arrayBuffer())
          })
          buffers.set(url, buffer)
        }
        const clip = await buffer
        if (signal.aborted || document.hidden || latest !== event) return
        if (source && effect.current) {
          effect.current.gain.setTargetAtTime(0, ctx.currentTime, 0.025)
          source.stop(ctx.currentTime + 0.12)
        }
        source = ctx.createBufferSource()
        source.buffer = clip
        const gain = ctx.createGain()
        gain.gain.value = effectVolume()
        effect.current = gain
        source.connect(gain).connect(ctx.destination)
        source.start()
        next.set(name, (index + 1) % clips[name].length)
      } catch {
        buffers.delete(url)
      }
    }
    document.getElementById("app-scroll-root")?.addEventListener("home-sound", play, { signal })
    return () => {
      controller.abort()
      bell?.disconnect()
      if (context.current) source?.stop()
      effect.current = null
    }
  }, [enabled, effects])

  if (typeof AudioContext === "undefined") return null
  const Icon = active ? Volume2 : VolumeX
  const label = active ? "静音" : "开启场景声音"
  function choose(value: Choice, restoreLevel = true) {
    setChoice(value)
    preference("cabin-track", value)
    setFailed(false)
    if (value !== "off") {
      if (failed) setRetry((r) => r + 1)
      if (!level && restoreLevel) {
        setLevel(45)
        preference("cabin-volume", "45")
      }
      setEnabled(true)
      preference("home-sounds", "on")
      unlock()
    }
  }
  return (
    <div className={styles.sound} data-cabin-audio data-home-project-controls>
      <button
        type="button"
        title={label}
        aria-label={label}
        onClick={() => {
          setEnabled(!active)
          preference("home-sounds", active ? "off" : "on")
          if (!active) {
            if (!effects && (!level || track === "off")) choose("auto")
            unlock()
          }
        }}
      >
        <Icon size={18} aria-hidden />
      </button>
      <button type="button" title="声音设置" aria-label="声音设置" popoverTarget="cabin-sound">
        <ChevronUp size={15} aria-hidden />
      </button>
      <div
        id="cabin-sound"
        className={styles.soundPanel}
        popover="auto"
        role="group"
        aria-label="声音设置"
      >
        <div>
          <strong>窗外</strong>
          <button
            type="button"
            aria-label="关闭声音设置"
            popoverTarget="cabin-sound"
            popoverTargetAction="hide"
          >
            <X size={16} />
          </button>
        </div>
        {(["auto", ...Object.keys(nature), "off"] as Choice[]).map((value) => (
          <button
            type="button"
            key={value}
            aria-label={value === "auto" ? "随景" : undefined}
            aria-pressed={choice === value}
            onClick={() => choose(value)}
          >
            {value === "auto" ? "随景" : value === "off" ? "关闭自然声" : nature[value]}
            {value === "auto" && <small>{nature[environment]}</small>}
            {choice === value && <Check size={15} aria-hidden />}
          </button>
        ))}
        {failed && loop && (
          <button
            type="button"
            onClick={() => {
              unlock()
              setRetry((r) => r + 1)
            }}
          >
            未能播放 · 重试
          </button>
        )}
        <label>
          音量
          <input
            type="range"
            min="0"
            max="100"
            value={level}
            aria-label="自然声音量"
            onChange={(e) => {
              setLevel(Number(e.target.value))
              preference("cabin-volume", e.target.value)
              if (Number(e.target.value) > 0) choose(choice === "off" ? "auto" : choice, false)
            }}
          />
        </label>
        <button
          type="button"
          aria-pressed={effects}
          onClick={() => {
            setEffects(!effects)
            preference("cabin-effects", effects ? "off" : "on")
            if (!effects) {
              setEnabled(true)
              preference("home-sounds", "on")
              unlock()
            }
          }}
        >
          互动音效{effects && <Check size={15} aria-hidden />}
        </button>
      </div>
    </div>
  )
}
