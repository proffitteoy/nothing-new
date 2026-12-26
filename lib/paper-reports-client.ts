import type { PaperReport } from "./papers"
import { requestTimeout } from "./request-timeout"

type Scope = "latest" | "all"
const caches: Partial<
  Record<
    Scope,
    {
      reports: PaperReport[] | null
      serialized: string
      expiresAt: number
      updatedAt: number
      pending: Promise<PaperReport[]> | null
    }
  >
> = {}

function isReports(value: unknown, scope: Scope): value is PaperReport[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= (scope === "latest" ? 1 : 52) &&
    value.every(
      (report, index) =>
        report &&
        typeof report.date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(report.date) &&
        Number.isFinite(Date.parse(report.date)) &&
        new Date(report.date).toISOString().slice(0, 10) === report.date &&
        (index === 0 || report.date < value[index - 1].date) &&
        typeof report.introduction === "string" &&
        typeof report.conclusion === "string" &&
        Array.isArray(report.papers) &&
        report.papers.length > 0 &&
        report.papers.every(
          (paper: PaperReport["papers"][number]) =>
            paper &&
            typeof paper.title === "string" &&
            paper.title.trim().length > 0 &&
            typeof paper.priority === "string" &&
            typeof paper.html === "string" &&
            (paper.url === null || typeof paper.url === "string") &&
            (paper.authors === undefined ||
              (Array.isArray(paper.authors) &&
                paper.authors.every((author) => typeof author === "string"))) &&
            (paper.year === undefined || typeof paper.year === "string"),
        ),
    )
  )
}

// Keep each successful scope readable while it is checked in the background.
export function getCachedPaperReports(scope: Scope = "latest"): PaperReport[] | null {
  return caches[scope]?.reports ?? null
}

export function loadPaperReports(
  initialReports?: PaperReport[],
  initialUpdatedAt = 0,
  scope: Scope = "latest",
): Promise<PaperReport[]> {
  const state = (caches[scope] ??= {
    reports: null,
    serialized: "",
    expiresAt: 0,
    updatedAt: 0,
    pending: null,
  })
  function save(reports: PaperReport[], updatedAt: number) {
    const serialized = JSON.stringify(reports)
    if (!state.reports || state.serialized !== serialized) {
      state.reports = reports
      state.serialized = serialized
      if (scope === "latest" && caches.all && updatedAt >= caches.all.updatedAt)
        caches.all.expiresAt = 0
    }
    state.updatedAt = updatedAt
    state.expiresAt = updatedAt + 60_000
    return state.reports
  }
  // Server and browser clocks can disagree. Never extend freshness beyond one local window.
  const receivedAt = Math.min(initialUpdatedAt, Date.now())
  if (
    Number.isFinite(initialUpdatedAt) &&
    receivedAt > state.updatedAt &&
    isReports(initialReports, scope)
  )
    save(initialReports, receivedAt)
  if (state.reports && Date.now() < state.expiresAt) return Promise.resolve(state.reports)
  if (state.pending) return state.pending
  const startedAt = Date.now()
  const previousUpdate = state.updatedAt
  const latestAtStart = caches.latest?.reports
  // A route payload can arrive in the same millisecond as an older request.
  const prepared = () =>
    state.updatedAt > previousUpdate && state.updatedAt >= startedAt ? state.reports : null
  // Consumers stop their own updates on unmount; they never abort a shared request.
  state.pending = fetch(scope === "latest" ? "/api/papers?latest=1" : "/api/papers", {
    cache: "no-store",
    signal: requestTimeout(12_000),
  })
    .then(async (response) => {
      if (!response.ok) throw new Error("Paper reports unavailable")
      const data = (await response.json()) as { reports?: unknown } | null
      if (!isReports(data?.reports, scope)) throw new Error("Invalid paper reports")
      const latest = caches.latest
      // A lagging archive must not replace a fresh issue. Once stale, allow archive-only recovery.
      if (
        scope === "all" &&
        latest?.reports &&
        Date.now() < latest.expiresAt &&
        (data.reports[0].date < latest.reports[0].date ||
          (latestAtStart !== latest.reports &&
            data.reports[0].date === latest.reports[0].date &&
            latest.serialized !== JSON.stringify([data.reports[0]])))
      )
        throw new Error("The latest issue changed during archive loading")
      return prepared() ?? save(data.reports, Date.now())
    })
    .catch((error) => {
      const current = prepared()
      if (current) return current
      throw error
    })
    .finally(() => {
      state.pending = null
    })
  return state.pending
}
