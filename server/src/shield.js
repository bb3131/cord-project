import { monitorEventLoopDelay } from 'node:perf_hooks'

// Duckie Kalkanı: uygulama katmanında (L7) DoS / DDoS koruması.
//
//  - IP başına jeton kovası (token bucket) hız sınırları; istek türüne göre ayrı kovalar
//    (genel, yazma, giriş, yükleme, webhook, OAuth)
//  - Sınırı tekrar tekrar aşan IP'ye artan süreli yasak (1 dk → 2 → 4 … en çok 1 saat)
//  - IP başına eşzamanlı istek ve eşzamanlı soket sınırı, soket bağlantı hızı sınırı
//  - Soket başına olay seli koruması (bağlantı kesilir ve ceza puanı yazılır)
//  - Sunucu aşırı yüklenince (olay döngüsü gecikmesi) gereksiz istekleri 503 ile reddetme
//  - Bozuk / aşırı büyük istekleri erken reddetme (uzun URL, desteklenmeyen metot, çok büyük gövde)
//  - Yavaş saldırılara (slowloris) karşı başlık / istek zaman aşımları
//  - İsteğe bağlı Tor çıkış düğümü engeli (SHIELD_BLOCK_TOR=1)
//
// Ağ katmanı (L3/L4) taşkınları, yani sunucunun internet hattını dolduran saldırılar, uygulamaya
// ulaşmadan karşılanmalıdır: Cloudflare + kaynak sunucuyu gizleme. Bkz. DDOS-KORUMA.md

const env = (name, fallback) => {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

// Kova: kapasite (patlama) ve saniyede dolma hızı
export const LIMITS = {
  global: { capacity: env('SHIELD_GLOBAL_BURST', 300), refill: env('SHIELD_GLOBAL_RATE', 30) },
  write: { capacity: env('SHIELD_WRITE_BURST', 60), refill: env('SHIELD_WRITE_RATE', 5) },
  // Ses sinyalleşmesi (teklif/cevap/ICE adayı): her bağlantı 10-20 küçük istek üretir. Aynı IP'nin arkasındaki
  // (CGNAT, ev ağı) birkaç kişi aynı kanala girince genel yazma kotası dolup kullanıcılar yasaklanıyordu.
  signal: { capacity: env('SHIELD_SIGNAL_BURST', 600), refill: env('SHIELD_SIGNAL_RATE', 60) },
  auth: { capacity: env('SHIELD_AUTH_BURST', 10), refill: env('SHIELD_AUTH_RATE', 10 / 60) },
  upload: { capacity: env('SHIELD_UPLOAD_BURST', 20), refill: env('SHIELD_UPLOAD_RATE', 20 / 60) },
  webhook: { capacity: env('SHIELD_WEBHOOK_BURST', 30), refill: env('SHIELD_WEBHOOK_RATE', 1) },
  oauth: { capacity: env('SHIELD_OAUTH_BURST', 20), refill: env('SHIELD_OAUTH_RATE', 20 / 60) },
  socketConnect: { capacity: env('SHIELD_SOCKET_CONNECT_BURST', 20), refill: env('SHIELD_SOCKET_CONNECT_RATE', 0.5) },
  socketEvents: { capacity: env('SHIELD_SOCKET_EVENT_BURST', 120), refill: env('SHIELD_SOCKET_EVENT_RATE', 15) },
}
const MAX_IN_FLIGHT = env('SHIELD_MAX_IN_FLIGHT', 64)
const MAX_SOCKETS_PER_IP = env('SHIELD_MAX_SOCKETS_PER_IP', 30)
const STRIKES_TO_BAN = env('SHIELD_STRIKES_TO_BAN', 30)
const BAN_BASE_MS = env('SHIELD_BAN_MS', 60_000)
const BAN_MAX_MS = 60 * 60_000
const MAX_TRACKED_IPS = 200_000
const MAX_URL_LENGTH = 4096
const LAG_LIMIT_MS = env('SHIELD_LAG_LIMIT_MS', 300)
const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])

