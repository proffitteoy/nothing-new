// src/components/MobileBackButton.tsx
"use client"

import { usePathname, useRouter } from "next/navigation"
import { ChevronLeft } from "lucide-react"

export default function MobileBackButton({ blogHref }: { blogHref: string }) {
  const router = useRouter()
  const pathname = usePathname()

  // The desktop home owns all eight entrances, including at narrow widths.
  if (pathname === "/") return null

  return (
    <button
      onClick={() => {
        // History length also counts forward entries and a new tab's blank page.
        const { navigation } = window as Window & { navigation?: { canGoBack: boolean } }
        if (navigation?.canGoBack ?? window.history.length > 1) router.back()
        else if (pathname.startsWith("/chatter/")) router.replace("/chatter")
        else if (location.pathname !== blogHref) router.replace(blogHref)
        else
          document
            .querySelector<HTMLButtonElement>('button[aria-controls="mobile-nav-wheel"]')
            ?.click()
      }}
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
