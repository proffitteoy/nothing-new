// src/components/MobileBackButton.tsx
"use client"

import { usePathname, useRouter } from "next/navigation"
import { ChevronLeft } from "lucide-react"

export default function MobileBackButton() {
  const router = useRouter()
  const pathname = usePathname()

  // The desktop home owns all eight entrances, including at narrow widths.
  if (pathname === "/") return null

  return (
    <button
      onClick={() => router.back()}
      type="button"
      aria-label="返回上一页"
      className={
        pathname === "/projects"
          ? "fixed bottom-24 right-4 z-[90] w-11 h-11 flex items-center justify-center bg-[var(--core-surface)]/60 backdrop-blur-xl border border-white/40 shadow-xl rounded-full text-[var(--core-accent)] active:scale-90 transition-all"
          : "fixed top-1.5 left-2 z-[55] grid size-11 place-items-center rounded-md text-[var(--site-accent)] hover:bg-[var(--core-selected)]"
      }
      title="返回上一页"
    >
      <ChevronLeft size={24} />
    </button>
  )
}
