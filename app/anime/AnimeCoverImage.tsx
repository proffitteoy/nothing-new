"use client"

import Image from "next/image"
import { useState } from "react"
import { useNearViewport } from "../../lib/image-loading"

export default function AnimeCoverImage({
  src,
  alt,
  immediate,
  nearViewportMarginPx,
}: {
  src: string | null
  alt: string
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
      <span className="flex h-full w-full items-center justify-center bg-[var(--site-surface)] text-center text-xs text-[var(--site-muted)]">
        暂无封面
      </span>
    )
  }

  return (
    <span ref={elementRef} className="absolute inset-0">
      {shouldLoad && (
        <Image
          src={src}
          unoptimized={unoptimized}
          alt={alt}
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
