import assert from "node:assert/strict"
import { test } from "node:test"
import {
  buildPaperLibrary,
  extractPaperRefs,
  normalizePaperRef,
  paperCitation,
  paperByline,
  paperLinks,
  paperSearchRef,
  publicPaperNote,
  publicPaperRefs,
  weeklyPapers,
  searchReadPapers,
  yearlyPapers,
  type ZoteroPaper,
} from "./paper-library"
import type { NoteArtifact } from "./notes/types"
import type { PaperReport } from "./papers"

const zotero = (overrides: Partial<ZoteroPaper> = {}): ZoteroPaper => ({
  id: "zotero:personal:ABCD2345",
  aliases: ["zotero:users:123:ABCD2345"],
  title: "Authoritative title",
  authors: ["A. Author"],
  year: "2024",
  doi: "10.1234/paper",
  arxiv: "2401.12345",
  url: null,
  abstract: "",
  collections: [],
  readingStatus: null,
  updatedAt: "2026-01-01",
  ...overrides,
})
test("quoted titles use visible whitespace without changing the imported record", () => {
  const record = zotero({ title: "  Kleinian groups  and\nhyperbolic geometry" })
  const papers = buildPaperLibrary([record], [])
  assert.equal(papers[0].title, "Kleinian groups and hyperbolic geometry")
  assert.deepEqual(searchReadPapers(papers, "“groups and hyperbolic”"), papers)
  assert.match(paperCitation(papers[0]), /groups and hyperbolic geometry/)
  assert.equal(record.title, "  Kleinian groups  and\nhyperbolic geometry")
})

test("escaped bylines use the same text for phrase lookup, preview and citation", () => {
  const record = zotero({ authors: ["Biostatistics &amp; Bioinformatics", "A &amp;amp; B"] })
  const papers = buildPaperLibrary([record], [])
  const phrase = "Biostatistics & Bioinformatics"
  assert.deepEqual(papers[0].authors, [phrase, "A &amp; B"])
  assert.equal(searchReadPapers(papers, '"' + phrase + '"').length, 1)
  assert.ok(paperByline(papers[0], "").startsWith(phrase))
  assert.ok(paperCitation(papers[0]).startsWith(phrase))
  assert.equal(record.authors[0], "Biostatistics &amp; Bioinformatics")
})

test("paper results expose the matched public identifier or folder ahead of a long byline", () => {
  const [paper] = buildPaperLibrary([zotero({ collections: [{ id: "priv", name: "拓扑" }] })], [])
  assert.equal(paperByline(paper, ""), "A. Author · 2024")
  assert.deepEqual(searchReadPapers([paper], paperByline(paper, "")), [paper])
  assert.deepEqual(searchReadPapers([paper], "A. Author · 2023"), [])
  assert.deepEqual(searchReadPapers([paper], "A. Author·2024"), [])
  assert.deepEqual(searchReadPapers([paper], '"A. Author · 2024"'), [])
  assert.deepEqual(searchReadPapers([paper], "·"), [])
  assert.equal(paperByline(paper, "拓扑"), "拓扑　A. Author · 2024")
  assert.match(paperByline(paper, "arxiv.org/pdf/2401.12345v3.pdf"), /^arXiv 2401\.12345/)
  assert.match(paperByline(paper, "doi:10.1234/paper"), /^DOI 10\.1234\/paper/)
  assert.doesNotMatch(paperByline(paper, paper.id), /zotero|priv/i)
})
const reports: PaperReport[] = [
  {
    date: "2026-11-02",
    introduction: "",
    conclusion: "",
    papers: [
      {
        title: "Weekly title",
        priority: "高",
        url: "https://arxiv.org/abs/2401.12345v2",
        html: "<p>Weekly review</p>",
      },
    ],
  },
]
const note = (overrides: Partial<NoteArtifact> = {}): NoteArtifact => ({
  version: 1,
  slug: "math/note",
  section: "blog",
  route: "/blog/math/note",
  sourcePath: "math/note.md",
  title: "Published note",
  description: "Preview",
  dates: {},
  tags: [],
  toc: [],
  backlinks: [],
  html: "",
  textLength: 0,
  assets: [],
  ...overrides,
  paperRefs: extractPaperRefs(overrides.html ?? "", overrides.paperRefs),
})

