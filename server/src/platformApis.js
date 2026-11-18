function normalizeOrigin(value) {
  try {
    const url = new URL(String(value || '').trim())
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) return ''
    if (url.search || url.hash) return ''
    return url.origin
  } catch { return '' }
}

const configuredDuckieOrigin = process.env.APP_ORIGIN || (process.env.CLIENT_ORIGIN || '').split(',')[0]
const apiKey = value => /^[a-f\d]{64}$/i.test(String(value || '').trim()) ? String(value).trim().toLowerCase() : ''

export const platformApis = {
  duckie: {
    origin: normalizeOrigin(configuredDuckieOrigin || 'http://localhost:3001'),
    key: apiKey(process.env.DUCKIE_API),
  },
}

export function apiEndpoint(base, path) {
  return new URL(path, `${base}/`).toString()
}
