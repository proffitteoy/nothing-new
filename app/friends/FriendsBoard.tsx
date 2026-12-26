"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowDown, ArrowUpRight, Check, Copy, Eye, RotateCw, Search, X } from "lucide-react"
import { friendsData, type Friend } from "../../data/friends"
import { foldSearchText, searchTerms } from "../../lib/search"
import { siteConfig } from "../../siteConfig"
import styles from "./FriendsBoard.module.css"

type AvatarFallback = "site" | "text"

function getAvatarFallbackText(name: string) {
  const normalizedName = name.trim()
  if (!normalizedName) return "友"
  const firstWord = normalizedName.split(/\s+/)[0]
  if (/^[A-Za-z0-9_.-]+$/.test(firstWord)) return firstWord.slice(0, 5)
  return Array.from(normalizedName).slice(0, 2).join("")
}

export default function FriendsBoard() {
  const [query, setQuery] = useState("")
  const [highlight, setHighlight] = useState("")
  const search = useRef<HTMLInputElement>(null)
  const terms = searchTerms(query)
  const friends = terms.length
    ? friendsData.filter((friend) => {
        const text = foldSearchText(
          [friend.name, new URL(friend.url).hostname, friend.description].join(" "),
        )
        return terms.every((term) => text.includes(term))
      })
    : friendsData
  const [copyStatus, setCopyStatus] = useState<"idle" | "copying" | "copied" | "error">("idle")
  const [avatarFallbacks, setAvatarFallbacks] = useState<Record<string, AvatarFallback>>({})
  const [preview, setPreview] = useState<{
    friend: Friend
    status: "loading" | "ready" | "error"
    attempt: number
  } | null>(null)
  const formatRef = useRef<HTMLTextAreaElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef<HTMLLIElement>(null)
  const previewTrigger = useRef<HTMLButtonElement | null>(null)
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const skipFocus = useRef(false)
  const focusPreview = useRef(false)
  const applyFormat = siteConfig.friendLinkApplyFormat
  const fallbackAvatar = siteConfig.avatarUrl
  const previewId = preview?.friend.id
  const previewAttempt = preview?.attempt
  const loading = preview?.status === "loading"

  useEffect(() => {
    function locate() {
      let target = ""
      try {
        target = decodeURIComponent(location.hash.slice(1))
      } catch {
        // Malformed escapes cannot identify a friend.
      }
      const match = friendsData.some((friend) => target === "friend-" + friend.id)
      setHighlight(match ? target : "")
      if (match) setQuery("")
    }
    // Client navigation uses pushState, which does not update CSS :target.
    const frame = requestAnimationFrame(locate)
    window.addEventListener("hashchange", locate)
    return () => {
      window.removeEventListener("hashchange", locate)
      cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    // Clearing a local filter may need to render the target row first.
    if (highlight) document.getElementById(highlight)?.scrollIntoView({ block: "center" })
  }, [highlight])

  const cancelClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = null
  }, [])
  const cancelOpen = useCallback(() => {
    if (openTimer.current) clearTimeout(openTimer.current)
    openTimer.current = null
  }, [])
  const scheduleClose = () => {
    cancelOpen()
    cancelClose()
    if (previewRef.current?.contains(document.activeElement)) return
    closeTimer.current = setTimeout(() => setPreview(null), 220)
  }
  const dismiss = useCallback(() => {
    cancelOpen()
    cancelClose()
    focusPreview.current = false
    setPreview(null)
  }, [cancelOpen, cancelClose])
  const closePreview = useCallback(() => {
    dismiss()
    if (!previewRef.current) return
    skipFocus.current = true
    const trigger =
      previewTrigger.current ?? anchorRef.current?.querySelector<HTMLAnchorElement>("a")
    trigger?.focus({ preventScroll: true })
    skipFocus.current = false
  }, [dismiss])
  const openPreview = (
    friend: Friend,
    anchor: HTMLLIElement,
    delay = 0,
    trigger?: HTMLButtonElement,
  ) => {
    if (skipFocus.current) return
    cancelClose()
    // A pointer moving inside one card should not keep postponing its preview.
    if (delay && openTimer.current) return
    cancelOpen()
    const show = () => {
      openTimer.current = null
      anchorRef.current = anchor
      previewTrigger.current = trigger ?? null
      setPreview((current) =>
        current?.friend.id === friend.id
          ? current
          : {
              friend,
              status: "loading",
              attempt: 0,
            },
      )
    }
    if (delay) openTimer.current = setTimeout(show, delay)
    else show()
  }

  useEffect(() => {
    if (!loading) return
    if (focusPreview.current) {
      anchorRef.current?.scrollIntoView({ block: "nearest", behavior: "instant" })
      previewRef.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true })
      focusPreview.current = false
    }
    const timeout = setTimeout(
      () =>
        setPreview((current) =>
          current?.status === "loading" &&
          current.friend.id === previewId &&
          current.attempt === previewAttempt
            ? { ...current, status: "error" }
            : current,
        ),
      12000,
    )
    return () => clearTimeout(timeout)
  }, [previewId, previewAttempt, loading])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || (!openTimer.current && !previewRef.current)) return
      event.preventDefault()
      if (previewRef.current?.contains(document.activeElement)) closePreview()
      else dismiss()
    }
    const outside = (event: Event) => {
      if (!openTimer.current && !previewRef.current) return
      if (
        !previewRef.current?.contains(event.target as Node) &&
        !anchorRef.current?.contains(event.target as Node)
      )
        dismiss()
    }
    const scroll = (event: Event) => {
      // Browsers can deliver scroll after the pointer enters a newly visible row.
      // Pointer leave already cancels pending previews.
      if (!previewRef.current) return
      if (previewRef.current.contains(document.activeElement)) return
      if (event.target instanceof Node && previewRef.current?.contains(event.target)) return
      dismiss()
    }
    window.addEventListener("keydown", escape)
    window.addEventListener("pointerdown", outside)
    window.addEventListener("focusin", outside)
    window.addEventListener("resize", dismiss)
    window.addEventListener("scroll", scroll, true)
    return () => {
      cancelOpen()
      cancelClose()
      window.removeEventListener("keydown", escape)
      window.removeEventListener("pointerdown", outside)
      window.removeEventListener("focusin", outside)
      window.removeEventListener("resize", dismiss)
      window.removeEventListener("scroll", scroll, true)
    }
  }, [dismiss, closePreview, cancelOpen, cancelClose])

  const handleCopy = async () => {
    setCopyStatus("copying")
    try {
      await navigator.clipboard.writeText(applyFormat)
      setCopyStatus("copied")
    } catch {
      setCopyStatus("error")
      formatRef.current?.focus()
      formatRef.current?.select()
    }
  }

  const previewWindow = preview && (
    <div
      id="friend-homepage-preview"
      ref={previewRef}
      className={styles.preview}
      role="dialog"
      aria-label={`${preview.friend.name}首页预览`}
      onPointerEnter={cancelClose}
      onPointerLeave={scheduleClose}
      onFocusCapture={cancelClose}
      onBlurCapture={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget as Node) &&
          !anchorRef.current?.contains(event.relatedTarget as Node)
        )
          scheduleClose()
      }}
    >
      <div className={styles.previewHeader}>
        <strong>{preview.friend.name}</strong>
        <a href={preview.friend.url} target="_blank" rel="noopener noreferrer">
          打开网站 <ArrowUpRight size={15} aria-hidden="true" />
          <span className="sr-only">（新窗口打开）</span>
        </a>
        <button type="button" onClick={closePreview} aria-label="关闭首页预览">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.previewImage} aria-busy={preview.status === "loading"}>
        {preview.status === "loading" && (
          <p role="status">
            <span className={styles.spinner} aria-hidden="true" />
            正在加载首页预览…
          </p>
        )}
        {preview.status === "error" && (
          <div className={styles.previewError}>
            <p role="status">首页预览暂时无法加载</p>
            <button
              type="button"
              onClick={() =>
                setPreview({ ...preview, status: "loading", attempt: preview.attempt + 1 })
              }
            >
              <RotateCw size={14} aria-hidden="true" />
              重试
            </button>
          </div>
        )}
        {preview.status !== "error" && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${preview.friend.id}-${preview.attempt}`}
            src={`/friends-previews/${encodeURIComponent(preview.friend.id)}.jpg${preview.attempt ? `?retry=${preview.attempt}` : ""}`}
            alt={`${preview.friend.name}网站首页快照`}
            width={1200}
            height={900}
            decoding="async"
            className={preview.status === "ready" ? styles.previewReady : styles.previewPending}
            onLoad={() =>
              setPreview((current) =>
                current?.friend.id === preview.friend.id && current.attempt === preview.attempt
                  ? { ...current, status: "ready" }
                  : current,
              )
            }
            onError={() =>
              setPreview((current) =>
                current?.friend.id === preview.friend.id && current.attempt === preview.attempt
                  ? { ...current, status: "error" }
                  : current,
              )
            }
          />
        )}
      </div>
    </div>
  )

  return (
    <main data-page-palette="friends" className={styles.board}>
      <div className="journal-page">
        <header className="journal-plate">
          <div>
            <h1 className="journal-title">友链</h1>
            <div className="journal-heading">
              <span aria-live="polite">{friends.length} 个站点</span>
              <a href="#friend-application">
                交换友链 <ArrowDown size={16} aria-hidden="true" />
              </a>
            </div>
          </div>
          <span aria-hidden="true" className="journal-sketch" />
        </header>
        <section aria-label="友链名录">
          <h2 className="sr-only">友链名录</h2>
          <label className="journal-search mb-6">
            <Search size={17} aria-hidden />
            <input
              type="search"
              ref={search}
              aria-label="搜索友链"
              placeholder="站名、域名或简介"
              value={query}
              onChange={(event) => {
                dismiss()
                if (highlight) history.replaceState(null, "", location.pathname + location.search)
                setHighlight("")
                setQuery(event.target.value)
              }}
            />
          </label>
          {!friends.length && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--site-muted)]">
              没有匹配的站点
              <button
                type="button"
                className="min-h-11 text-[var(--site-accent)] underline underline-offset-4"
                onClick={() => {
                  setQuery("")
                  search.current?.focus()
                }}
              >
                查看全部友链
              </button>
            </div>
          )}
          <ol className={styles.list}>
            {friends.map((friend) => {
              const avatarFallback = avatarFallbacks[friend.id]
              const avatarSrc =
                avatarFallback === "site" ? fallbackAvatar : friend.avatar || fallbackAvatar
              const failAvatar = () =>
                setAvatarFallbacks((current) => {
                  if (current[friend.id] !== avatarFallback) return current
                  return {
                    ...current,
                    [friend.id]:
                      avatarFallback === undefined && friend.avatar && fallbackAvatar
                        ? "site"
                        : "text",
                  }
                })
              return (
                <li
                  key={friend.id}
                  id={"friend-" + friend.id}
                  aria-current={highlight === "friend-" + friend.id ? "location" : undefined}
                  className={styles.friendRow}
                  onPointerDownCapture={cancelOpen}
                  onPointerMove={(event) => {
                    // Scrolling under a stationary mouse fires pointerenter as well.
                    if (event.pointerType !== "mouse") return
                    if (previewId === friend.id) cancelClose()
                    else openPreview(friend, event.currentTarget, 250)
                  }}
                  onPointerLeave={scheduleClose}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown" && preview?.friend.id === friend.id) {
                      event.preventDefault()
                      previewRef.current?.querySelector<HTMLButtonElement>("button")?.focus()
                    }
                  }}
                  onFocusCapture={(event) => {
                    // A pointer press focuses the link before click. Keep it uncovered until release.
                    if (event.target.matches("a:not(:active)"))
                      openPreview(friend, event.currentTarget)
                  }}
                  onBlurCapture={(event) => {
                    if (
                      !event.currentTarget.contains(event.relatedTarget as Node) &&
                      !previewRef.current?.contains(event.relatedTarget as Node)
                    )
                      scheduleClose()
                  }}
                >
                  <a
                    href={friend.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.friend}
                  >
                    <span className={styles.avatar} data-local={!!avatarFallback || !friend.avatar}>
                      {(avatarFallback === "site" || !friend.avatar) &&
                        avatarFallback !== "text" && (
                          <b aria-hidden="true">{getAvatarFallbackText(friend.name)}</b>
                        )}
                      {avatarSrc && avatarFallback !== "text" ? (
                        // External avatar hosts retain native images and their two-stage fallback.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={avatarSrc}
                          alt={avatarFallback || !friend.avatar ? "" : `${friend.name} 头像`}
                          width={48}
                          height={48}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          ref={(image) => {
                            // A cached failure can finish before React attaches onError.
                            if (image?.complete && image.naturalWidth === 0) failAvatar()
                          }}
                          onError={(event) => {
                            if (
                              event.currentTarget.complete &&
                              event.currentTarget.naturalWidth === 0
                            )
                              failAvatar()
                          }}
                        />
                      ) : (
                        <span aria-hidden="true">{getAvatarFallbackText(friend.name)}</span>
                      )}
                    </span>
                    <div className={styles.friendContent}>
                      <h3>{friend.name}</h3>
                      <span className={styles.host}>{new URL(friend.url).hostname}</span>
                    </div>
                    <p className={styles.description}>{friend.description}</p>
                    <span className="sr-only">（新窗口打开）</span>
                  </a>
                  <button
                    type="button"
                    className={styles.previewToggle}
                    aria-haspopup="dialog"
                    tabIndex={preview?.friend.id === friend.id ? -1 : 0}
                    aria-label={`预览${friend.name}的首页`}
                    aria-expanded={preview?.friend.id === friend.id}
                    aria-controls={
                      preview?.friend.id === friend.id ? "friend-homepage-preview" : undefined
                    }
                    onClick={(event) => {
                      if (preview?.friend.id === friend.id) closePreview()
                      else {
                        focusPreview.current = event.detail === 0
                        openPreview(
                          friend,
                          event.currentTarget.closest("li")!,
                          0,
                          event.currentTarget,
                        )
                      }
                    }}
                  >
                    <Eye size={16} aria-hidden="true" /> 预览
                  </button>
                  {preview?.friend.id === friend.id && previewWindow}
                </li>
              )
            })}
          </ol>
        </section>
        <section
          id="friend-application"
          aria-labelledby="friend-application-title"
          className={styles.application}
        >
          <div className={styles.applicationNote}>
            <h2 id="friend-application-title">交换友链</h2>
            <p>
              欢迎交换友链。复制下方本站信息，
              <br />
              再通过 GitHub Issue 留下你的站点信息。
            </p>
            <a
              href={siteConfig.friendLinkIssueUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.applyLink}
            >
              提交友链申请 <ArrowUpRight size={18} aria-hidden="true" />
              <span className="sr-only">（新窗口打开）</span>
            </a>
          </div>
          <div className={styles.format}>
            <div className={styles.formatHeading}>
              <label htmlFor="friend-apply-format">本站名片</label>
              <button type="button" onClick={handleCopy} disabled={copyStatus === "copying"}>
                {copyStatus === "copied" ? (
                  <Check size={16} aria-hidden="true" />
                ) : (
                  <Copy size={16} aria-hidden="true" />
                )}
                {copyStatus === "copied"
                  ? "已复制"
                  : copyStatus === "copying"
                    ? "复制中…"
                    : "复制本站名片"}
              </button>
            </div>
            <textarea
              id="friend-apply-format"
              ref={formatRef}
              readOnly
              value={applyFormat}
              rows={6}
              spellCheck={false}
              aria-describedby="friend-copy-status"
            />
            <p id="friend-copy-status" role="status" className={styles.copyStatus}>
              {copyStatus === "error"
                ? "未能复制，已选中名片内容，请手动复制。"
                : copyStatus === "copied"
                  ? "本站名片已复制。"
                  : ""}
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}
