"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import {
  Bell,
  Bird,
  Check,
  ChevronUp,
  CloudRain,
  CloudRainWind,
  Droplets,
  Leaf,
  Moon,
  Snowflake,
  Volume2,
  VolumeX,
  Waves,
  X,
} from "lucide-react"
import {
  cabinAmbience,
  createCabinAudio,
  nature,
  type CabinSound,
  type Choice,
} from "../lib/cabin-audio"
import { useMusic } from "./MusicProvider"
import styles from "../app/projects/room.module.css"

const icons = {
  leaves: Leaf,
  drizzle: CloudRain,
  rain: CloudRainWind,
  snow: Snowflake,
  night: Moon,
  brook: Waves,
}
const tracks = Object.keys(nature) as (keyof typeof nature)[]

function preference(key: string, value?: string) {
  try {
    if (value !== undefined) localStorage.setItem(key, value)
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function volume(key: string, fallback: number) {
  const saved = Number(preference(key) ?? fallback)
  return Number.isFinite(saved) ? Math.min(100, Math.max(0, saved)) : fallback
}

export default function CabinSounds() {
  const { currentSong, musicAudible, musicVolume, setMusicVolume } = useMusic()
  const [enabled, setEnabled] = useState(() => preference("home-sounds") !== "off")
  const [effects, setEffects] = useState(() => preference("cabin-effects") !== "off")
  const [choice, setChoice] = useState<Choice>(() => {
    const saved = preference("cabin-track")
    return saved && (saved === "off" || Object.hasOwn(nature, saved)) ? (saved as Choice) : "auto"
  })
  const [level, setLevel] = useState(() => volume("cabin-volume", 45))
  const [fx, setFx] = useState(() => volume("cabin-fx-volume", 65))
  const [environment, setEnvironment] = useState<keyof typeof nature>("leaves")
  const [failed, setFailed] = useState(false)
  const [running, setRunning] = useState(false)
  const audio = useRef<ReturnType<typeof createCabinAudio> | null>(null)
  const retry = useRef(false)
  const automatic = useRef(false)
  const ambient = choice !== "off" && level > 0
  const interactive = effects && fx > 0
  const active = enabled && (interactive || ambient)

  function unlock() {
    if (document.hidden || typeof AudioContext === "undefined") return
    try {
      if (!audio.current) {
        audio.current = createCabinAudio(setFailed, interactive ? fx / 100 : 0, musicAudible)
        const { ctx } = audio.current
        ctx.onstatechange = () => {
          if (audio.current?.ctx === ctx) setRunning(ctx.state === "running")
        }
        setRunning(ctx.state === "running")
      }
      const { ctx } = audio.current
      if (ctx.state !== "running") void ctx.resume().catch(() => {})
      return audio.current
    } catch {
      setFailed(true)
    }
  }

  const mix = useEffectEvent(() => {
    const root = document.getElementById("app-scroll-root")
    const progress = Number(root?.dataset.homeProjectProgress ?? 0)
    const weather = root?.querySelector<HTMLElement>("[data-world-canvas]")?.dataset.weather ?? ""
    const outside = cabinAmbience(weather, Date.now())
    const next = progress >= 0.72 ? "brook" : outside
    if (next !== environment) setEnvironment(next)
    if (!active || !audio.current) return
    audio.current.update(
      !ambient ? null : choice === "auto" ? outside : choice,
      progress,
      choice === "auto",
      level / 100,
      interactive ? fx / 100 : 0,
      musicAudible,
      retry.current,
    )
    retry.current = false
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
  }, [active, level, effects, fx, choice, musicAudible, running, failed])

  const onSound = useEffectEvent((event: Event) => {
    if (!interactive || document.hidden || !(event instanceof CustomEvent)) return
    const session = audio.current ?? unlock()
    if (!session) return
    void session.play(event.detail, automatic.current ? 0.38 : 1)
  })
  const resume = useEffectEvent(() => {
    unlock()
    mix()
  })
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
      if (audio.current?.ctx.state !== "running") resume()
    }
    function visibility() {
      const session = audio.current
      if (!session) return
      if (document.hidden) {
        session.hush()
        void session.ctx.suspend().catch(() => {})
      } else resume()
    }
    for (const event of ["pointerdown", "pointerup", "keydown", "click"])
      window.addEventListener(event, gesture, { signal, capture: true })
    document.addEventListener("visibilitychange", visibility, { signal })
    document.getElementById("app-scroll-root")?.addEventListener("home-sound", onSound, { signal })
    if (navigator.userActivation?.hasBeenActive)
      queueMicrotask(() => {
        if (!signal.aborted) resume()
      })
    return () => {
      controller.abort()
      audio.current?.close()
      audio.current = null
    }
  }, [active])

  // Only an unattended window can ring the glass on its own.
  useEffect(() => {
    if (
      !active ||
      !running ||
      !interactive ||
      choice !== "auto" ||
      !level ||
      musicAudible ||
      failed
    )
      return
    const root = document.getElementById("app-scroll-root")
    let timer: number
    function breeze() {
      if (
        !document.hidden &&
        root?.dataset.homeProjectStage === "window" &&
        !document.querySelector(
          'dialog[open],[popover]:popover-open,[data-home-preview][data-open="true"]',
        )
      ) {
        automatic.current = true
        root.dispatchEvent(new CustomEvent("home-interact", { detail: "breeze" }))
        automatic.current = false
      }
      timer = window.setTimeout(breeze, 48000 + Math.random() * 46000)
    }
    timer = window.setTimeout(breeze, 12000)
    return () => window.clearTimeout(timer)
  }, [active, interactive, running, choice, level, musicAudible, failed])

  if (typeof AudioContext === "undefined") return null
  const Icon = active ? Volume2 : VolumeX
  const label = active ? "静音" : "开启场景声音"
  function enable() {
    setEnabled(true)
    preference("home-sounds", "on")
    if (failed) {
      retry.current = true
      setFailed(false)
    }
    unlock()
  }
  function choose(value: Choice) {
    setChoice(value)
    preference("cabin-track", value)
    if (value === "off") return
    if (!level) {
      setLevel(45)
      preference("cabin-volume", "45")
    }
    enable()
  }
  function preview(name: CabinSound) {
    const session = unlock()
    if (!session) return
    const root = document.getElementById("app-scroll-root")
    if (root?.dataset.homeProjectStage === "window")
      root.dispatchEvent(new CustomEvent("home-interact", { detail: name }))
    else void session.play(name)
  }

  return (
    <div className={styles.sound} data-cabin-audio data-home-project-controls>
      <button
        type="button"
        title={active ? "静音场景声音" : label}
        aria-label={label}
        aria-describedby="cabin-scope"
        onClick={() => {
          if (active) {
            setEnabled(false)
            setRunning(false)
            setFailed(false)
            preference("home-sounds", "off")
          } else if (!interactive && !ambient) choose("auto")
          else enable()
        }}
      >
        <Icon size={18} aria-hidden />
        <span id="cabin-scope" className="sr-only">
          只控制自然声和互动音效
        </span>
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
          <strong>山湖声音</strong>
          <small role="status">
            {!active
              ? "场景已静音"
              : failed
                ? "加载失败"
                : !running
                  ? "等待开启"
                  : musicAudible
                    ? "音乐播放中"
                    : ambient
                      ? nature[choice === "auto" ? environment : choice]
                      : "仅互动音效"}
          </small>
          <button
            type="button"
            aria-label="关闭声音设置"
            popoverTarget="cabin-sound"
            popoverTargetAction="hide"
          >
            <X size={16} />
          </button>
        </div>
        <section className={styles.soundTracks} aria-label="自然声">
          <button
            type="button"
            aria-label="随景"
            aria-pressed={choice === "auto"}
            onClick={() => choose("auto")}
          >
            随景 <small>{nature[environment]}</small>
          </button>
          <button type="button" aria-pressed={choice === "off"} onClick={() => choose("off")}>
            <VolumeX size={15} />
            关闭自然声
          </button>
          {tracks.map((value) => {
            const Symbol = icons[value]
            return (
              <button
                type="button"
                key={value}
                aria-pressed={choice === value}
                onClick={() => choose(value)}
              >
                <Symbol size={16} />
                {nature[value]}
              </button>
            )
          })}
        </section>
        {active && failed && (
          <button type="button" onClick={enable}>
            未能播放 · 重试
          </button>
        )}
        <label>
          自然声
          <input
            type="range"
            min="0"
            max="100"
            value={level}
            aria-label="自然声音量"
            aria-valuetext={level + "%"}
            onChange={(e) => {
              const value = Number(e.target.value)
              setLevel(value)
              preference("cabin-volume", e.target.value)
              if (value > 0) {
                if (choice === "off") {
                  setChoice("auto")
                  preference("cabin-track", "auto")
                }
                enable()
              }
            }}
          />
          <output>{level}%</output>
        </label>
        <label>
          音效
          <input
            type="range"
            min="0"
            max="100"
            value={fx}
            aria-label="互动音效音量"
            aria-valuetext={fx + "%"}
            onChange={(e) => {
              const value = Number(e.target.value)
              setFx(value)
              preference("cabin-fx-volume", e.target.value)
              if (value > 0) {
                setEffects(true)
                preference("cabin-effects", "on")
                enable()
              }
            }}
          />
          <output>{fx}%</output>
        </label>
        {currentSong && (
          <label>
            音乐
            <input
              type="range"
              min="0"
              max="100"
              value={musicVolume}
              aria-label="音乐音量"
              aria-valuetext={musicVolume + "%"}
              onChange={(event) => setMusicVolume(event.target.valueAsNumber)}
            />
            <output>{musicVolume}%</output>
          </label>
        )}
        <section className={styles.soundEffects} aria-label="互动音效">
          <button
            type="button"
            aria-pressed={interactive}
            onClick={() => {
              setEffects(!interactive)
              preference("cabin-effects", interactive ? "off" : "on")
              if (!interactive) {
                if (!fx) {
                  setFx(65)
                  preference("cabin-fx-volume", "65")
                }
                enable()
              }
            }}
          >
            互动音效{interactive && <Check size={15} aria-hidden />}
          </button>
          <button
            type="button"
            title="听水声"
            aria-label="听水声"
            disabled={!active || !interactive}
            onClick={() => preview("water")}
          >
            <Droplets size={17} />
          </button>
          <button
            type="button"
            title="听鸟鸣"
            aria-label="听鸟鸣"
            disabled={!active || !interactive}
            onClick={() => preview("bird")}
          >
            <Bird size={17} />
          </button>
          <button
            type="button"
            title="听风铃"
            aria-label="听风铃"
            disabled={!active || !interactive}
            onClick={() => preview("chime")}
          >
            <Bell size={17} />
          </button>
        </section>
      </div>
    </div>
  )
}
