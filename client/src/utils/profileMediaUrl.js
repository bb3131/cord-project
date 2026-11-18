import { apiUrl } from './api'

export function resolveProfileMediaUrl(value) {
  if (typeof value !== 'string' || !value) return ''
  if (/^(blob:|data:)/i.test(value)) return value
  try {
    const apiOrigin = apiUrl()
    const url = new URL(value, apiOrigin || window.location.origin)
    if (url.hostname === 'duckie.com.tr' && url.protocol !== 'https:') url.protocol = 'https:'
    if (apiOrigin && ['localhost', '127.0.0.1'].includes(url.hostname)) {
      const deployed = new URL(apiOrigin)
      if (deployed.hostname === 'duckie.com.tr') return `${deployed.origin}${url.pathname}${url.search}`
    }
    return url.href
  } catch {
    return value.startsWith('/') ? apiUrl(value) : value
  }
}
