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

  // Offline sync may fast-forward, but only upload should create a merge commit.
  if (upload || readGit("branch", "--remotes", "--list", "origin/main")) {
    const remote = readGit("rev-parse", "refs/remotes/origin/main")
    const [ahead, behind] = readGit("rev-list", "--left-right", "--count", `HEAD...${remote}`)
      .split(/\s+/)
      .map(Number)
    if (behind && !ahead) {
      git("merge", "--ff-only", "--no-autostash", remote)
    } else if (behind && upload) {
      // Check the exact commits without leaving conflict markers in the user's files.
      try {
        readGit(
          "-c",
          "core.quotePath=false",
          "merge-tree",
          "--write-tree",
          "--name-only",
          "--no-messages",
          "HEAD",
          remote,
        )
      } catch (error) {
        if (error.status !== 1) throw error
        const files = error.stdout.trimEnd().split(/\r?\n/).slice(1)
        throw new Error(`本地和远端 main 有合并冲突，未合并或推送。\n${files.join("\n")}\n`)
      }
      git("merge", "--ff", "--no-edit", "--no-autostash", "-m", "合并远端 main 的更新", remote)
    }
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
