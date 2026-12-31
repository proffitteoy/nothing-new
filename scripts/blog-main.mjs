import { execFileSync, execSync } from "node:child_process"
import { createInterface } from "node:readline/promises"

const upload = process.argv.includes("--upload")
const git = (...args) => execFileSync("git", args, { stdio: "inherit" })
const readGit = (...args) => execFileSync("git", args, { encoding: "utf8" }).trimEnd()

try {
  if (upload) {
    const login = execSync("gh api user --jq .login", { encoding: "utf8" }).trim()
    if (login !== "proffitteoy") throw new Error("请使用主账号 proffitteoy 上传。")
    git("fetch", "--no-tags", "origin", "refs/heads/main:refs/remotes/origin/main")
  }

  // Git can silently carry unrelated edits across a switch. Only carry blog content.
  if (readGit("branch", "--show-current") !== "main") {
    const otherChanges = readGit(
      "status",
      "--porcelain",
      "--untracked-files=normal",
      "--",
      ".",
      ":(exclude)content/",
      ":(exclude)public/chatter-covers/",
      ":(exclude)data/paper-library.json",
      ":(exclude).sync/obsidian-sync.include.txt",
      ":(exclude).sync/obsidian-sync.exclude.txt",
    )
    if (otherChanges) throw new Error("当前分支有未提交的其他改动，请先处理后再切换到 main。")
    git("switch", "main")
  }

  // Local sync works offline. Upload always uses the freshly fetched main.
  if (upload || readGit("branch", "--remotes", "--list", "origin/main")) {
    git("merge", "--ff-only", "--no-autostash", "refs/remotes/origin/main")
  }

  if (upload) {
    const changes = readGit("status", "--short")
    if (changes) {
      console.log(changes)
      const rl = createInterface({ input: process.stdin, output: process.stdout })
      let message
      try {
        message = (await rl.question("main 提交说明：")).trim()
      } finally {
        rl.close()
      }
      if (!message) throw new Error("提交说明为空，已取消上传。")
      if (readGit("branch", "--show-current") !== "main") throw new Error("当前分支已切换。")
      git("add", ".")
      git("commit", "-m", message)
    }
    // A retry after a failed push can have a clean working tree.
    git("push", "origin", "refs/heads/main:refs/heads/main")
  }
} catch (error) {
  console.error(`[blog-main] ${error.message} 已停止操作。`)
  process.exitCode = 1
}
