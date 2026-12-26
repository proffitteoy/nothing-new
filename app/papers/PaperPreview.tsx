import { useState } from "react"
import { BookOpen, Check, Copy } from "lucide-react"
import { paperCitation, type LibraryPaper } from "@/lib/paper-library"
import type { PaperReport } from "@/lib/papers"
import { isCompositionKey } from "@/lib/search"
import styles from "./PaperLibrary.module.css"

export type Preview = {
  entries: { paper: LibraryPaper; date?: string }[]
  index: number
  reports: PaperReport[]
}

export function Badges({ paper, weekly = false }: { paper: LibraryPaper; weekly?: boolean }) {
  return (
    <span className={styles.badges}>
      {paper.readingStatus === "read" && (
        <span className={styles.read}>
          <Check size={12} aria-hidden /> 已读
        </span>
      )}
      {paper.readingStatus === "reading" && <span className={styles.read}>阅读中</span>}
      {!!paper.notes.length && (
        <span className={styles.noted}>
          <BookOpen size={12} aria-hidden /> 有笔记
        </span>
      )}
      {!weekly && !!paper.reports.length && <span>周报收录</span>}
    </span>
  )
}

export function CopyPaperText({ paper }: { paper: LibraryPaper }) {
  const [action, setAction] = useState<{
    label: string
    status: "copying" | "copied" | "manual"
    content: string
    button: HTMLButtonElement
  } | null>(null)

  async function copy(label: string, button: HTMLButtonElement) {
    if (action?.status === "copying" && button === action.button) return
    const content =
      label === "链接"
        ? new URL("/papers#paper=" + encodeURIComponent(paper.id), location.origin).href
        : paperCitation(paper)
    const focused = document.activeElement
    const pending = { label, content, button, status: "copying" } as const
    setAction(pending)
    try {
      await navigator.clipboard.writeText(content)
      setAction((current) => (current === pending ? { ...pending, status: "copied" } : current))
    } catch {
      const fallback =
        document.activeElement === focused ? { ...pending, status: "manual" as const } : null
      setAction((current) => (current === pending ? fallback : current))
    }
  }
  return (
    <>
      {["引用", "链接"].map((label) => {
        const status = action?.label === label ? action.status : null
        return (
          <button
            key={label}
            className={styles.copy}
            type="button"
            aria-live="polite"
            aria-disabled={status === "copying"}
            onClick={(event) => copy(label, event.currentTarget)}
          >
            {status === "copied" ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
            {status === "copied"
              ? label + "已复制"
              : status === "copying"
                ? "复制中…"
                : label === "链接"
                  ? "复制站内链接"
                  : "复制引用"}
          </button>
        )
      })}
      {action?.status === "manual" && (
        <label className={styles.manual}>
          无法访问剪贴板，请手动复制{action.label}
          <textarea
            key={action.label}
            readOnly
            autoFocus
            value={action.content}
            onFocus={(event) => {
              event.currentTarget.select()
              event.currentTarget.scrollIntoView({ block: "nearest" })
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || isCompositionKey(event.nativeEvent)) return
              event.preventDefault()
              event.stopPropagation()
              setAction(null)
              action.button.focus()
            }}
          />
        </label>
      )}
    </>
  )
}
