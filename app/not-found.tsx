import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { getNoteManifest } from "@/lib/notes/server"

export default async function NotFound() {
  const { folders } = await getNoteManifest()
  const links = [
    [folders.blog.includes("/blog/math") ? "/blog/math" : "/blog", "笔记目录"],
    ["/chatter", "杂谈"],
    ["/papers", "论文"],
  ]
  return (
    <main className="journal-page flex min-h-[70dvh] max-w-3xl flex-col justify-center">
      <header className="journal-plate">
        <div className="min-w-0">
          <p className="mb-2 text-sm text-[var(--journal-rust)]">404</p>
          <h1 className="journal-title">找不到这一页</h1>
        </div>
        <span aria-hidden="true" className="journal-sketch max-w-[30%]" />
      </header>
      <p className="leading-8 text-[var(--site-muted)]">
        可以用站内搜索查找标题或关键词，也可以从下面的目录继续浏览。
      </p>
      <nav aria-label="继续浏览" className="mt-5 flex flex-wrap gap-x-6">
        {links.map(([href, name]) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            className="inline-flex min-h-11 items-center gap-2 text-[var(--site-accent)] hover:underline"
          >
            {name} <ArrowRight size={16} aria-hidden />
          </Link>
        ))}
      </nav>
    </main>
  )
}