const AUTH_PATHS = /^\/(auth\/(login|register|complete-login|verify-email|resend|forgot|reset|passkeys\/login)|api\/admin\/(login|complete-login|register))/
const SIGNAL_PATHS = /^\/api\/(voice\/servers\/[^/]+\/channels\/[^/]+|dm-calls\/[^/]+)\/signal$/
const UPLOAD_PATHS = /\/(attachments|media\/[^/]+)$|\/api\/admin\/(badges|nameplates\/media)|\/profile-media\//
const ESSENTIAL_PATHS = /^\/(api\/health|socket\.io)/

export function createShield({ now = () => Date.now(), allowlist = [] } = {}) {
  const ips = new Map() // ip -> { buckets, inFlight, sockets, strikes, strikeWindow, bans, bannedUntil, seen }
  const allow = new Set([...allowlist, ...String(process.env.SHIELD_ALLOWLIST || '').split(',')].map(item => item.trim()).filter(Boolean))
  const counters = { blocked: 0, banned: 0, shed: 0, rejected: 0, socketsRejected: 0, socketFloods: 0 }
  let torExits = new Set()

  const state = ip => {
    let entry = ips.get(ip)
    if (!entry) {
      if (ips.size >= MAX_TRACKED_IPS) sweep(true)
      entry = { buckets: {}, inFlight: 0, sockets: 0, strikes: 0, strikeWindow: now(), bans: 0, bannedUntil: 0, seen: now() }
      ips.set(ip, entry)
    }
    entry.seen = now()
    return entry
  }

  // Jeton kovası: istek başına bir jeton; kova boşsa reddedilir
  const take = (entry, kind, cost = 1) => {
    const limit = LIMITS[kind]
    const bucket = entry.buckets[kind] ||= { tokens: limit.capacity, at: now() }
    const elapsed = (now() - bucket.at) / 1000
    bucket.tokens = Math.min(limit.capacity, bucket.tokens + elapsed * limit.refill)
    bucket.at = now()
    if (bucket.tokens < cost) return Math.ceil((cost - bucket.tokens) / limit.refill * 1000)
    bucket.tokens -= cost
    return 0
  }

  // Ceza puanı: kısa sürede çok sınır aşımı yasak getirir; yasaklar katlanarak uzar
  const strike = (entry, weight = 1) => {
    if (now() - entry.strikeWindow > 60_000) { entry.strikes = 0; entry.strikeWindow = now() }
    entry.strikes += weight
    if (entry.strikes >= STRIKES_TO_BAN) {
      entry.bans += 1
      entry.bannedUntil = now() + Math.min(BAN_MAX_MS, BAN_BASE_MS * 2 ** (entry.bans - 1))
      entry.strikes = 0
      counters.banned += 1
    }
  }

  const banned = entry => entry.bannedUntil > now()
  // Yalnızca açıkça izin verilen adresler muaf. Yerel adres (127.0.0.1) muaf DEĞİL: proxy X-Forwarded-For
  // göndermezse bütün trafik yerelden geliyor görünür ve koruma tamamen devre dışı kalırdı.
  const testLoopback = process.env.NODE_ENV === 'test' && process.env.SHIELD_ENFORCE_IN_TEST !== '1'
  const exempt = ip => allow.has(ip) || (testLoopback && /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(ip))

  // Olay döngüsü gecikmesi: sunucu boğulmaya başlarsa yük atılır
  const lag = monitorEventLoopDelay({ resolution: 20 })
  lag.enable()
  let overloaded = false
  const lagTimer = setInterval(() => {
    overloaded = lag.percentile(99) / 1e6 > LAG_LIMIT_MS
    lag.reset()
  }, 1000)
  lagTimer.unref?.()

  function sweep(force = false) {
    const cutoff = now() - (force ? 60_000 : 5 * 60_000)
    for (const [ip, entry] of ips) if (entry.seen < cutoff && !entry.inFlight && !entry.sockets && !banned(entry)) ips.delete(ip)
  }
  const sweepTimer = setInterval(() => sweep(false), 60_000)
  sweepTimer.unref?.()

  // Tor çıkış düğümleri (isteğe bağlı): saatte bir güncellenir
  async function refreshTor() {
    if (process.env.SHIELD_BLOCK_TOR !== '1') return
    try {
      const response = await fetch('https://check.torproject.org/torbulkexitlist', { signal: AbortSignal.timeout(15_000) })
      if (response.ok) torExits = new Set((await response.text()).split('\n').map(line => line.trim()).filter(line => /^[\d.:a-f]+$/i.test(line)))
    } catch (error) { console.warn('[shield] Tor listesi alınamadı:', error?.message || error) }
  }
  if (process.env.SHIELD_BLOCK_TOR === '1') {
    void refreshTor()
    setInterval(refreshTor, 60 * 60_000).unref?.()
  }

  const reject = (res, status, message, retryMs) => {
    counters.rejected += 1
    if (retryMs) res.setHeader('Retry-After', String(Math.max(1, Math.ceil(retryMs / 1000))))
    res.status(status).json({ message, code: status === 429 ? 'RATE_LIMITED' : status === 503 ? 'SERVER_BUSY' : 'REQUEST_REJECTED', ...(retryMs ? { retryAfterMs: retryMs } : {}) })
  }

  // ---------------------------------------------------------------- HTTP ara katmanı
  function http(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown'
    if (!ALLOWED_METHODS.has(req.method)) { counters.blocked += 1; return reject(res, 405, 'Desteklenmeyen istek.') }
    if (req.originalUrl.length > MAX_URL_LENGTH) { counters.blocked += 1; return reject(res, 414, 'İstek adresi çok uzun.') }
    if (exempt(ip)) return next()
    if (torExits.has(ip.replace(/^::ffff:/, ''))) { counters.blocked += 1; return reject(res, 403, 'Bu ağdan erişim engellendi.') }
    const entry = state(ip)
    if (banned(entry)) { counters.blocked += 1; return reject(res, 429, 'Çok fazla istek gönderdin. Bir süre bekle.', entry.bannedUntil - now()) }
    const path = req.path
    if (overloaded && !ESSENTIAL_PATHS.test(path) && req.method !== 'GET') { counters.shed += 1; return reject(res, 503, 'Sunucu şu anda yoğun. Birkaç saniye sonra tekrar dene.', 2000) }
    if (entry.inFlight >= MAX_IN_FLIGHT) { strike(entry, 2); counters.blocked += 1; return reject(res, 429, 'Aynı anda çok fazla istek var.', 1000) }

    const checks = ['global']
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') checks.push(SIGNAL_PATHS.test(path) ? 'signal' : 'write')
    if (AUTH_PATHS.test(path)) checks.push('auth')
    if (UPLOAD_PATHS.test(path) && req.method !== 'GET') checks.push('upload')
    if (path.startsWith('/api/webhooks/')) checks.push('webhook')
    if (path.startsWith('/api/oauth2/token') || path.startsWith('/oauth/token')) checks.push('oauth')
    for (const kind of checks) {
      const wait = take(entry, kind)
      if (wait) { strike(entry, kind === 'auth' ? 3 : 1); counters.blocked += 1; return reject(res, 429, kind === 'auth' ? 'Çok fazla giriş denemesi. Biraz bekleyip tekrar dene.' : 'Çok hızlı istek gönderiyorsun. Biraz yavaşla.', wait) }
    }

    entry.inFlight += 1
    let released = false
    const release = () => { if (!released) { released = true; entry.inFlight = Math.max(0, entry.inFlight - 1) } }
    res.on('finish', release)
    res.on('close', release)
    next()
  }

  // ---------------------------------------------------------------- Socket.IO
  // Proxy arkasında gerçek IP: yerel/özel bir adresten gelindiyse X-Forwarded-For'un son girdisi
  const socketIp = socket => {
    const remote = socket.handshake.address || ''
    const forwarded = String(socket.handshake.headers['x-forwarded-for'] || '').split(',').map(item => item.trim()).filter(Boolean)
    const fromProxy = /^(::1|127\.|::ffff:127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:10\.|::ffff:192\.168\.)/.test(remote)
    return fromProxy && forwarded.length ? forwarded[forwarded.length - 1] : remote
  }

  function socketMiddleware(socket, next) {
    const ip = socketIp(socket)
    socket.data.shieldIp = ip
    if (exempt(ip)) return next()
    if (torExits.has(ip.replace(/^::ffff:/, ''))) { counters.socketsRejected += 1; return next(new Error('Bu ağdan erişim engellendi.')) }
    const entry = state(ip)
    if (banned(entry)) { counters.socketsRejected += 1; return next(new Error('Çok fazla bağlantı denemesi. Bir süre bekle.')) }
    if (entry.sockets >= MAX_SOCKETS_PER_IP) { strike(entry, 2); counters.socketsRejected += 1; return next(new Error('Bu adresten çok fazla açık bağlantı var.')) }
    if (take(entry, 'socketConnect')) { strike(entry, 2); counters.socketsRejected += 1; return next(new Error('Çok hızlı bağlanıyorsun. Biraz bekle.')) }
    entry.sockets += 1
    socket.on('disconnect', () => { entry.sockets = Math.max(0, entry.sockets - 1) })
    // Olay seli: kova boşalırsa olay düşürülür; sürerse bağlantı kesilir
    let dropped = 0
    socket.use((_packet, nextPacket) => {
      if (!take(entry, 'socketEvents')) { dropped = Math.max(0, dropped - 1); return nextPacket() }
      dropped += 1
      strike(entry, 1)
      if (dropped >= 50 || banned(entry)) { counters.socketFloods += 1; socket.disconnect(true); return }
      nextPacket(new Error('Çok hızlı olay gönderiyorsun.'))
    })
    next()
  }

  // ---------------------------------------------------------------- Yönetim
  const stats = () => {
    const list = [...ips.entries()]
    return {
      trackedIps: list.length, overloaded, eventLoopLagLimitMs: LAG_LIMIT_MS, torBlocking: process.env.SHIELD_BLOCK_TOR === '1', torExitCount: torExits.size,
      counters: { ...counters },
      bans: list.filter(([, entry]) => banned(entry)).map(([ip, entry]) => ({ ip, until: entry.bannedUntil, bans: entry.bans })).sort((a, b) => b.until - a.until).slice(0, 200),
      busiest: list.map(([ip, entry]) => ({ ip, inFlight: entry.inFlight, sockets: entry.sockets, strikes: entry.strikes })).filter(item => item.inFlight || item.sockets || item.strikes).sort((a, b) => (b.strikes + b.sockets) - (a.strikes + a.sockets)).slice(0, 50),
      limits: LIMITS,
    }
  }
  const unban = ip => { const entry = ips.get(ip); if (!entry) return false; entry.bannedUntil = 0; entry.strikes = 0; return true }
  const ban = (ip, minutes) => { const entry = state(ip); entry.bannedUntil = now() + Math.min(BAN_MAX_MS * 24, minutes * 60_000); entry.bans += 1; counters.banned += 1 }
  const close = () => { clearInterval(lagTimer); clearInterval(sweepTimer); lag.disable() }

  return { http, socketMiddleware, stats, unban, ban, close, _state: ips }
}

// Yavaş saldırılara karşı Node HTTP sunucusu zaman aşımları
export function hardenHttpServer(server) {
  server.headersTimeout = env('SHIELD_HEADERS_TIMEOUT_MS', 15_000)   // başlıklar bu sürede bitmeli (slowloris)
  server.requestTimeout = env('SHIELD_REQUEST_TIMEOUT_MS', 120_000)  // tüm istek (40 MB yükleme dahil)
  server.keepAliveTimeout = 65_000
  server.maxHeadersCount = 100
  server.maxRequestsPerSocket = 1000
  server.maxConnections = env('SHIELD_MAX_CONNECTIONS', 20_000)
  server.on('clientError', (error, socket) => {
    // Bozuk istekler için yanıt yazmadan bağlantıyı kapat (kaynak harcatmasın)
    if (socket.writable && error.code !== 'ECONNRESET') socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
    else socket.destroy()
  })
  return server
}