test("canonical IDs normalize DOI case, arXiv versions and library-scoped Zotero links", () => {
  assert.equal(normalizePaperRef("https://doi.org/10.1234/ABC"), "doi:10.1234/abc")
  assert.equal(normalizePaperRef("https://doi.org/10.48550/arXiv.2401.12345v2"), "arxiv:2401.12345")
  assert.equal(normalizePaperRef("https://arxiv.org/pdf/math/0609021v3.pdf"), "arxiv:math/0609021")
  assert.equal(
    normalizePaperRef("zotero://select/library/items/ABCD2345"),
    "zotero:personal:ABCD2345",
  )
  assert.equal(
    normalizePaperRef("https://www.zotero.org/users/123/items/ABCD2345"),
    "zotero:users:123:ABCD2345",
  )
  assert.equal(
    normalizePaperRef("zotero://select/groups/42/items/ABCD2345"),
    "zotero:groups:42:ABCD2345",
  )
  assert.equal(normalizePaperRef("javascript:alert(1)"), null)
  assert.deepEqual(
    extractPaperRefs('<a href="https://arxiv.org/abs/2401.12345v2">Paper</a> DOI:10.1234/ABC。'),
    ["arxiv:2401.12345", "doi:10.1234/abc"],
  )
  assert.deepEqual(extractPaperRefs("doi:10.1234/abc", ["doi:10.1234/ABC", "invalid", null]), [
    "doi:10.1234/abc",
  ])
  assert.deepEqual(extractPaperRefs("", "arxiv:2401.12345v2"), ["arxiv:2401.12345"])
})

test("full author names lead loose matches, while quoted searches stay within one field", () => {
  const [first] = buildPaperLibrary([zotero({ readingStatus: "read" })], [])
  const loose = { ...first, title: "A Linear Study", authors: ["Lucy Jones"], year: "2026" }
  const exact = { ...first, title: "Cycles", authors: ["Lu Li"], year: "2021" }
  const list = [loose, exact]
  assert.equal(searchReadPapers(list, ""), list)
  assert.deepEqual(searchReadPapers(list, "LU   LI"), [exact, loose])
  assert.deepEqual(searchReadPapers(list, '"Lu Li"'), [exact])
  assert.equal(yearlyPapers(list, "“Lu Li” 2021", "").total, 1)
  assert.equal(yearlyPapers(list, '"Cycles Lu"', "").total, 0)
  assert.deepEqual(
    yearlyPapers(list, "Lu Li", "").entries.map((x) => x.paper.year),
    ["2026", "2021"],
  )
})

test("public search keeps exact DOI and arXiv aliases without exporting library keys", () => {
  const [paper] = buildPaperLibrary(
    [zotero({ aliases: ["zotero:users:123:ABCD2345", "doi:10.1234/Another"] })],
    reports,
  )
  const refs = publicPaperRefs(paper)
  assert.deepEqual(refs.sort(), ["arxiv:2401.12345", "doi:10.1234/another", "doi:10.1234/paper"])
  for (const query of [
    "2401.12345v2",
    "arXiv: 2401.12345",
    "arXiv 2401.12345v2",
    "arXiv:2401.12345v2 [math.AT]",
    "arXiv: 2401.12345v2 [math.AT]  4 Jan 2024",
    "arXiv： ２４０１．１２３４５v2",
    "arxiv.org/pdf/2401.12345v2.pdf。",
    "doi.org/10.1234/Another",
    "DOI 10.1234/Another",
    "doi : 10.1234/Another",
    "DOI　10.1234/Another",
    "2401.12345v2.",
    "https://arxiv.org/abs/2401.12345/",
    "https://arxiv.org/pdf/2401.12345v2.pdf#page=3",
    "[Read PDF](https://arxiv.org/pdf/2401.12345v2.pdf#page=3)",
    "[DOI](<https://doi.org/10.1234/Another>)",
    "<https://doi.org/10.1234/Another>",
    "https://doi.org/10.48550/arXiv.2401.12345",
    "DOI: 10.1234/Another",
    "/papers#paper=doi%3A10.1234%2FAnother",
    "https://nothing-new.cn/papers#paper=arxiv%3A2401.12345v3",
  ]) {
    assert.ok(refs.includes(paperSearchRef(query)!), query)
    assert.equal(weeklyPapers([paper], query).total, 1)
  }
  assert.ok(!refs.includes(paperSearchRef("arxiv:2401.1234")!))
  assert.ok(!refs.includes(paperSearchRef("DOI 10.1234/Anothe")!))
  assert.equal(paperSearchRef("arXiv:math/0609021v3 [math.GT]"), "arxiv:math/0609021")
  for (const query of [
    "arXiv:2401.12345v2 [math.AT] arXiv:2401.12346",
    "arXiv:2401.12345v2 [math.AT] 42 Dec 2024",
    "arXiv:2401.12345bad [math.AT]",
    "https://other.example/?q=arXiv:2401.12345v2 [math.AT]",
  ])
    assert.equal(paperSearchRef(query), null)
  assert.equal(paperSearchRef("other.arxiv.org/abs/2401.12345"), null)
  assert.equal(paperSearchRef("[Paper](https://doi.org/10.1234/a(b))"), "doi:10.1234/a(b)")
  assert.equal(paperSearchRef('[Paper](https://doi.org/10.1234/a(b) "全文")'), "doi:10.1234/a(b)")
  assert.equal(
    paperSearchRef('[Paper](https://other.example "https://arxiv.org/abs/2401.12345")'),
    null,
  )
  assert.equal(paperSearchRef("[Paper](https://other.arxiv.org/abs/2401.12345)"), null)
})

