import * as THREE from "three"

// One entry per binding in study.glb, in the order of volume()'s atlas IDs.
// Keep only the public title and byline, never library paths, notes or attachments.
export const bookshelf = [
  ["Fourier Analysis", "Elias M. Stein · Rami Shakarchi"],
  ["Complex Analysis", "Elias M. Stein · Rami Shakarchi"],
  ["Real Analysis", "Elias M. Stein · Rami Shakarchi"],
  ["Functional Analysis", "Elias M. Stein · Rami Shakarchi"],
  ["绳圈的数学", "姜伯驹 · 走向数学丛书 10"],
  ["高等代数", "丘维声"],
  ["抽象代数", "丘维声"],
  ["解析几何", "丘维声"],
  ["解析几何", "尤承业"],
  ["Differential Geometry of Curves and Surfaces", "Manfredo P. do Carmo"],
  ["Real and Complex Analysis", "Walter Rudin"],
  ["高等代数学", "姚慕生 · 吴泉水 · 谢启鸿"],
  ["高等数学（第八版）", "同济大学数学科学学院"],
  ["数学分析", "卓里奇"],
  ["数学分析", "华东师范大学数学科学学院"],
  ["Algebraic Topology", "Allen Hatcher"],
  ["An Introduction to Manifolds", "Loring W. Tu"],
  ["Topology from the Differentiable Viewpoint", "John W. Milnor"],
  ["Morse Theory", "John Milnor"],
  ["Characteristic Classes", "John W. Milnor · James D. Stasheff"],
  ["Category Theory in Context", "Emily Riehl"],
  ["Homology", "Saunders Mac Lane"],
  ["Computational Homology", "T. Kaczynski · K. Mischaikow · M. Mrozek"],
  ["Computational Topology for Data Analysis", "Tamal K. Dey · Yusu Wang"],
  ["Generalized Inverses: Theory and Applications", "Adi Ben-Israel · Thomas N. E. Greville"],
  ["The Theory of Error-Correcting Codes", "F. J. MacWilliams · N. J. A. Sloane"],
  ["Knots and Links", "Dale Rolfsen"],
  ["Knot Theory and Its Applications", "Kunio Murasugi"],
  ["Hyperbolic Geometry", "James W. Anderson"],
  ["Hyperbolic Knot Theory", "Jessica S. Purcell"],
  ["Grid Homology for Knots and Links", "P. Ozsváth · A. Stipsicz · Z. Szabó"],
  [
    "Lectures on the Topology of 3-Manifolds: An Introduction to the Casson Invariant",
    "Nikolai Saveliev",
  ],
  ["4-Manifolds and Kirby Calculus", "Robert E. Gompf · András I. Stipsicz"],
  ["The Wild World of 4-Manifolds", "Alexandru Scorpan"],
  [
    "The Seiberg-Witten Equations and Applications to the Topology of Smooth Four-Manifolds",
    "John W. Morgan",
  ],
  ["The Geometry of Four-Manifolds", "S. K. Donaldson · P. B. Kronheimer"],
]

const topics = ["分析", "代数", "几何", "拓扑", "纽结", "流形"]
const group = [
  0, 0, 0, 0, 4, 1, 1, 2, 2, 2, 0, 1, 0, 0, 0, 3, 5, 3, 5, 5, 1, 3, 3, 3, 1, 1, 4, 4, 2, 4, 4, 5, 5,
  5, 5, 5,
]
export function subject(i: number) {
  return topics[group[i]]
}
const cloth = [
  "#1a5061",
  "#943f2d",
  "#40635a",
  "#353b60",
  "#914124",
  "#256067",
  "#3b4965",
  "#985029",
  "#534061",
  "#334d42",
  "#283951",
  "#7c3640",
]
const ink = "#ffeac0"
const number = (i: number) => String(i + 1).padStart(2, "0")

