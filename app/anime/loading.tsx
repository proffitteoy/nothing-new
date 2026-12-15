export default function AnimeLoading() {
  return (
    <main data-page-palette="anime" className="journal-page" aria-busy="true">
      <header className="journal-plate">
        <h1 className="journal-title">番剧</h1>
        <span aria-hidden="true" className="journal-sketch" />
      </header>
      <p role="status" className="mb-5 text-[var(--site-muted)]">
        正在加载番剧…
      </p>
      <div
        aria-hidden="true"
        className="grid grid-cols-3 gap-3 sm:grid-cols-4 sm:gap-5 md:grid-cols-5 lg:grid-cols-6 lg:gap-6"
      >
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="aspect-[3/4] animate-pulse rounded-md bg-[var(--site-surface)]"
          />
        ))}
      </div>
    </main>
  )
}