test("pasted paper links select the same entry without adding library keys to full text", () => {
  const library = buildPaperLibrary([zotero({ readingStatus: "read" })], reports)
  const path = "/papers#paper=" + encodeURIComponent(library[0].id)
  for (const query of [
    path,
    "https://nothing-new.cn" + path,
    "/papers#paper=arxiv:2401.12345",
    "/papers#paper=doi:10.48550/arXiv.2401.12345",
  ]) {
    assert.equal(weeklyPapers(library, query).total, 1)
    assert.equal(yearlyPapers(library, query, "").total, 1)
  }
  for (const query of [
    library[0].id,
    path + "X",
    "https://other.example" + path,
    "https://other.example/papers#paper=arxiv:2401.12345",
    "/papers#paper=arxiv:2401.12345bad",
  ]) {
    assert.equal(weeklyPapers(library, query).total, 0)
  }
})

test("a malformed arXiv identifier cannot link a note to a shorter valid one", () => {
  assert.deepEqual(
    extractPaperRefs(
      "arXiv:2401.123456 arXiv:math.GT/06090211 https://arxiv.org/abs/2401.12345v2bad",
    ),
    [],
  )
  assert.deepEqual(extractPaperRefs("arXiv:2401.12345v2，arXiv:math.GT/0609021。"), [
    "arxiv:2401.12345",
    "arxiv:math.gt/0609021",
  ])
})

test("invalid reference suffixes cannot produce a partial Zotero link or a broken URI", () => {
  for (const prefix of [
    "zotero:personal:",
    "zotero://select/library/items/",
    "https://zotero.org/users/123/items/",
  ]) {
    assert.deepEqual(extractPaperRefs(prefix + "ABCD23456"), [])
    assert.equal(extractPaperRefs(prefix + "ABCD2345。").length, 1)
  }
  assert.equal(paperLinks(zotero({ doi: "10.1234/bad\ud800" })).doi, null)
  assert.ok(paperLinks(zotero({ doi: "10.1234/📖" })).doi)
})

test("identifier links and plain citations use only present bibliographic fields", () => {
  assert.equal(
    paperLinks(zotero({ doi: "10.1234/abc%28d%29." })).doi,
    "https://doi.org/10.1234/abc(d)",
  )
  assert.equal(
    paperLinks(zotero({ doi: "10.48550/arXiv.2401.12345" })).doi,
    "https://doi.org/10.48550/arXiv.2401.12345",
  )
  const source = zotero()
  assert.deepEqual(paperLinks(source), {
    doi: "https://doi.org/10.1234/paper",
    arxiv: "https://arxiv.org/abs/2401.12345",
  })
  assert.equal(
    paperCitation(source),
    "A. Author (2024). Authoritative title. https://doi.org/10.1234/paper",
  )
  const sparse = zotero({
    authors: [],
    year: "",
    doi: null,
    arxiv: "math/0609021v3",
    title: "Why?",
  })
  assert.equal(paperCitation(sparse), "Why? https://arxiv.org/abs/math/0609021")
  const invalid = zotero({ doi: "bad", arxiv: "invalid", url: "javascript:alert(1)" })
  assert.deepEqual(paperLinks(invalid), { doi: null, arxiv: null })
  assert.equal(paperCitation(invalid), "A. Author (2024). Authoritative title.")
})

