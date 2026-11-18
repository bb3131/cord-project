// Prefer Tauri's injected marker, with the packaged Windows WebView origin as
// a fallback when that marker is not exposed to the page.
export function isDesktopRuntime() {
  if (typeof window === 'undefined') return false
  return Boolean(
    window.__TAURI_INTERNALS__
    || window.location.hostname === 'tauri.localhost'
    || window.location.protocol === 'tauri:'
  )
}
