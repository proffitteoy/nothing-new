"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react"
import type { MusicApiSong } from "../app/api/music/_mineradio"
import { siteConfig } from "../siteConfig"

type LyricLine = { time: number; text: string }
type MusicSong = {
  id: string
  title: string
  artist: string
  cover: string
  src: string
  lyrics: LyricLine[]
}

function parseLrc(lrcText: string): LyricLine[] {
  if (typeof lrcText !== "string" || lrcText.length > 30000) return []

  const lines = lrcText.split(/\r?\n/)
  const result: LyricLine[] = []

  for (const line of lines) {
    const matches = [...line.matchAll(/\[(\d{2,}):(\d{2})(?:\.(\d{2,3}))?\]/g)]
    if (matches.length > 0) {
      const text = line.replace(/\[\d{2,}:\d{2}(?:\.\d{2,3})?\]/g, "").trim()

      // 剔除控制字符
      const cleanText = text.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g, "")

      if (cleanText) {
        for (const match of matches) {
          const min = parseInt(match[1])
          const sec = parseInt(match[2])
          const ms = match[3] ? parseInt(match[3]) : 0
          const divisor = match[3] && match[3].length === 3 ? 1000 : 100
          const time = min * 60 + sec + ms / divisor
          result.push({ time, text: cleanText })
        }
      }
    }
  }
  return result.sort((a, b) => a.time - b.time)
}

type MusicStatus = "loading" | "ready" | "empty" | "error"

interface MusicContextType {
  currentSong: MusicSong | undefined
  isPlaying: boolean
  musicAudible: boolean
  musicVolume: number
  setMusicVolume: (value: number) => void
  progress: number
  currentTime: number
  duration: number
  currentLyric: string
  musicStatus: MusicStatus
  togglePlay: () => void
  nextSong: () => void
  prevSong: () => void
  handleSeek: (e: ChangeEvent<HTMLInputElement>) => void
  retryMusic: () => void
  initializeMusic: () => void
}

const MusicContext = createContext<MusicContextType | null>(null)

async function loadPlaylist(signal: AbortSignal): Promise<MusicSong[]> {
  const ids = siteConfig.cloudMusicIds.map((id) => id.trim()).filter(Boolean)
  if (!ids.length) return []
  const response = await fetch(`/api/music?ids=${ids.join(",")}`, { signal })
  if (!response.ok) throw new Error(`音乐接口返回 ${response.status}`)
  const results = await response.json()
  if (!Array.isArray(results)) return []
  return results.flatMap((song: MusicApiSong) => {
    if (!song || song.error || !song.url) return []
    return [
      {
        id: song.id || song.url,
        title: song.name || "未知歌曲",
        artist: song.artist || song.author || "未知歌手",
        cover: song.cover || song.pic || "https://bu.dusays.com/2026/03/24/69c24230a5ff8.jpg",
        src: song.url,
        lyrics: parseLrc(song.lrc ?? ""),
      },
    ]
  })
}

export function MusicProvider({ children }: { children: ReactNode }) {
  const [playlist, setPlaylist] = useState<MusicSong[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playingSong, setPlayingSong] = useState<MusicSong>()
  const [musicVolume, setVolume] = useState(() => {
    try {
      const value = Number(localStorage.getItem("music-volume") ?? 100)
      if (value >= 0 && value <= 100) return value
    } catch {
      // Storage may be unavailable in a private window.
    }
    return 100
  })
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [musicStatus, setMusicStatus] = useState<MusicStatus>("loading")
  const [request, setRequest] = useState(0)
  const initializeMusic = useCallback(() => setRequest((value) => value || 1), [])
  const audioRef = useRef<HTMLAudioElement>(null)
  const currentSong = playlist[currentIndex]
  const currentLyric = currentSong?.lyrics.findLast((line) => line.time <= currentTime)?.text ?? ""

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const { signal } = controller
    loadPlaylist(signal).then(
      (songs) => {
        if (signal.aborted) return
        setPlaylist(songs)
        setMusicStatus(songs.length ? "ready" : "empty")
      },
      (error) => {
        if (signal.aborted) return
        console.error("[MusicProvider] playlist load failed:", error)
        setMusicStatus("error")
      },
    )
    return () => controller.abort()
  }, [request])

  useLayoutEffect(() => {
    if (audioRef.current) audioRef.current.volume = musicVolume / 100
  }, [currentSong, musicVolume])

  function setMusicVolume(value: number) {
    setVolume(value)
    try {
      localStorage.setItem("music-volume", String(value))
    } catch {
      // Keep the setting for this session.
    }
  }

  // A source change rejects the previous play() promise. Only the current request owns playback.
  useLayoutEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    if (!isPlaying) {
      audio.pause()
      return
    }
    let active = true
    audio.play().catch(() => {
      if (active) setIsPlaying(false)
    })
    return () => {
      active = false
    }
  }, [currentSong, isPlaying])

  function changeSong(offset: number) {
    if (playlist.length < 2) return
    setCurrentIndex((index) => (index + offset + playlist.length) % playlist.length)
    setCurrentTime(0)
    setDuration(0)
  }

  function handleTimeUpdate() {
    const audio = audioRef.current
    if (!audio) return
    setCurrentTime(audio.currentTime)
    setDuration(Number.isFinite(audio.duration) ? audio.duration : 0)
  }

  function handleSeek(event: ChangeEvent<HTMLInputElement>) {
    const audio = audioRef.current
    if (!audio || !duration) return
    audio.currentTime = (event.target.valueAsNumber / 100) * duration
    setCurrentTime(audio.currentTime)
  }

  return (
    <MusicContext.Provider
      value={{
        currentSong,
        isPlaying,
        musicAudible: isPlaying && musicVolume > 0 && !!currentSong && playingSong === currentSong,
        musicVolume,
        setMusicVolume,
        progress: duration ? (currentTime / duration) * 100 : 0,
        currentTime,
        duration,
        currentLyric,
        musicStatus,
        togglePlay: () => setIsPlaying((playing) => !playing),
        nextSong: () => changeSong(1),
        prevSong: () => changeSong(-1),
        handleSeek,
        retryMusic: () => {
          setMusicStatus("loading")
          setRequest((value) => value + 1)
        },
        initializeMusic,
      }}
    >
      {children}
      {currentSong && (
        <audio
          ref={audioRef}
          src={currentSong.src}
          preload="none"
          loop={playlist.length === 1}
          onPlaying={() => setPlayingSong(currentSong)}
          onWaiting={() => setPlayingSong(undefined)}
          onPause={() => setPlayingSong(undefined)}
          onEmptied={() => setPlayingSong(undefined)}
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => changeSong(1)}
          onLoadedMetadata={handleTimeUpdate}
        />
      )}
    </MusicContext.Provider>
  )
}

export function useMusic() {
  const context = useContext(MusicContext)
  if (!context) throw new Error("useMusic 必须在 MusicProvider 内部使用")
  return context
}
