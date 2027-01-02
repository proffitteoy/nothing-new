import type { Metadata } from "next"
import { preload } from "react-dom"
import HomeScene from "../components/HomeScene"
import { HOME_TEXTURES } from "../lib/home-scene"
import { getBlogEntryRoute } from "../lib/notes/server"

export const metadata: Metadata = { alternates: { canonical: "/" } }

export default async function Home() {
  // Match the bitmap fetch so decoding reuses the HTML preload.
  for (const [, image] of HOME_TEXTURES)
    preload(`/home-window/${image}`, {
      as: "fetch",
      crossOrigin: "anonymous",
      fetchPriority: "low",
    })
  const blogHref = await getBlogEntryRoute()
  return <HomeScene blogHref={blogHref} />
}