test("copied citations find the same paper in the read, year and weekly views", () => {
  for (const source of [
    zotero({ title: "Why?", readingStatus: "read" }),
    zotero({ doi: null, title: "A study.", readingStatus: "read" }),
    zotero({ doi: null, arxiv: null, readingStatus: "read", url: "https://example.org/paper" }),
    zotero({ doi: null, arxiv: null, year: "", authors: [], readingStatus: "read" }),
  ]) {
    const [paper] = buildPaperLibrary([source], [])
    const query = paperCitation(paper)
    assert.deepEqual(searchReadPapers([paper], query), [paper])
    assert.equal(yearlyPapers([paper], query, "").entries[0]?.paper, paper)
  }
  const weekly = buildPaperLibrary([], reports)
  assert.equal(weeklyPapers(weekly, paperCitation(weekly[0])).total, 1)
  assert.equal(
    paperSearchRef("A. Author. Title. https://doi.org/10.1234/abc(2)"),
    "doi:10.1234/abc(2)",
  )
  assert.equal(
    paperSearchRef("Title. https://example.org/?next=https://arxiv.org/abs/2401.12345"),
    null,
  )
  assert.equal(paperSearchRef("Title. https://www.zotero.org/users/123/items/ABCD2345"), null)
})

test("an exact citation without a URL is distinct from keywords, IDs and a bibliography", () => {
  const [paper] = buildPaperLibrary([zotero({ readingStatus: "read" })], [])
  const heading = "A. Author (2024). Authoritative title."
  for (const query of [heading, heading.replace("). ", ").\n  ")]) {
    assert.deepEqual(searchReadPapers([paper], query), [paper])
    assert.equal(yearlyPapers([paper], query, "").total, 1)
  }
  for (const query of [
    "“Author (2024). Authoritative”",
    heading + " https://doi.org/10.1234/different",
    "Other. https://example.org/first " + paperCitation(paper),
    "Other. https://doi.org/10.1234/different\n" + paperCitation(paper),
  ])
    assert.deepEqual(searchReadPapers([paper], query), [], query)
  assert.deepEqual(searchReadPapers([paper], "author 2024 title"), [paper])
})

test("resolves DOI links in Markdown and Chinese prose, preserving balanced parentheses", () => {
  assert.equal(normalizePaperRef("https://doi.org/10.1234/ABC?utm=1#part"), "doi:10.1234/abc")
  assert.deepEqual(
    extractPaperRefs("[link](https://doi.org/10.1234/A(4))，以及 doi:10.2345/End。"),
    ["doi:10.1234/a(4)", "doi:10.2345/end"],
  )
  assert.deepEqual(extractPaperRefs("见（https://doi.org/10.1234/PAPER），续。"), [
    "doi:10.1234/paper",
  ])
})

test("a late bridge preserves both identifiers and the available original link", () => {
  const entries = buildPaperLibrary(
    [
      zotero({ arxiv: null, aliases: [] }),
      zotero({
        id: "zotero:personal:WXYZ2345",
        doi: null,
        aliases: [],
        url: "https://arxiv.org/abs/2401.12345",
      }),
      zotero({
        id: "zotero:personal:WXYZ6789",
        aliases: ["doi:10.1234/paper", "arxiv:2401.12345"],
        doi: null,
        arxiv: null,
      }),
    ],
    reports,
  )
  assert.equal(entries.length, 1)
  assert.equal(entries[0].doi, "10.1234/paper")
  assert.equal(entries[0].arxiv, "2401.12345")
  assert.equal(entries[0].url, "https://arxiv.org/abs/2401.12345")
})

test("Zotero and weekly identities merge without inferring read state; identical titles alone never merge", () => {
  const result = buildPaperLibrary(
    [zotero(), zotero({ id: "zotero:personal:ZZZZ2345", aliases: [], doi: null, arxiv: null })],
    reports,
  )
  assert.equal(result.length, 2)
  const merged = result.find((paper) => paper.reports.length)!
  assert.equal(merged.title, "Authoritative title")
  assert.equal(merged.authors[0], "A. Author")
  assert.equal(merged.readingStatus, null)
  assert.equal(merged.notes.length, 0)
  assert.equal(buildPaperLibrary([], reports)[0].readingStatus, null)
  assert.equal(
    buildPaperLibrary([zotero({ doi: "10.48550/arXiv.2401.12345", arxiv: null })], reports).length,
    1,
  )
})

test("weekly search counts a repeated paper once and keeps each issue's original order", () => {
  const shared = reports[0].papers[0]
  const older = {
    ...reports[0],
    date: "2026-10-30",
    papers: [{ ...shared, title: "Weekly exclusive", url: null }, shared],
  }
  const library = buildPaperLibrary([zotero()], [reports[0], older])
  const all = weeklyPapers(library, "")
  assert.deepEqual(
    all.entries.map(({ paper }) => paper.title),
    ["Authoritative title", "Weekly exclusive"],
  )
  assert.equal(all.total, 2)
  assert.equal(all.counts.get("2026-11-02"), 1)
  assert.equal(all.counts.get(older.date), 2)
  const hit = weeklyPapers(library, "https://arxiv.org/pdf/2401.12345v3.pdf")
  assert.equal(hit.entries.length, 1)
  assert.equal(hit.entries[0].date, "2026-11-02")
  assert.equal(hit.counts.get(older.date), 1)
  const scoped = weeklyPapers(library, "", older.date)
  assert.deepEqual(
    scoped.entries.map(({ paper }) => paper.title),
    ["Weekly exclusive", "Authoritative title"],
  )
  assert.equal(scoped.entries[1].date, older.date)
  assert.equal(weeklyPapers(library, "exclusive", reports[0].date).entries.length, 0)
  assert.equal(weeklyPapers(buildPaperLibrary([zotero()], []), "Author").entries.length, 0)
})