export function printSpines(material: THREE.MeshStandardMaterial) {
  const canvas = document.createElement("canvas")
  canvas.width = 18 * 80
  canvas.height = 2 * 480
  const ctx = canvas.getContext("2d")!
  bookshelf.forEach(([title, author], i) => {
    ctx.save()
    ctx.translate(80 * (i % 18), 480 * Math.floor(i / 18))
    ctx.fillStyle = cloth[i % 12]
    ctx.fillRect(0, 0, 80, 480)
    ctx.fillStyle = ink
    ctx.fillRect(11, 18, 58, 2)
    ctx.fillRect(11, 450, 58, 2)
    ctx.textAlign = "center"
    ctx.font = "bold 20px Georgia"
    ctx.fillText(number(i), 40, 48)
    ctx.translate(40, 248)
    ctx.rotate(Math.PI / 2)
    ctx.font = 'bold 23px Georgia, "Microsoft YaHei", serif'
    ctx.fillText(title.split(":")[0], 0, 0, 362)
    ctx.font = '16px Georgia, "Microsoft YaHei", serif'
    ctx.fillText(author, 0, 24, 355)
    ctx.restore()
  })
  const atlas = new THREE.CanvasTexture(canvas)
  atlas.colorSpace = THREE.SRGBColorSpace
  atlas.flipY = false
  material.onBeforeCompile = (shader) => {
    shader.uniforms.spines = { value: atlas }
    shader.fragmentShader =
      "uniform sampler2D spines;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `#include <map_fragment>
      vec2 spineUV=(vMapUv*4096.-vec2(0.,3520.))/vec2(1728.,576.);
      if(spineUV.y>=0. && spineUV.x<1.) diffuseColor.rgb=texture2D(spines,spineUV).rgb;`,
      )
  }
  return atlas
}

const printGrid = [66, 76, 32, 1.121, 1.161, 520, 197, 0.456]
// Break at word boundaries. Test the actual typeface on this device, including
// CJK fallback, before choosing a size. Never squeeze an individual line.
function typeset(ctx: CanvasRenderingContext2D, text: string, author = false) {
  const [roman, cjk, byline, leading, spacing, width, headHeight, balance] = printGrid
  const family = 'Georgia, "SimSun", serif'
  const cap = author ? byline : /[\u4e00-\u9fff]/.test(text) ? cjk : roman
  const height = author ? 80 : headHeight
  const gap = author ? spacing : leading
  const words = text.split(" ")
  const font = (size: number) => (author ? "" : "bold ") + size + "px " + family
  for (let size = cap; size >= 16; size--) {
    ctx.font = font(size)
    const lines = [""]
    for (const word of words) {
      const line = (lines.at(-1) + " " + word).trim()
      if (lines.at(-1) && ctx.measureText(line).width > width) lines.push(word)
      else lines[lines.length - 1] = line
    }
    if (
      size * (1 + gap * (lines.length - 1)) > height ||
      lines.some((line) => ctx.measureText(line).width > width)
    )
      continue
    // Rebalance the last line without stranding an initial or a separator.
    for (let j = lines.length - 1; j > 0; j--) {
      const prev = lines[j - 1].split(" ")
      while (prev.length > 1) {
        const next = prev.at(-1) + " " + lines[j]
        if (
          ctx.measureText(next).width > width ||
          ctx.measureText(lines[j]).width >= balance * ctx.measureText(lines[j - 1]).width
        )
          break
        prev.pop()
        lines[j - 1] = prev.join(" ")
        lines[j] = next
      }
    }
    return { lines, size, step: gap * size }
  }
  return { lines: [text], size: 16, step: 18 }
}

// Six families of drawn plates. The binding number changes the projection,
// frequency or section, never a source image from the published book.
function plate(ctx: CanvasRenderingContext2D, i: number) {
  const tau = Math.PI * 2
  const { sin, cos } = Math
  const gold = "#ffbf6b"
  ctx.save()
  ctx.translate(333, 494)
  ctx.beginPath()
  ctx.rect(-320, -159, 640, 318)
  ctx.clip()
  ctx.lineWidth = 2.4
  ctx.lineCap = "round"
  const curve = (point: (t: number) => [number, number], color: string, width = 2.4) => {
    ctx.beginPath()
    for (let j = 0; j <= 280; j++) {
      const [x, y] = point(j / 280)
      ctx.lineTo(x, y)
    }
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke()
  }
  const disc = (x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, tau)
    ctx.fill()
  }
  if (group[i] === 0) {
    // Superposed wave packets across the full bleed.
    disc(i % 2 ? -123 : 133, -59, 64, gold)
    for (let m = -12; m <= 12; m++) {
      const phase = m * 0.074 + i
      curve(
        (t) => {
          const x = (t - 0.5) * 2
          const amplitude = 102 * Math.exp(-1.8 * x * x)
          return [
            x * 330,
            3.6 * m +
              amplitude * sin((1 + (i % 4)) * Math.PI * x + phase) +
              23 * cos((i + 2) * x - m * 0.12),
          ]
        },
        m === 0 ? gold : ink,
        m === 0 ? 5 : 2.3,
      )
    }
  } else if (group[i] === 1) {
    const n = 5 + (i % 6)
    const p = (k: number) => [142 * cos((tau * k) / n + i), 142 * sin((tau * k) / n + i)]
    ctx.rotate(-0.28)
    ctx.scale(1.5, 0.9)
    for (let a = 0; a < n; a++) {
      const [x, y] = p(a)
      for (let b = 0; b < a; b++) {
        const [u, v] = p(b)
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(u, v)
        ctx.strokeStyle = (a + b) % 3 ? ink : gold
        ctx.stroke()
      }
    }
    for (let a = 0; a < n; a++) {
      const [x, y] = p(a)
      disc(x, y, 8, gold)
    }
  } else if (group[i] === 2) {
    for (let n = -13; n <= 13; n++)
      curve(
        (t) => {
          const a = n * 0.064 + i
          const x = 199 * cos(tau * t),
            y = 72 * sin(tau * t)
          return [x * cos(a) - y * sin(a) + n * 5, 0.74 * (y * cos(a) + x * sin(a))]
        },
        n % 5 ? ink : gold,
      )
  } else if (group[i] === 4) {
    // Weave the strands in depth order, leaving a gap at each underpass.
    const q = i === 4 ? 3 : i === 26 ? 5 : i === 27 ? 7 : i === 29 ? 4 : 8
    const strand = (t: number) => {
      const a = t * tau,
        r = 94 + 42 * cos(q * a)
      return [1.44 * r * cos((q % 2 ? 2 : 3) * a), r * sin((q % 2 ? 2 : 3) * a), sin(q * a)]
    }
    // Stroke whole underpasses first. Drawing an outline on each tiny
    // segment would cut its preceding neighbour into a dotted line.
    ctx.lineCap = "butt"
    for (const over of [false, true]) {
      ctx.beginPath()
      for (let j = 0; j < q; j++) {
        for (let k = 0; k <= 70; k++) {
          const [x, y] = strand((j + (over ? 0 : 0.5) + k / 140) / q)
          if (!k) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
      }
      ctx.lineWidth = 24
      ctx.strokeStyle = cloth[i % 12]
      ctx.stroke()
      ctx.lineWidth = 14
      ctx.strokeStyle = over ? ink : gold
      ctx.stroke()
    }
  } else {
    // Sections of a torus and a ruled surface.
    const rings = group[i] === 3
    for (let j = 0; j < 42; j++) {
      const a = (tau * j) / 42
      curve(
        (t) => {
          const b = tau * t
          if (rings) {
            const r = 148 + 59 * cos(b)
            return [r * cos(a), 54 * sin(b) + r * 0.48 * sin(a) + 26 * sin((2 + (i % 4)) * a + i)]
          }
          const phase = b + a * (1 + (i % 3))
          return [181 * cos(b) + 36 * cos(phase), 88 * sin(phase) + 57 * sin(a + i)]
        },
        j % 7 === 0 ? gold : ink,
        j % 7 === 0 ? 3 : 1.65,
      )
    }
  }
  ctx.restore()
}

function paintJacket(canvas: HTMLCanvasElement, i: number, width: number) {
  const [title, author] = bookshelf[i]
  canvas.width = width
  canvas.height = width * 1.25
  const ctx = canvas.getContext("2d")!
  ctx.scale(width / 640, width / 640)
  const color = cloth[i % 12]
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 640, 800)
  ctx.fillStyle = "#fbefce"
  ctx.fillRect(0, 0, 640, 335)
  ctx.fillRect(0, 653, 640, 147)
  ctx.fillStyle = color
  ctx.font = 'bold 24px Georgia,"SimSun",serif'
  ctx.fillText(subject(i), 70, 67)
  ctx.font = "20px Georgia"
  ctx.fillText("M A T H E M A T I C S", 151, 67)
  ctx.font = "bold 46px Georgia"
  ctx.fillText(number(i), 532, 74)
  ctx.fillRect(70, 92, 516, 2)
  ctx.fillRect(70, 677, 516, 2)
  ctx.textBaseline = "middle"
  for (const byline of [false, true]) {
    const { lines, step } = typeset(ctx, byline ? author : title, byline)
    lines.forEach((line, j) =>
      ctx.fillText(line, 70, (byline ? 730 : 216) + (j - (lines.length - 1) / 2) * step),
    )
  }
  plate(ctx, i)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 22, 800)
  const gutter = ctx.createLinearGradient(0, 0, 62, 0)
  gutter.addColorStop(0, "#180b0677")
  gutter.addColorStop(0.24, "#fff8e422")
  gutter.addColorStop(0.49, "#25100a38")
  gutter.addColorStop(1, "#25100a00")
  ctx.fillStyle = gutter
  ctx.fillRect(0, 0, 62, 800)
  ctx.fillStyle = "#53371b0a"
  for (let j = 0; j < 800; j += 4) ctx.fillRect(0, j, 640, 1)
}

// The book opens towards +X in binding coordinates.
export function bookCover(i: number, size: THREE.Vector3) {
  const canvas = document.createElement("canvas")
  paintJacket(canvas, i, 960)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  const cover = new THREE.Mesh(
    new THREE.PlaneGeometry(size.z * 0.987, size.y * 0.989),
    new THREE.MeshStandardMaterial({
      map,
      emissiveMap: map,
      emissive: 0xffeed7,
      emissiveIntensity: 0.065,
      roughness: 0.86,
      envMapIntensity: 1.4,
    }),
  )
  cover.rotation.y = Math.PI / 2
  cover.position.x = size.x / 2 + 0.0002
  return cover
}
