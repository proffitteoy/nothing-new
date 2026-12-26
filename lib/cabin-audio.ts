export const nature = {
  leaves: "风过林梢",
  drizzle: "细雨敲窗",
  rain: "檐雨远雷",
  snow: "雪落松林",
  night: "夏夜蛙鸣",
  brook: "山涧流水",
}

type Track = keyof typeof nature
export type Choice = Track | "auto" | "off"

export function cabinAmbience(weather: string, now: number) {
  if (weather === "雪") return "snow"
  if (weather === "小雨") return "drizzle"
  if (weather.endsWith("雨")) return "rain"
  const local = new Date(now + 8 * 3600000)
  const hour = local.getUTCHours()
  const month = local.getUTCMonth()
  return month >= 4 && month <= 8 && (hour >= 19 || hour < 5) ? "night" : "leaves"
}

// Equal power through the valley, with the outdoor bed still audible under the stream.
export function cabinMix(progress: number) {
  const room = Math.max(0, -progress)
  const river = Math.min(1, Math.max(0, (progress - 0.48) / 0.48))
  const angle = river * (Math.PI * 0.44)
  return {
    distance: 1 - 0.46 * room,
    cutoff: 18500 * Math.pow(3250 / 18500, room),
    outside: Math.cos(angle),
    brook: Math.sin(angle),
  }
}

const clips = {
  water: ["/home-window/water.mp3", "/home-window/ripple.mp3"],
  bird: ["/home-window/bird.mp3", "/home-window/warble.mp3"],
  chime: ["/home-window/chime.mp3"],
  lamp: ["/projects-room/lamp.mp3"],
  coffee: ["/projects-room/coffee.mp3"],
  book: ["/projects-room/book.mp3"],
  page: ["/projects-room/page.mp3"],
  pen: ["/projects-room/pen.mp3"],
  eraser: ["/projects-room/eraser.mp3"],
}
type Effect = keyof typeof clips
export type CabinSound = Effect | "lift"
const pan = {
  water: 0,
  bird: 0.28,
  chime: 0.48,
  lamp: -0.46,
  coffee: -0.33,
  book: 0.32,
  page: 0,
  pen: 0.12,
  eraser: 0.12,
}

