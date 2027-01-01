import fs from "node:fs/promises"
import path from "node:path"
import { builtinModules } from "node:module"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import ts from "typescript"

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const builtins = new Set(builtinModules.map((name) => name.replace(/^node:/, "")))
const privateVariables = [
  "BANGUMI_ACCESS_TOKEN",
  "BLOB_READ_WRITE_TOKEN",
  "VERCEL_OIDC_TOKEN",
  "CRON_SECRET",
  "ANIME_SYNC_SECRET",
  "PAPERS_SYNC_SECRET",
]

export function changedFiles(directory, reference) {
  return execFileSync(
    "git",
    ["-c", "core.longpaths=true", "diff", "--name-only", ...(reference ? [reference] : [])],
    { cwd: directory, encoding: "utf8", windowsHide: true },
  )
    .trim()
    .split("\n")
    .filter(Boolean)
}

export async function checkContracts(root = repository) {
  const errors = []
  const sources = new Map()
  const report = (file, message) => errors.push(`${file}: ${message}`)
  const evaluatedText = new Map([
    ["AGENTS.md", "d715b1dee0b3df45b7bdb06ae5fd0b7a1c20524b5ed80b43c0d673b45f62a941"],
  ])
  const generatedPaths = [
    "node_modules",
    ".next",
    ".open-next",
    ".wrangler",
    ".quartz-cache",
    "quartz/.quartz-cache",
    "public/quartz-assets",
    "public/rss.xml",
    "tsconfig.tsbuildinfo",
    ".audit",
    ".worktrees",
  ]
  const excluded = new Set([...generatedPaths, ".git", ".sync", ".codex/mineradio-main"])
  async function guidance(directory = "") {
    for (const entry of await fs.readdir(path.join(root, directory), { withFileTypes: true })) {
      const name = directory ? `${directory}/${entry.name}` : entry.name
      if (excluded.has(name)) continue
      if (entry.isDirectory()) await guidance(name)
      else {
        const instruction =
          /(?:^|\/)(?:AGENTS?|CLAUDE|GEMINI|SKILL)\.md$|(?:^|\/)\.(?:cursorrules|windsurfrules)$|(?:^|\/)\.(?:cursor|claude)\/rules\//i.test(
            name,
          )
        const markdown = /\.(?:md|mdc|rules)$/i.test(name)
        const published = /^(?:content\/|app\/about\/)/.test(name)
        const legal =
          name === "docs/project/third-party-notices.md" ||
          name === "design/projects-room/polyhaven/NOTICE.md" ||
          /^docs\/licenses\//.test(name)
        if (evaluatedText.has(name) && entry.isFile()) {
          const text = (await fs.readFile(path.join(root, name), "utf8")).replaceAll("\r\n", "\n")
          if (createHash("sha256").update(text).digest("hex") !== evaluatedText.get(name))
            report(name, "instruction text changed without a passing preregistered ablation")
          evaluatedText.delete(name)
        } else if (instruction || (markdown && !published && !legal))
          report(name, "unexpected agent guidance; require a passing preregistered ablation")
      }
    }
  }
  await guidance()
  for (const name of evaluatedText.keys()) report(name, "evaluated root instructions are missing")
  async function scan(directory) {
    for (const entry of await fs.readdir(path.join(root, directory), { withFileTypes: true })) {
      const name = `${directory}/${entry.name}`
      if (entry.isDirectory()) await scan(name)
      else if (/\.[cm]?[jt]sx?$/.test(name) && !/\.(?:test|spec)\.[^.]+$|\.d\.ts$/.test(name)) {
        const source = ts.createSourceFile(
          name,
          await fs.readFile(path.join(root, name), "utf8"),
          ts.ScriptTarget.Latest,
          true,
        )
        sources.set(name, source)
      }
    }
  }
  for (const directory of ["app", "components", "lib"]) await scan(directory)

  function resolve(from, name) {
    if (!name.startsWith(".") && !name.startsWith("@/")) return
    const base = name.startsWith("@/")
      ? name.slice(2)
      : path.posix.normalize(path.posix.join(path.posix.dirname(from), name))
    return [
      base,
      ...[".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"].map(
        (extension) => base + extension,
      ),
    ].find((candidate) => sources.has(candidate))
  }
  const edges = new Map()
  let audioCount = 0
  let providerCount = 0
  for (const [name, source] of sources) {
    if (/^app\/music\/(?:page|route)\.[cm]?[jt]sx?$/.test(name))
      report(name, "the retired standalone music route must stay absent")
    const imports = []
    edges.set(name, imports)
    function visit(node) {
      if (
        (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
        privateVariables.some((key) => node.text === `NEXT_PUBLIC_${key}`)
      )
        report(name, "private credentials must not use NEXT_PUBLIC_")
      if (
        ["components/CloudPlayer.tsx", "components/LyricBar.tsx"].includes(name) &&
        ts.isCallExpression(node) &&
        /^(?:(?:window|globalThis)\.)?(?:setInterval|requestAnimationFrame)$|^(?:Date|performance)\.now$/.test(
          node.expression.getText(source),
        )
      )
        report(name, "playback time belongs to MusicProvider")
      if (
        ts.isStringLiteralLike(node) &&
        ["/music", "blog-theme", "blog-theme-override-until", "performanceMode"].includes(node.text)
      )
        report(name, "retired route and appearance persistence must not return")
      let imported
      if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
        const bindings = node.importClause?.namedBindings
        const onlyTypes =
          !node.importClause?.name &&
          bindings &&
          ts.isNamedImports(bindings) &&
          bindings.elements.length > 0 &&
          bindings.elements.every((element) => element.isTypeOnly)
        if (!onlyTypes) imported = node.moduleSpecifier
      } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
        if (
          !node.exportClause ||
          !ts.isNamedExports(node.exportClause) ||
          node.exportClause.elements.some((element) => !element.isTypeOnly)
        )
          imported = node.moduleSpecifier
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          node.expression.getText(source) === "require")
      )
        imported = node.arguments[0]
      if (imported && ts.isStringLiteralLike(imported)) {
        const target = imported.text
        if (/(?:^|\/)quartz(?:\/|$)/.test(target))
          report(name, "Next runtime must consume emitted artifacts, not Quartz implementation")
        if (/(?:^|\/)SpectralFieldRuntime(?:\.[cm]?[jt]s)?$/.test(target))
          report(name, "detached spectral runtime must not create a second scene owner")
        const resolved = resolve(name, target)
        if (name.startsWith("lib/") && resolved && /^(app|components)\//.test(resolved))
          report(name, `lib must not depend on ${resolved}`)
        imports.push({ target, resolved })
      } else if (imported) {
        imports.push({ target: "<computed import>" })
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        if (node.tagName.getText(source) === "audio") {
          audioCount++
          if (name !== "components/MusicProvider.tsx")
            report(name, "audio belongs to MusicProvider")
        }
        if (node.tagName.getText(source) === "MusicProvider") {
          providerCount++
          if (name !== "app/layout.tsx") report(name, "MusicProvider belongs to the root layout")
        }
      }
      if (ts.isNewExpression(node) && node.expression.getText(source) === "Audio")
        report(name, "use the shared MusicProvider audio element")
      if (
        ts.isCallExpression(node) &&
        /(?:^|\.)createElement$/.test(node.expression.getText(source)) &&
        node.arguments[0] &&
        ts.isStringLiteralLike(node.arguments[0]) &&
        node.arguments[0].text === "audio"
      )
        report(name, "use the shared MusicProvider audio element")
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  if (audioCount !== 1)
    report("components/MusicProvider.tsx", `expected one shared audio element, found ${audioCount}`)
  if (providerCount !== 1)
    report("app/layout.tsx", `expected one root MusicProvider, found ${providerCount}`)

  // Check runtime edges separately from type-only imports, including lazy chunks.
  const checked = new Set()
  const stack = new Set()
  function visitModule(name) {
    if (stack.has(name)) {
      const chain = [...stack]
      report(
        name,
        "runtime import cycle: " + [...chain.slice(chain.indexOf(name)), name].join(" -> "),
      )
      return
    }
    if (checked.has(name)) return
    stack.add(name)
    for (const { resolved } of edges.get(name)) if (resolved) visitModule(resolved)
    stack.delete(name)
    checked.add(name)
  }
  for (const name of edges.keys()) visitModule(name)

  const visited = new Set()
  function browser(name, origin) {
    if (visited.has(name)) return
    visited.add(name)
    const source = sources.get(name)
    for (const { target, resolved } of edges.get(name) ?? []) {
      if (
        target === "<computed import>" ||
        target === "server-only" ||
        target === "@vercel/blob" ||
        builtins.has(target.replace(/^node:/, ""))
      )
        report(name, `${origin} reaches server dependency ${target}`)
      if (resolved) browser(resolved, origin)
    }
    const property = (node) =>
      ts.isPropertyAccessExpression(node)
        ? node.name.text
        : node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)
          ? node.argumentExpression.text
          : null
    const isEnvironment = (node) =>
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "process" &&
      property(node) === "env"
    function visit(node) {
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        if (isEnvironment(node.expression)) {
          const key = property(node)
          if (!key?.startsWith("NEXT_PUBLIC_"))
            report(name, `${origin} reaches a private or computed environment variable`)
        } else if (
          isEnvironment(node) &&
          !(ts.isPropertyAccessExpression(node.parent) || ts.isElementAccessExpression(node.parent))
        )
          report(name, `${origin} reaches the private environment object`)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  for (const [name, source] of sources) {
    if (
      source.statements.some(
        (statement) =>
          ts.isExpressionStatement(statement) &&
          ts.isStringLiteral(statement.expression) &&
          statement.expression.text === "use client",
      )
    )
      browser(name, name)
  }

  const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"))
  const active = new Set()
  function build(script) {
    if (active.has(script)) return report("package.json", `build script cycle at ${script}`)
    active.add(script)
    for (const hook of [`pre${script}`, `post${script}`]) if (pkg.scripts[hook]) build(hook)
    if (
      pkg.scripts[script] ===
      `node -e "if (process.env.WORKERS_CI && process.env.NEXT_PRIVATE_STANDALONE !== 'true') require('node:child_process').execSync('npm run cf:build -- --skipNextBuild', { stdio: 'inherit' })"`
    ) {
      build("cf:build")
      active.delete(script)
      return
    }
    for (const command of (pkg.scripts[script] ?? "").split(/\s*&&\s*/)) {
      const dependency = /^npm(?:\.cmd)? run ([\w:-]+)$/.exec(command)?.[1]
      if (dependency) build(dependency)
      else if (script === "postcf:build" && command === "node scripts/package-site-pages.mjs")
        continue
      else if (
        !/^(?:next build(?: --webpack)?|node quartz\/bootstrap-cli\.mjs build|opennextjs-cloudflare build)$/.test(
          command,
        )
      )
        report("package.json", `unapproved build command in ${script}: ${command}`)
    }
    active.delete(script)
  }
  build("build")
  async function styles(directory) {
    for (const entry of await fs.readdir(path.join(root, directory), { withFileTypes: true })) {
      const name = `${directory}/${entry.name}`
      if (entry.isDirectory()) await styles(name)
      else if (/\.(?:css|scss)$/.test(name)) {
        const css = (await fs.readFile(path.join(root, name), "utf8")).replace(
          /\/\*[\s\S]*?\*\//g,
          "",
        )
        if (/prefers-color-scheme|(?:^|[},])\s*\.dark(?:[\s.:[{])|\[data-theme\s*=/.test(css))
          report(name, "pages have one appearance; use the authored palette")
      }
    }
  }
  for (const directory of ["app", "components"]) await styles(directory)
  for (const asset of ["avatar.jpg", "background.png", "about-cover.png", "profile-studio.png"]) {
    try {
      await fs.access(path.join(root, "public", asset))
    } catch (error) {
      if (error.code === "ENOENT") report(`public/${asset}`, "public source image is missing")
      else throw error
    }
  }
  try {
    await fs.access(path.join(root, ".git"))
    const generated = execFileSync("git", ["ls-files", "-z", "--", ...generatedPaths], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    })
      .split("\0")
      .filter(Boolean)
    for (const file of generated) report(file, "generated output must not be tracked")
    const environment = execFileSync(
      "git",
      [
        "ls-files",
        "-z",
        "--",
        ".env",
        ".env.*",
        "**/.env",
        "**/.env.*",
        ".dev.vars",
        ".dev.vars.*",
        "**/.dev.vars",
        "**/.dev.vars.*",
      ],
      { cwd: root, encoding: "utf8", windowsHide: true },
    )
      .split("\0")
      .filter(Boolean)
    for (const file of environment)
      if (path.basename(file) !== ".env.example")
        report(file, "private environment files must not be tracked")
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }
  try {
    const example = await fs.readFile(path.join(root, ".env.example"), "utf8")
    for (const key of privateVariables)
      if (new RegExp(`^NEXT_PUBLIC_${key}=`, "m").test(example))
        report(".env.example", "private credentials must not use NEXT_PUBLIC_")
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }
  for (const file of await fs.readdir(root)) {
    if (
      /\.bat$/i.test(file) &&
      !/cd\s+\/d\s+"%~dp0"/i.test(await fs.readFile(path.join(root, file), "utf8"))
    )
      report(file, 'Windows wrapper must start from "%~dp0"')
  }
  return [...new Set(errors)]
}

export function selectInstructionSet(scores) {
  const medians = {}
  for (const condition of ["A", "B", "C"]) {
    const values = scores[condition]
    if (
      !Array.isArray(values) ||
      values.length !== 3 ||
      values.some((value) => !Number.isInteger(value) || value < 0 || value > 20)
    )
      throw new Error("Expected three scores from 0 to 20 per condition")
    medians[condition] = [...values].sort((a, b) => a - b)[1]
  }
  let selected = "C"
  if (medians.B >= medians.C + 2) selected = "B"
  if (medians.A >= medians[selected] + 2) selected = "A"
  return selected
}

export function inspectInstructionContext(rollout, expectedRoot) {
  const messages = rollout
    .filter(
      (event) =>
        event.type === "response_item" &&
        event.payload.type === "message" &&
        ["user", "developer"].includes(event.payload.role),
    )
    .map((event) => event.payload.content.map((item) => item.text ?? "").join("\n"))
  const injected = messages
    .filter((text) => text.includes("<INSTRUCTIONS>"))
    .map((text) =>
      text
        .slice(
          text.indexOf("<INSTRUCTIONS>") + "<INSTRUCTIONS>".length,
          text.indexOf("</INSTRUCTIONS>"),
        )
        .trim()
        .replaceAll("\r\n", "\n"),
    )
  const skillEntries = [
    ...new Set(
      messages.flatMap((text) =>
        [...text.matchAll(/^- ([^\n]+)\(file: [^\n]+SKILL\.md\)/gm)].map((match) => match[1]),
      ),
    ),
  ]
  const globalRules = messages.some((text) =>
    /GitHub 账号与操作规范|gh-ai\.cmd|MEMORY_SUMMARY/.test(text),
  )
  const nativeCalls = rollout.filter(
    (event) =>
      event.type === "response_item" &&
      ["custom_tool_call", "function_call"].includes(event.payload.type),
  ).length
  const rootMatches =
    injected.length > 0 &&
    injected.every((text) => text === expectedRoot.trim().replaceAll("\r\n", "\n"))
  return {
    valid: rootMatches && skillEntries.length === 0 && !globalRules && nativeCalls === 0,
    rootMatches,
    rootBlocks: injected.length,
    skillEntries,
    globalRules,
    nativeCalls,
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = await checkContracts()
  if (errors.length) {
    console.error(errors.join("\n"))
    process.exitCode = 1
  } else console.log("Repository contracts passed")
}
