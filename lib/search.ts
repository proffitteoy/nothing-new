// Fold accents on Latin letters only. In Japanese, voicing marks distinguish different names.
export function foldSearchText(text: string) {
  const decomposed = text.normalize("NFKC").toLowerCase().normalize("NFD")
  const folded = /\p{M}/u.test(decomposed)
    ? decomposed.replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    : decomposed
  return folded.normalize("NFC").replace(/[‐‑‒–—]/g, "-")
}

export function searchTerms(query: string) {
  return foldSearchText(query).match(/\S+/g) ?? []
}

// Some browsers send compositionend before the Enter that accepts a candidate.
// That keydown can still report IME processing (229) and must not navigate.
export function isCompositionKey(event: KeyboardEvent) {
  return event.isComposing || event.keyCode === 229
}
