// Exponential damping has the same response at different display refresh rates.
export function dampWorldProgress(current: number, target: number, seconds: number) {
  const dt = Math.max(0, seconds)
  let next = current + (target - current) * -Math.expm1(-10 * dt)
  // A large wheel delta can cover both corners in a couple of frames. Limit
  // the turn in either direction, leaving travel over the lake unrestricted.
  const step = 0.7 * dt
  if (next < 0 && next < current) next = Math.max(next, Math.min(0, current) - step)
  if (current < 0 && next > current) next = Math.min(next, current + step)
  return Math.abs(next - target) < 0.00001 ? target : next
}

// One native scroll axis: room (-1), window (0), landscape (+1).
export const LAKE_SCREENS = 6
// Finish fading and release the controls before the open lake fills the view.
export const HOME_UI_END = 0.14
// Even the shortest supported approach stays on open water at this point.
export const LAKE_LOADING_LIMIT = 0.32
export function homeProjectProgress(top: number, height: number) {
  const distance = top / Math.max(1, height) - 2
  return Math.max(-1, Math.min(1, distance / (distance < 0 ? 2 : LAKE_SCREENS)))
}
export function homeProjectScroll(progress: number, height: number) {
  const value = Math.max(-1, Math.min(1, progress))
  return (2 + (value < 0 ? 2 : LAKE_SCREENS) * value) * Math.max(1, height)
}

export function isMobileHomeClient() {
  // The layout classifies this document before hydration, including touch iPads.
  return document.documentElement.dataset.homeDevice === "mobile"
}

// Measured from the room asset alpha, not independent CSS offsets.
export const HOME_ROOM = {
  image: "summer-window.webp",
  width: 1586,
  height: 992,
  // Include the projected sill lip at y=820 so the weather mark fits below it.
  frame: [92, 38, 1402, 782],
  opening: [193, 119, 1200, 617],
  sillCenterY: 771,
} as const
export const HOME_LAKE = {
  image: "summer-lake.webp",
  // The opening drawing uses the original 1672 × 877 coordinate system.
  width: 1672,
  height: 877,
  // Normalized top-left and extent of that view within the wider painting.
  // The shoreline at y=.625 lands on the same row in both renderers.
  crop: [0.29, 0.15, 0.42, 0.76],
} as const

// The opening waits for all six maps. Keep the HTML hints and WebGL
// requests in sync, including the two small lighting masks.
export const HOME_TEXTURES = [
  ["uRoom", HOME_ROOM.image],
  ["uPanorama", HOME_LAKE.image],
  ["uBoughs", "boughs.webp"],
  ["uClouds", "ambient-clouds.webp"],
  ["uSkyRegion", "ambient-sky-region.png"],
  ["uRoomLight", "ambient-room-light.png"],
] as const
export const STUDIO_PRINT = "/home-window/studio-print.webp"

// Source-image coordinates: grow a valley-centred opening along the ridge,
// advancing into the mountain/lake before opening the sky above it.
export function homeOpeningRevealPath(progress: number, ridge: readonly number[][]) {
  if (!ridge.length) return ""
  const p = Math.max(0, Math.min(1, progress))
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const center = HOME_LAKE.width / 2
  const halfWidth = 8 + HOME_LAKE.width * 0.59 * smooth(p)
  const left = Math.max(-48, center - halfWidth)
  const right = Math.min(HOME_LAKE.width + 48, center + halfWidth)
  const late = Math.max(0, (p - 0.65) / 0.35)
  const down = 820 * p ** 1.55 + 520 * smooth(late)
  const up = 540 * Math.max(0, (p - 0.35) / 0.65) ** 1.8
  // xs is sorted. Advance to the next ridge segment only when the sample crosses it.
  let segment = 1
  const ridgeAt = (x: number) => {
    if (x <= ridge[0][0]) return ridge[0][1]
    while (segment < ridge.length && x > ridge[segment][0]) segment++
    if (segment < ridge.length) {
      const a = ridge[segment - 1],
        b = ridge[segment]
      return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1])
    }
    return ridge[ridge.length - 1][1]
  }
  const samples = new Set([left, right])
  for (const [x] of ridge) if (x > left && x < right) samples.add(x)
  for (let x = 0; x <= 1680; x += 24) if (x > left && x < right) samples.add(x)
  const xs = [...samples].sort((a, b) => a - b)
  const top: string[] = [],
    bottom: string[] = []
  for (const x of xs) {
    const spread = Math.sqrt(Math.max(0, 1 - ((x - center) / halfWidth) ** 2))
    const base = ridgeAt(x) + 24
    const prefix = x.toFixed(2) + " "
    top.push(prefix + Math.max(-48, base - up * spread).toFixed(2))
    bottom.push(prefix + Math.min(HOME_LAKE.height + 48, base + down * spread).toFixed(2))
  }
  return "M" + top.concat(bottom.reverse()).join(" L") + " Z"
}

export function homeWindowProjection(width: number, height: number) {
  const [frameX, frameY, frameWidth, frameHeight] = HOME_ROOM.frame
  // Keep a little wall above the complete frame, even on short or wide desktops.
  const scale = Math.min(
    Math.max(width / HOME_ROOM.width, height / HOME_ROOM.height),
    Math.max(1, width - 32) / frameWidth,
    Math.max(1, height - 80) / frameHeight,
  )
  const room = {
    x: width / 2 - (frameX + frameWidth / 2) * scale,
    y: Math.max((height - HOME_ROOM.height * scale) / 2, 24 - frameY * scale),
    width: HOME_ROOM.width * scale,
    height: HOME_ROOM.height * scale,
  }
  const [x, y, w, h] = HOME_ROOM.opening
  const opening = {
    x: room.x + (x / HOME_ROOM.width) * room.width,
    y: room.y + (y / HOME_ROOM.height) * room.height,
    width: (w / HOME_ROOM.width) * room.width,
    height: (h / HOME_ROOM.height) * room.height,
  }
  const lakeScale = Math.max(
    (opening.width + 64) / HOME_LAKE.width,
    (opening.height + 64) / HOME_LAKE.height,
  )
  const lake = {
    x: opening.x + (opening.width - HOME_LAKE.width * lakeScale) / 2,
    y: opening.y + (opening.height - HOME_LAKE.height * lakeScale) / 2,
    width: HOME_LAKE.width * lakeScale,
    height: HOME_LAKE.height * lakeScale,
  }
  return { room, opening, lake }
}
