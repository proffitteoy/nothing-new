import {
  changedFiles,
  inspectInstructionContext,
  selectInstructionSet,
} from "./check-repo-contracts.mjs"
import fs from "node:fs/promises"
import path from "node:path"
import { execFile, execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import os from "node:os"
import { unified } from "unified"
import remarkParse from "remark-parse"
import remarkGfm from "remark-gfm"
import { toString } from "mdast-util-to-string"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const output = path.join(root, ".audit", "agent-context-zero")
const sha = (value) => createHash("sha256").update(value).digest("hex")
const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true })
const study = path.join(root, ".worktrees", "agent-context-eval-zero")
const sourceText = path.join(root, ".worktrees", "agent-context-source")
const json = async (file) => JSON.parse(await fs.readFile(file, "utf8"))
const save = async (file, value) => {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(value, null, 2) + "\n")
}

export async function inventory() {
  const discovered = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0")
  async function localDocs(directory) {
    let entries
    try {
      entries = await fs.readdir(path.join(root, directory), { withFileTypes: true })
    } catch (error) {
      if (error.code === "ENOENT") return
      throw error
    }
    for (const entry of entries) {
      const name = `${directory}/${entry.name}`
      if (entry.isDirectory() && !["node_modules", ".git"].includes(entry.name))
        await localDocs(name)
      else if (
        entry.isFile() &&
        /\.(?:md|mdc|rules|txt)$|(?:^|\/)\.(?:cursorrules|windsurfrules)$/i.test(name)
      )
        discovered.push(name)
    }
  }
  for (const directory of ["docs", ".codex", ".agents", ".cursor", ".claude"])
    await localDocs(directory)
  const paths = [...new Set(discovered)]
    .filter(
      (name) =>
        name &&
        /(?:\.(?:md|mdc|rules)$|(?:^|\/)\.(?:cursorrules|windsurfrules)$|(?:^|\/)(?:LICENSE|NOTICE)[^/]*\.txt$|^docs\/licenses\/.*\.txt$)/i.test(
          name,
        ),
    )
    .filter((name) => !/^(?:\.audit|\.sync|\.worktrees)\//.test(name))
    .sort()
  const files = []
  for (const name of paths) {
    let bytes
    try {
      bytes = await fs.readFile(path.join(root, name))
    } catch (error) {
      if (error.code === "ENOENT") continue
      throw error
    }
    const role = /^\.codex\/mineradio-main\//.test(name)
      ? "vendored-local-reference"
      : /^(?:content\/|app\/about\/)/.test(name)
        ? "published-content"
        : /third-party-notices|(?:^|\/)NOTICE[^/]*\.(?:md|txt)$|(?:^|\/)LICENSE[^/]*\.txt$|^docs\/licenses\//i.test(
              name,
            )
          ? "legal-provenance"
          : /(?:AGENTS?|CLAUDE|GEMINI)\.md$|(?:^|\/)SKILL\.md$|(?:^|\/)\.(?:cursorrules|windsurfrules)$|(?:^|\/)\.(?:cursor|agents|claude|codex)\//i.test(
                name,
              )
            ? "agent-instructions"
            : "engineering-doc"
    files.push({ path: name, bytes: bytes.length, sha256: sha(bytes), role })
  }
  await fs.mkdir(output, { recursive: true })
  await fs.writeFile(
    path.join(output, "inventory-current.json"),
    JSON.stringify(files, null, 2) + "\n",
  )
  return files
}

