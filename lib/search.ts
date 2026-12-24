// Fold accents on Latin letters only. In Japanese, voicing marks distinguish different names.
export function foldSearchText(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC")
    .replace(/[‐‑‒–—]/g, "-")
}

export function searchTerms(query: string) {
  return foldSearchText(query).split(/\s+/).filter(Boolean)
}
