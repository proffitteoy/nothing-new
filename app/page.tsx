import type { Metadata } from "next"
import { preload } from "react-dom"
import HomeDeviceGate from "../components/HomeDeviceGate"
import { HOME_LAKE, HOME_ROOM } from "../lib/home-scene"
import { getBlogEntryRoute } from "../lib/notes/server"

export const metadata: Metadata = { alternates: { canonical: "/" } }

export default async function Home() {
  // Match TextureLoader's CORS mode so each image is fetched only once.
  for (const image of [HOME_ROOM.image, HOME_LAKE.image, "boughs.webp", "ambient-clouds.webp"])
    preload(`/home-window/${image}`, { as: "image", crossOrigin: "anonymous" })
  const blogHref = await getBlogEntryRoute()
  return <HomeDeviceGate blogHref={blogHref} />
}
