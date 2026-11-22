// Uçtan uca şifreleme çekirdeği: yalnızca WebCrypto (globalThis.crypto.subtle).
// DOM, IndexedDB veya ağ kullanmaz; bu yüzden Node 20+ altında doğrudan test edilir (core.test.mjs).
// Sunucu tarafı doğrulama: server/src/e2ee.js

export const ENVELOPE_VERSION = 1
export const PBKDF2_ITERATIONS = 600_000

const subtle = () => globalThis.crypto.subtle
const random = length => globalThis.crypto.getRandomValues(new Uint8Array(length))
const encoder = new TextEncoder()
const decoder = new TextDecoder()
export const utf8 = value => encoder.encode(value)
export const fromUtf8 = bytes => decoder.decode(bytes)

const SIGN_ALG = { name: 'ECDSA', namedCurve: 'P-256' }
const DH_ALG = { name: 'ECDH', namedCurve: 'P-256' }
const SIG_PARAMS = { name: 'ECDSA', hash: 'SHA-256' }

export class E2eeError extends Error {
  constructor(code, message) {
    super(message || code)
    this.name = 'E2eeError'
    this.code = code
  }
}

export function toBase64Url(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function fromBase64Url(value) {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export const publicJwk = jwk => ({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y })

// ------------------------------------------------------------------ Kimlik anahtarları
// Üretilen gizli anahtarlar yalnızca sarılabilmeleri için geçici olarak dışa aktarılabilir.
// Cihazda saklanan kopya her zaman extractable: false olarak yeniden açılır (unwrapIdentity).
export async function generateIdentityKeys() {
  const sign = await subtle().generateKey(SIGN_ALG, true, ['sign', 'verify'])
  const dh = await subtle().generateKey(DH_ALG, true, ['deriveBits'])
  return {
    signPrivate: sign.privateKey,
    dhPrivate: dh.privateKey,
    publicBundle: {
      sign: publicJwk(await subtle().exportKey('jwk', sign.publicKey)),
      dh: publicJwk(await subtle().exportKey('jwk', dh.publicKey)),
    },
  }
}

const wrapAad = (userId, version, which) => utf8(`duckie-e2ee-wrap:v1:${userId}:${version}:${which}`)

async function wrapPair(keys, wrappingKey, userId, version) {
  const out = {}
  for (const [which, key] of [['sign', keys.signPrivate], ['dh', keys.dhPrivate]]) {
    const iv = random(12)
    const ct = await subtle().wrapKey('jwk', key, wrappingKey, { name: 'AES-GCM', iv, additionalData: wrapAad(userId, version, which) })
    out[which] = { iv: toBase64Url(iv), ct: toBase64Url(ct) }
  }
  return out
}

async function unwrapPair(wrap, wrappingKey, userId, version, extractable) {
  try {
    const open = (which, algorithm, usages) => subtle().unwrapKey('jwk', fromBase64Url(wrap[which].ct), wrappingKey,
      { name: 'AES-GCM', iv: fromBase64Url(wrap[which].iv), additionalData: wrapAad(userId, version, which) }, algorithm, extractable, usages)
    return { signPrivate: await open('sign', SIGN_ALG, ['sign']), dhPrivate: await open('dh', DH_ALG, ['deriveBits']) }
  } catch {
    throw new E2eeError('WRAP_MISMATCH', 'Anahtarlar bu şifre veya kurtarma anahtarıyla açılamadı.')
  }
}

// Dışa aktarılabilir gizli anahtarların cihazda saklanacak, dışa aktarılamaz kopyası
export async function lockKeys(keys) {
  const wrappingKey = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'])
  return unwrapPair(await wrapPair(keys, wrappingKey, 'local', 0), wrappingKey, 'local', 0, false)
}

export async function derivePasswordKey(password, salt, iterations = PBKDF2_ITERATIONS) {
  if (iterations < PBKDF2_ITERATIONS) throw new E2eeError('WEAK_KDF', 'PBKDF2 tekrar sayısı çok düşük.')
  const base = await subtle().importKey('raw', utf8(String(password)), 'PBKDF2', false, ['deriveKey'])
  return subtle().deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'])
}

async function deriveRecoveryKey(recoveryBytes, salt) {
  const base = await subtle().importKey('raw', recoveryBytes, 'HKDF', false, ['deriveKey'])
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8('duckie-e2ee-recovery:v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'])
}

export async function createPasswordWrap(keys, password, userId, version, iterations = PBKDF2_ITERATIONS) {
  const salt = random(16)
  const wrappingKey = await derivePasswordKey(password, salt, iterations)
  return { alg: 'PBKDF2-SHA256-AESGCM', salt: toBase64Url(salt), iterations, ...await wrapPair(keys, wrappingKey, userId, version) }
}
export async function openPasswordWrap(wrap, password, userId, version, { extractable = false } = {}) {
  if (wrap?.alg !== 'PBKDF2-SHA256-AESGCM') throw new E2eeError('UNSUPPORTED', 'Anahtar sarma yöntemi desteklenmiyor.')
  const wrappingKey = await derivePasswordKey(password, fromBase64Url(wrap.salt), wrap.iterations)
  return unwrapPair(wrap, wrappingKey, userId, version, extractable)
}

export async function createRecoveryWrap(keys, recoveryBytes, userId, version) {
  const salt = random(16)
  return { alg: 'HKDF-SHA256-AESGCM', salt: toBase64Url(salt), ...await wrapPair(keys, await deriveRecoveryKey(recoveryBytes, salt), userId, version) }
}
export async function openRecoveryWrap(wrap, recoveryBytes, userId, version, { extractable = false } = {}) {
  if (wrap?.alg !== 'HKDF-SHA256-AESGCM') throw new E2eeError('UNSUPPORTED', 'Anahtar sarma yöntemi desteklenmiyor.')
  return unwrapPair(wrap, await deriveRecoveryKey(recoveryBytes, fromBase64Url(wrap.salt)), userId, version, extractable)
}

// ------------------------------------------------------------------ Kurtarma anahtarı
// 128 bit rastgele + 10 bit sağlama; Crockford base32, 4'lü gruplar halinde 28 karakter.
const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function generateRecoveryBytes() { return random(16) }

export async function formatRecoveryKey(bytes) {
  const check = new Uint8Array(await subtle().digest('SHA-256', bytes))
  let bits = 0n
  for (const byte of bytes) bits = (bits << 8n) | BigInt(byte)
  bits = (bits << 10n) | (BigInt(check[0]) << 2n) | BigInt(check[1] >> 6)
  let text = ''
  for (let index = 27; index >= 0; index--) text += BASE32[Number((bits >> BigInt(index * 5)) & 31n)]
  return text.match(/.{4}/g).join('-')
}

export async function parseRecoveryKey(input) {
  const clean = String(input || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (clean.length !== 28 || [...clean].some(char => !BASE32.includes(char))) throw new E2eeError('RECOVERY_FORMAT', 'Kurtarma anahtarı 28 karakter olmalı.')
  let bits = 0n
  for (const char of clean) bits = (bits << 5n) | BigInt(BASE32.indexOf(char))
  const bytes = new Uint8Array(16)
  let value = bits >> 10n
  for (let index = 15; index >= 0; index--) { bytes[index] = Number(value & 255n); value >>= 8n }
  if (value !== 0n || await formatRecoveryKey(bytes) !== clean.match(/.{4}/g).join('-')) throw new E2eeError('RECOVERY_CHECKSUM', 'Kurtarma anahtarı hatalı yazılmış.')
  return bytes
}

// ------------------------------------------------------------------ İmza
export const importSignPublic = jwk => subtle().importKey('jwk', publicJwk(jwk), SIGN_ALG, false, ['verify'])
export const importDhPublic = jwk => subtle().importKey('jwk', publicJwk(jwk), DH_ALG, false, [])

export async function signBytes(signPrivate, data) {
  return toBase64Url(await subtle().sign(SIG_PARAMS, signPrivate, data))
}
export async function verifyBytes(signPublicJwk, data, signature) {
  try { return await subtle().verify(SIG_PARAMS, await importSignPublic(signPublicJwk), fromBase64Url(signature), data) } catch { return false }
}

// İmzalanan baytlar: zarfın sunucunun sakladığı tüm alanları, sabit sırada
export const envelopeSigningBytes = envelope => utf8(JSON.stringify([
  'duckie-e2ee-sig:v1', envelope.v, envelope.sender, envelope.skv, envelope.iv, envelope.ct,
  (envelope.keys || []).map(item => [item.to, item.kv, item.epk?.x, item.epk?.y, item.iv, item.wk]),
]))

// ------------------------------------------------------------------ Mesaj zarfı (v1)
async function keyEncryptionKey(sharedBits, to, kv, epk) {
  const base = await subtle().importKey('raw', sharedBits, 'HKDF', false, ['deriveKey'])
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: utf8(`${epk.x}.${epk.y}`), info: utf8(`duckie-e2ee-kw:v1:${to}:${kv}`) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
const contentAad = sender => utf8(`duckie-e2ee-msg:v1:${sender}`)

// İçerik anahtarını bir alıcı için sarar: geçici ECDH + HKDF + AES-GCM
async function wrapContentKey(contentKeyBytes, recipient) {
  const ephemeral = await subtle().generateKey(DH_ALG, true, ['deriveBits'])
  const epk = publicJwk(await subtle().exportKey('jwk', ephemeral.publicKey))
  const shared = await subtle().deriveBits({ name: 'ECDH', public: await importDhPublic(recipient.dh) }, ephemeral.privateKey, 256)
  const kek = await keyEncryptionKey(shared, recipient.userId, recipient.version, epk)
  const wrapIv = random(12)
  const wk = await subtle().encrypt({ name: 'AES-GCM', iv: wrapIv }, kek, contentKeyBytes)
  return { to: recipient.userId, kv: recipient.version, epk, iv: toBase64Url(wrapIv), wk: toBase64Url(wk) }
}
async function unwrapContentKey(dhPrivate, entry) {
  const shared = await subtle().deriveBits({ name: 'ECDH', public: await importDhPublic(entry.epk) }, dhPrivate, 256)
  const kek = await keyEncryptionKey(shared, entry.to, entry.kv, entry.epk)
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64Url(entry.iv) }, kek, fromBase64Url(entry.wk)))
}

