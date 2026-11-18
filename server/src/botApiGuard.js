import { createHash } from 'node:crypto'

// Bot API'sinin hız sınırı ve hata biçimi.
//
// Hız sınırı (Discord ile aynı mantık): her istek bir "kova"ya (bucket) düşer. Kova, yöntem + rota
// şablonu + ana parametrelerden (sunucu ve kanal kimliği) oluşur; yani bir kanaldaki yoğunluk başka
// kanalları etkilemez. Ayrıca bot başına genel bir üst sınır vardır. Her yanıtta şu başlıklar döner:
//   X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset (unix sn), X-RateLimit-Reset-After (sn),
//   X-RateLimit-Bucket. 429 yanıtında ayrıca X-RateLimit-Global ve X-RateLimit-Scope ile Retry-After.
// Etkileşim yanıtları (callback, @original, followups) bu sınıra takılmaz.
export const GLOBAL_LIMIT = { limit: 50, windowMs: 1000 }
export const ROUTE_LIMITS = [
  // [yöntem, rota deseni, istek sayısı, pencere (ms)]
  ['POST', /\/channels\/[^/]+\/messages$/, 5, 5000],
  ['PATCH', /\/channels\/[^/]+\/messages\/[^/]+$/, 5, 5000],
  ['DELETE', /\/channels\/[^/]+\/messages\/[^/]+$/, 5, 1000],
  ['POST', /\/messages\/bulk-delete$/, 1, 1000],
  ['PUT', /\/reactions\//, 4, 1000],
  ['DELETE', /\/reactions/, 4, 1000],
  ['POST', /\/channels\/[^/]+\/typing$/, 5, 5000],
  ['PUT', /\/commands$/, 2, 10000],
  ['POST', /\/commands$/, 5, 20000],
  ['PATCH', /\/members\//, 10, 10000],
  ['PUT', /\/bans\//, 10, 10000],
  ['POST', /\/bulk-ban$/, 1, 10000],
  ['PATCH', /\/servers\/[^/]+$/, 5, 10000],
  ['POST', /\/channels$/, 5, 10000],
  ['POST', /\/dms\/[^/]+\/messages$/, 5, 5000],
  ['PATCH', /\/me$/, 2, 3600_000 / 12],
  ['PATCH', /\/me\/presence$/, 5, 20000],
]
const DEFAULT_ROUTE = { limit: 20, windowMs: 5000 }

// /servers/123/channels/456/messages/789 → /servers/123/channels/456/messages/{id}
// Sunucu ve kanal kimlikleri kovanın parçasıdır (ana parametre); diğer kimlikler genelleştirilir.
function bucketKey(method, path) {
  const parts = path.replace(/^\/api\/bot\/v1/, '').split('/').filter(Boolean)
  const out = []
  for (let index = 0; index < parts.length; index++) {
    const previous = parts[index - 1]
    const part = parts[index]
    if (index > 0 && !['servers', 'channels', 'dms', 'users'].includes(previous) && /[\d-]{6,}|^[0-9a-f]{16,}$/i.test(part) && part !== '@me' && part !== '@original') out.push('{id}')
    else out.push(part)
  }
  return `${method} /${out.join('/')}`
}

export function createBotRateLimiter() {
  const windows = new Map() // `${botId}|${bucket}` -> { count, resetAt }
  const globals = new Map() // botId -> { count, resetAt }
  setInterval(() => { const now = Date.now(); for (const [key, item] of windows) if (item.resetAt <= now) windows.delete(key); for (const [key, item] of globals) if (item.resetAt <= now) globals.delete(key) }, 30_000).unref?.()
  return (req, res, next) => {
    const now = Date.now()
    const botId = String(req.authUser?.id || '')
    const path = req.path
    const rule = ROUTE_LIMITS.find(([method, pattern]) => method === req.method && pattern.test(path))
    const { limit, windowMs } = rule ? { limit: rule[2], windowMs: rule[3] } : DEFAULT_ROUTE
    const key = bucketKey(req.method, path)
    const bucket = createHash('sha1').update(rule ? `${rule[0]} ${rule[1]}` : key.replace(/\/(servers|channels|dms)\/[^/]+/g, '/$1/{id}')).digest('hex').slice(0, 16)
    // Genel sınır
    const global = globals.get(botId)?.resetAt > now ? globals.get(botId) : { count: 0, resetAt: now + GLOBAL_LIMIT.windowMs }
    if (global.count >= GLOBAL_LIMIT.limit) return tooMany(res, global.resetAt - now, { global: true, scope: 'global', bucket, limit: GLOBAL_LIMIT.limit })
    // Kova sınırı
    const windowKey = `${botId}|${key}`
    const current = windows.get(windowKey)?.resetAt > now ? windows.get(windowKey) : { count: 0, resetAt: now + windowMs }
    if (current.count >= limit) return tooMany(res, current.resetAt - now, { global: false, scope: 'user', bucket, limit })
    current.count += 1
    global.count += 1
    windows.set(windowKey, current)
    globals.set(botId, global)
    res.set({
      'X-RateLimit-Limit': String(limit),
      'X-RateLimit-Remaining': String(Math.max(0, limit - current.count)),
      'X-RateLimit-Reset': (current.resetAt / 1000).toFixed(3),
      'X-RateLimit-Reset-After': ((current.resetAt - now) / 1000).toFixed(3),
      'X-RateLimit-Bucket': bucket,
    })
    next()
  }
}

function tooMany(res, retryAfterMs, { global, scope, bucket, limit }) {
  const seconds = Math.max(0.001, retryAfterMs / 1000)
  res.set({
    'Retry-After': String(Math.ceil(seconds)),
    'X-RateLimit-Limit': String(limit), 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': ((Date.now() + retryAfterMs) / 1000).toFixed(3),
    'X-RateLimit-Reset-After': seconds.toFixed(3), 'X-RateLimit-Bucket': bucket, 'X-RateLimit-Scope': scope,
    ...(global ? { 'X-RateLimit-Global': 'true' } : {}),
  })
  return res.status(429).json({ message: global ? 'Genel hız sınırı aşıldı (saniyede en çok 50 istek).' : 'Bu uç nokta için hız sınırı aşıldı.', code: 'RATE_LIMITED', errorCode: 20028, retryAfterMs: Math.ceil(retryAfterMs), retryAfter: Number(seconds.toFixed(3)), global })
}

// ---------------------------------------------------------------- Hata biçimi
// Her hata yanıtı aynı biçimdedir:
//   { message, code: 'METİN_KODU', errorCode: 10008, status: 404, errors?: { [alan]: { message } } }
// "code" metin, "errorCode" sayısal koddur (Discord'daki kodlarla aynı aralıklar).
export const ERROR_CODES = {
  UNKNOWN_APPLICATION: 10002, UNKNOWN_CHANNEL: 10003, UNKNOWN_SERVER: 10004, UNKNOWN_INTEGRATION: 10005, UNKNOWN_INVITE: 10006,
  UNKNOWN_MEMBER: 10007, UNKNOWN_MESSAGE: 10008, UNKNOWN_OVERWRITE: 10009, UNKNOWN_ROLE: 10011, UNKNOWN_TOKEN: 10012, UNKNOWN_USER: 10013,
  UNKNOWN_EMOJI: 10014, UNKNOWN_WEBHOOK: 10015, UNKNOWN_BAN: 10026, UNKNOWN_SKU: 10027, UNKNOWN_TEMPLATE: 10057, UNKNOWN_COMMAND: 10063,
  UNKNOWN_INTERACTION: 10062, UNKNOWN_STAGE_INSTANCE: 10067, UNKNOWN_AUTOMOD_RULE: 10066, UNKNOWN_ENTITLEMENT: 10069, UNKNOWN_SOUND: 10097,
  BOT_TOKEN_INVALID: 40001, UNAUTHORIZED: 40001, INVALID_ACCESS_TOKEN: 50025, MISSING_SCOPE: 50026, USERNAME_TAKEN: 50035,
  INTERACTION_ALREADY_ACKNOWLEDGED: 40060, MISSING_PERMISSIONS: 50013, MISSING_ACCESS: 50001, CANNOT_DM_USER: 50007, ROLE_HIERARCHY: 50013,
  INVALID_FORM_BODY: 50035, APPLICATION_OFFLINE: 130000, APPLICATION_ERROR: 130000, THREAD_ARCHIVED: 50083, THREAD_LOCKED: 160005,
  AUTOMOD_BLOCKED: 200000, AUTOMOD_RULE_LIMIT: 30035, RATE_LIMITED: 20028, ALREADY_CROSSPOSTED: 40033, NOT_ANNOUNCEMENT_CHANNEL: 50024,
  USER_BANNED: 40007, BOT_INVITES_DISABLED: 50001, NOT_IN_VOICE: 50001, WIDGET_DISABLED: 50004, USER_INSTALL_DISABLED: 50001,
  INVALID_REDIRECT_URI: 50035, BULK_BAN_FAILED: 500000, ROLE_REQUIREMENTS_NOT_MET: 50013, WEBHOOK_CHANNEL_REQUIRED: 50035,
  INTERNAL_ERROR: 0, NOT_FOUND: 0,
}
const STATUS_DEFAULT = { 400: 'INVALID_FORM_BODY', 401: 'UNAUTHORIZED', 403: 'MISSING_PERMISSIONS', 404: 'NOT_FOUND', 409: 'INVALID_FORM_BODY', 410: 'UNKNOWN_INVITE', 413: 'INVALID_FORM_BODY', 415: 'INVALID_FORM_BODY', 429: 'RATE_LIMITED', 500: 'INTERNAL_ERROR', 502: 'APPLICATION_ERROR', 503: 'APPLICATION_OFFLINE' }
// 404'lerde yoldan hangi nesnenin bulunamadığı çıkarılır
const NOT_FOUND_BY_PATH = [[/\/messages\/[^/]+/, 'UNKNOWN_MESSAGE'], [/\/members\/[^/]+/, 'UNKNOWN_MEMBER'], [/\/roles\/[^/]+/, 'UNKNOWN_ROLE'], [/\/webhooks\/[^/]+/, 'UNKNOWN_WEBHOOK'], [/\/commands\/[^/]+/, 'UNKNOWN_COMMAND'], [/\/interactions\/[^/]+/, 'UNKNOWN_INTERACTION'], [/\/emojis\/[^/]+/, 'UNKNOWN_EMOJI'], [/\/bans\/[^/]+/, 'UNKNOWN_BAN'], [/\/invites\/[^/]+/, 'UNKNOWN_INVITE'], [/\/(channels|threads)\/[^/]+/, 'UNKNOWN_CHANNEL'], [/\/servers\/[^/]+/, 'UNKNOWN_SERVER'], [/\/users\/[^/]+/, 'UNKNOWN_USER'], [/\/entitlements\/[^/]+/, 'UNKNOWN_ENTITLEMENT']]

// "commands[0].options[1].name geçersiz" gibi mesajlardan alan yolunu çıkarır
const fieldOf = message => /^([A-Za-z_$][\w$]*(?:\[\d+\]|\.[A-Za-z_$][\w$]*)*)(?=[ .:])/.exec(String(message || ''))?.[1] || null

export function normalizeBotErrors(req, res, next) {
  const json = res.json.bind(res)
  res.json = body => {
    if (res.statusCode >= 400 && body && typeof body === 'object' && !Array.isArray(body) && typeof body.message === 'string') {
      const textCode = typeof body.code === 'string' && body.code ? body.code
        : res.statusCode === 404 ? (NOT_FOUND_BY_PATH.find(([pattern]) => pattern.test(req.path))?.[1] || 'NOT_FOUND')
          : STATUS_DEFAULT[res.statusCode] || 'INTERNAL_ERROR'
      const field = res.statusCode === 400 ? fieldOf(body.message) : null
      body = { ...body, code: textCode, errorCode: body.errorCode ?? ERROR_CODES[textCode] ?? 0, status: res.statusCode, ...(field && !body.errors ? { errors: { [field]: { message: body.message } } } : {}) }
    }
    return json(body)
  }
  next()
}
