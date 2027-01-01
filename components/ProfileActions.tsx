"use client"

import { useRef, useState, useEffect } from "react"
import { siteConfig } from "../siteConfig"
import { useToast } from "./ToastProvider"
import styles from "./ProfileActions.module.css"

// Content only: #67 owns the slot, trigger, expanded bounds and dismissal.
export default function ProfileActions() {
  const { showToast } = useToast()

  const [manual, setManual] = useState<{ text: string; label: string; select: boolean } | null>(
    null,
  )
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (manual?.select) input.current?.select()
  }, [manual])
  const request = useRef(0)
  const copyToClipboard = async (text: string, label: string) => {
    const focus = document.activeElement
    const id = ++request.current
    try {
      await navigator.clipboard.writeText(text)
      if (id !== request.current) return
      setManual(null)
      showToast(`✨ ${label}已复制到剪贴板: ${text}`, "success")
    } catch {
      if (id !== request.current) return
      setManual({ text, label, select: document.activeElement === focus })
      showToast("")
    }
  }

  return (
    <div className={styles.actions} role="group" aria-label="关于与联系">
      <a className={styles.action} href="/about">
        关于我
      </a>
      <a
        className={styles.action}
        href={siteConfig.social.github}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="在新窗口打开 GitHub"
      >
        GitHub
      </a>
      <a
        className={styles.action}
        href={siteConfig.rssPath}
        type="application/rss+xml"
        title="订阅笔记和杂谈"
      >
        RSS
      </a>
      {[
        ["邮箱", siteConfig.social.email],
        ["QQ号", siteConfig.social.qq],
        ["微信号", siteConfig.social.wechat],
      ].map(([label, value]) => (
        <button
          key={label}
          type="button"
          className={styles.action}
          aria-label={`复制${label}`}
          onClick={() => void copyToClipboard(value, label)}
        >
          {label}
        </button>
      ))}
      {manual && (
        <label className="col-span-full w-full min-w-0 p-1 text-sm">
          <span role="status">{manual.label}未能自动复制，请手动复制</span>
          <input
            className="col-span-full w-full min-w-0 rounded border p-2"
            aria-label={manual.label + "，手动复制"}
            value={manual.text}
            key={manual.label}
            ref={input}
            onClick={(e) => e.currentTarget.select()}
            readOnly
          />
        </label>
      )}
    </div>
  )
}
