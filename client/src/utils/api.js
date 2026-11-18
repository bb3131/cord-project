import { isDesktopRuntime } from './isDesktopRuntime'

const desktopRuntime = isDesktopRuntime()
const deployedOrigin = desktopRuntime ? 'https://duckie.com.tr' : ''
const configuredApiUrl = String(import.meta.env.VITE_API_URL || deployedOrigin).replace(/\/$/, '')
const configuredSocketUrl = String(import.meta.env.VITE_SERVER_URL || configuredApiUrl).replace(/\/$/, '')

// Relative URLs work behind a same-origin reverse proxy and in mobile shells.
export function apiUrl(path) {
  if (!path) return configuredApiUrl
  return `${configuredApiUrl}${path.startsWith('/') ? path : `/${path}`}`
}

export function getSocketUrl() {
  if (configuredSocketUrl) return configuredSocketUrl
  if (import.meta.env.DEV) return `${window.location.protocol}//${window.location.hostname}:3001`
  return window.location.origin
}
