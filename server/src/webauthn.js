import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto'

// Passkey (WebAuthn) doğrulaması, harici kütüphane olmadan: yalnızca "none" tasdik biçimi,
// ES256 (P-256) ve RS256 anahtarlar. Kayıtta açık anahtar JWK olarak saklanır.

export class WebAuthnError extends Error {
  constructor(message) { super(message); this.status = 400; this.code = 'PASSKEY_INVALID' }
}
const fail = message => { throw new WebAuthnError(message) }
const sha256 = data => createHash('sha256').update(data).digest()
export const fromBase64Url = value => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]*={0,2}$/.test(value) || value.length > 16384) fail('Geçersiz passkey verisi.')
  return Buffer.from(value, 'base64url')
}

// En küçük CBOR çözücü: tamsayı, bayt/metin dizisi, dizi, eşlem, basit değerler
export function decodeCbor(buffer) {
  let offset = 0
  const need = count => { if (offset + count > buffer.length) fail('Bozuk CBOR verisi.') }
  const length = info => {
    if (info < 24) return info
    const size = { 24: 1, 25: 2, 26: 4, 27: 8 }[info]
    if (!size) fail('Desteklenmeyen CBOR uzunluğu.')
    need(size)
    const value = size === 8 ? Number(buffer.readBigUInt64BE(offset)) : buffer.readUIntBE(offset, size)
    offset += size
    return value
  }
  const item = depth => {
    if (depth > 16) fail('CBOR çok derin.')
    need(1)
    const head = buffer[offset++]
    const major = head >> 5, info = head & 31
    if (major === 7) return info === 20 ? false : info === 21 ? true : info === 22 ? null : fail('Desteklenmeyen CBOR değeri.')
    const value = length(info)
    if (major === 0) return value
    if (major === 1) return -1 - value
    if (major === 2 || major === 3) { need(value); const slice = buffer.subarray(offset, offset + value); offset += value; return major === 2 ? Buffer.from(slice) : slice.toString('utf8') }
    if (major === 4) return Array.from({ length: value }, () => item(depth + 1))
    if (major === 5) { const map = new Map(); for (let index = 0; index < value; index++) map.set(item(depth + 1), item(depth + 1)); return map }
    return fail('Desteklenmeyen CBOR türü.')
  }
  const value = item(0)
  return { value, length: offset }
}

function coseToJwk(cose) {
  const kty = cose.get(1), alg = cose.get(3)
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) return { alg: -7, jwk: { kty: 'EC', crv: 'P-256', x: cose.get(-2).toString('base64url'), y: cose.get(-3).toString('base64url') } }
  if (kty === 3 && alg === -257) return { alg: -257, jwk: { kty: 'RSA', n: cose.get(-1).toString('base64url'), e: cose.get(-2).toString('base64url') } }
  return fail('Bu passkey türü desteklenmiyor (ES256 veya RS256 gerekir).')
}

function parseAuthData(authData, rpId, requireUserVerification) {
  if (authData.length < 37) fail('Doğrulayıcı verisi eksik.')
  if (!authData.subarray(0, 32).equals(sha256(rpId))) fail('Passkey bu site için oluşturulmamış.')
  const flags = authData[32]
  if (!(flags & 0x01)) fail('Passkey kullanıcı onayı olmadan kullanıldı.')
  if (requireUserVerification && !(flags & 0x04)) fail('Passkey cihaz kilidi (PIN veya biyometri) ile doğrulanmalı.')
  return { flags, signCount: authData.readUInt32BE(33), userVerified: Boolean(flags & 0x04) }
}

function checkClientData(clientDataJSON, type, challenge, origins) {
  let data
  try { data = JSON.parse(fromBase64Url(clientDataJSON).toString('utf8')) } catch (error) { if (error instanceof WebAuthnError) throw error; fail('İstemci verisi okunamadı.') }
  if (data.type !== type) fail('Passkey işlem türü uyuşmuyor.')
  if (data.challenge !== challenge) fail('Passkey isteğinin süresi doldu. Yeniden dene.')
  if (!origins.includes(data.origin)) fail('Passkey başka bir adresten kullanıldı.')
  return data
}