// sender: { userId, version, signPrivate }; recipients: [{ userId, version, dh: jwk }] (gönderen de dahil edilmeli)
export async function sealEnvelope(sender, recipients, plaintext) {
  if (!sender?.signPrivate) throw new E2eeError('LOCKED', 'Şifreleme anahtarların kilitli.')
  const unique = [...new Map(recipients.map(item => [item.userId, item])).values()]
  if (!unique.length) throw new E2eeError('NO_RECIPIENTS', 'Alıcı yok.')
  const contentKeyBytes = random(32)
  const contentKey = await subtle().importKey('raw', contentKeyBytes, 'AES-GCM', false, ['encrypt'])
  const iv = random(12)
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: contentAad(sender.userId) }, contentKey, plaintext)
  const keys = []
  for (const recipient of unique) keys.push(await wrapContentKey(contentKeyBytes, recipient))
  const envelope = { v: ENVELOPE_VERSION, sender: sender.userId, skv: sender.version, iv: toBase64Url(iv), ct: toBase64Url(ct), keys }
  return { ...envelope, sig: await signBytes(sender.signPrivate, envelopeSigningBytes(envelope)) }
}

// Yeniden mühürleme (bekleyen alıcı anahtar oluşturdu): gönderen kendi girdisinden içerik anahtarını açar,
// yeni alıcılar için sarar ve zarfı yeniden imzalar. ct ve mevcut girdiler değişmez.
// Önce mevcut imza kendi anahtarımızla doğrulanır: sunucu uydurma bir zarfı bize imzalatamaz.
// sender: { userId, version, signPrivate, dhPrivate }; senderSignJwk: kendi açık imza anahtarımız
export async function addEnvelopeRecipients(sender, envelope, senderSignJwk, recipients) {
  if (!sender?.signPrivate || !sender?.dhPrivate) throw new E2eeError('LOCKED', 'Şifreleme anahtarların kilitli.')
  if (envelope?.v !== ENVELOPE_VERSION) throw new E2eeError('UNSUPPORTED', 'Şifreli mesaj sürümü desteklenmiyor.')
  if (envelope.sender !== sender.userId) throw new E2eeError('NOT_SENDER', 'Yalnızca mesajı gönderen alıcı ekleyebilir.')
  if (envelope.skv !== sender.version) throw new E2eeError('OLD_KEY', 'Bu mesaj eski bir anahtarla şifrelenmiş.')
  if (!senderSignJwk || !(await verifyBytes(senderSignJwk, envelopeSigningBytes(envelope), envelope.sig))) throw new E2eeError('BAD_SIGNATURE', 'Bu mesaj doğrulanamadı.')
  const own = (envelope.keys || []).find(item => item.to === sender.userId && item.kv === sender.version)
  if (!own) throw new E2eeError('NOT_RECIPIENT', 'Bu mesajda kendi anahtar girdin yok.')
  let contentKeyBytes
  try { contentKeyBytes = await unwrapContentKey(sender.dhPrivate, own) } catch { throw new E2eeError('DECRYPT_FAILED', 'Şifreli mesaj açılamadı.') }
  const keys = [...envelope.keys]
  for (const recipient of recipients) {
    if (keys.some(item => item.to === recipient.userId)) continue
    keys.push(await wrapContentKey(contentKeyBytes, recipient))
  }
  const { sig: _old, ...rest } = envelope
  const next = { ...rest, keys }
  return { ...next, sig: await signBytes(sender.signPrivate, envelopeSigningBytes(next)) }
}