export function createCabinAudio(
  reportFailure: (failed: boolean) => void,
  fx: number,
  music: boolean,
) {
  const ctx = new AudioContext()
  const master = ctx.createGain()
  const effects = ctx.createGain()
  master.gain.value = music ? 0.27 : 1
  effects.gain.value = fx
  const filter = ctx.createBiquadFilter()
  filter.type = "lowpass"
  filter.Q.value = -3
  filter.frequency.value = 18500
  filter.connect(master)
  effects.connect(master)
  master.connect(ctx.destination)

  async function load(url: string, signal: AbortSignal) {
    const response = await fetch(url, { signal })
    if (!response.ok) throw Error("Sound unavailable")
    const data = await response.arrayBuffer()
    signal.throwIfAborted()
    return ctx.decodeAudioData(data)
  }

  function voice(buffer: AudioBuffer, output: AudioNode, loop: boolean) {
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = loop
    const gain = ctx.createGain()
    gain.gain.value = 0
    source.connect(gain).connect(output)
    return {
      source,
      level(value: number, seconds: number) {
        gain.gain.setTargetAtTime(value, ctx.currentTime, seconds)
      },
      stop(seconds: number) {
        gain.gain.setTargetAtTime(0, ctx.currentTime, seconds)
        source.stop(ctx.currentTime + 6 * seconds)
      },
    }
  }

  // At most two long buffers in steady state. Keep the old sound during a load.
  function layer() {
    let wanted: Track | null = null
    let current: ReturnType<typeof voice> | undefined
    let fading: typeof current
    let request: AbortController | undefined
    let failed = false
    function fade(seconds: number) {
      // A fast switch or an explicit stop also cuts short the previous tail.
      fading?.stop(0.012)
      const old = current
      current = undefined
      fading = old
      if (!old) return
      old.source.onended = () => {
        if (fading === old) fading = undefined
      }
      old.stop(seconds)
    }
    return {
      get ready() {
        return !!current
      },
      get failed() {
        return failed
      },
      level(value: number) {
        current?.level(value, 0.17)
      },
      select(track: Track | null, retry: boolean) {
        if (wanted === track && !(failed && retry)) return
        request?.abort()
        wanted = track
        failed = false
        if (!track) return fade(0.025)
        request = new AbortController()
        const { signal } = request
        void load(`/home-window/${track}.mp3`, signal)
          .then((buffer) => {
            if (signal.aborted) return
            fade(0.21)
            current = voice(buffer, filter, true)
            current.source.start()
            balance()
          })
          .catch(() => {
            if (signal.aborted) return
            fade(0.08)
            failed = true
            balance()
          })
      },
    }
  }

  const outside = layer()
  const river = layer()
  let mix = cabinMix(0)
  let volume = 0
  let error = false
  function balance() {
    outside.level(volume * (river.ready ? mix.outside : 1))
    river.level(volume * mix.brook)
    const failed = outside.failed || river.failed
    if (error !== failed) {
      error = failed
      reportFailure(error)
    }
  }

  const buffers = new Map<string, Promise<AudioBuffer>>()
  const next = new Map<Effect, number>()
  const playing = new Map<Effect, ReturnType<typeof voice>>()
  const last = new Map<Effect, number>()
  const pending = new Map<Effect, AbortController>()
  let writing = 0
  function stop(name: Effect) {
    pending.get(name)?.abort()
    pending.delete(name)
    playing.get(name)?.stop(0.014)
    playing.delete(name)
  }
  function lift() {
    window.clearTimeout(writing)
    stop("pen")
  }
  function hush() {
    lift()
    for (const name of pending.keys()) stop(name)
    for (const name of playing.keys()) stop(name)
    last.clear()
  }

  async function play(name: CabinSound, strength = 1) {
    if (name === "lift") return lift()
    if (!Object.hasOwn(clips, name)) return
    const time = performance.now()
    if (name === "pen") {
      window.clearTimeout(writing)
      writing = window.setTimeout(lift, 130)
      if (playing.has(name) || pending.has(name)) return
    } else {
      const interval = name === "chime" ? 480 : name === "lamp" || name === "page" ? 95 : 300
      if (time - (last.get(name) ?? -Infinity) < interval) return
    }
    last.set(name, time)
    stop(name)
    const index = next.get(name) ?? 0
    const url = clips[name][index]
    const controller = new AbortController()
    pending.set(name, controller)
    const { signal } = controller
    try {
      let buffer = buffers.get(url)
      if (!buffer) {
        buffer = load(url, signal)
        buffers.set(url, buffer)
        signal.addEventListener("abort", () => buffers.delete(url), { once: true })
      }
      const data = await buffer
      if (signal.aborted || document.hidden || performance.now() - time > 900) return
      const panner = ctx.createStereoPanner()
      panner.pan.value = pan[name]
      panner.connect(effects)
      const clip = voice(data, panner, name === "pen")
      playing.set(name, clip)
      clip.source.onended = () => {
        if (playing.get(name) === clip) playing.delete(name)
      }
      clip.source.playbackRate.value = 0.97 + Math.random() * 0.06
      clip.source.start(0, name === "pen" ? Math.random() * data.duration : 0)
      clip.level(strength, name === "pen" ? 0.012 : 0.002)
      next.set(name, (index + 1) % clips[name].length)
    } catch {
      if (!signal.aborted) buffers.delete(url)
    } finally {
      if (pending.get(name) === controller) pending.delete(name)
    }
  }

  return {
    ctx,
    play,
    hush,
    update(
      track: Track | null,
      progress: number,
      auto: boolean,
      level: number,
      fx: number,
      music: boolean,
      retry: boolean,
    ) {
      mix = cabinMix(progress)
      volume = level * mix.distance
      master.gain.setTargetAtTime(music ? 0.27 : 1, ctx.currentTime, music ? 0.065 : 0.25)
      effects.gain.setTargetAtTime(fx, ctx.currentTime, 0.015)
      filter.frequency.setTargetAtTime(mix.cutoff, ctx.currentTime, 0.16)
      if (!fx) hush()
      outside.select(track, retry)
      river.select(track && auto && progress > 0.38 ? "brook" : null, retry)
      balance()
    },
    close() {
      hush()
      outside.select(null, false)
      river.select(null, false)
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.006)
      window.setTimeout(() => void ctx.close().catch(() => {}), 45)
    },
  }
}
