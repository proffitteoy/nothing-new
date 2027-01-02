import assert from "node:assert/strict"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { parseArgs } from "node:util"
import { pathToFileURL } from "node:url"

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://127.0.0.1:3178" },
    output: { type: "string", default: ".sync/tmp-opening-rewrite" },
    browser: { type: "string", default: "C:/Program Files/Google/Chrome/Application/chrome.exe" },
    video: { type: "boolean" },
    help: { type: "boolean" },
  },
})
if (values.help) {
  console.log(
    "node scripts/opening-preview.mjs [--url URL] [--output DIR] [--browser EXE] [--video]\nRequires Playwright (or PLAYWRIGHT_MODULE pointing to its installed ESM entry). Uses headless Chrome and local API fixtures. Recording requires Playwright ffmpeg.",
  )
  process.exit(0)
}
const playwrightModule = process.env.PLAYWRIGHT_MODULE ?? "playwright"
const { chromium } = await import(
  path.isAbsolute(playwrightModule) ? pathToFileURL(playwrightModule).href : playwrightModule
)
const output = path.resolve(values.output)
await mkdir(path.join(output, "videos"), { recursive: true })
const browser = await chromium.launch({
  executablePath: values.browser,
  headless: true,
  args: ["--enable-gpu"],
})
const report = { browser: browser.version(), url: values.url, cases: [], failures: [] }
const save = () => writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2))

