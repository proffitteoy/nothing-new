"use client"

import Image from "next/image"
import { siteConfig, aboutSections as sections } from "@/siteConfig"
import { useEffect, useRef, useState } from "react"
import WebsiteSection from "./about/WebsiteSection"
import EngineeringSection from "./about/EngineeringSection"
import ResearchSection from "./about/ResearchSection"
import styles from "./AboutClient.module.css"

type SectionId = (typeof sections)[number]["id"]

export default function AboutClient({
  websiteHtml,
  engineeringHtml,
  researchHtml,
  coverImage,
}: {
  websiteHtml: string
  engineeringHtml: string
  researchHtml: string
  coverImage: string
}) {
  const pageRef = useRef<HTMLElement>(null)
  const [activeSection, setActiveSection] = useState<SectionId>("website")

  useEffect(() => {
    const root = document.getElementById("app-scroll-root")
    const targets = Array.from(
      pageRef.current?.querySelectorAll<HTMLElement>("[data-about-section]") ?? [],
    )
    if (targets.length === 0) return

    let frame = 0
    const updateActive = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const desktop = window.matchMedia("(min-width: 768px)").matches
        const rootTop = desktop && root ? root.getBoundingClientRect().top : 0
        const viewHeight = desktop && root ? root.clientHeight : window.innerHeight
        const marker = rootTop + Math.max(124, Math.min(viewHeight * 0.36, 320))
        let current: SectionId = "website"

        for (const target of targets) {
          if (target.getBoundingClientRect().top <= marker) {
            current = target.dataset.aboutSection as SectionId
          }
        }
        setActiveSection(current)
      })
    }

    // With manual scroll restoration, history changes the hash without moving the reader.
    const restoreSection = (event: HashChangeEvent) => {
      if (new URL(event.oldURL).pathname !== location.pathname) return
      const section = targets.find((target) => "#" + target.id === location.hash)
      if (section) section.scrollIntoView({ block: "start", behavior: "instant" })
      else if (!location.hash) {
        const scroller = window.matchMedia("(min-width: 768px)").matches ? root : window
        scroller?.scrollTo({ top: 0, behavior: "instant" })
      }
    }
    window.addEventListener("hashchange", restoreSection)
    root?.addEventListener("scroll", updateActive, { passive: true })
    window.addEventListener("scroll", updateActive, { passive: true })
    window.addEventListener("resize", updateActive)
    updateActive()

    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener("hashchange", restoreSection)
      root?.removeEventListener("scroll", updateActive)
      window.removeEventListener("scroll", updateActive)
      window.removeEventListener("resize", updateActive)
    }
  }, [])

  const goToSection = (target: string, id: SectionId) => {
    setActiveSection(id)
    if (location.hash !== "#" + target) history.pushState(null, "", "#" + target)
    document.getElementById(target)?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "start",
    })
  }

  return (
    <article ref={pageRef} className={styles.profile} aria-labelledby="about-title">
      <header className={styles.byline}>
        <h1 className="journal-title" id="about-title">
          关于
        </h1>
        <Image
          src="/avatar.jpg"
          alt={siteConfig.authorName}
          width={108}
          height={108}
          className={styles.avatar}
        />
        <p>为学日益，为道日损</p>
      </header>
      <aside className={styles.indexColumn}>
        <nav className={styles.indexNav} aria-label="关于页章节导航">
          <div className={styles.indexLinks}>
            {sections.map((section) => (
              <button
                key={section.id}
                type="button"
                className={styles.indexButton}
                aria-controls={section.target}
                aria-current={activeSection === section.id ? "location" : undefined}
                onClick={() => goToSection(section.target, section.id)}
              >
                <span className={styles.indexNumber}>{section.number}</span>
                <span>{section.label}</span>
              </button>
            ))}
          </div>
        </nav>
      </aside>

      <div className={styles.sections}>
        <WebsiteSection html={websiteHtml} coverImage={coverImage} />
        <EngineeringSection html={engineeringHtml} />
        <ResearchSection html={researchHtml} />
      </div>
    </article>
  )
}