test("links, optional frontmatter and explicit mappings associate only actual public artifacts", () => {
  const linked = publicPaperNote(
    note({ html: '<a href="zotero://select/library/items/ABCD2345">Zotero</a>' }),
  )
  const frontmatter = publicPaperNote(
    note({
      route: "/blog/math/second",
      sourcePath: "math/second.md",
      paperRefs: ["doi:10.1234/PAPER"],
    }),
  )
  const mapped = publicPaperNote(note({ route: "/chatter/third", sourcePath: "misc/third.md" }))
  const result = buildPaperLibrary([zotero()], reports, [linked, frontmatter, mapped], {
    "arxiv:2401.12345": ["misc/third.md", "math/private.md"],
  })[0]
  assert.equal(result.notes.length, 3)
  assert.equal(result.notes.find((entry) => entry.route === linked.route)?.html, linked.html)
  assert.equal(result.readingStatus, null)
  assert.ok(!result.notes.some((entry) => entry.sourcePath === "math/private.md"))
  assert.equal(buildPaperLibrary([zotero()], reports, [linked]).length, 1)
  assert.equal(
    buildPaperLibrary([zotero()], reports, [], { "doi:10.1234/paper": ["math/note.md"] })[0].notes
      .length,
    0,
  )
})

test("a Zotero web reference from another library cannot match the same item key", () => {
  const wrongLibrary = publicPaperNote(
    note({ html: '<a href="https://www.zotero.org/users/999/items/ABCD2345">Link</a>' }),
  )
  assert.equal(buildPaperLibrary([zotero()], [], [wrongLibrary])[0].notes.length, 0)
})

test("a late DOI/arXiv bridge merges report histories, classifications and read flags without mutating the source", () => {
  const first = zotero({
    id: "zotero:personal:AAAA2345",
    arxiv: null,
    collections: [{ id: "a", name: "A" }],
    readingStatus: "read",
  })
  const second = zotero({
    id: "zotero:personal:BBBB2345",
    doi: null,
    aliases: [],
    collections: [{ id: "b", name: "B" }],
  })
  const before = JSON.stringify([first, second])
  const result = buildPaperLibrary([first, second, zotero()], reports)
  assert.equal(result.length, 1)
  assert.equal(result[0].readingStatus, "read")
  assert.equal(result[0].collections.length, 2)
  assert.equal(result[0].reports.length, 1)
  assert.equal(JSON.stringify([first, second]), before)
})

test("publication years use unique read papers and keep search counts outside the selected year", () => {
  const papers = buildPaperLibrary(
    [
      zotero({ readingStatus: "read" }),
      zotero({ id: "zotero:personal:ABCD3345", aliases: [], readingStatus: "read" }),
      zotero({
        readingStatus: "reading",
        id: "zotero:personal:AAAA3345",
        aliases: [],
        doi: null,
        arxiv: null,
      }),
      zotero({
        readingStatus: "read",
        id: "zotero:personal:BBBB3345",
        aliases: [],
        doi: null,
        arxiv: null,
        year: "",
      }),
    ],
    reports,
  )
  const result = yearlyPapers(papers, "Author", "年份不详")
  assert.equal(result.total, 2)
  assert.equal(result.entries.length, 1)
  assert.equal(result.entries[0].paper.year, "")
  assert.deepEqual(
    [...result.counts],
    [
      ["2024", 1],
      ["年份不详", 1],
    ],
  )
  assert.equal(yearlyPapers(papers, "https://arxiv.org/abs/2401.12345v3", "").total, 1)
  assert.equal(yearlyPapers(papers, "not-present", "").total, 0)
  const outside = yearlyPapers(papers, "arXiv:2401.12345", "年份不详")
  assert.deepEqual(
    [...outside.counts],
    [
      ["2024", 1],
      ["年份不详", 0],
    ],
  )
  assert.deepEqual(outside.entries, [])
  assert.equal(outside.total, 1)
  assert.deepEqual([...yearlyPapers(papers, "not-present", "2024").counts], [["2024", 0]])
})
