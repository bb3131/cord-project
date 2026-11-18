import { EventEmitter } from 'node:events'

// Duckie API hatası: { message, code (metin), errorCode (sayı), status, errors? }
export class DuckieAPIError extends Error {
  constructor(body, status, method, path) {
    super(body?.message || `İstek başarısız oldu (${status})`)
    this.name = 'DuckieAPIError'
    this.status = status
    this.code = body?.code || null
    this.errorCode = body?.errorCode ?? null
    this.errors = body?.errors || null
    this.method = method
    this.path = path
    this.raw = body
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// REST istemcisi: kova bazlı sıra, otomatik 429 yönetimi ve X-RateLimit-* başlıklarına göre bekleme.
// Aynı kovaya düşen istekler sırayla gider; farklı kovalar paralel çalışır.
export class REST extends EventEmitter {
  constructor({ baseURL = 'https://duckie.com.tr', version = 'v1', retries = 3, timeout = 15_000, userAgent = 'DuckieBot (duckie.js, 1.0.0)' } = {}) {
    super()
    this.baseURL = baseURL.replace(/\/+$/, '')
    this.prefix = `/api/bot/${version}`
    this.retries = retries
    this.timeout = timeout
    this.userAgent = userAgent
    this.token = null
    this.queues = new Map() // rota anahtarı → Promise zinciri
    this.buckets = new Map() // rota anahtarı → { remaining, resetAt }
    this.globalResetAt = 0
  }
  setToken(token) { this.token = String(token || '').replace(/^Bot\s+/i, ''); return this }

  // Sunucu ve kanal kimlikleri kovanın parçasıdır; diğer kimlikler genelleştirilir
  static routeKey(method, path) {
    return `${method} ${path.split('?')[0].replace(/\/(messages|roles|members|bans|webhooks|commands|emojis|stickers|invites|rules|threads|templates|entitlements|reactions)\/[^/]+/g, '/$1/:id')}`
  }

  get(path, options) { return this.request('GET', path, options) }
  post(path, body, options) { return this.request('POST', path, { ...options, body }) }
  put(path, body, options) { return this.request('PUT', path, { ...options, body }) }
  patch(path, body, options) { return this.request('PATCH', path, { ...options, body }) }
  delete(path, options) { return this.request('DELETE', path, options) }

  // options: { body, query, reason (denetim kaydı), raw (Buffer), contentType, fileName, auth: false, absolute: true }
  request(method, path, options = {}) {
    const key = REST.routeKey(method, path)
    const previous = this.queues.get(key) || Promise.resolve()
    const run = previous.catch(() => {}).then(() => this.execute(method, path, options, key))
    this.queues.set(key, run)
    run.finally(() => { if (this.queues.get(key) === run) this.queues.delete(key) }).catch(() => {})
    return run
  }

  async execute(method, path, options, key, attempt = 0) {
    // Kova boşsa sıfırlanmayı bekle
    const bucket = this.buckets.get(key)
    const now = Date.now()
    if (this.globalResetAt > now) await sleep(this.globalResetAt - now)
    if (bucket && bucket.remaining <= 0 && bucket.resetAt > Date.now()) {
      this.emit('rateLimited', { method, path, retryAfterMs: bucket.resetAt - Date.now(), global: false, preemptive: true })
      await sleep(bucket.resetAt - Date.now())
    }
    const query = options.query ? `?${new URLSearchParams(Object.entries(options.query).filter(([, value]) => value !== undefined && value !== null).map(([name, value]) => [name, String(value)]))}` : ''
    const url = `${this.baseURL}${options.absolute ? '' : this.prefix}${path}${query}`
    const headers = { 'User-Agent': this.userAgent }
    if (options.auth !== false) {
      if (!this.token) throw new Error('Token ayarlanmadı. client.login(token) veya rest.setToken(token) çağır.')
      headers.Authorization = `Bot ${this.token}`
    }
    if (options.reason) headers['X-Audit-Log-Reason'] = encodeURIComponent(String(options.reason).slice(0, 512))
    let body
    if (options.raw) { body = options.raw; headers['Content-Type'] = options.contentType || 'application/octet-stream'; if (options.fileName) headers['X-File-Name'] = encodeURIComponent(options.fileName) }
    else if (options.body !== undefined) { body = JSON.stringify(options.body); headers['Content-Type'] = 'application/json' }
    let response
    try { response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(this.timeout) }) }
    catch (error) {
      if (attempt < this.retries) { await sleep(500 * 2 ** attempt); return this.execute(method, path, options, key, attempt + 1) }
      throw error
    }
    const limit = response.headers.get('x-ratelimit-limit')
    if (limit !== null) this.buckets.set(key, { remaining: Number(response.headers.get('x-ratelimit-remaining')), resetAt: Date.now() + Number(response.headers.get('x-ratelimit-reset-after') || 0) * 1000 })
    if (response.status === 429) {
      const data = await response.json().catch(() => ({}))
      const retryAfterMs = Number(data.retryAfterMs) || Number(response.headers.get('retry-after') || 1) * 1000
      if (data.global || response.headers.get('x-ratelimit-global')) this.globalResetAt = Date.now() + retryAfterMs
      this.emit('rateLimited', { method, path, retryAfterMs, global: Boolean(data.global) })
      if (attempt >= this.retries + 2) throw new DuckieAPIError(data, 429, method, path)
      await sleep(retryAfterMs)
      return this.execute(method, path, options, key, attempt + 1)
    }
    if (response.status >= 500 && attempt < this.retries) { await sleep(1000 * 2 ** attempt); return this.execute(method, path, options, key, attempt + 1) }
    if (response.status === 204) return null
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new DuckieAPIError(data, response.status, method, path)
    return data
  }
}