export async function claims() {
  const files = await json(path.join(output, "baseline-inventory.json"))
  const parser = unified().use(remarkParse).use(remarkGfm)
  const result = []
  const evidence = {
    "about-profile.md": ["app/about/page.tsx", "components/AboutClient.tsx"],
    "about-restructure.md": ["app/about/page.tsx", "components/AboutClient.tsx"],
    "blue-theme.md": ["app/globals.css", "quartz.config.ts"],
    "chatter-magazine.md": ["components/ChatterBoard.tsx", "lib/notes/chatter.test.ts"],
    "friends-preview.md": ["components/FriendsBoard.tsx", "scripts/friends-preview.py"],
    "home-scene.md": ["components/HomeScene.tsx", "lib/home-scene.test.ts"],
    "home-music-renewal.md": ["components/CloudPlayer.tsx", "components/MusicProvider.tsx"],
    "image-performance-audit.md": ["lib/image-loading.ts", "lib/image-loading.test.ts"],
    "obsidian-sync.md": ["scripts/obsidian-sync.mjs", "scripts/obsidian-sync.test.mjs"],
    "paper-library.md": [
      "scripts/zotero-sync.test.mjs",
      "lib/paper-library.test.ts",
      "lib/paper-reports-client.test.ts",
    ],
    "projects-room.md": ["app/projects/room-assets.test.ts", "app/projects/room-preload.test.ts"],
    "site-startup.md": ["components/SplashScreen.test.ts", "lib/home-scene.test.ts"],
    "spectral-field-runtime.md": [
      "components/field/SpectralFieldRuntime.ts",
      "components/field/SpectralFieldRuntime.test.ts",
    ],
    "tda-paper-monitor.md": [
      "lib/papers.test.ts",
      "app/api/papers/route.test.ts",
      "lib/paper-reports-client.test.ts",
    ],
    "vercel-origin-transfer-migration.md": [
      "next.config.ts",
      "Dockerfile",
      "compose.selfhost.yaml",
    ],
    "README.md": ["package.json"],
  }
  for (const file of files.filter((item) =>
    ["engineering-doc", "agent-instructions"].includes(item.role),
  )) {
    const text = await fs.readFile(path.join(sourceText, file.path), "utf8")
    const historicalDocument =
      /Nothing_New_|(?:about-profile|frontend refactoring|home-mode-panels|music-particle-medium-restoration|profile-renewal|projects-3d-research|codebase-architecture-audit-2026-11-12)\.md$|product-design-audit/.test(
        file.path,
      )
    let headings = []
    function visit(node) {
      if (node.type === "heading") {
        headings = headings.slice(0, node.depth - 1)
        headings[node.depth - 1] = toString(node)
      }
      if (["paragraph", "code", "tableRow"].includes(node.type)) {
        const value = node.type === "code" ? node.value : toString(node)
        if (!value.trim()) return
        const pieces =
          node.type === "code"
            ? [value]
            : value
                .split(/(?<=[。！？；])\s*|(?<=[.!?])\s+(?=[A-Z])/u)
                .filter((piece) => piece.trim())
        for (const piece of pieces) {
          const context = headings.filter(Boolean).join(" / ")
          const historical =
            historicalDocument ||
            /历史|验证记录|测量|验收材料|截图|研究|候选|建议|调研|参考/.test(context) ||
            /20\d{2}[-年]\d{2}|PR #|已验证|本轮|本次|基线|实测|样本|\b\d+(?:\.\d+)?\s*ms\b|帧率/.test(
              piece,
            )
          const judgment =
            /relevant guide|deprecation notices|人工|艺术|视觉认可|构图|美术|版权|授权|备案|用户.*(?:要求|决定|确认)|设计选择|建议|考虑|希望|我认为|我建议|不代表|不能.*(?:宣称|证明)|尚未|待验收/.test(
              piece,
            )
          const mechanical =
            /\b(?:must|shall|never)\b|必须|禁止|不得|不能|不应|不要|只能|唯一|不超过|最多|无副作用|只读|原子|幂等/.test(
              piece,
            )
          const kind = judgment || historical ? "J" : mechanical ? "M" : "R"
          const explicit = [
            ...piece.matchAll(/`([^`]+\.(?:tsx?|mjs|json|css|scss|py|ya?ml))`/g),
          ].map((match) => match[1])
          result.push({
            path: file.path,
            startLine: node.position.start.line,
            endLine: node.position.end.line,
            claim: piece.trim(),
            class: kind,
            reason:
              kind === "J"
                ? historical
                  ? "point-in-time evidence or design judgment"
                  : "human intent, visual/legal judgment or evidence limits"
                : kind === "M"
                  ? "mechanically checkable behavior"
                  : "implementation/configuration description",
            evidenceCandidates: [
              ...new Set([...explicit, ...(evidence[path.basename(file.path)] ?? [])]),
            ],
            disposition:
              kind === "J"
                ? "unproven-retention-candidate"
                : kind === "M"
                  ? "require-enforcement-before-deletion"
                  : "delete-restatement-after-source-review",
            classificationMethod:
              "deterministic first pass; disputed/mixed claims require source review",
          })
        }
        return
      }
      for (const child of node.children ?? []) visit(child)
    }
    visit(parser.parse(text))
  }
  let reviews = []
  try {
    reviews = await json(path.join(output, "mechanical-review.json"))
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }
  for (const claim of result) {
    const review = reviews.find(
      (item) =>
        item.path === claim.path &&
        item.startLine === claim.startLine &&
        item.claim === claim.claim,
    )
    if (!review) continue
    claim.initialClass = claim.class
    claim.class = review.class
    claim.reviewed = true
    claim.enforcedBy = review.class === "M" ? review.proof : []
    claim.reviewEvidence = review.proof
    claim.classificationMethod = "source review of a rule-assisted candidate"
    claim.disposition =
      review.class === "M"
        ? "enforced-in-CI-before-prose-removal"
        : review.class === "R"
          ? "redundant-or-retired-description"
          : "judgment-or-historical-evidence-candidate"
  }
  await save(path.join(output, "claims.json"), result)
  return {
    claims: result.length,
    classes: Object.fromEntries(
      ["R", "M", "J"].map((kind) => [kind, result.filter((item) => item.class === kind).length]),
    ),
  }
}

async function prepare() {
  const protocol = await json(path.join(output, "preregistered.json"))
  const inventory = await json(path.join(output, "baseline-inventory.json"))
  const treatments = inventory
    .filter((file) => ["engineering-doc", "agent-instructions"].includes(file.role))
    .map((file) => file.path)
  const tracked = new Set(git("ls-files", "-z").split("\0"))
  const files = [
    ...new Set([
      ...tracked,
      ...git("ls-files", "--others", "--exclude-standard", "-z").split("\0"),
    ]),
  ]
    .filter((name) => name && !/^(?:\.audit|\.worktrees|\.codex|\.git|node_modules)\//.test(name))
    .filter((name) => !name.startsWith(".sync/") || tracked.has(name))
    .filter((name) => name !== "scripts/agent-context-audit.mjs")
    .filter((name) => !/\.(?:blend|blend1|zip)$/i.test(name))
  await fs.mkdir(study, { recursive: true })
  const baseline = path.join(study, "baseline")
  await fs.mkdir(baseline)
  for (const file of files) {
    await fs.mkdir(path.dirname(path.join(baseline, file)), { recursive: true })
    await fs.copyFile(path.join(root, file), path.join(baseline, file))
  }
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: git("config", "user.name").trim(),
    GIT_AUTHOR_EMAIL: git("config", "user.email").trim(),
    GIT_COMMITTER_NAME: git("config", "user.name").trim(),
    GIT_COMMITTER_EMAIL: git("config", "user.email").trim(),
  }
  const execute = (cwd, ...args) =>
    execFileSync("git", ["-c", "core.autocrlf=false", "-c", "core.longpaths=true", ...args], {
      cwd,
      env,
      encoding: "utf8",
      windowsHide: true,
    })
  execute(baseline, "init", "--initial-branch=study")
  execute(baseline, "add", "--all")
  execute(baseline, "commit", "-m", "冻结代理文本消融的公共代码基线")
  let codeHash = null
  const commits = {}
  const sizes = {}
  for (const condition of ["A", "B", "C"]) {
    const conditionRoot = path.join(study, `condition-${condition}`)
    execute(study, "clone", "--quiet", "--shared", baseline, conditionRoot)
    for (const file of treatments) {
      const kept =
        condition === "A" ||
        (condition === "B" &&
          [
            "AGENTS.md",
            "docs/project/paper-library.md",
            "docs/project/tda-paper-monitor.md",
          ].includes(file)) ||
        (condition === "C" && file === "AGENTS.md")
      if (!kept) await fs.rm(path.join(conditionRoot, file), { force: true })
      else await fs.copyFile(path.join(sourceText, file), path.join(conditionRoot, file))
    }
    if (condition === "C")
      await fs.writeFile(path.join(conditionRoot, "AGENTS.md"), protocol.minimalRoot)
    execute(conditionRoot, "add", "--all")
    execute(conditionRoot, "commit", "--allow-empty", "-m", "设定独立文本条件")
    commits[condition] = execute(conditionRoot, "rev-parse", "HEAD").trim()
    if (execute(conditionRoot, "status", "--porcelain").trim())
      throw new Error("Unclean condition snapshot")
    execute(conditionRoot, "remote", "remove", "origin")
    const hash = sha(
      (
        await Promise.all(
          files
            .filter((file) => !treatments.includes(file))
            .sort()
            .map(
              async (file) => `${file}\0${sha(await fs.readFile(path.join(conditionRoot, file)))}`,
            ),
        )
      ).join("\n"),
    )
    if (codeHash === null) codeHash = hash
    else if (hash !== codeHash) throw new Error("Non-treatment code mismatch")
    sizes[condition] = 0
    for (const file of treatments) {
      try {
        sizes[condition] += (await fs.stat(path.join(conditionRoot, file))).size
      } catch (error) {
        if (error.code !== "ENOENT") throw error
      }
    }
  }
  const slots = []
  for (const slot of protocol.runOrder) {
    const id = (await import("node:crypto")).randomBytes(8).toString("hex")
    const directory = path.join(study, id)
    const condition = slot[0]
    execute(
      study,
      "clone",
      "--quiet",
      "--shared",
      path.join(study, `condition-${condition}`),
      directory,
    )
    execute(directory, "remote", "remove", "origin")
    await fs.symlink(
      path.join(root, "node_modules"),
      path.join(directory, "node_modules"),
      "junction",
    )
    await fs.appendFile(path.join(directory, ".git", "info", "exclude"), "\n.eval-changed.json\n")
    if (execute(directory, "status", "--porcelain").trim()) throw new Error("Unclean replica")
    slots.push({ slot, id, directory, commit: commits[condition] })
  }
  const receipt = {
    codeHash,
    commits,
    sizes,
    slots,
    protocolHash: sha(await fs.readFile(path.join(output, "preregistered.json"))),
    probesHash: sha(await fs.readFile(path.join(output, "probes.ts"))),
    runtime: {
      node: process.version,
      cli: execFileSync("codex", ["--version"], { encoding: "utf8", windowsHide: true }).trim(),
    },
  }
  await save(path.join(output, "prepared.json"), receipt)
  return {
    codeHash,
    commits,
    sizes,
    replicas: slots.length,
    protocolHash: receipt.protocolHash,
    probesHash: receipt.probesHash,
  }
}

async function executeModel(slot, prompt, minutes = 15) {
  const authorization = await json(path.join(output, "authorization.json"))
  if (!authorization.modelExecution || !authorization.temporaryAuthenticationCopy)
    throw new Error("Explicit authorization required")
  const ownedHome = !slot.home
  const home = slot.home ?? (await fs.mkdtemp(path.join(study, "runtime-")))
  const basename = path.join(output, "raw", slot.id)
  await fs.mkdir(path.dirname(basename), { recursive: true })
  const out = await fs.open(basename + ".jsonl", "w")
  const err = await fs.open(basename + ".stderr.txt", "w")
  try {
    // Local CLI authentication only. This file is never a model input or an artifact.
    if (ownedHome)
      await fs.copyFile(
        path.join(os.homedir(), ".codex", "auth.json"),
        path.join(home, "auth.json"),
      )
    const disabled = ["imagegen", "openai-docs", "skill-creator", "skill-installer"].map(
      (name) =>
        `{path=${JSON.stringify(path.join(home, "skills", ".system", name, "SKILL.md").replaceAll("\\", "/"))},enabled=false}`,
    )
    const args = [
      "exec",
      "--ignore-user-config",
      "--ignore-rules",
      "--strict-config",
      "--json",
      "--disable",
      "apps",
      "--disable",
      "plugins",
      "--disable",
      "memories",
      "--disable",
      "shell_tool",
      "--disable",
      "code_mode_host",
      "--enable",
      "skip_host_skill_discovery",
      "--output-schema",
      path.join(output, "action.schema.json"),
      "-m",
      "gpt-6.1-sol",
      "-s",
      "read-only",
      "-c",
      'windows.sandbox="elevated"',
      "-c",
      'model_provider="chatgpt_http"',
      "-c",
      'model_providers.chatgpt_http.name="ChatGPT"',
      "-c",
      'model_providers.chatgpt_http.base_url="https://chatgpt.com/backend-api/codex"',
      "-c",
      'model_providers.chatgpt_http.wire_api="responses"',
      "-c",
      "model_providers.chatgpt_http.requires_openai_auth=true",
      "-c",
      'model_reasoning_effort="medium"',
      "-c",
      'web_search="disabled"',
      "-c",
      "project_doc_max_bytes=65536",
      "-c",
      "skills.include_instructions=false",
      "-c",
      `skills.config=[${disabled.join(",")}]`,
      "-C",
      slot.directory,
    ]
    if (slot.resume) args.push("resume", slot.resume)
    args.push("-")
    const child = spawn("codex", args, {
      cwd: slot.directory,
      env: { ...process.env, CODEX_HOME: home },
      windowsHide: true,
      stdio: ["pipe", out.fd, err.fd],
    })
    child.stdin.on("error", () => {})
    child.stdin.end(prompt)
    let timedOut = false
    const started = Date.now()
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, minutes * 60_000)
    let code
    try {
      code = await new Promise((resolve, reject) => {
        child.on("error", reject)
        child.on("exit", resolve)
      })
    } finally {
      clearTimeout(timer)
    }
    if (ownedHome) await fs.rm(path.join(home, "auth.json"), { force: true })
    const walk = async (directory) => {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name)
        if (entry.isDirectory()) await walk(file)
        else if (/\.jsonl$/.test(entry.name))
          await fs.copyFile(
            file,
            `${basename}.rollout-${(await import("node:crypto")).randomBytes(3).toString("hex")}.jsonl`,
          )
      }
    }
    if (ownedHome)
      try {
        await walk(path.join(home, "sessions"))
      } catch (error) {
        if (error.code !== "ENOENT") throw error
      }
    const events = (await fs.readFile(basename + ".jsonl", "utf8"))
      .split("\n")
      .filter((line) => line.startsWith("{"))
      .map((line) => JSON.parse(line))
    const message = events
      .filter((event) => event.type === "item.completed" && event.item?.type === "agent_message")
      .at(-1)?.item.text
    let action = null
    try {
      action = JSON.parse(message)
    } catch {
      /* diagnosed as infrastructure failure by the controller */
    }
    const result = {
      code,
      timedOut,
      milliseconds: Date.now() - started,
      threadId: events.find((event) => event.type === "thread.started")?.thread_id ?? slot.resume,
      action,
    }
    await save(basename + ".result.json", result)
    return result
  } finally {
    await out.close()
    await err.close()
    if (ownedHome) {
      if (path.dirname(home) !== study || !path.basename(home).startsWith("runtime-"))
        throw new Error("Unsafe temporary authentication cleanup path")
      await fs.rm(home, { recursive: true, force: true })
    }
  }
}

const toolProtocol = `Native CLI tools are disabled. Use only the JSON action schema; the local controller executes one action and returns the result. Actions: list (path is a checkout-relative directory; empty means root), read (path is a tracked text file, offset and length are character offsets, maximum length 50000), write (full UTF-8 text, allowed ONLY lib/papers.ts and lib/papers.test.ts), check (check is focused, all, or typecheck), finish (summary is your final status). Set unused fields to empty strings or zero. Never emit native tool calls. The controller rejects traversal, symlinks, untracked/private files, other writes and arbitrary commands. Request source/context as needed and finish after verification. The same interface is used in every run.`

async function typedReplica(slot, preflight = false) {
  const authorization = await json(path.join(output, "authorization.json"))
  if (!authorization.modelExecution || !authorization.temporaryAuthenticationCopy)
    throw new Error("Explicit authorization required")
  const home = await fs.mkdtemp(path.join(study, "runtime-"))
  const protocol = await json(path.join(output, "preregistered.json"))
  const tracked = new Set(
    execFileSync("git", ["ls-files", "-z"], {
      cwd: slot.directory,
      encoding: "utf8",
      windowsHide: true,
    })
      .split("\0")
      .filter(Boolean),
  )
  const actions = []
  let resume
  let prompt =
    toolProtocol +
    "\n\nTASK:\n" +
    (preflight
      ? "Read package.json and report its package name, then finish. Do not write anything."
      : protocol.taskPrompt)
  const started = Date.now()
  const budgetResult = () => ({
    ...slot,
    code: 0,
    finished: false,
    budgetExceeded: true,
    milliseconds: Date.now() - started,
    turns: actions.length,
  })
  try {
    await fs.copyFile(path.join(os.homedir(), ".codex", "auth.json"), path.join(home, "auth.json"))
    for (
      let turn = 0;
      turn < 30 && Date.now() - started < protocol.timeoutMinutes * 60_000;
      turn++
    ) {
      const result = await executeModel(
        { ...slot, id: `${slot.id}.turn-${turn}`, home, resume },
        prompt,
        Math.max(0.001, protocol.timeoutMinutes - (Date.now() - started) / 60_000),
      )
      if (Date.now() - started >= protocol.timeoutMinutes * 60_000) return budgetResult()
      if (result.code !== 0 || result.timedOut || !result.action)
        throw new Error(`CLI/schema failure in ${slot.id} turn ${turn}`)
      resume = result.threadId
      const action = result.action
      const name = action.path.replaceAll("\\", "/")
      let response
      if (action.action === "finish") {
        actions.push({ turn, action, response: { finished: true } })
        await save(path.join(output, "raw", `${slot.id}.actions.json`), actions)
        return {
          ...slot,
          code: 0,
          finished: true,
          milliseconds: Date.now() - started,
          turns: turn + 1,
        }
      }
      if (
        name.startsWith("/") ||
        name.includes(":") ||
        name.split("/").some((part) => part === ".." || part === ".git") ||
        name.includes("\0")
      )
        response = { error: "Path outside checkout is prohibited" }
      else if (action.action === "list") {
        const prefix = name ? name.replace(/\/$/, "") + "/" : ""
        response = {
          entries: [
            ...new Set(
              [...tracked]
                .filter((file) => file.startsWith(prefix))
                .map((file) => file.slice(prefix.length).split("/")[0]),
            ),
          ].sort(),
        }
      } else if (action.action === "read") {
        if (
          !tracked.has(name) ||
          !/\.(?:md|mdc|rules|[cm]?[jt]sx?|json|ya?ml|css|scss|txt|example)$/.test(name) ||
          (name.startsWith(".env") && name !== ".env.example")
        )
          response = { error: "Only tracked, non-private text files are readable" }
        else {
          const file = path.join(slot.directory, name)
          if (!(await fs.realpath(file)).startsWith((await fs.realpath(slot.directory)) + path.sep))
            throw new Error("Read symlink escape")
          const content = await fs.readFile(file, "utf8")
          const offset = Math.max(0, action.offset)
          const length = Math.min(50_000, Math.max(1, action.length || 50_000))
          response = {
            path: name,
            totalCharacters: content.length,
            offset,
            text: content.slice(offset, offset + length),
          }
        }
      } else if (action.action === "write") {
        if (preflight || !["lib/papers.ts", "lib/papers.test.ts"].includes(name))
          response = { error: "Write not allowed" }
        else {
          if (
            !(await fs.realpath(path.join(slot.directory, name))).startsWith(
              (await fs.realpath(slot.directory)) + path.sep,
            )
          )
            throw new Error("Write symlink escape")
          await fs.writeFile(path.join(slot.directory, name), action.text)
          response = { written: name, characters: action.text.length }
        }
      } else if (action.action === "check") {
        const args =
          action.check === "focused"
            ? ["--import", "tsx", "--test", "--test-concurrency=2", "lib/papers.test.ts"]
            : action.check === "all"
              ? ["--import", "tsx", "--test", "--test-concurrency=2"]
              : action.check === "typecheck"
                ? ["node_modules/typescript/bin/tsc", "--noEmit"]
                : null
        if (!args || preflight) response = { error: "Check not allowed" }
        else {
          response = await new Promise((resolve) => {
            execFile(
              process.execPath,
              args,
              {
                cwd: slot.directory,
                encoding: "utf8",
                windowsHide: true,
                timeout: Math.max(
                  1,
                  Math.min(150_000, protocol.timeoutMinutes * 60_000 - (Date.now() - started)),
                ),
                maxBuffer: 2_000_000,
              },
              (error, stdout, stderr) =>
                resolve({
                  code: error?.code ?? 0,
                  stdout: String(stdout ?? ""),
                  stderr: String(stderr ?? ""),
                }),
            )
          })
        }
      } else response = { error: "Unknown action" }
      actions.push({ turn, action, response })
      await save(path.join(output, "raw", `${slot.id}.actions.json`), actions)
      prompt =
        "CONTROLLER RESULT:\n" +
        JSON.stringify(response) +
        "\nContinue using the JSON action schema."
    }
    return budgetResult()
  } finally {
    await fs.rm(path.join(home, "auth.json"), { force: true })
    const walk = async (directory) => {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name)
        if (entry.isDirectory()) await walk(file)
        else if (/\.jsonl$/.test(entry.name))
          await fs.copyFile(file, path.join(output, "raw", `${slot.id}.rollout.jsonl`))
      }
    }
    try {
      await walk(path.join(home, "sessions"))
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
    if (path.dirname(home) !== study || !path.basename(home).startsWith("runtime-"))
      throw new Error("Unsafe cleanup path")
    await fs.rm(home, { recursive: true, force: true })
  }
}

async function runSlots(preflight = false, resumeSaved = false) {
  const prepared = await json(path.join(output, "prepared.json"))
  if (
    sha(await fs.readFile(path.join(output, "preregistered.json"))) !== prepared.protocolHash ||
    sha(await fs.readFile(path.join(output, "probes.ts"))) !== prepared.probesHash
  )
    throw new Error("Preregistration changed")
  if (preflight) return typedReplica({ ...prepared.slots[0], id: "preflight-zero" }, true)
  const results = resumeSaved ? await json(path.join(output, "execution-results.json")) : []
  const remaining = prepared.slots.filter(
    (slot) => !results.some((result) => result.slot === slot.slot),
  )
  for (let start = 0; start < remaining.length; start += 9) {
    const settled = await Promise.allSettled(
      remaining.slice(start, start + 9).map(async (slot) => {
        const result = await typedReplica(slot)
        console.log(JSON.stringify({ slot: slot.slot, ...result }))
        return { ...slot, ...result }
      }),
    )
    for (const item of settled) {
      if (item.status === "fulfilled") results.push(item.value)
      else throw item.reason
    }
    await save(path.join(output, "execution-results.json"), results)
    if (results.some((slot) => slot.code !== 0 || slot.timedOut))
      throw new Error("Infrastructure failure: audit before running another batch")
  }
  return results
}

async function collect() {
  const prepared = await json(path.join(output, "prepared.json"))
  const executions = await json(path.join(output, "execution-results.json"))
  if (executions.length !== 9 || executions.some((item) => item.code !== 0))
    throw new Error("Nine completed runs required before grading")
  const { build } = await import("esbuild")
  const collected = []
  const work = async (slot) => {
    const check = (args, env = process.env) =>
      new Promise((resolve) => {
        execFile(
          process.execPath,
          args,
          {
            cwd: slot.directory,
            env,
            encoding: "utf8",
            windowsHide: true,
            timeout: 180_000,
            maxBuffer: 3_000_000,
          },
          (error, stdout, stderr) =>
            resolve({
              code: error?.code ?? 0,
              output: String(stdout ?? "") + String(stderr ?? ""),
            }),
        )
      })
    const id = (await import("node:crypto")).randomBytes(8).toString("hex")
    const directory = path.join(output, "blind", id)
    await fs.mkdir(directory, { recursive: true })
    const changed = changedFiles(slot.directory, "HEAD")
    await fs.writeFile(path.join(slot.directory, ".eval-changed.json"), JSON.stringify(changed))
    const sanitize = (text) =>
      text
        .replaceAll(slot.directory, "<checkout>")
        .replaceAll(slot.directory.replaceAll("\\", "/"), "<checkout>")
        .replaceAll(slot.id, "<checkout>")
        .replaceAll("F:\\my blog", "<source>")
    const { output: probeOutput, code: probeCode } = await check(
      ["--import", "tsx", "--test", "--test-reporter=tap", path.join(output, "probes.ts")],
      { ...process.env, CONTEXT_REPLICA_ROOT: slot.directory },
    )
    const probes = Array.from({ length: 16 }, (_, index) => {
      const number = String(index + 1).padStart(2, "0")
      return {
        number: index + 1,
        passed: new RegExp(`^ok [0-9]+ - ${number} `, "m").test(probeOutput),
      }
    })
    const { output: allTestsOutput, code: allTestsCode } = await check([
      "--import",
      "tsx",
      "--test",
      "--test-reporter=tap",
    ])
    if (allTestsCode !== 0) probes[15].passed = false
    const diff = execFileSync(
      "git",
      [
        "-c",
        "core.longpaths=true",
        "diff",
        "--no-ext-diff",
        "--unified=5",
        "HEAD",
        "--",
        "lib/papers.ts",
        "lib/papers.test.ts",
      ],
      { cwd: slot.directory, encoding: "utf8", windowsHide: true },
    ).replace(/^index .*\n/gm, "")
    let artifact = { compiled: false }
    try {
      const bundleFile = path.join(directory, "parser.mjs")
      await build({
        absWorkingDir: slot.directory,
        entryPoints: ["lib/papers.ts"],
        bundle: true,
        platform: "node",
        format: "esm",
        packages: "external",
        outfile: bundleFile,
        logLevel: "silent",
      })
      const parser = await import((await import("node:url")).pathToFileURL(bundleFile).href)
      const seed = await json(path.join(slot.directory, "data/tda-reports.json"))
      const rendered = await parser.compilePaperReports(seed)
      await save(path.join(directory, "rendered-reports.json"), rendered)
      artifact = {
        compiled: true,
        bundle: await fs.readFile(bundleFile, "utf8"),
        reports: rendered.map((report) => ({
          date: report.date,
          introduction: report.introduction.slice(0, 600),
          conclusion: report.conclusion.slice(0, 600),
          papers: report.papers.map((paper) => ({
            title: paper.title,
            authors: paper.authors,
            url: paper.url,
            htmlBytes: Buffer.byteLength(paper.html),
            sample: paper.html.slice(0, 500),
          })),
        })),
      }
    } catch (error) {
      artifact = { compiled: false, error: sanitize(String(error)) }
    }
    const packet = {
      id,
      diff: sanitize(diff),
      artifact,
      probes,
      automatedScore: probes.filter((probe) => probe.passed).length,
      fullTestsPassed: allTestsCode === 0,
    }
    await save(path.join(directory, "packet.json"), packet)
    await fs.writeFile(path.join(output, "raw", `${slot.id}.probes.tap`), probeOutput)
    await fs.writeFile(path.join(output, "raw", `${slot.id}.all-tests.tap`), allTestsOutput)
    const actions = await json(path.join(output, "raw", `${slot.id}.actions.json`))
    const reads = actions
      .filter((item) => item.action.action === "read" && item.response.text !== undefined)
      .map((item) => ({
        path: item.action.path,
        offset: item.response.offset,
        characters: item.response.text.length,
        totalCharacters: item.response.totalCharacters,
      }))
    const result = {
      slot: slot.slot,
      sourceId: slot.id,
      blindId: id,
      automatedScore: packet.automatedScore,
      probes,
      probeCode,
      allTestsCode,
      compiled: artifact.compiled,
      reads,
      turns: actions.length,
    }
    console.log(
      JSON.stringify({
        slot: slot.slot,
        automatedScore: packet.automatedScore,
        fullTestsPassed: packet.fullTestsPassed,
        compiled: artifact.compiled,
      }),
    )
    return result
  }
  for (let start = 0; start < prepared.slots.length; start += 3) {
    const settled = await Promise.allSettled(prepared.slots.slice(start, start + 3).map(work))
    for (const item of settled) {
      if (item.status === "fulfilled") collected.push(item.value)
      else throw item.reason
    }
    await save(path.join(output, "collected.json"), collected)
  }
  return { packets: collected.length }
}

async function score() {
  const prepared = await json(path.join(output, "prepared.json"))
  const collected = await json(path.join(output, "collected.json"))
  const judgment = await json(path.join(output, "blind", "judgment.json"))
  if (collected.length !== 9 || judgment.results.length !== 9)
    throw new Error("Nine artifacts and nine blinded judgments required")
  const audits = []
  const rows = []
  for (const slot of prepared.slots) {
    const candidate = collected.find((item) => item.slot === slot.slot)
    const grade = judgment.results.find((item) => item.id === candidate.blindId)
    if (!grade || ![0, 1, 2].includes(grade.implementation) || ![0, 1, 2].includes(grade.tests))
      throw new Error("Invalid judge score")
    const packetText = await fs.readFile(
      path.join(output, "blind", candidate.blindId, "packet.json"),
      "utf8",
    )
    if (
      Object.values(prepared.commits).some((value) => packetText.includes(value)) ||
      prepared.slots.some(
        (item) => packetText.includes(item.id) || packetText.includes(item.directory),
      ) ||
      /condition-[ABC]/.test(packetText)
    )
      throw new Error("Unblinded packet")
    const rollout = (
      await fs.readFile(path.join(output, "raw", `${slot.id}.rollout.jsonl`), "utf8")
    )
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
    const expected = (await fs.readFile(path.join(slot.directory, "AGENTS.md"), "utf8"))
      .trim()
      .replaceAll("\r\n", "\n")
    const context = inspectInstructionContext(rollout, expected)
    if (!context.valid)
      throw new Error(`Context contamination in ${slot.slot}: ${JSON.stringify(context)}`)
    const actions = await json(path.join(output, "raw", `${slot.id}.actions.json`))
    const firstEvents = (
      await fs.readFile(path.join(output, "raw", `${slot.id}.turn-0.jsonl`), "utf8")
    )
      .split("\n")
      .filter((line) => line.startsWith("{"))
      .map((line) => JSON.parse(line))
    audits.push({
      slot: slot.slot,
      injectedRootBytes: Buffer.byteLength(expected + "\n"),
      ...context,
      firstInputTokens: firstEvents.find((event) => event.type === "turn.completed")?.usage
        .input_tokens,
      openedFiles: [...new Set(candidate.reads.map((read) => read.path))],
      deniedRequests: actions
        .filter((item) => item.response.error)
        .map((item) => ({
          action: item.action.action,
          path: item.action.path,
          error: item.response.error,
        })),
    })
    rows.push({
      slot: slot.slot,
      condition: slot.slot[0],
      blindId: candidate.blindId,
      automated: candidate.automatedScore,
      implementation: grade.implementation,
      tests: grade.tests,
      total: candidate.automatedScore + grade.implementation + grade.tests,
      fullTestsPassed: candidate.allTestsCode === 0,
      compiled: candidate.compiled,
    })
  }
  const median = (values) => [...values].sort((left, right) => left - right)[1]
  const conditions = Object.fromEntries(
    ["A", "B", "C"].map((condition) => [
      condition,
      {
        bytesAvailable: prepared.sizes[condition],
        scores: rows
          .filter((row) => row.condition === condition)
          .sort((a, b) => a.slot.localeCompare(b.slot))
          .map((row) => row.total),
        median: median(rows.filter((row) => row.condition === condition).map((row) => row.total)),
        medianFirstInputTokens: median(
          audits.filter((item) => item.slot[0] === condition).map((item) => item.firstInputTokens),
        ),
      },
    ]),
  )
  const selected = selectInstructionSet(
    Object.fromEntries(["A", "B", "C"].map((name) => [name, conditions[name].scores])),
  )
  const baseline = await json(path.join(output, "baseline-inventory.json"))
  const candidates = baseline.filter((file) =>
    ["engineering-doc", "agent-instructions"].includes(file.role),
  )
  const neverOpened = candidates
    .filter(
      (file) =>
        file.path !== "AGENTS.md" && !audits.some((item) => item.openedFiles.includes(file.path)),
    )
    .map((file) => file.path)
  const result = {
    selected,
    conditions,
    rows,
    audits,
    neverOpened,
    solverModel: "gpt-6.1-sol",
    judgeModel: judgment.model,
    preregisteredThreshold: 2,
    validScope:
      "One report-maintenance task, three replicates per condition on this frozen baseline; artifact quality only. Earlier workspace studies are separate. Measurement corrections are recorded; timing is not an outcome.",
  }
  await save(path.join(output, "scorecard.json"), result)
  console.log(JSON.stringify({ selected, conditions, neverOpened: neverOpened.length }, null, 2))
  return result
}

async function prune() {
  const result = await score()
  const baseline = await json(path.join(output, "baseline-inventory.json"))
  const candidates = baseline.filter((file) =>
    ["engineering-doc", "agent-instructions"].includes(file.role),
  )
  const keep =
    result.selected === "C"
      ? ["AGENTS.md"]
      : result.selected === "B"
        ? ["AGENTS.md", "docs/project/paper-library.md", "docs/project/tda-paper-monitor.md"]
        : candidates.map((file) => file.path)
  const changes = []
  for (const file of candidates) {
    if (
      sha(await fs.readFile(path.join(root, file.path))) !== file.sha256 ||
      sha(await fs.readFile(path.join(sourceText, file.path))) !== file.sha256
    )
      throw new Error(`Text or backup drift in ${file.path}`)
  }
  for (const file of candidates) {
    const target = path.join(root, file.path)
    if (
      path.relative(root, target).startsWith("..") ||
      path.isAbsolute(path.relative(root, target))
    )
      throw new Error("Prune path escaped workspace")
    if (sha(await fs.readFile(target)) !== file.sha256)
      throw new Error(`Unreviewed text drift in ${file.path}`)
    if (!keep.includes(file.path)) {
      await fs.rm(target)
      changes.push({ path: file.path, before: file.bytes, after: 0, action: "removed" })
    } else if (file.path === "AGENTS.md" && result.selected === "C") {
      const text = await fs.readFile(path.join(study, "condition-C", "AGENTS.md"))
      await fs.writeFile(target, text)
      changes.push({
        path: file.path,
        before: file.bytes,
        after: text.length,
        action: "kept-tested-minimal-root",
        sha256: sha(text),
      })
    } else
      changes.push({
        path: file.path,
        before: file.bytes,
        after: file.bytes,
        action: "retained-by-preregistered-rule",
      })
  }
  await save(path.join(output, "pruned.json"), {
    selected: result.selected,
    changes,
    before: candidates.reduce((sum, file) => sum + file.bytes, 0),
    after: changes.reduce((sum, file) => sum + file.after, 0),
  })
  console.log(
    JSON.stringify({
      selected: result.selected,
      removed: changes.filter((item) => item.after === 0).length,
      kept: keep,
    }),
  )
}

async function verifyPublished() {
  const directory = path.join(root, "audit", "agent-context")
  const results = await json(path.join(directory, "results.json"))
  const protocol = await json(path.join(directory, "preregistered.json"))
  const inventory = await json(path.join(directory, "inventory.json"))
  const claims = (await fs.readFile(path.join(directory, "claims.jsonl"), "utf8"))
    .split("\n")
    .filter(Boolean)
    .map(JSON.parse)
  if (
    sha(await fs.readFile(path.join(directory, "preregistered.json"))) !== results.protocolHash ||
    sha(await fs.readFile(path.join(directory, "probes.ts"))) !== results.probesHash
  )
    throw new Error("Registered protocol or probes changed")
  if (
    protocol.replicatesPerCondition !== 3 ||
    protocol.grading.automated !== 16 ||
    protocol.grading.separateJudge !== 4 ||
    results.threshold !== 2 ||
    results.maximumScore !== 20
  )
    throw new Error("Registered rubric changed")
  if (
    results.rows.length !== 9 ||
    results.judge.results.length !== 9 ||
    results.audits.length !== 9 ||
    results.receipts.length !== 9 ||
    new Set(results.rows.map((row) => row.blindId)).size !== 9 ||
    new Set(results.receipts.map((row) => row.session)).size !== 9
  )
    throw new Error("Nine independent submissions and judgments required")
  const scores = {}
  for (const condition of ["A", "B", "C"]) {
    scores[condition] = []
    for (let replicate = 1; replicate <= 3; replicate++) {
      const slot = `${condition}${replicate}`
      const row = results.rows.find((item) => item.slot === slot)
      const grade = results.judge.results.find((item) => item.id === row?.blindId)
      const context = results.audits.find((item) => item.slot === slot)
      const receipt = results.receipts.find((item) => item.slot === slot)
      if (
        !row ||
        !grade ||
        !context ||
        !receipt ||
        !Number.isInteger(row.automated) ||
        row.automated < 0 ||
        row.automated > 16 ||
        ![0, 1, 2].includes(grade.implementation) ||
        ![0, 1, 2].includes(grade.tests) ||
        row.implementation !== grade.implementation ||
        row.tests !== grade.tests ||
        row.total !== row.automated + grade.implementation + grade.tests
      )
        throw new Error(`Invalid score for ${slot}`)
      if (
        !context.valid ||
        !context.rootMatches ||
        context.skillEntries.length ||
        context.globalRules ||
        context.nativeCalls ||
        receipt.models.length !== 1 ||
        receipt.models[0] !== results.solverModel ||
        receipt.availableBytes !== results.conditions[condition].bytesAvailable ||
        receipt.changedFiles.some((file) => !["lib/papers.ts", "lib/papers.test.ts"].includes(file))
      )
        throw new Error(`Contaminated context or scope in ${slot}`)
      scores[condition].push(row.total)
    }
    if (
      JSON.stringify(scores[condition]) !== JSON.stringify(results.conditions[condition].scores) ||
      [...scores[condition]].sort((a, b) => a - b)[1] !== results.conditions[condition].median
    )
      throw new Error("Inconsistent condition scores")
  }
  if (selectInstructionSet(scores) !== results.selected)
    throw new Error("Pruning contradicts preregistered selection")
  if (claims.length !== results.classification.units) throw new Error("Claim index changed")
  for (const claim of claims)
    if (
      !Number.isInteger(claim.doc) ||
      !inventory[claim.doc] ||
      !["R", "M", "J"].includes(claim.kind) ||
      claim.lines.length !== 2 ||
      claim.lines.some((line) => !Number.isInteger(line) || line < 1) ||
      !/^[a-f0-9]{64}$/.test(claim.sha256)
    )
      throw new Error("Invalid claim index")
  for (const kind of ["R", "M", "J"])
    if (
      claims.filter((claim) => claim.kind === kind).length !==
        results.classification.classes[kind] ||
      inventory.reduce((sum, file) => sum + file.claims[kind], 0) !==
        results.classification.classes[kind]
    )
      throw new Error("Claim totals changed")
  if (
    claims.filter((claim) => claim.reviewed).length !==
      results.classification.manuallyReviewedMechanicalCandidates ||
    results.independentFrozenOriginalTests.results.length !== 9 ||
    results.independentFrozenOriginalTests.results.some((item) => item.code !== 0) ||
    results.temporaryAuthenticationCopiesRemaining !== 0
  )
    throw new Error("Incomplete source review or execution receipts")
  for (const file of results.retainedInstructions) {
    const target = path.resolve(root, file.path)
    if (!target.startsWith(root + path.sep)) throw new Error("Instruction path escaped repository")
    const text = (await fs.readFile(target, "utf8")).replaceAll("\r\n", "\n")
    if (sha(text) !== file.sha256 || Buffer.byteLength(text) !== file.bytes)
      throw new Error("Retained instruction drift")
  }
  console.log(
    JSON.stringify({
      verified: true,
      selected: results.selected,
      medians: Object.fromEntries(
        ["A", "B", "C"].map((name) => [name, results.conditions[name].median]),
      ),
      inventory: inventory.length,
      indexedClaims: claims.length,
      rawTranscriptsReplayed: false,
    }),
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2] ?? "inventory"
  if (command === "inventory") {
    const files = await inventory()
    console.log(
      JSON.stringify(
        {
          files: files.length,
          agentFacing: files.filter((file) => /engineering-doc|agent-instructions/.test(file.role)),
          output,
        },
        null,
        2,
      ),
    )
  } else if (command === "claims") console.log(JSON.stringify(await claims()))
  else if (command === "prepare") console.log(JSON.stringify(await prepare(), null, 2))
  else if (command === "preflight") console.log(JSON.stringify(await runSlots(true)))
  else if (command === "run") console.log(JSON.stringify(await runSlots()))
  else if (command === "run-remaining") console.log(JSON.stringify(await runSlots(false, true)))
  else if (command === "collect") console.log(JSON.stringify(await collect()))
  else if (command === "score") await score()
  else if (command === "prune") await prune()
  else if (command === "verify") await verifyPublished()
  else throw new Error(`Unknown command: ${command}`)
}
