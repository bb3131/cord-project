import { getAccountRecord, saveAccounts } from './auth.js'

// GIF sistemi (Aven'den uyarlandı): KLIPY ve GIPHY'de arama, favoriler ve GIF mesajları.
// API anahtarları yalnızca sunucuda tutulur (.env: KLIPY_API_KEY, GIPHY_API_KEY); istemci
// sağlayıcılara doğrudan değil bu uç noktalar üzerinden ulaşır, anahtar tarayıcıya hiç gitmez.

export const GIF_PROVIDERS = ['klipy', 'giphy']
const keyFor = provider => (provider === 'klipy' ? process.env.KLIPY_API_KEY : process.env.GIPHY_API_KEY)?.trim() || ''
export const validGifId = (provider, id) => provider === 'klipy' ? /^\d{1,32}$/.test(String(id)) : provider === 'giphy' && /^[A-Za-z0-9_-]{1,96}$/.test(String(id))
export function safeGifUrl(provider, value) {
  try {
    const url = new URL(value)
    const host = provider === 'giphy' ? 'giphy.com' : 'klipy.com'
    return url.protocol === 'https:' && (url.hostname === host || url.hostname.endsWith(`.${host}`))
  } catch { return false }
}

function normalize(provider, item) {
  if (!item || typeof item !== 'object') return null
  const id = String(item.id || '')
  if (!validGifId(provider, id)) return null
  let url = '', previewUrl = '', title = '', width = 0, height = 0
  if (provider === 'giphy') {
    const images = item.images || {}
    const main = images.downsized_medium || images.original || images.fixed_height || {}
    url = main.url || ''
    previewUrl = images.fixed_height_small?.url || images.fixed_height?.url || url
    width = Number(main.width) || 0; height = Number(main.height) || 0
    title = item.title || 'GIF'
  } else {
    const media = item.media_formats || {}
    const main = media.mediumgif || media.gif || {}
    url = main.url || ''
    previewUrl = media.tinygif?.url || media.preview?.url || url
    width = Number(main.dims?.[0]) || 0; height = Number(main.dims?.[1]) || 0
    title = item.title || item.content_description || 'GIF'
  }
  if (!url || !previewUrl || !safeGifUrl(provider, url) || !safeGifUrl(provider, previewUrl)) return null
  return { provider, id, url, previewUrl, title: String(title).slice(0, 140), width, height }
}

async function providerRequest(provider, { query = '', ids = [], customerId = 'duckie' } = {}) {
  const key = keyFor(provider)
  if (!key) { const error = new Error(`${provider === 'klipy' ? 'KLIPY' : 'GIPHY'} sunucuda ayarlı değil.`); error.status = 503; throw error }
  let url
  if (provider === 'giphy') {
    url = new URL(ids.length ? 'https://api.giphy.com/v1/gifs' : query ? 'https://api.giphy.com/v1/gifs/search' : 'https://api.giphy.com/v1/gifs/trending')
    url.searchParams.set('api_key', key)
    if (ids.length) url.searchParams.set('ids', ids.join(','))
    else {
      url.searchParams.set('rating', 'g'); url.searchParams.set('limit', '30'); url.searchParams.set('bundle', 'messaging_non_clips'); url.searchParams.set('country_code', 'TR')
      if (query) { url.searchParams.set('q', query); url.searchParams.set('lang', 'tr') }
    }
  } else {
    url = new URL(ids.length ? 'https://api.klipy.com/v2/posts' : query ? 'https://api.klipy.com/v2/search' : 'https://api.klipy.com/v2/featured')
    url.searchParams.set('key', key)
    url.searchParams.set('media_filter', 'gif,tinygif,mediumgif')
    if (ids.length) url.searchParams.set('ids', ids.join(','))
    else {
      url.searchParams.set('country', 'TR'); url.searchParams.set('locale', 'tr_TR'); url.searchParams.set('contentfilter', 'high'); url.searchParams.set('limit', '30')
      if (query) url.searchParams.set('q', query); else url.searchParams.set('type', 'trending')
    }
  }
  url.searchParams.set('customer_id', customerId)
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) })
  const json = await response.json().catch(() => null)
  if (!response.ok || !json || Number(json.meta?.status) >= 400) { const error = new Error('GIF kaynağı yanıt vermedi.'); error.status = 502; throw error }
  const records = provider === 'giphy' ? (Array.isArray(json.data) ? json.data : []) : (Array.isArray(json.results) ? json.results : [])
  return records.map(item => normalize(provider, item)).filter(Boolean)
}

// Önbellek: aynı arama 5 dakika boyunca sağlayıcıya tekrar gitmez
const cache = new Map()
export async function searchGifs(req, res) {
  const provider = GIF_PROVIDERS.includes(req.query.provider) ? req.query.provider : 'klipy'
  const query = String(req.query.q || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 50)
  const cacheKey = `${provider}:${query.toLocaleLowerCase('tr-TR')}`
  const hit = cache.get(cacheKey)
  if (hit && hit.expiresAt > Date.now()) return res.json({ items: hit.items })
  try {
    const items = await providerRequest(provider, { query, customerId: String(req.authUser.id).slice(0, 36) })
    cache.set(cacheKey, { items, expiresAt: Date.now() + 5 * 60 * 1000 })
    if (cache.size > 500) cache.delete(cache.keys().next().value)
    res.json({ items })
  } catch (error) { res.status(error.status || 502).json({ message: error.message, code: error.status === 503 ? 'GIF_PROVIDER_NOT_CONFIGURED' : 'GIF_PROVIDER_ERROR' }) }
}

export function getGifProviders(_req, res) {
  res.json({ providers: GIF_PROVIDERS.map(provider => ({ id: provider, name: provider === 'klipy' ? 'KLIPY' : 'GIPHY', available: Boolean(keyFor(provider)) })) })
}

// Favoriler hesapta saklanır (en çok 100); görsel adresleri de tutulur ki tekrar sorgu gerekmesin
const cleanFavorite = entry => entry && GIF_PROVIDERS.includes(entry.provider) && validGifId(entry.provider, entry.id) && safeGifUrl(entry.provider, entry.url) && safeGifUrl(entry.provider, entry.previewUrl)
  ? { provider: entry.provider, id: String(entry.id), url: entry.url, previewUrl: entry.previewUrl, title: String(entry.title || 'GIF').slice(0, 140), width: Number(entry.width) || 0, height: Number(entry.height) || 0 }
  : null
export function getGifFavorites(req, res) {
  res.json({ favorites: (req.authUser.gifFavorites || []).map(cleanFavorite).filter(Boolean) })
}
export async function setGifFavorites(req, res) {
  const user = getAccountRecord(req.authUser.id)
  if (!user) return res.status(404).json({ message: 'Hesap bulunamadı.' })
  const list = (Array.isArray(req.body?.favorites) ? req.body.favorites : []).map(cleanFavorite).filter(Boolean)
  const unique = [...new Map(list.map(item => [`${item.provider}:${item.id}`, item])).values()].slice(0, 100)
  user.gifFavorites = unique
  await saveAccounts()
  res.json({ favorites: unique })
}

// Mesajdaki GIF alanını doğrular (sunucu ve DM mesajları için)
export function cleanMessageGif(input) {
  if (input === undefined || input === null) return null
  const gif = cleanFavorite(input)
  if (!gif) throw new Error('GIF geçersiz.')
  return gif
}
