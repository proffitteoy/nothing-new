import type { NoteArtifact } from "@/lib/notes/types"

const formatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "short",
  day: "numeric",
})

export default function NoteDate({
  dates,
  className,
}: {
  dates: NoteArtifact["dates"]
  className?: string
}) {
  const value = [dates.modified, dates.created, dates.published].find(
    (date) => date && Number.isFinite(Date.parse(date)),
  )
  return value ? (
    <time className={className} dateTime={value}>
      {formatter.format(new Date(value))}
    </time>
  ) : null
}
