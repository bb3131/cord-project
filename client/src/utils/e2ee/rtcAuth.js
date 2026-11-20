// Sesli görüşme sinyalinin kimlik doğrulaması: teklif/cevap, gönderenin hesap imza anahtarıyla (ECDSA P-256)
// imzalanır. İmza DTLS parmak izlerini, gönderen/alıcı kimliğini, oda/arama kimliğini, zaman ve tek kullanımlık
// değeri kapsar. Sunucu SDP'deki parmak izini kendi sertifikasıyla değiştirirse (ortadaki adam) imza tutmaz.
// Saf modül: imzalama/doğrulama işlevleri dışarıdan verilir (Node testleri: media.test.mjs).
import { fromBase64Url, fromUtf8, toBase64Url, utf8 } from './core.js'

export const AUTH_VERSION = 1
export const AUTH_MAX_SKEW_MS = 10 * 60_000

// SDP'deki tüm a=fingerprint satırları (oturum ve medya düzeyi), küçük harf, tekil ve sıralı
export function sdpFingerprints(sdp) {
  const lines = String(sdp || '').match(/^a=fingerprint:[^\r\n]+/gm) || []
  return [...new Set(lines.map(line => line.slice(14).trim().replace(/\s+/g, ' ').toLowerCase()))].sort()
}

export const authSigningBytes = ({ type, from, to, room, fp, ts, nonce, fe, kv }) =>
  utf8(JSON.stringify(['duckie-rtc-auth', AUTH_VERSION, String(type), String(from), String(to), String(room), fp, ts, String(nonce), Boolean(fe), kv]))

// sign(bytes) -> base64url imza. fe: bu istemci kare şifrelemesini destekliyor ve anahtarları açık
export async function createAuth({ sign, kv, from, to, room, description, fe, now = Date.now(), nonce = toBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(12))) }) {
  const fields = { v: AUTH_VERSION, fp: sdpFingerprints(description.sdp), ts: now, nonce, fe: Boolean(fe), kv }
  return { ...fields, sig: await sign(authSigningBytes({ ...fields, type: description.type, from, to, room })) }
}

// verify(userId, bytes, sig, kv) -> boolean. Sonuç: { ok: true } veya { ok: false, reason }
export async function checkAuth({ verify, from, to, room, description, auth, now = Date.now(), seenNonce = () => false }) {
  if (!auth || auth.v !== AUTH_VERSION || !Array.isArray(auth.fp) || typeof auth.sig !== 'string') return { ok: false, reason: 'malformed' }
  const fp = sdpFingerprints(description?.sdp)
  if (!fp.length || fp.length !== auth.fp.length || fp.some((value, index) => value !== auth.fp[index])) return { ok: false, reason: 'fingerprint-mismatch' }
  const valid = await verify(from, authSigningBytes({ ...auth, type: description.type, from, to, room }), auth.sig, auth.kv).catch(() => false)
  if (!valid) return { ok: false, reason: 'bad-signature' }
  if (!Number.isFinite(auth.ts) || Math.abs(now - auth.ts) > AUTH_MAX_SKEW_MS) return { ok: false, reason: 'stale' }
  if (seenNonce(auth.nonce)) return { ok: false, reason: 'replay' }
  return { ok: true }
}

// Gönderici medya anahtarı mesajı (account anahtarlarıyla sealFor ile mühürlenir)
export const encodeMediaKey = ({ room, to, epoch, key }) => utf8(JSON.stringify({ v: 1, t: 'media-key', room: String(room), to: String(to), epoch, key: toBase64Url(key) }))
export function decodeMediaKey(bytes, { room, to }) {
  try {
    const value = JSON.parse(fromUtf8(bytes))
    if (value?.v !== 1 || value.t !== 'media-key' || value.room !== String(room) || value.to !== String(to) || !Number.isSafeInteger(value.epoch) || value.epoch < 0) return null
    const key = fromBase64Url(value.key)
    return key.length === 16 ? { epoch: value.epoch, key } : null
  } catch { return null }
}
