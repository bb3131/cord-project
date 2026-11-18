import { createHash, createPublicKey, verify } from 'node:crypto'

// Cihaza bağlı oturum (DPoP benzeri).
//
// Giriş yapılırken istemci bu cihaza özel bir ECDSA P-256 anahtar çifti üretir. Gizli
// anahtar tarayıcıda "dışa aktarılamaz" olarak saklanır; JavaScript bile okuyamaz.
// Açık anahtar oturuma kaydedilir. Sonraki her istek bu anahtarla imzalanır:
//   imzalanan veri = YÖNTEM \n YOL(+sorgu) \n zaman(ms) \n tek kullanımlık nonce \n sha256(oturum anahtarı)
// Böylece oturum anahtarı (token) çalınsa bile, gizli anahtar olmadan tek bir istek bile
// yapılamaz. İmzalar 2 dakika geçerlidir ve her nonce yalnızca bir kez kabul edilir.

export const PROOF_WINDOW_MS = 2 * 60 * 1000
const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/
const B64URL_COORD = /^[A-Za-z0-9_-]{43}$/
const usedNonces = new Map() // `${tokenHash}:${nonce}` -> son geçerlilik zamanı
const keyCache = new Map() // tokenHash -> KeyObject

setInterval(() => {
  const now = Date.now()
  for (const [key, expires] of usedNonces) if (expires < now) usedNonces.delete(key)
}, 60_000).unref?.()

export class DeviceProofError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
    this.status = 401
  }
}

// Girişte gönderilen açık anahtarı doğrular ve yalnızca gerekli alanları saklar.
export function normalizeDeviceKey(input) {
  const key = typeof input === 'string' ? safeJson(input) : input
  if (!key || key.kty !== 'EC' || key.crv !== 'P-256' || !B64URL_COORD.test(String(key.x || '')) || !B64URL_COORD.test(String(key.y || ''))) {
    throw new DeviceProofError('DEVICE_KEY_REQUIRED', 'Bu cihaz doğrulanamadı. Uygulamayı güncelleyip yeniden giriş yap.')
  }
  const clean = { kty: 'EC', crv: 'P-256', x: key.x, y: key.y }
  try { createPublicKey({ key: clean, format: 'jwk' }) } catch {
    throw new DeviceProofError('DEVICE_KEY_REQUIRED', 'Cihaz anahtarı geçersiz. Yeniden giriş yap.')
  }
  return clean
}

export function deviceKeyThumbprint(jwk) {
  return createHash('sha256').update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })).digest('base64url')
}

function safeJson(value) {
  try { return JSON.parse(value) } catch { return null }
}

export function proofPayload({ method, path, time, nonce, tokenHash }) {
  return `${String(method).toUpperCase()}\n${path}\n${time}\n${nonce}\n${tokenHash}`
}

// Oturum için imzayı doğrular; geçersizse DeviceProofError fırlatır.
export function verifyDeviceProof(session, { method, path, time, nonce, signature }) {
  if (!session?.deviceKey) throw new DeviceProofError('SESSION_UPGRADE_REQUIRED', 'Güvenlik güncellemesi nedeniyle yeniden giriş yapman gerekiyor.')
  if (!time || !nonce || !signature) throw new DeviceProofError('DEVICE_PROOF_REQUIRED', 'İstek bu cihazdan imzalanmamış.')
  const timestamp = Number(time)
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > PROOF_WINDOW_MS) throw new DeviceProofError('DEVICE_PROOF_EXPIRED', 'İstek doğrulanamadı. Bilgisayarının saatini kontrol et.')
  if (!NONCE_PATTERN.test(String(nonce || ''))) throw new DeviceProofError('DEVICE_PROOF_REQUIRED', 'İstek bu cihazdan imzalanmamış.')
  if (typeof signature !== 'string' || !/^[A-Za-z0-9_-]{80,100}$/.test(signature)) throw new DeviceProofError('DEVICE_PROOF_REQUIRED', 'İstek bu cihazdan imzalanmamış.')
  const replayKey = `${session.tokenHash}:${nonce}`
  if (usedNonces.has(replayKey)) throw new DeviceProofError('DEVICE_PROOF_REPLAY', 'Bu istek daha önce kullanılmış.')
  let key = keyCache.get(session.tokenHash)
  if (!key) {
    key = createPublicKey({ key: session.deviceKey, format: 'jwk' })
    keyCache.set(session.tokenHash, key)
    if (keyCache.size > 5000) keyCache.delete(keyCache.keys().next().value)
  }
  const data = Buffer.from(proofPayload({ method, path, time: timestamp, nonce, tokenHash: session.tokenHash }))
  let ok = false
  try { ok = verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')) } catch { ok = false }
  if (!ok) throw new DeviceProofError('DEVICE_PROOF_INVALID', 'Bu oturum başka bir cihaza ait.')
  usedNonces.set(replayKey, timestamp + PROOF_WINDOW_MS)
}

// Express isteğinden imza başlıklarını okur
export function proofFromRequest(req) {
  return {
    method: req.method,
    path: req.originalUrl,
    time: req.get('x-duckie-proof-time'),
    nonce: req.get('x-duckie-proof-nonce'),
    signature: req.get('x-duckie-proof'),
  }
}

export function forgetSessionKey(tokenHash) {
  keyCache.delete(tokenHash)
}
