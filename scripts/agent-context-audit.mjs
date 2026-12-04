import fs from "node:fs/promises"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import { unified } from "unified"
import remarkParse from "remark-parse"
import remarkGfm from "remark-gfm"
import { toString } from "mdast-util-to-string"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const output = path.join(root, ".audit", "agent-context-zero")

const sha = (value) => createHash("sha256").update(value).digest("hex")

const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true })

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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2] ?? "inventory"
  if (command === "inventory") console.log(JSON.stringify(await inventory()))
  else if (command === "claims") console.log(JSON.stringify(await claims()))
  else throw new Error(`Unknown command: ${command}`)
}
