"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Square, Volume2, VolumeX, Wind } from "lucide-react"
import { useMusic } from "./MusicProvider"

const clips = {
  water: ["/home-window/water.mp3", "/home-window/ripple.mp3"],
  bird: ["/home-window/bird.mp3", "/home-window/warble.mp3"],
  lamp: ["/projects-room/lamp.mp3"],
  coffee: ["/projects-room/coffee.mp3"],
  book: ["/projects-room/book.mp3"],
}

export type CabinSound = keyof typeof clips

const nature = {
  leaves: "风过林梢",
  rain: "檐雨远雷",
  night: "夏夜蛙鸣",
  brook: "山涧流水",
}

// The window and study share the same mounted scene, so a walk between them
// keeps the loop at its current position. Reading pages unmount it.
export function NatureSounds() {
  const { isPlaying } = useMusic()
  const [track, setTrack] = useState("")
  const [status, setStatus] = useState<"idle" | "loading" | "playing" | "error">("idle")
  const context = useRef<AudioContext | null>(null)
  const output = useRef<GainNode | null>(null)
  const volume = isPlaying ? 0.16 : 0.5
  const currentVolume = useEffectEvent(() => volume)

  useEffect(() => {
    const node = output.current
    if (node) node.gain.setTargetAtTime(volume, node.context.currentTime, 0.12)
  }, [volume])

  useEffect(() => {
    const audio = context.current
    if (!audio) return
    if (!track) {
      // Let the fade finish, but don't leave an idle output device running.
      const timer = window.setTimeout(() => {
        void audio.close()
        context.current = null
      }, 400)
      return () => window.clearTimeout(timer)
    }
    const controller = new AbortController()
    const { signal } = controller
    const source = audio.createBufferSource()
    const gain = audio.createGain()
    async function start(ctx: AudioContext) {
      if (ctx.state === "suspended") await ctx.resume()
      const response = await fetch(`/home-window/${track}.mp3`, { signal })
      if (!response.ok) throw Error("Nature sound unavailable")
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
      if (signal.aborted) return
      source.buffer = buffer
      source.loop = true
      gain.gain.value = 0
      gain.gain.setTargetAtTime(currentVolume(), ctx.currentTime, 0.12)
      source.connect(gain).connect(ctx.destination)
      source.start()
      output.current = gain
      setStatus("playing")
    }
    void start(audio).catch(() => {
      if (signal.aborted) return
      setStatus("error")
      setTrack("")
    })
    return () => {
      controller.abort()
      if (output.current === gain) {
        output.current = null
        gain.gain.setTargetAtTime(0, audio.currentTime, 0.06)
        source.stop(audio.currentTime + 0.35)
      }
    }
  }, [track])

  useEffect(
    () => () => {
      void context.current?.close()
      context.current = null
    },
    [],
  )

  function choose(name: string) {
    if (name && !Object.hasOwn(nature, name)) return
    try {
      if (name) context.current ??= new AudioContext()
      setTrack(name)
      setStatus(name ? "loading" : "idle")
    } catch {
      setStatus("error")
    }
  }

  if (typeof AudioContext === "undefined") return null
  return (
    <>
      {track ? (
        <button type="button" aria-label="停止自然声" title="停止自然声" onClick={() => choose("")}>
          <Square size={13} fill="currentColor" aria-hidden />
        </button>
      ) : (
        <Wind size={18} aria-hidden />
      )}
      <select
        aria-label="自然声"
        title="选择自然声，循环播放"
        aria-busy={status === "loading"}
        value={track}
        onChange={(event) => choose(event.target.value)}
      >
        <option value="">
          {track ? "关闭自然声" : status === "error" ? "加载失败" : "自然声"}
        </option>
        {Object.entries(nature).map(([key, label]) => (
          <option key={key} value={key}>
            {status === "loading" && key === track ? "加载中…" : label}
          </option>
        ))}
      </select>
    </>
  )
}

export default function CabinSounds({ disabled = false }: { disabled?: boolean }) {
  const { isPlaying } = useMusic()
  const volume = isPlaying ? 0.35 : 1
  const currentVolume = useEffectEvent(() => volume)
  const output = useRef<GainNode | null>(null)
  const [enabled, setEnabled] = useState(() => {
    try {
      return localStorage.getItem("home-sounds") !== "off"
    } catch {
      return true
    }
  })

  useEffect(() => {
    const node = output.current
    if (node) node.gain.setTargetAtTime(volume, node.context.currentTime, 0.05)
  }, [volume])

  useEffect(() => {
    if (!enabled || typeof AudioContext === "undefined") return
    const root = document.getElementById("app-scroll-root")
    const controller = new AbortController()
    const { signal } = controller
    let context: AudioContext | undefined
    let source: AudioBufferSourceNode | undefined
    let latest: CustomEvent<CabinSound> | undefined
    const buffers = new Map<string, Promise<AudioBuffer>>()
    const next = new Map<CabinSound, number>()

    async function play(event: Event) {
      if (!(event instanceof CustomEvent) || document.hidden) return
      const name: CabinSound = event.detail
      if (typeof name !== "string" || !Object.hasOwn(clips, name)) return
      if (latest?.detail === name && event.timeStamp - latest.timeStamp < 300) return
      latest = event
      const index = next.get(name) ?? 0
      const url = clips[name][index]
      try {
        // Unlock on the gesture. Leave the music element and its timeline untouched.
        const audio = (context ??= new AudioContext())
        if (audio.state === "suspended") await audio.resume()
        let buffer = buffers.get(url)
        if (!buffer) {
          buffer = fetch(url, { signal }).then(async (response) => {
            if (!response.ok) throw Error("Cabin sound unavailable")
            return audio.decodeAudioData(await response.arrayBuffer())
          })
          buffers.set(url, buffer)
        }
        const clip = await buffer
        if (signal.aborted || document.hidden || latest !== event) return

        // A new gesture takes over with a short fade, even on a slow first load.
        if (source && output.current) {
          output.current.gain.setTargetAtTime(0, audio.currentTime, 0.025)
          source.stop(audio.currentTime + 0.12)
        }
        source = audio.createBufferSource()
        source.buffer = clip
        const gain = audio.createGain()
        output.current = gain
        gain.gain.value = currentVolume()
        source.connect(gain).connect(audio.destination)
        source.start()
        next.set(name, (index + 1) % clips[name].length)
      } catch {
        buffers.delete(url)
      }
    }
    root?.addEventListener("home-sound", play, { signal })
    return () => {
      controller.abort()
      output.current = null
      void context?.close()
    }
  }, [enabled])

  if (typeof AudioContext === "undefined") return null
  const Icon = enabled ? Volume2 : VolumeX
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={enabled}
      aria-label="互动音效"
      title={enabled ? "关闭互动音效" : "开启互动音效"}
      onClick={() => {
        setEnabled(!enabled)
        try {
          localStorage.setItem("home-sounds", enabled ? "off" : "on")
        } catch {
          // The switch still works when storage is unavailable.
        }
      }}
    >
      <Icon size={18} aria-hidden />
      <span>音效</span>
    </button>
  )
}
