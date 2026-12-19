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

// Cloth colours from the original interior atlas. Print only the spine
// rectangles in a small secondary map, leaving the shared 4K bake untouched.
const cloth = [
  "#344d60",
  "#c6b89b",
  "#775341",
  "#5c6961",
  "#303740",
  "#9b6c4e",
  "#454768",
  "#b8b3a1",
  "#53626e",
  "#947c68",
  "#62634e",
  "#44505a",
]
const ink = (i: number) => ([1, 7, 9].includes(i % 12) ? "#222f38" : "#fff1d5")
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
    ctx.fillStyle = ink(i)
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

// The book opens towards +X in binding coordinates. Typeset just the volume in hand.
export function bookCover(i: number, size: THREE.Vector3) {
  const [title, author] = bookshelf[i]
  const canvas = document.createElement("canvas")
  canvas.width = 640
  canvas.height = 760
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = cloth[i % 12]
  ctx.fillRect(0, 0, 640, 760)
  ctx.strokeStyle = ctx.fillStyle = ink(i)
  ctx.lineWidth = 2
  ctx.strokeRect(34, 28, 580, 704)
  ctx.translate(324, 0)
  ctx.textAlign = "center"
  ctx.font = "22px Georgia"
  ctx.fillText("M A T H E M A T I C S    /    " + number(i), 0, 86)
  ctx.font = `bold ${title.length > 52 ? 36 : 48}px Georgia, "SimSun", serif`
  const lines = [""]
  for (const word of title.split(" ")) {
    const line = (lines.at(-1) + " " + word).trim()
    if (ctx.measureText(line).width > 510 && lines.at(-1)) lines.push(word)
    else lines[lines.length - 1] = line
  }
  const leading = lines.length >= 5 ? 42 : 50
  lines.forEach((line, j) =>
    ctx.fillText(line, 0, 233 + leading * (j - (lines.length - 1) / 2), 520),
  )
  ctx.font = '27px Georgia, "SimSun", serif'
  ctx.fillText(author, 0, 672, 520)
  ctx.lineWidth = 1.4
  for (let k = 0; k < 12; k++) {
    ctx.beginPath()
    for (let j = 0; j <= 480; j++) {
      const t = (j * Math.PI) / 240
      const r = 110 + 43 * Math.cos((3 + (i % 5)) * t + k * 0.13)
      ctx.lineTo(r * Math.cos(2 * t), 476 + 0.8 * r * Math.sin(2 * t))
    }
    ctx.stroke()
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const cover = new THREE.Mesh(
    new THREE.PlaneGeometry(size.z * 0.987, size.y * 0.989),
    new THREE.MeshStandardMaterial({ map, roughness: 0.86, envMapIntensity: 1.4 }),
  )
  cover.rotation.y = Math.PI / 2
  cover.position.x = size.x / 2 + 0.0002
  return cover
}
