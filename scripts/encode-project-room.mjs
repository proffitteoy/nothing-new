// Authored layouts of verified project excerpts; sources are recorded with the atlas.
import sharp from "sharp"
import { fileURLToPath, pathToFileURL } from "node:url"
import { readFile, writeFile, unlink } from "node:fs/promises"

// The cabinet transform and music anchor come from Blender. Build the headset
// in millimetres in that local frame, so changing it never rebakes the room.
async function headphones() {
  const THREE = await import("three")
  const { mergeGeometries } = await import("three/addons/utils/BufferGeometryUtils.js")
  const pieces = []
  const navy = 0x23394e,
    leather = 0x384e61,
    brass = 0xe3ad6a,
    ivory = 0xffe9c4,
    mesh = 0x101d2a
  // Each profile point carries a paint colour, shared by its full ring of vertices.
  function lathe(profile, segments, arc = 2 * Math.PI) {
    const shape = new THREE.LatheGeometry(
      profile.map(([radius, height]) => new THREE.Vector2(radius, height)),
      segments,
      -arc / 2,
      arc,
    )
    const ring = profile.flatMap(([, , color]) => new THREE.Color(color).toArray())
    shape.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        Array(segments + 1)
          .fill(ring)
          .flat(),
        3,
      ),
    )
    if (arc < 2 * Math.PI) {
      // Cap both ends of the swept band, saddle and forks.
      const indices = Array.from(shape.index.array)
      const end = segments * profile.length
      for (let i = 1; i < profile.length - 2; i++)
        indices.push(0, i, i + 1, end, end + i + 1, end + i)
      shape.setIndex(indices)
    }
    pieces.push(shape)
    return shape
  }
  lathe(
    [
      [0, 0, navy],
      [61, 0, navy],
      [67, 3, navy],
      [67, 7, navy],
      [66, 8, brass],
      [65, 10, brass],
      [62, 12, navy],
      [54, 13, leather],
      [52, 13, brass],
      [51, 13, navy],
      [0, 13, navy],
    ],
    24,
  )
  lathe(
    [
      [12, 11, navy],
      [12, 21, navy],
      [8, 24, brass],
      [6, 25, brass],
      [6, 39, brass],
      [7, 40, leather],
      [7, 47, navy],
      [6, 48, brass],
      [6, 327, brass],
      [9, 329, navy],
      [9, 334, navy],
    ],
    14,
  ).translate(0, 0, -31)

  // The saddle follows the underside of the padded band on the same 90 mm arc.
  const hinge = 251
  lathe(
    [
      [78, -20, navy],
      [87, -20, navy],
      [90, -17, leather],
      [90, 37, leather],
      [87, 41, navy],
      [78, 41, navy],
      [78, -20, navy],
    ],
    6,
    0.58,
  )
    .rotateX(-Math.PI / 2)
    .translate(0, hinge, 0)
  lathe(
    [
      [90, -12, leather],
      [94, -18, leather],
      [99, -19, navy],
      [101, -19, brass],
      [105, -17, navy],
      [106, -13, navy],
      [106, 13, navy],
      [105, 17, navy],
      [100, 19, brass],
      [96, 19, navy],
      [90, 12, leather],
      [90, -12, leather],
    ],
    28,
    Math.PI,
  )
    .rotateX(-Math.PI / 2)
    .translate(0, hinge, 0)

  for (const side of [-1, 1]) {
    const y = 184
    // Recessed drivers, rolled cushions, metal bezels and domed ear cups.
    lathe(
      [
        [0, -11, mesh],
        [8, -11.5, leather],
        [10, -12, navy],
        [18, -11, mesh],
        [20, -24, mesh],
        [24, -31, navy],
        [30, -33, leather],
        [36, -32, leather],
        [41, -28, leather],
        [43, -21, leather],
        [43, -13, navy],
        [40, -10, mesh],
        [42, -9, navy],
        [44, -7, brass],
        [44, -4, brass],
        [43, -3, ivory],
        [43, 5, ivory],
        [41, 13, ivory],
        [36, 18, ivory],
        [30, 20, ivory],
        [28, 20, brass],
        [26, 19, brass],
        [25, 18, navy],
        [19, 19, navy],
        [13, 19.5, leather],
        [12, 20, brass],
        [11, 20, brass],
        [10, 19.5, 0x1e726d],
        [0, 20, 0x134847],
      ],
      24,
    )
      .scale(1.24, 1, 1)
      .rotateZ(-side * 1.71)
      .translate(side * 89, y, 0)

    // Slotted outer grille and small enamel badge. Follow the tilt of each
    // driver instead of applying a decal to the front of the headset.
    for (const sign of [-1, 1]) {
      for (let i = -2; i <= 2; i++) {
        const vent = new THREE.BoxGeometry(2.3, 1.6, 8 - Math.abs(i))
        vent.setAttribute(
          "color",
          new THREE.Float32BufferAttribute(
            Array(vent.attributes.position.count).fill(new THREE.Color(mesh).toArray()).flat(),
            3,
          ),
        )
        pieces.push(
          vent
            .translate(i * 5, 19.45, sign * (18 - i * i * 0.31))
            .rotateZ(-side * 1.71)
            .translate(side * 89, y, 0),
        )
      }
    }
    lathe(
      [
        [0, 19, brass],
        [6, 19, brass],
        [6, 21, brass],
        [4, 21, navy],
        [0, 21, navy],
      ],
      6,
    )
      .rotateZ(-side * 1.71)
      .translate(side * 89, y, 0)

    // A swivel at either end of the fork allows the cup to tilt inward.
    const x = side * 96
    lathe(
      [
        [45, -3, brass],
        [50, -3, brass],
        [51, 0, brass],
        [50, 3, brass],
        [45, 3, brass],
        [45, -3, brass],
      ],
      16,
      Math.PI,
    )
      .rotateX(-Math.PI / 2)
      .rotateY(Math.PI / 2)
      .scale(1, 1.25, 1)
      .translate(x, y, 0)
    for (const end of [-1, 1])
      lathe(
        [
          [7, 40, navy],
          [7, 49, navy],
          [6, 52, brass],
          [0, 52, brass],
        ],
        10,
      )
        .rotateX((end * Math.PI) / 2)
        .translate(x, y, 0)
    lathe(
      [
        [7, 239, navy],
        [8, 240, brass],
        [8, 244, brass],
        [9, 245, navy],
        [9, 253, navy],
        [0, 253, navy],
      ],
      12,
    )
      .scale(1, 1, 2.1)
      .translate(x, 0, 0)
  }
  // Present one cup in three-quarter view from the desk camera.
  const model = mergeGeometries(pieces).rotateY(0.65).scale(0.001, 0.001, 0.001)
  model.computeBoundingBox()
  return model
}