// identity: { userId, version, dhPrivate }; senderSignJwk: gönderenin zarftaki skv sürümüne ait imza anahtarı
export async function openEnvelope(identity, envelope, senderSignJwk) {
  if (envelope?.v !== ENVELOPE_VERSION) throw new E2eeError('UNSUPPORTED', 'Şifreli mesaj sürümü desteklenmiyor.')
  if (!identity?.dhPrivate) throw new E2eeError('LOCKED', 'Şifreleme anahtarların kilitli.')
  const entry = (envelope.keys || []).find(item => item.to === identity.userId)
  if (!entry) throw new E2eeError('NOT_RECIPIENT', 'Bu mesaj sana şifrelenmemiş.')
  if (entry.kv !== identity.version) throw new E2eeError('OLD_KEY', 'Bu mesaj eski bir anahtarla şifrelenmiş ve açılamıyor')
  // İmza önce doğrulanır: geçersiz imzalı içerik hiç çözülmez ve gösterilmez
  if (!senderSignJwk || !(await verifyBytes(senderSignJwk, envelopeSigningBytes(envelope), envelope.sig))) throw new E2eeError('BAD_SIGNATURE', 'Bu mesaj doğrulanamadı.')
  try {
    const contentKeyBytes = await unwrapContentKey(identity.dhPrivate, entry)
    const contentKey = await subtle().importKey('raw', contentKeyBytes, 'AES-GCM', false, ['decrypt'])
    return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64Url(envelope.iv), additionalData: contentAad(envelope.sender) }, contentKey, fromBase64Url(envelope.ct)))
  } catch {
    throw new E2eeError('DECRYPT_FAILED', 'Şifreli mesaj açılamadı.')
  }
}

