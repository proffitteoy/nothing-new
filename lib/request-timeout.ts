// Older mobile WebViews have AbortController but lack AbortSignal.timeout.
// Retain a deadline there too, so a stalled source cannot block retry forever.
export function requestTimeout(ms: number) {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms)
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms)
  return controller.signal
}
