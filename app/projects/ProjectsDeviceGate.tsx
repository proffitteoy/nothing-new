"use client"

import dynamic from "next/dynamic"
import Link from "next/link"
import { useEffect, useSyncExternalStore } from "react"
import { isMobileHomeClient } from "../../lib/home-scene"
import { projects } from "./projects"

const ProjectsBoard = dynamic(() => import("./ProjectsBoard"), { ssr: false })
const subscribe = () => () => {}
const desktop = () => !isMobileHomeClient()

export default function ProjectsDeviceGate() {
  const allowed = useSyncExternalStore(subscribe, desktop, () => false)
  useEffect(() => {
    if (isMobileHomeClient()) location.replace("/blog")
  }, [])

  return allowed ? (
    <ProjectsBoard />
  ) : (
    <main className="mx-auto w-full max-w-3xl px-6 py-24">
      <h1 className="text-3xl">研究小屋</h1>
      <ul aria-label="项目目录" className="my-6 grid gap-4">
        {projects.map((project) => (
          <li key={project.id}>
            <a
              href={project.href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-700 underline underline-offset-4"
            >
              {project.name}
            </a>
            <p>{project.description}</p>
          </li>
        ))}
      </ul>
      <Link href="/blog" prefetch={false}>
        进入笔记
      </Link>
    </main>
  )
}