async function visit(
  name,
  {
    width = 1440,
    height = 900,
    reduced = false,
    saveData = false,
    twoG = false,
    noWebGL = false,
    noBitmap = false,
    imageDelay = 0,
    imageFailure = false,
    slow = false,
    route = "/",
    mobile = false,
    javascript = true,
    frames = false,
    video = false,
  } = {},
  verify = async () => {},
) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: reduced ? "reduce" : "no-preference",
    javaScriptEnabled: javascript,
    ...(mobile
      ? {
          userAgent:
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
          isMobile: true,
          hasTouch: true,
        }
      : {}),
    ...(video
      ? { recordVideo: { dir: path.join(output, "videos"), size: { width, height } } }
      : {}),
  })
  // External APIs are not an opening readiness dependency. Empty local responses
  // isolate animation and navigation from account credentials and remote uptime.
  await context.route("**/api/music**", (request) => request.fulfill({ json: { songs: [] } }))
  await context.route("**/anime/latest.json", (request) =>
    request.fulfill({ status: 503, body: "local startup acceptance" }),
  )
  await context.route("**/api/anime", (request) =>
    request.fulfill({ status: 503, body: "local startup acceptance" }),
  )
  await context.route("**/api/papers**", (request) =>
    request.fulfill({ json: { reports: [], latest: null, issues: [] } }),
  )
  if (imageDelay || imageFailure)
    await context.route(/summer-(?:lake|window)\.webp/, async (request) => {
      if (imageFailure) await request.abort("failed")
      else {
        await new Promise((resolve) => setTimeout(resolve, imageDelay))
        await request.continue()
      }
    })
  await context.addInitScript(
    ({ saveData, twoG, noWebGL, noBitmap }) => {
      if (noBitmap) window.createImageBitmap = undefined
      if (saveData || twoG)
        Object.defineProperty(navigator, "connection", {
          configurable: true,
          value: { saveData, effectiveType: twoG ? "2g" : "4g" },
        })
      if (noWebGL) {
        const original = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (name, ...args) {
          if (String(name).startsWith("webgl")) return null
          return original.call(this, name, ...args)
        }
      }
      const evidence = (window.__openingEvidence = {
        gaps: [],
        phases: [],
        artwork: [],
        longTasks: [],
      })
      let previous = 0
      function sample(now) {
        if (previous) evidence.gaps.push(now - previous)
        previous = now
        if (document.documentElement.dataset.startupPhase !== "ready") requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
      window.addEventListener("site-startup-phase", () => {
        const phase = document.documentElement.dataset.startupPhase
        evidence.phases.push({ phase, at: performance.now() })
        if (phase !== "exiting") return
        const link = document.querySelector('[data-edge-trigger="blog"]')
        if (!link) return
        const box = link.getBoundingClientRect()
        evidence.unlocked =
          document.documentElement.classList.contains("splash-seen") &&
          !link.closest("[inert]") &&
          link.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      })
      new MutationObserver(() => {
        if (document.querySelector("[data-world-canvas][data-home-artwork=ready]"))
          evidence.firstFrame ??= performance.now()
        const artwork = document.querySelector("[data-home-artwork-kind]")
        const status = artwork?.dataset.homeArtwork,
          kind = artwork?.dataset.homeArtworkKind
        if (status && evidence.artwork.at(-1)?.status !== status)
          evidence.artwork.push({ status, kind, at: performance.now() })
      }).observe(document, {
        childList: true,
        attributes: true,
        subtree: true,
        attributeFilter: ["data-home-artwork"],
      })
      try {
        new PerformanceObserver((list) =>
          evidence.longTasks.push(
            ...list.getEntries().map(({ startTime, duration }) => ({ startTime, duration })),
          ),
        ).observe({ type: "longtask", buffered: true })
      } catch {
        /* optional diagnostic */
      }
    },
    { saveData, twoG, noWebGL, noBitmap },
  )
  const page = await context.newPage(),
    errors = []
  let requestCount = 0
  const models = []
  const textures = []
  page.on("request", (request) => {
    requestCount++
    if (/\.glb($|\?)/.test(request.url())) models.push(Date.now())
    const path = new URL(request.url()).pathname
    if (path.startsWith("/home-window/") && /\.(webp|png)$/.test(path)) textures.push(path)
  })
  page.on("pageerror", (error) => errors.push(error.message))
  if (slow) {
    const cdp = await context.newCDPSession(page)
    await cdp.send("Network.enable")
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 80,
      downloadThroughput: 1024 * 1024,
      uploadThroughput: 256 * 1024,
    })
  }
  try {
    await page.goto(new URL(route, values.url).href, { waitUntil: "domcontentloaded" })
    if (frames) {
      await page.waitForFunction(() => performance.getEntriesByName("site:opening").length)
      for (const at of [0, 250, 750]) {
        await page.waitForFunction(
          (at) =>
            performance.now() - performance.getEntriesByName("site:opening")[0].startTime >= at,
          at,
        )
        await page.screenshot({ path: path.join(output, `${name}-${at}.png`) })
        if (at === 0) {
          const layout = await page.evaluate(() => {
            const overlay = document.querySelector("[data-startup-loading]")
            const clip = overlay.querySelector("[data-opening-window]"),
              host = document.querySelector("[data-home-scene]")
            const css = getComputedStyle(host)
            const signature = overlay.querySelector("p").getBoundingClientRect(),
              original = document.querySelector("[data-home-sill] p").getBoundingClientRect()
            return {
              clip: ["x", "y", "width", "height"].map((name) => Number(clip.getAttribute(name))),
              expected: ["--view-x", "--view-y", "--view-width", "--view-height"].map((name) =>
                parseFloat(css.getPropertyValue(name)),
              ),
              embeddedContent: overlay.querySelectorAll("img,image,iframe").length,
              ellipseCount: overlay.querySelectorAll("ellipse").length,
              ridgeWave: overlay.querySelector("[data-opening-wash]")?.tagName.toLowerCase(),
              sameRidgeProjection:
                overlay
                  .querySelector("[data-opening-wash]")
                  ?.parentElement.getAttribute("transform") ===
                overlay.querySelector("[data-opening-lake]")?.getAttribute("transform"),
              signature: signature.toJSON(),
              original: original.toJSON(),
              markers: overlay.querySelectorAll("[data-opening-ridge]").length,
            }
          })
          assert.equal(layout.embeddedContent, 0, "intro colour comes from the existing scene")
          assert.equal(layout.markers, 1)
          assert.equal(layout.ellipseCount, 0, "opening follows the ridge rather than an ellipse")
          assert.equal(layout.ridgeWave, "path")
          assert.ok(layout.sameRidgeProjection, "wave and ridge share the same source projection")
          layout.clip.forEach((value, i) =>
            assert.ok(Math.abs(value - layout.expected[i]) < 2, "same window projection"),
          )
          assert.ok(
            Math.abs(layout.signature.x - layout.original.x) < 2,
            "signature keeps its final horizontal position",
          )
          assert.ok(
            Math.abs(layout.signature.y - layout.original.y) < 2,
            "signature keeps its final vertical position",
          )
        }
      }
    }
    await verify(page, context)
    if (javascript)
      await page.waitForFunction(
        () => document.documentElement.dataset.startupPhase === "ready",
        null,
        { timeout: 15000 },
      )
    const liveHome = javascript && route === "/" && !noWebGL && !mobile && name !== "route-cancel"
    if (liveHome) {
      await page.waitForFunction(() => window.__openingEvidence.firstFrame, null, {
        timeout: 20000,
      })
      assert.equal(await page.locator("[data-world-canvas]").count(), 1)
      assert.equal(await page.locator(`[aria-label="站内搜索"]`).count(), 0)
      if (saveData || twoG) {
        await page.waitForTimeout(1200)
        assert.equal(models.length, 0, "constrained connections wait for a gesture")
      }
      if (frames || slow) {
        assert.ok(textures.includes("/home-window/summer-lake.webp"))
        assert.equal(
          new Set(textures).size,
          textures.length,
          "each preloaded texture is fetched once",
        )
      }
    }
    await page.screenshot({ path: path.join(output, `${name}-ready.png`) })
    const metrics = javascript
      ? await page.evaluate(() => {
          const mark = (name) => performance.getEntriesByName(name).at(-1)?.startTime
          const start = mark("site:opening"),
            exit = mark("site:exiting"),
            ready =
              mark("site:ready") ??
              window.__openingEvidence.phases.find((p) => p.phase === "ready")?.at
          const evidence = window.__openingEvidence
          const gaps = evidence.gaps.toSorted((a, b) => a - b)
          return {
            firstFrame: evidence.firstFrame,
            opening: start,
            exit,
            ready,
            presentationMs: start !== undefined ? ready - start : undefined,
            crossfadeMs: exit !== undefined ? ready - exit : undefined,
            frameGapP95: gaps[Math.floor(gaps.length * 0.95)],
            maxFrameGap: Math.max(0, ...gaps),
            phases: evidence.phases,
            artwork: evidence.artwork,
            longTasks: evidence.longTasks,
            unlocked: evidence.unlocked,
            timeOrigin: performance.timeOrigin,
          }
        })
      : {}
    assert.equal(errors.length, 0, errors.join("\n"))
    if (liveHome) {
      for (const start of models)
        assert.ok(
          start >= metrics.timeOrigin + Math.max(metrics.firstFrame, metrics.ready),
          "background models wait for the first draw and the end of the reveal",
        )
      assert.ok(
        !metrics.artwork.some(({ kind }) => kind === "static-fallback"),
        "no temporary poster",
      )
      if (metrics.exit !== undefined) {
        assert.ok(metrics.exit >= metrics.firstFrame, "reveal follows the first real draw")
        assert.ok(metrics.unlocked, "notes accept input as soon as the reveal begins")
        assert.ok(metrics.crossfadeMs < 320, "the reveal finishes within the old input lock")
      }
      if (metrics.opening !== undefined) assert.ok(metrics.presentationMs < 4000, "bounded wait")
    }
    const item = {
      name,
      viewport: `${width}x${height}`,
      passed: true,
      metrics,
      requests: requestCount,
    }
    report.cases.push(item)
    console.log(JSON.stringify(item))
  } catch (error) {
    report.failures.push({ name, message: error.message })
    await page.screenshot({ path: path.join(output, `${name}-FAILED.png`) }).catch(() => {})
    console.error(name, error.message)
  } finally {
    const recording = page.video()
    await context.close()
    if (recording) await recording.saveAs(path.join(output, `${name}.webm`))
    await save()
  }
}