// Bake Three's neutral studio once. The packed CubeUV map includes all
// roughness levels. Like opening-preview, use an external Playwright install.
if (process.argv.includes("--lighting")) {
  const { build } = await import("esbuild")
  const { chromium } = await import(
    process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright"
  )
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import * as THREE from "three"
        import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"
        const renderer = new THREE.WebGLRenderer()
        const env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04, .1, 100, {size:128})
        const data = new Uint16Array(env.width * env.height * 4)
        renderer.readRenderTargetPixels(env, 0, 0, env.width, env.height, data)
        if (env.width !== 384 || env.height !== 512 || !data.some((n,i)=>i%4===0 && n>0))
          throw Error("Invalid CubeUV bake")
        for (let i=0; i<data.length; i+=4)
          if(data[i]!==data[i+1] || data[i]!==data[i+2]) throw Error("Expected a neutral studio")
        window.light = Array.from(data.filter((_,i)=>i%4===0))
      `,
    },
    bundle: true,
    write: false,
  })
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  try {
    const page = await browser.newPage()
    const values = await page.evaluate(bundle.outputFiles[0].text + "\nwindow.light")
    await writeFile(
      new URL("../public/projects-room/light-r184.bin", import.meta.url),
      new Uint16Array(values),
    )
  } finally {
    await browser.close()
  }
  process.exit(0)
}

if (process.argv.includes("--surfaces")) {
  const { format } = await import("prettier")
  const keys = []
  const add = (label, x, row, units = 1) => keys.push({ label, x, row, units })
  const row = (index, items) => {
    let x = 0
    for (const item of items) {
      const [label, width = 1] = Array.isArray(item) ? item : [item]
      add(label, x, index, width)
      x += width
    }
  }
  row(4, [..."`1234567890-=", ["Backspace", 2]])
  row(3, [["Tab", 1.5], ..."QWERTYUIOP[]", ["\\", 1.5]])
  row(2, [["Caps", 1.75], ..."ASDFGHJKL;'", ["Enter", 2.25]])
  row(1, [["Shift", 2.25], ..."ZXCVBNM,./", ["Shift", 2.75]])
  row(0, [
    ["Ctrl", 1.25],
    ["Win", 1.25],
    ["Alt", 1.25],
    ["", 6.25],
    ["Alt", 1.25],
    ["Fn", 1.25],
    ["Menu", 1.25],
    ["Ctrl", 1.25],
  ])
  add("Esc", 0, 5)
  for (let i = 0; i < 12; i++) add(`F${i + 1}`, 2 + i + Math.floor(i / 4) * 0.5, 5)
  for (const [r, labels] of [
    [5, ["PrtSc", "ScrLk", "Pause"]],
    [4, ["Ins", "Home", "PgUp"]],
    [3, ["Del", "End", "PgDn"]],
    [0, ["←", "↓", "→"]],
  ])
    labels.forEach((label, i) => add(label, 15.5 + i, r))
  add("↑", 16.5, 1)
  const books = [
    ["TOPOLOGY", "#344d60"],
    ["ANALYSIS", "#c6b89b"],
    ["GEOMETRY", "#775341"],
    ["PROBABILITY", "#5c6961"],
    ["ALGORITHMS", "#303740"],
    ["LINEAR ALGEBRA", "#9b6c4e"],
    ["PERSISTENCE", "#454768"],
    ["GRAPH THEORY", "#b8b3a1"],
    ["MEASURE THEORY", "#53626e"],
    ["RESEARCH NOTES", "#947c68"],
    ["NUMERICAL METHODS", "#62634e"],
    ["TOPOLOGICAL DATA", "#44505a"],
  ]
  const surfaces = {
    campus: [3072, 0, 1024, 576],
    iris: [3072, 592, 1024, 640],
    topp: [3072, 1248, 768, 1344],
    whiteboard: [3072, 2608, 1024, 576],
    manuscript: [1792, 3328, 768, 768],
    "notes-left": [2560, 3328, 512, 768],
    "notes-right": [3072, 3328, 512, 768],
  }
  const escaped = (value) =>
    String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  const rect = (x, y, w, h, fill, radius = 0) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${fill}"/>`
  const text = (x, y, value, size = 16, fill = "#263747", extra = "") =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${escaped(value)}</text>`
  const line = (x1, y1, x2, y2, color, width = 1) =>
    `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${color}" stroke-width="${width}" fill="none"/>`
  const circle = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
  const pieces = []
  const place = (id, body, viewWidth, viewHeight) => {
    const [x, y, w, h] = surfaces[id]
    pieces.push(
      `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${viewWidth ?? w} ${viewHeight ?? h}" preserveAspectRatio="none">${body}</svg>`,
    )
  }
  // The work list below comes from the Web repository's current development docs.
  let campus = rect(0, 0, 1024, 576, "#f5f7f8") + rect(0, 0, 1024, 42, "#263d48")
  campus += text(23, 28, "ai-data-competitions-ui  /  docs", 18, "#e5edf0")
  campus += rect(0, 42, 220, 534, "#e7ecee")
  for (const [i, label] of [
    "开发文档",
    "页面结构与用户流程",
    "HTTP 接口参考",
    "搜索协议",
    "荣誉展示图片加载与分页",
    "竞赛数据分析页面重建",
  ].entries())
    campus += text(18, 87 + i * 48, label, i ? 13 : 20, i === 4 ? "#146478" : "#465b64")
  campus += text(252, 100, "荣誉展示 · 图片与分页", 30)
  campus += text(253, 138, "开发计划 / 待实现", 17, "#687e87")
  const tasks = [
    ["P0", "分层分页与图片预算", "先限制首屏素材，再加载后续条目。"],
    ["P1", "缓存协商", "核对资源更新与浏览器缓存行为。"],
    ["P2", "缩略图及实测验收", "补齐缩略图，并按实际页面检查。"],
  ]
  tasks.forEach(([phase, title, note], i) => {
    const y = 181 + i * 108
    campus += line(252, y, 979, y, "#dbe3e6") + text(254, y + 39, phase, 20, "#347288")
    campus += text(313, y + 39, title, 23) + text(314, y + 73, note, 17, "#6b7d85")
  })
  campus += text(253, 550, "公开门户 → Web / BFF → API → PostgreSQL", 16, "#536d79")
  place("campus", campus)
  let iris = rect(0, 0, 1024, 640, "#182027") + rect(0, 0, 1024, 35, "#27313a")
  iris +=
    text(18, 24, "Iris Terminal", 15, "#d8e1e6") + text(851, 24, "—     □     ×", 16, "#9babb5")
  iris += rect(0, 35, 226, 576, "#1e2831") + text(20, 69, "WORKSPACE", 12, "#91a5b4")
  for (const [i, label] of [
    "⌄  homology-operator-lab",
    "   docs / proof",
    "   PROOF.md",
    "⌄  formalization",
    "   Basic.lean",
    "   Construction.lean",
    "   Persistence.lean",
    "   README.md",
  ].entries())
    iris += text(19, 106 + 29 * i, label, 15, i === 6 ? "#a9cad6" : "#93a5b4")
  iris += rect(238, 46, 162, 30, "#31414c", 4) + text(254, 66, "research / main", 13, "#d2e0e7")
  iris +=
    text(251, 112, "同调算子 · 构造与证明", 24, "#e0e6e8") +
    text(251, 142, "Construction.lean  /  cycle retraction", 15, "#899fad")
  for (const [x, y, label] of [
    [332, 210, "边界矩阵"],
    [526, 283, "循环回缩 R"],
    [750, 210, "同调投影 P"],
  ]) {
    iris += rect(x - 76, y - 25, 158, 53, "#273641", 6) + text(x - 60, y + 7, label, 15, "#c5d9df")
  }
  iris += line(413, 212, 451, 275, "#648597", 2) + line(605, 277, 675, 214, "#648597", 2)
  iris +=
    rect(242, 346, 753, 205, "#111a22", 4) +
    text(260, 375, "TERMINAL    ·    research", 12, "#91a5b4")
  const terminal = [
    "def cycleRetraction (A : C →ₗ[𝕜] V)",
    "    (G : V →ₗ[𝕜] C) : C →ₗ[𝕜] C :=",
    "  LinearMap.id - G.comp A",
    "-- F₂: R = I + GA",
    "-- 核对 Lean 假设与论文假设的对应",
  ]
  terminal.forEach(
    (value, i) =>
      (iris += text(
        260,
        409 + i * 26,
        value,
        16,
        i === 3 ? "#789a89" : "#c0cfda",
        'font-family="Consolas,monospace"',
      )),
  )
  iris +=
    text(246, 585, "研究摘录 · 部分形式化，整篇尚未完成", 15, "#8ba0ad") +
    rect(0, 611, 1024, 29, "#355063") +
    text(17, 631, "Iris  /  workspace     •     UTF-8", 12, "#deeaed")
  place("iris", iris)
  let topp =
    rect(0, 0, 768, 1344, "#f0f2f3") +
    rect(0, 0, 768, 39, "#d7dce0") +
    text(19, 27, "Topp  /  diagram-distance.ipynb", 17)
  topp +=
    rect(0, 39, 768, 61, "#e7ebed") +
    text(21, 76, "File   Edit   View   Run   Kernel", 19, "#4c5b64")
  topp +=
    text(47, 159, "Persistence diagram distances", 29) +
    text(48, 199, "Topp  /  bottleneck · Wasserstein", 20, "#6b7a85")
  topp +=
    rect(42, 231, 684, 233, "#e2e7eb", 6) +
    text(59, 263, "[ ]  import topp", 21, "#314b66", 'font-family="Consolas,monospace"') +
    text(
      115,
      304,
      "x = [[0., 1.], [0.3, 0.8]]",
      21,
      "#314b66",
      'font-family="Consolas,monospace"',
    ) +
    text(
      115,
      346,
      "y = [[0., 1.1], [0.4, 0.9]]",
      21,
      "#314b66",
      'font-family="Consolas,monospace"',
    ) +
    text(
      115,
      390,
      "q = topp.prepare_diagram(x)",
      21,
      "#314b66",
      'font-family="Consolas,monospace"',
    ) +
    text(
      115,
      432,
      "topp.bottleneck_distances(q, [y])",
      20,
      "#314b66",
      'font-family="Consolas,monospace"',
    )
  topp += rect(42, 486, 684, 534, "#fcfcfb", 6) + text(77, 523, "README / Quick start", 23)
  for (let i = 0; i < 6; i++) {
    topp +=
      line(116 + i * 104, 512, 116 + i * 104, 928, "#e1e5e8") +
      line(116, 928 - i * 83, 636, 928 - i * 83, "#e1e5e8")
    topp += text(111 + i * 104, 957, (i / 5).toFixed(1), 16, "#788793")
  }
  topp +=
    line(116, 512, 116, 928, "#647681", 2) +
    line(116, 928, 636, 928, "#647681", 2) +
    line(116, 928, 636, 512, "#9caeb6", 2)
  for (const [x, y, dx, dy] of [
    [116, 582, 0, -35],
    [272, 651, 52, -35],
  ])
    topp +=
      line(x, y, x + dx, y + dy, "#bcc5ca", 3) +
      circle(x, y, 6, "#516c88") +
      circle(x + dx, y + dy, 5, "#ae785a")
  topp += text(323, 995, "birth", 19, "#586b78") + text(73, 540, "death", 16, "#586b78")
  topp +=
    circle(96, 1074, 6, "#516c88") +
    text(116, 1081, "Diagram A", 20) +
    circle(352, 1074, 6, "#ae785a") +
    text(373, 1081, "Diagram B", 20)
  topp +=
    text(47, 1153, "Exact bottleneck / W1-L∞ / W2-L2", 22) +
    text(47, 1191, "prepare once → compare many", 22, "#687d87") +
    text(47, 1276, "Topp README · 公开 API 示例", 19, "#788791")
  place("topp", topp)

  let board = rect(0, 0, 1024, 576, "#e7ecee")
  board += text(46, 65, "同调算子 / 构造与待核对问题", 32, "#284c60")
  board += line(46, 85, 974, 85, "#879fa9", 2)
  board += text(48, 133, "F₂       A = ∂ₖ,   D = ∂ₖ₊₁       AD = 0", 28)
  board += text(
    53,
    206,
    "AGA = A     →     R = I + GA",
    36,
    "#263d53",
    'font-family="Cambria Math,serif"',
  )
  board += text(
    53,
    276,
    "DUD = D    →     P = (I + DU)R",
    36,
    "#263d53",
    'font-family="Cambria Math,serif"',
  )
  board += text(
    60,
    351,
    "P² = P       AP = 0       PD = 0",
    33,
    "#387287",
    'font-family="Cambria Math,serif"',
  )
  board += line(56, 367, 724, 367, "#7897a2", 2)
  board += text(49, 435, "下一步：逐命题核对 Lean 与论文的假设", 28)
  board += text(50, 489, "已知边界：整篇形式化尚未完成", 23, "#647884")
  board += text(50, 544, "homology-operator-lab / Construction.lean", 19, "#7c8c94")
  // Small pen diagram follows the kernel/image description, without invented data.
  for (const [x, y, label] of [
    [830, 157, "Cₖ"],
    [936, 252, "Zₖ"],
    [820, 347, "Hₖ"],
  ])
    board += circle(x, y, 7, "#3d7183") + text(x + 14, y + 8, label, 22)
  board += line(832, 169, 930, 239, "#567b8b", 3) + line(930, 265, 826, 333, "#567b8b", 3)
  place("whiteboard", board)

  let manuscript = rect(0, 0, 768, 768, "#e7e9e7")
  manuscript +=
    text(47, 61, "早期谣言传播树", 31) + text(48, 96, "拓扑特征 / 工作手稿", 21, "#697b82")
  manuscript += line(47, 115, 721, 115, "#b9c4c8", 2)
  manuscript += text(48, 159, "传播树 → 点云 → 复形 → 持续同调", 25, "#355b72")
  const tree = [
    [372, 220],
    [230, 303],
    [510, 303],
    [145, 392],
    [300, 392],
    [460, 392],
    [603, 392],
  ]
  for (const [a, b] of [
    [0, 1],
    [0, 2],
    [1, 3],
    [1, 4],
    [2, 5],
    [2, 6],
  ])
    manuscript += line(...tree[a], ...tree[b], "#547484", 3)
  tree.forEach(([x, y], i) => {
    manuscript += circle(x, y, 8, "#355d77") + text(x + 15, y - 10, i ? `v${i}` : "source", 17)
  })
  manuscript += text(
    48,
    479,
    "run_topology_pipeline.py",
    24,
    "#3e596d",
    'font-family="Consolas,monospace"',
  )
  for (const [i, label] of [
    "build_event_point_clouds.py",
    "build_event_complexes.py",
    "compute_event_homology.py",
  ].entries())
    manuscript += text(
      72,
      524 + i * 43,
      `${i + 1}.  ${label}`,
      22,
      "#536674",
      'font-family="Consolas,monospace"',
    )
  manuscript += text(49, 706, "复现：输入窗口 / 标签 / 特征构造逐项对照", 23, "#527789")
  place("manuscript", manuscript)

  const notes = [
    [
      "notes-left",
      "循环回缩",
      ["F₂: AD = 0", "AGA = A", "R = I + GA", "AR = A + AGA = 0", "z ∈ ker A ⇒ Rz = z"],
      "Construction.lean / cycleRetraction",
    ],
    [
      "notes-right",
      "边界消去",
      ["DUD = D", "Q = I + DU", "QD = D + DUD = 0", "P = QR", "P² = P"],
      "逐命题核对：系数 / 假设 / 结论",
    ],
  ]
  for (const [id, title, equations, footer] of notes) {
    let body = rect(0, 0, 512, 768, "#e9eceb") + text(42, 73, title, 36, "#305a70")
    for (let y = 132; y < 710; y += 52) body += line(30, y, 486, y, "#c6d4db")
    equations.forEach((value, i) => {
      body += text(43, 183 + i * 90, value, 27, "#375779", 'font-family="Cambria Math,serif"')
    })
    body += text(36, 727, footer, 15, "#738590")
    place(id, body)
  }
  // Short working notes use the same verified sources as the larger surfaces.
  for (const [i, [title, first, second]] of [
    ["同调算子", "AD = 0", "R = I + GA"],
    ["Lean 核对", "Construction.lean", "假设 ↔ 论文"],
    ["Topp", "prepare_diagram", "批量距离比较"],
    ["传播树", "点云 → 复形", "持续同调"],
    ["竞赛平台", "图片预算 · 分页", "缓存 · 缩略图"],
  ].entries()) {
    const id = `pin-${i}`
    surfaces[id] = [3584 + (i % 2) * 256, 3328 + Math.floor(i / 2) * 256, 256, 256]
    place(
      id,
      rect(0, 0, 256, 256, "#e6e9e6") +
        text(22, 65, title, 29, "#315369") +
        line(22, 87, 231, 87, "#c1ced3") +
        text(22, 139, first, 20) +
        text(22, 185, second, 23, "#4b6f80"),
    )
  }
  // Individually allocated print patches keep illumination distinct per physical object.
  const allKeys = [
    ...keys.map((k) => ({ ...k, laptop: false })),
    ...keys.filter((k) => k.x < 15).map((k) => ({ ...k, laptop: true })),
  ]
  allKeys.forEach((key, index) => {
    key.surface = `key-${index}`
    surfaces[key.surface] = [(index % 48) * 64, 3072 + Math.floor(index / 48) * 64, 64, 64]
    const labelSize = key.label.length > 3 ? 11 : key.label.length > 1 ? 14 : 24
    place(
      key.surface,
      rect(0, 0, 64, 64, key.laptop ? "#202830" : "#dfe5e9") +
        text(
          8,
          29,
          key.label,
          labelSize,
          key.laptop ? "#c7ccce" : "#394148",
          'font-family="Consolas,monospace"',
        ),
    )
  })
  const volumes = Array.from({ length: 36 }, (_, index) => {
    const [title, color] = books[index % books.length]
    const id = `book-${index}`
    surfaces[id] = [(index % 18) * 96, 3520 + Math.floor(index / 18) * 288, 96, 288]
    const pale = [1, 7, 9].includes(index % books.length)
    const print = pale ? "#373e41" : "#e9e2ce"
    place(
      id,
      rect(0, 0, 96, 576, color) +
        rect(4, 0, 2, 576, pale ? "#afa18a" : "#28313a") +
        rect(88, 0, 2, 576, pale ? "#dbd0b9" : "#6f7879") +
        line(17, 40, 77, 40, print) +
        text(48, 83, String((index % 12) + 1).padStart(2, "0"), 19, print, 'text-anchor="middle"') +
        `<g transform="translate(52,125) rotate(90)">${text(0, 0, title, 22, print)}</g>` +
        line(17, 486, 77, 486, print) +
        text(48, 518, "STUDY", 13, print, 'text-anchor="middle"') +
        text(48, 541, "LIBRARY", 10, print, 'text-anchor="middle"'),
      96,
      576,
    )
    return { id, title, color }
  })
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4096" height="4096" font-family="Microsoft YaHei,Segoe UI,sans-serif">${pieces.join("")}</svg>`
  await sharp(Buffer.from(svg))
    .png()
    .toFile(fileURLToPath(new URL("../design/projects-room/study-details.png", import.meta.url)))
  await writeFile(
    new URL("../design/projects-room/study-details.json", import.meta.url),
    await format(
      JSON.stringify(
        {
          surfaces,
          keys: allKeys,
          books: volumes,
          sources: [
            {
              surfaces: ["whiteboard", "iris", "notes-left", "notes-right", "pin-0", "pin-1"],
              repository: "proffitteoy/homology-operator-lab",
              paths: [
                "README.md",
                "formalization/README.md",
                "formalization/HomologyProjections/Construction.lean",
              ],
            },
            {
              surfaces: ["topp", "pin-2"],
              repository: "proffitteoy/Topp",
              path: "README.md",
              blob: "9b5df3751d91f33f3978c8e7f57bb48c8cd92194",
            },
            {
              surfaces: ["manuscript", "pin-3"],
              repository: "proffitteoy/early-rumor-propagation-tda",
              path: "topology/README.md",
            },
            {
              surfaces: ["campus", "pin-4"],
              repository: "gduf-community/ai-data-competitions-ui",
              paths: ["README.md", "docs/荣誉展示图片加载与分页计划.md"],
            },
          ],
        },
        null,
        2,
      ),
      { parser: "json" },
    ),
  )
  console.log(
    `Original detail atlas: 3 displays, ${allKeys.length} key legends, ${volumes.length} book spines`,
  )
} else if (process.argv.includes("--model")) {
  const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = await import("meshoptimizer")
  const { studyProps } = await import("./study-props.mjs")
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready])
  const path = new URL("../public/projects-room/study.glb", import.meta.url)
  const bytes = await readFile(path)
  const jsonLength = bytes.readUInt32LE(12)
  const asset = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"))
  const source = bytes.subarray(28 + jsonLength)
  const nodeFor = (name) => asset.nodes.find((node) => node.name === name)
  const parts = (name) => asset.meshes[nodeFor(name).mesh].primitives
  const replacements = new Map()
  function unpack(id) {
    const accessor = asset.accessors[id]
    const view = asset.bufferViews[accessor.bufferView]
    const ArrayType = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[
      accessor.componentType
    ]
    const replacement = replacements.get(accessor.bufferView)
    if (replacement)
      return new ArrayType(
        replacement.buffer,
        replacement.byteOffset,
        replacement.byteLength / ArrayType.BYTES_PER_ELEMENT,
      )
    const ext = view.extensions?.EXT_meshopt_compression
    const bytes = new Uint8Array(view.byteLength)
    if (ext)
      MeshoptDecoder.decodeGltfBuffer(
        bytes,
        ext.count,
        ext.byteStride,
        source.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength),
        ext.mode,
        ext.filter,
      )
    else bytes.set(source.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength))
    return new ArrayType(bytes.buffer, accessor.byteOffset ?? 0)
  }
  function replace(id, array, size) {
    if (id === undefined) {
      const bufferView = asset.bufferViews.push({ target: size === 1 ? 34963 : 34962 }) - 1
      id = asset.accessors.push({ bufferView }) - 1
    }
    const accessor = asset.accessors[id]
    const view = asset.bufferViews[accessor.bufferView]
    accessor.count = array.length / size
    accessor.type = [null, "SCALAR", "VEC2", "VEC3"][size]
    accessor.componentType =
      array instanceof Uint16Array ? 5123 : array instanceof Uint32Array ? 5125 : 5126
    view.byteLength = array.byteLength
    delete view.extensions
    replacements.set(
      accessor.bufferView,
      Buffer.from(array.buffer, array.byteOffset, array.byteLength),
    )
    return id
  }

  // Blender keeps editable placement proxies. Remove only those surfaces in
  // the first packing pass. Preserve the order of all 36 removable books.
  function compact(part, indices) {
    const remap = new Map()
    const faces = new Uint16Array(indices.length)
    for (const [i, old] of indices.entries()) {
      if (!remap.has(old)) remap.set(old, remap.size)
      faces[i] = remap.get(old)
    }
    if (remap.size > 65535) throw Error("Too many vertices in study part")
    for (const [semantic, id] of Object.entries(part.attributes)) {
      const data = unpack(id)
      const size = data.length / asset.accessors[id].count
      const result = new data.constructor(remap.size * size)
      for (const [old, index] of remap)
        result.set(data.subarray(old * size, old * size + size), index * size)
      replace(id, result, size)
      if (semantic === "POSITION") {
        asset.accessors[id].min = []
        asset.accessors[id].max = []
        for (let axis = 0; axis < 3; axis++) {
          const values = result.filter((_, i) => i % 3 === axis)
          asset.accessors[id].min[axis] = Math.min(...values)
          asset.accessors[id].max[axis] = Math.max(...values)
        }
      }
    }
    part.indices = replace(part.indices, faces, 1)
  }
  if (!nodeFor("stoneware")) {
    for (const name of ["room", "iris", "wall_back", "notes"]) {
      const [part] = parts(name)
      const pos = unpack(part.attributes.POSITION),
        uv = unpack(part.attributes.TEXCOORD_0)
      const indices = unpack(part.indices)
      const proxy = (i) => {
        const x = pos[3 * i],
          y = pos[3 * i + 1],
          z = pos[3 * i + 2]
        if (name === "wall_back")
          return x > 0.67 && x < 1.61 && y > 1.436 && y < 1.47 && z > -1.52 && z < -1.47
        if (name === "notes")
          return Math.abs(x) < 0.024 && y > -0.003 && z > -0.095 && Math.abs(z - 0.097) > 0.00001
        if (uv[2 * i + 1] >= 0.75 && uv[2 * i + 1] < 0.8125) return true // both keyboards
        if (name !== "room") return false
        // Local coordinates include the room node's -22 mm / +150 mm offset.
        return (
          (x > -1.17 && x < -1.04 && y > 0.761 && y < 0.874 && z > -0.59 && z < -0.51) ||
          (x > 0.387 && x < 0.537 && y > 0.761 && y < 0.774 && z > -0.397 && z < -0.347) ||
          (x > -0.002 && x < 0.1 && y > 0.767 && y < 0.82 && z > -0.51 && z < -0.38) ||
          (x > -0.47 && x < -0.08 && y > 0.794 && y < 0.8 && z > -0.61 && z < -0.34)
        )
      }
      const keep = []
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i],
          b = indices[i + 1],
          c = indices[i + 2]
        if (!(proxy(a) && proxy(b) && proxy(c))) keep.push(a, b, c)
      }
      const removed = (indices.length - keep.length) / 3
      if (removed !== { room: 6958, iris: 2220, wall_back: 1568, notes: 192 }[name])
        throw Error(`Unexpected Blender proxy layout on ${name}: ${removed} faces`)
      compact(part, keep)
    }
    // Reallocate sub-millimetre bevels on the cabinet and chair frame.
    // Lock the UV island boundaries and keep all original surface attributes.
    for (const part of parts("room")) {
      if (
        !["drawer_cabinet", "modern_arm_chair_01_legs"].includes(
          asset.materials[part.material].name,
        )
      )
        continue
      const indices = unpack(part.indices)
      const [reduced] = MeshoptSimplifier.simplify(
        Uint32Array.from(indices),
        unpack(part.attributes.POSITION),
        3,
        0,
        0.0003,
        ["LockBorder", "ErrorAbsolute"],
      )
      compact(part, reduced)
    }
  }

  const { keys, surfaces } = JSON.parse(
    await readFile(new URL("../design/projects-room/study-details.json", import.meta.url), "utf8"),
  )
  const props = studyProps(keys, surfaces)
  props.push({
    name: "headphones",
    geometry: await headphones(),
    finish: "Studio headphones",
    metal: 0.22,
    roughness: 0.51,
  })
  for (const { name, parent, geometry, finish, metal = 0, roughness = 0.55 } of props) {
    if (!nodeFor(name)) {
      const mesh = asset.meshes.push({ name, primitives: [{ attributes: {} }] }) - 1
      const child = asset.nodes.push({ name, mesh }) - 1
      ;(nodeFor(parent).children ??= []).push(child)
    }
    const [part] = parts(name)
    const attrs = part.attributes
    if (finish) {
      const material = {
        name: finish,
        pbrMetallicRoughness: { metallicFactor: metal, roughnessFactor: roughness },
      }
      const index = asset.materials.findIndex((m) => m.name === finish)
      if (index === -1) part.material = asset.materials.push(material) - 1
      else {
        asset.materials[index] = material
        part.material = index
      }
    } else {
      // Only the key legends use the atlas. Keep the case lighting off the
      // key tops, and the keys out of the book-spine picking mesh.
      const index = asset.materials.findIndex((m) => m.name === "Key legends")
      const { baseColorTexture } = asset.materials[parts("room")[0].material].pbrMetallicRoughness
      part.material =
        index === -1
          ? asset.materials.push({
              name: "Key legends",
              pbrMetallicRoughness: { baseColorTexture, metallicFactor: 0, roughnessFactor: 0.67 },
            }) - 1
          : index
    }
    // Reuse the Blender headset's UV accessor when replacing its proxy.
    if (name === "headphones") {
      attrs.COLOR_0 ??= attrs.TEXCOORD_0
      delete attrs.TEXCOORD_0
    }
    for (const [semantic, attr] of [
      ["POSITION", "position"],
      ["NORMAL", "normal"],
      ["COLOR_0", "color"],
      ["TEXCOORD_0", "uv"],
    ]) {
      if (semantic === "TEXCOORD_0" && finish) continue
      const data = geometry.attributes[attr]
      attrs[semantic] = replace(attrs[semantic], data.array, data.itemSize)
    }
    // The axis of a lathe and the tip of a taper share positions.
    // Discard collapsed triangles before shipping or building picking BVHs.
    const faces = geometry.index.array,
      p = geometry.attributes.position.array
    const same = (a, b) =>
      p[a * 3] === p[b * 3] && p[a * 3 + 1] === p[b * 3 + 1] && p[a * 3 + 2] === p[b * 3 + 2]
    const keep = []
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i],
        b = faces[i + 1],
        c = faces[i + 2]
      if (!same(a, b) && !same(a, c) && !same(b, c)) keep.push(a, b, c)
    }
    compact(part, keep)
  }
  let fallbackLength = 0
  const chunks = []
  let length = 0
  const append = (data) => {
    const padding = (4 - (length % 4)) % 4
    if (padding) {
      chunks.push(Buffer.alloc(padding))
      length += padding
    }
    const offset = length
    chunks.push(data)
    length += data.length
    return offset
  }
  const imageViews = new Set(asset.images.map((image) => image.bufferView))
  const surfaceData = new Set(
    asset.materials
      .flatMap((mat) => [
        mat.normalTexture?.index,
        mat.occlusionTexture?.index,
        mat.pbrMetallicRoughness?.metallicRoughnessTexture?.index,
      ])
      .filter((index) => index !== undefined)
      .map(
        (index) =>
          asset.textures[index].source ?? asset.textures[index].extensions.EXT_texture_webp.source,
      ),
  )
  const normalImages = new Set(
    asset.materials
      .filter((mat) => mat.normalTexture)
      .map((mat) => {
        const texture = asset.textures[mat.normalTexture.index]
        return texture.source ?? texture.extensions.EXT_texture_webp.source
      }),
  )
  for (const [imageIndex, image] of asset.images.entries()) {
    const view = asset.bufferViews[image.bufferView]
    const raw = source.subarray(view.byteOffset, view.byteOffset + view.byteLength)
    // Colour can use perceptual encoding. A normal's components are data, not colour.
    const metadata = await sharp(raw).metadata()
    const atlas = image.name.startsWith("study-")
    const limit = atlas
      ? image.name === "study-orm"
        ? 768
        : image.name === "study-normal"
          ? 1792
          : 4096
      : surfaceData.has(imageIndex)
        ? normalImages.has(imageIndex) && image.name.startsWith("laminate_floor_02")
          ? 768
          : 512
        : 1024
    const pipeline = sharp(raw)
    if (metadata.width > limit) pipeline.resize({ width: limit })
    const data =
      metadata.format === "webp" && metadata.width <= limit
        ? raw
        : await pipeline
            .webp(
              surfaceData.has(imageIndex)
                ? { lossless: true, effort: 6 }
                : { quality: atlas ? 92 : 90, effort: 6 },
            )
            .toBuffer()
    view.buffer = 0
    view.byteOffset = append(data)
    view.byteLength = data.length
    image.mimeType = "image/webp"
  }
  for (const [index, view] of asset.bufferViews.entries()) {
    if (imageViews.has(index)) continue
    const sourceOffset = view.byteOffset ?? 0
    view.byteOffset = fallbackLength
    fallbackLength += Math.ceil(view.byteLength / 4) * 4
    const existing = view.extensions?.EXT_meshopt_compression
    if (existing) {
      const data = source.subarray(existing.byteOffset, existing.byteOffset + existing.byteLength)
      MeshoptDecoder.decodeGltfBuffer(
        new Uint8Array(view.byteLength),
        existing.count,
        existing.byteStride,
        data,
        existing.mode,
        existing.filter,
      )
      existing.byteOffset = append(data)
      continue
    }
    const accessor = asset.accessors.find((accessor) => accessor.bufferView === index)
    if (!accessor) throw new Error(`Unreferenced geometry buffer view ${index}`)
    const width = accessor.componentType === 5123 ? 2 : 4
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type]
    const stride = view.byteStride ?? width * components
    const count = view.byteLength / stride
    const mode = view.target === 34963 ? "INDICES" : "ATTRIBUTES"
    const raw =
      replacements.get(index) ?? source.subarray(sourceOffset, sourceOffset + view.byteLength)
    const encoded = MeshoptEncoder.encodeGltfBuffer(raw, count, stride, mode)
    const decoded = new Uint8Array(raw.length)
    MeshoptDecoder.decodeGltfBuffer(decoded, count, stride, encoded, mode)
    if (!Buffer.from(decoded).equals(raw)) throw new Error(`Lossless round trip failed: ${index}`)
    view.buffer = 1
    view.extensions = {
      EXT_meshopt_compression: {
        buffer: 0,
        byteOffset: append(Buffer.from(encoded)),
        byteLength: encoded.length,
        byteStride: stride,
        count,
        mode,
        filter: "NONE",
      },
    }
  }
  for (const texture of asset.textures) {
    texture.extensions = {
      EXT_texture_webp: { source: texture.source ?? texture.extensions.EXT_texture_webp.source },
    }
    delete texture.source
  }
  asset.extensionsUsed = [
    ...new Set([...(asset.extensionsUsed ?? []), "EXT_meshopt_compression", "EXT_texture_webp"]),
  ]
  asset.extensionsRequired = [
    ...new Set([
      ...(asset.extensionsRequired ?? []),
      "EXT_meshopt_compression",
      "EXT_texture_webp",
    ]),
  ]
  asset.buffers = [
    { byteLength: length },
    {
      byteLength: fallbackLength,
      extensions: { EXT_meshopt_compression: { fallback: true } },
    },
  ]
  const json = Buffer.from(JSON.stringify(asset))
  const jsonPadding = Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)
  const binary = Buffer.concat(chunks)
  const binPadding = Buffer.alloc((4 - (binary.length % 4)) % 4)
  const header = Buffer.alloc(20)
  header.write("glTF")
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + json.length + jsonPadding.length + binary.length + binPadding.length, 8)
  header.writeUInt32LE(json.length + jsonPadding.length, 12)
  header.writeUInt32LE(0x4e4f534a, 16)
  const binHeader = Buffer.alloc(8)
  binHeader.writeUInt32LE(binary.length + binPadding.length)
  binHeader.writeUInt32LE(0x004e4942, 4)
  const triangles = asset.meshes
    .flatMap((m) => m.primitives)
    .reduce((n, p) => n + asset.accessors[p.indices].count / 3, 0)
  console.log("Total triangles", triangles)
  if (triangles >= 100000 || header.readUInt32LE(8) >= 8 * 1024 * 1024)
    throw Error(`Room budget exceeded: ${triangles} triangles, ${header.readUInt32LE(8)} bytes`)
  await writeFile(path, Buffer.concat([header, json, jsonPadding, binHeader, binary, binPadding]))
  console.log(
    `PBR GLB: ${bytes.length} → ${header.readUInt32LE(8)} bytes; exact geometry and UV round trips`,
  )
  const atlasPath = new URL("../design/projects-room/study-atlas.png", import.meta.url)
  await writeFile(
    atlasPath,
    await sharp(fileURLToPath(atlasPath)).png({ compressionLevel: 9 }).toBuffer(),
  )
  for (const channel of ["colour", "normal", "orm", "emission"])
    await unlink(new URL(`../public/projects-room/study-${channel}.png`, import.meta.url)).catch(
      (error) => {
        if (error.code !== "ENOENT") throw error
      },
    )
} else {
  for (const name of ["day", "detail", "mobile"]) {
    const source = new URL(`../public/projects-room/${name}.png`, import.meta.url)
    const target = new URL(`../public/projects-room/${name}.webp`, import.meta.url)
    await sharp(fileURLToPath(source))
      .webp({ quality: 88, alphaQuality: 90 })
      .toFile(fileURLToPath(target))
    await unlink(source)
  }
}