// ------------------------------------------------------------------ Ekler
export async function encryptBlob(bytes) {
  const keyBytes = random(32)
  const iv = random(12)
  const key = await subtle().importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt'])
  const ciphertext = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, bytes))
  return { ciphertext, key: toBase64Url(keyBytes), iv: toBase64Url(iv) }
}
export async function decryptBlob(ciphertext, keyB64, ivB64) {
  const key = await subtle().importKey('raw', fromBase64Url(keyB64), 'AES-GCM', false, ['decrypt'])
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64Url(ivB64) }, key, ciphertext))
}

// ------------------------------------------------------------------ Güvenlik kodu
// Her taraf için 30 hane: SHA-256(kimlik + iki açık anahtar) ilk 30 baytından 6 x 5 hane.
// İki parça kullanıcı kimliğine göre sıralanır; iki tarafta da aynı 60 hane çıkar.
async function fingerprintDigits(userId, bundle) {
  const digest = new Uint8Array(await subtle().digest('SHA-256', utf8(`duckie-safety:v1:${userId}:${bundle.sign.x}:${bundle.sign.y}:${bundle.dh.x}:${bundle.dh.y}`)))
  let digits = ''
  for (let chunk = 0; chunk < 6; chunk++) {
    let value = 0
    for (let index = 0; index < 5; index++) value = value * 256 + digest[chunk * 5 + index]
    digits += String(value % 100000).padStart(5, '0')
  }
  return digits
}
export async function computeSafetyNumber(userIdA, bundleA, userIdB, bundleB) {
  const parts = [[String(userIdA), await fingerprintDigits(userIdA, bundleA)], [String(userIdB), await fingerprintDigits(userIdB, bundleB)]]
  parts.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
  return parts.map(part => part[1]).join('')
}

export const bundleFingerprint = bundle => `${bundle.sign.x}.${bundle.sign.y}.${bundle.dh.x}.${bundle.dh.y}`