try {
  for (const [width, height] of [
    [1586, 992],
    [1440, 900],
    [1920, 1080],
    [1280, 800],
    [1024, 768],
    [1024, 480],
  ])
    await visit(`cold-${width}x${height}`, {
      width,
      height,
      frames: true,
      video: values.video && width === 1440,
    })
  await visit("warm-reload", {}, async (page) => {
    await page.waitForFunction(() => document.documentElement.classList.contains("splash-seen"))
    await page.reload({ waitUntil: "domcontentloaded" })
    await page.waitForFunction(() => performance.getEntriesByName("site:opening").length)
  })
  await visit("slow-network", { slow: true })
  await visit("no-image-bitmap", { noBitmap: true })
  await visit("delayed-textures", { imageDelay: 3500 }, async (page) => {
    await page.waitForFunction(() => document.documentElement.dataset.startupPhase === "ready")
    assert.equal(await page.locator("[data-home-room]").count(), 0)
    assert.ok(await page.getByRole("link", { name: "笔记", exact: true }).isVisible())
  })
  await visit("static-fallback", { noWebGL: true }, async (page) => {
    await page.waitForFunction(() => document.documentElement.classList.contains("splash-seen"))
    const photo = page.locator("[data-home-photo]")
    assert.equal(await photo.getAttribute("href"), "/about")
    await photo.locator("img").evaluate((image) => image.decode())
    await photo.click({ trial: true })
    assert.equal(await page.locator("[data-world-canvas]").count(), 0)
    assert.equal(
      await page.locator("[data-home-artwork-kind]").getAttribute("data-home-artwork-kind"),
      "static-fallback",
    )
    assert.equal(
      await page.locator("[data-home-artwork-kind]").getAttribute("data-home-artwork"),
      "ready",
    )
  })
  await visit("delayed-poster", { noWebGL: true, imageDelay: 2500 }, async (page) => {
    await page.waitForFunction(() => performance.getEntriesByName("site:opening").length)
    await page.waitForFunction(
      () => performance.now() - performance.getEntriesByName("site:opening")[0].startTime > 800,
    )
    assert.notEqual(await page.locator("html").getAttribute("data-startup-phase"), "ready")
    await page.waitForFunction(() => document.documentElement.dataset.startupPhase === "ready")
    assert.equal(
      await page.locator("[data-home-artwork-kind]").getAttribute("data-home-artwork"),
      "loading",
    )
    await page.getByRole("link", { name: "笔记", exact: true }).click({ trial: true })
  })
  await visit(
    "failed-images-retry",
    { noWebGL: true, imageFailure: true },
    async (page, context) => {
      await page.waitForFunction(() => document.documentElement.classList.contains("splash-seen"))
      assert.equal(
        await page.locator("[data-home-artwork-kind]").getAttribute("data-home-artwork"),
        "error",
      )
      await context.unroute(/summer-(?:lake|window)\.webp/)
      await page.getByRole("button", { name: "重新加载图片" }).click()
      await page.waitForFunction(
        () => document.querySelector("[data-home-artwork-kind]")?.dataset.homeArtwork === "ready",
      )
    },
  )
  await visit("skip", { imageDelay: 800 }, async (page) => {
    await page.waitForSelector("[data-started]")
    await page.getByRole("button", { name: "跳过开场" }).click()
    await page.waitForFunction(() => document.documentElement.classList.contains("splash-seen"))
    assert.ok(
      await page.evaluate(
        () =>
          performance.getEntriesByName("site:ready")[0].startTime -
            performance.getEntriesByName("site:opening")[0].startTime <
          1500,
      ),
    )
  })
  await visit("skip-keyboard", { imageDelay: 800 }, async (page) => {
    await page.keyboard.press("Tab")
    assert.ok(
      await page
        .getByRole("button", { name: "跳过开场" })
        .evaluate((button) => button === document.activeElement),
    )
    await page.keyboard.press("Enter")
    await page.waitForFunction(() => document.documentElement.classList.contains("splash-seen"))
  })
  for (const [name, options] of [
    ["reduced-motion", { reduced: true }],
    ["save-data", { saveData: true }],
    ["two-g", { twoG: true }],
  ])
    await visit(name, options, async (page) => {
      await page.waitForFunction(() => document.documentElement.classList.contains("splash-seen"))
      const duration = await page.evaluate(
        () =>
          performance.getEntriesByName("site:ready")[0].startTime -
          performance.getEntriesByName("site:exiting")[0].startTime,
      )
      assert.ok(duration < 500, "static presentation uses a short fade")
    })
  await visit("route-cancel", {}, async (page) => {
    await page.waitForSelector("[data-started]")
    await page
      .locator('a[href="/about"]')
      .first()
      .evaluate((link) => link.click())
    await page.waitForURL("**/about")
    await page.waitForFunction(() => document.documentElement.classList.contains("splash-seen"))
    await page.goBack()
    await page.waitForURL(new URL("/", values.url).href)
    assert.equal(await page.evaluate(() => performance.getEntriesByName("site:opening").length), 1)
  })
  await visit("direct-inner-page", { route: "/about" })
  await visit("mobile-redirect", { width: 390, height: 844, mobile: true }, async (page) => {
    await page.waitForURL("**/blog/**")
  })
  await visit("no-javascript", { javascript: false }, async (page) => {
    const notes = page.getByRole("link", { name: "笔记", exact: true })
    assert.ok(await notes.isVisible())
    assert.match(await notes.getAttribute("href"), /^\/blog(?:\/|$)/)
    assert.equal(await page.locator("[data-startup-loading]").isVisible(), false)
    await notes.click()
    await page.waitForURL("**/blog/**")
  })
} finally {
  await browser.close()
  await save()
}
console.log(JSON.stringify({ passed: report.cases.length, failures: report.failures, output }))
if (report.failures.length) process.exitCode = 1
