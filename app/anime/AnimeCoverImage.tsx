"use client"

import Image from "next/image"
import { useState } from "react"
import { useNearViewport } from "../../lib/image-loading"

export default function AnimeCoverImage({
  src,
  title,
  subject,
  year,
  immediate,
  nearViewportMarginPx,
}: {
  src: string | null
  title: string
  subject: number
  year?: string
  immediate: boolean
  nearViewportMarginPx: number
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const [unoptimizedSrc, setUnoptimizedSrc] = useState<string | null>(null)
  const { elementRef, shouldLoad } = useNearViewport<HTMLSpanElement>(
    immediate,
    nearViewportMarginPx,
  )
  const failed = failedSrc === src
  const unoptimized = unoptimizedSrc === src

  if (!src || failed) {
    return (
      <span aria-hidden className="anime-print" data-ink={subject % 4}>
        <small>{year || "No. " + subject}</small>
        <strong>{title}</strong>
        <svg viewBox="0 0 160 112" fill="currentColor" width="160" height="112">
          <circle cx={subject % 2 ? 108 : 52} cy={28 + (subject % 14)} r="19" fill="#da8751" />
          <path
            opacity=".28"
            d="M0 41 19 39 23 35 46 37 64 29 72 32 92 22 122 42 139 40 160 46V112H0Z"
          />
          <path
            opacity=".56"
            d="M0 75 21 56 28 57 44 47 47 50 57 46 63 51 99 61 117 59 140 45 160 40V112H0Z"
          />
          <path d="M0 66Q54 89 114 72L160 59V112H0ZM26 80V59h5v21Zm2-50L17 61l4-3-8 13h29l-7-14 5 4ZM48 85V66h4v19Zm2-38L42 68l3-1-7 11h23l-5-10 3 2Z" />
          <path
            d="M96 110Q68 100 97 93T87 79Q72 78 79 76Q63 79 87 82T87 89Q35 106 63 112Z"
            fill="#f8fbfc"
            opacity=".82"
          />
        </svg>
      </span>
    )
  }

  return (
    <span ref={elementRef} className="absolute inset-0">
      {shouldLoad && (
        <Image
          src={src}
          unoptimized={unoptimized}
          alt={`${title}封面`}
          fill
          sizes="(max-width: 639px) 31vw, (max-width: 767px) 23vw, (max-width: 1023px) 19vw, 188px"
          loading={immediate ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (!unoptimized && src.startsWith("/anime/blob/covers/")) {
              setUnoptimizedSrc(src)
            } else {
              setFailedSrc(src)
            }
          }}
          className="h-full w-full object-cover transition duration-700 ease-out motion-safe:group-hover:scale-[1.035]"
        />
      )}
    </span>
  )
}