// Kayıt: tarayıcının navigator.credentials.create sonucunu doğrular, saklanacak anahtarı döner
export function verifyRegistration({ credential, challenge, rpId, origins }) {
  const response = credential?.response || {}
  checkClientData(response.clientDataJSON, 'webauthn.create', challenge, origins)
  const attestation = decodeCbor(fromBase64Url(response.attestationObject)).value
  if (!(attestation instanceof Map)) fail('Tasdik verisi okunamadı.')
  const authData = attestation.get('authData')
  if (!Buffer.isBuffer(authData)) fail('Doğrulayıcı verisi eksik.')
  const { flags, signCount } = parseAuthData(authData, rpId, true)
  if (!(flags & 0x40)) fail('Passkey anahtarı gönderilmedi.')
  if (authData.length < 55) fail('Passkey anahtarı eksik.')
  const idLength = authData.readUInt16BE(53)
  if (idLength < 16 || idLength > 1023 || authData.length < 55 + idLength) fail('Passkey kimliği geçersiz.')
  const credentialId = authData.subarray(55, 55 + idLength)
  if (credentialId.toString('base64url') !== String(credential.id || '').replace(/=+$/, '')) fail('Passkey kimliği uyuşmuyor.')
  const cose = decodeCbor(authData.subarray(55 + idLength)).value
  if (!(cose instanceof Map)) fail('Passkey anahtarı okunamadı.')
  const { alg, jwk } = coseToJwk(cose)
  createPublicKey({ key: jwk, format: 'jwk' }) // anahtar gerçekten geçerli mi
  return { credentialId: credentialId.toString('base64url'), publicKey: jwk, alg, signCount }
}

// Giriş: navigator.credentials.get sonucunu saklanan anahtarla doğrular
export function verifyAssertion({ credential, challenge, rpId, origins, stored }) {
  const response = credential?.response || {}
  checkClientData(response.clientDataJSON, 'webauthn.get', challenge, origins)
  const authData = fromBase64Url(response.authenticatorData)
  const { signCount } = parseAuthData(authData, rpId, true)
  const signed = Buffer.concat([authData, sha256(fromBase64Url(response.clientDataJSON))])
  const key = createPublicKey({ key: stored.publicKey, format: 'jwk' })
  const ok = verifySignature('sha256', signed, stored.alg === -7 ? { key, dsaEncoding: 'der' } : key, fromBase64Url(response.signature))
  if (!ok) fail('Passkey imzası doğrulanamadı.')
  // Sayaç geri giderse anahtar kopyalanmış olabilir (sayaç kullanmayan doğrulayıcılar hep 0 gönderir)
  if (signCount !== 0 && signCount <= (stored.signCount || 0)) fail('Passkey sayacı beklenmedik; anahtar kopyalanmış olabilir.')
  return { signCount }
}

// Bu isteğin geldiği adrese göre bağlı taraf (rpId) ve izinli kaynaklar
const DESKTOP_ORIGINS = ['http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost']
export function relyingParty(req) {
  const configured = String(process.env.WEBAUTHN_ORIGINS || '').split(',').map(item => item.trim()).filter(Boolean)
  const origin = String(req.headers.origin || '')
  let host = ''
  try { host = new URL(origin).hostname } catch {}
  // Masaüstü uygulaması kendi kaynağında çalışır; web alan adı orada rpId olamaz, bu yüzden kendi alanını kullanır
  if (DESKTOP_ORIGINS.includes(origin)) return { rpId: host, origins: [origin] }
  const rpId = String(process.env.WEBAUTHN_RP_ID || '').trim() || host
  if (!rpId) fail('Passkey için tarayıcı adresi belirlenemedi.')
  const origins = configured.length ? configured : origin ? [origin] : []
  return { rpId, origins }
}
