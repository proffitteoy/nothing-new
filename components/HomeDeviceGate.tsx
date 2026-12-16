"use client"

import HomeScene from "./HomeScene"
import { useEffect, useSyncExternalStore } from "react"
import Link from "next/link"
import { isMobileHomeClient } from "../lib/home-scene"

const subscribe = () => () => {}
const desktop = () => !isMobileHomeClient()

export default function HomeDeviceGate({ blogHref }: { blogHref: string }) {
  const allowed = useSyncExternalStore(subscribe, desktop, () => true)
  useEffect(() => {
    if (isMobileHomeClient()) location.replace("/blog")
  }, [])
  return allowed ? (
    <HomeScene blogHref={blogHref} />
  ) : (
    <main
      aria-label="阿の宝藏之地"
      className="min-h-dvh grid place-content-center gap-6 text-center"
    >
      <h1>阿の宝藏之地</h1>
      <Link href={blogHref}>进入笔记</Link>
      <Link href="/about">关于</Link>
    </main>
  )
}
