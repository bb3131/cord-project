// Uçtan uca şifreli DM'ler: hesap anahtar dizini ve zarf (envelope) doğrulaması.
//
// Sunucu yalnızca açık anahtarları, istemcide sarılmış (wrapped) gizli anahtar bloblarını ve
// şifreli mesaj zarflarını saklar. Gizli anahtarlar ya da onları açan anahtar buraya hiç gelmez.
// İstemci tarafı: client/src/utils/e2ee/
import { getAccountRecord, getBotRecord, notifyPasswordChanged, persistAccounts, revokeOtherSessions, setAccountPassword, verifyAccountPassword } from './auth.js'

export const ENVELOPE_VERSION = 1
export const MIN_PBKDF2_ITERATIONS = 600_000
const MAX_PBKDF2_ITERATIONS = 10_000_000
const MAX_CIPHERTEXT_CHARS = 96 * 1024
const MAX_ENVELOPE_BYTES = 128 * 1024
const MAX_RECIPIENTS = 10
const MAX_PUBLIC_HISTORY = 20

const B64URL = /^[A-Za-z0-9_-]+$/
const fail = (message, status = 400, code = 'E2EE_INVALID') => Object.assign(new Error(message), { status, code })
const plainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function b64(value, { min = 1, max, exact } = {}) {
  if (typeof value !== 'string' || !B64URL.test(value)) throw fail('Şifreli veri geçersiz biçimde.')
  if (exact !== undefined && value.length !== exact) throw fail('Şifreli veri uzunluğu geçersiz.')
  if (value.length < min || (max !== undefined && value.length > max)) throw fail('Şifreli veri uzunluğu geçersiz.')
  return value
}
const iv12 = value => b64(value, { exact: 16 })
const userIdOf = value => {
  if (typeof value !== 'string' || !value || value.length > 100) throw fail('Zarftaki kullanıcı kimliği geçersiz.')
  return value
}
const keyVersion = value => {
  if (!Number.isSafeInteger(value) || value < 1 || value > 1_000_000) throw fail('Anahtar sürümü geçersiz.')
  return value
}

// Yalnızca P-256 açık anahtar kabul edilir; gizli bileşen ("d") içeren bir JWK reddedilir.
export function cleanPublicJwk(jwk) {
  if (!plainObject(jwk) || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || 'd' in jwk) throw fail('Açık anahtar geçersiz.')
  return { kty: 'EC', crv: 'P-256', x: b64(jwk.x, { exact: 43 }), y: b64(jwk.y, { exact: 43 }) }
}

function cleanSealedKey(value) {
  if (!plainObject(value)) throw fail('Sarılmış anahtar geçersiz.')
  return { iv: iv12(value.iv), ct: b64(value.ct, { min: 16, max: 2048 }) }
}

function cleanWrap(wrap, kind) {
  if (!plainObject(wrap)) throw fail('Sarılmış anahtar geçersiz.')
  const salt = b64(wrap.salt, { min: 22, max: 64 })
  if (kind === 'password') {
    if (wrap.alg !== 'PBKDF2-SHA256-AESGCM') throw fail('Anahtar sarma yöntemi desteklenmiyor.')
    if (!Number.isSafeInteger(wrap.iterations) || wrap.iterations < MIN_PBKDF2_ITERATIONS || wrap.iterations > MAX_PBKDF2_ITERATIONS) throw fail('PBKDF2 tekrar sayısı en az 600.000 olmalı.')
    return { alg: wrap.alg, salt, iterations: wrap.iterations, sign: cleanSealedKey(wrap.sign), dh: cleanSealedKey(wrap.dh) }
  }
  if (wrap.alg !== 'HKDF-SHA256-AESGCM') throw fail('Anahtar sarma yöntemi desteklenmiyor.')
  return { alg: wrap.alg, salt, sign: cleanSealedKey(wrap.sign), dh: cleanSealedKey(wrap.dh) }
}

// Mesaj zarfı v1. recipients: Map(userId -> sunucunun bildiği güncel anahtar sürümü).
// Zarfın her alıcıyı tam bir kez içermesi ve sürümlerin güncel olması zorunludur; aksi halde
// istemci eski bir anahtara şifrelemiştir ve 409 ile yeniden denemesi istenir.
export function validateEnvelope(envelope, { senderId, senderVersion, recipients }) {
  if (!plainObject(envelope)) throw fail('Şifreli mesaj zarfı geçersiz.')
  if (Buffer.byteLength(JSON.stringify(envelope)) > MAX_ENVELOPE_BYTES) throw fail('Şifreli mesaj çok büyük.', 413, 'E2EE_TOO_LARGE')
  if (envelope.v !== ENVELOPE_VERSION) throw fail('Şifreli mesaj sürümü desteklenmiyor.')
  if (envelope.sender !== senderId) throw fail('Zarfın göndereni oturumla eşleşmiyor.', 403, 'E2EE_SENDER_MISMATCH')
  if (keyVersion(envelope.skv) !== senderVersion) throw fail('Şifreleme anahtarın güncel değil; sayfayı yenile.', 409, 'E2EE_KEY_STALE')
  if (!Array.isArray(envelope.keys) || envelope.keys.length < 1 || envelope.keys.length > MAX_RECIPIENTS) throw fail('Zarfın alıcı listesi geçersiz.')
  const seen = new Set()
  const keys = envelope.keys.map(item => {
    if (!plainObject(item)) throw fail('Zarfın alıcı listesi geçersiz.')
    const to = userIdOf(item.to)
    if (seen.has(to) || !recipients.has(to)) throw fail('Zarfın alıcıları sohbetle eşleşmiyor.', 400, 'E2EE_RECIPIENTS')
    seen.add(to)
    if (keyVersion(item.kv) !== recipients.get(to)) throw fail('Karşı tarafın şifreleme anahtarı değişti; yeniden dene.', 409, 'E2EE_KEY_STALE')
    return { to, kv: item.kv, epk: cleanPublicJwk(item.epk), iv: iv12(item.iv), wk: b64(item.wk, { exact: 64 }) }
  })
  if (seen.size !== recipients.size) throw fail('Zarfın alıcıları sohbetle eşleşmiyor.', 400, 'E2EE_RECIPIENTS')
  return {
    v: ENVELOPE_VERSION,
    sender: senderId,
    skv: envelope.skv,
    iv: iv12(envelope.iv),
    ct: b64(envelope.ct, { min: 22, max: MAX_CIPHERTEXT_CHARS }),
    keys,
    sig: b64(envelope.sig, { exact: 86 }),
  }
}

export const e2eeVersionOf = userId => getAccountRecord(String(userId))?.e2ee?.version || 0

// Taraflardan BİRİNİN anahtarı varsa sohbet uçtan uca şifrelidir ve düz metin DM kabul edilmez
// (bot DM'leri hariç). Anahtarı olmayan taraf "bekleyen alıcı" olur; bkz. validateDmEnvelope.
export const e2eeRequiredBetween = (leftId, rightId) => !getBotRecord(leftId) && !getBotRecord(rightId) && (e2eeVersionOf(leftId) > 0 || e2eeVersionOf(rightId) > 0)

// Gönderenin anahtarı şarttır. Karşı tarafın anahtarı varsa zarf ikisine, yoksa yalnızca gönderene
// şifrelenir; karşı taraf anahtar oluşturunca gönderen içerik anahtarını ona da mühürler (validateRecipientAddition).
export function validateDmEnvelope(envelope, senderId, peerId) {
  if (getBotRecord(peerId) || getBotRecord(senderId)) throw fail('Botlar şifreli mesajları okuyamaz; bu sohbet şifrelenmez.', 400, 'E2EE_BOT')
  const senderVersion = e2eeVersionOf(senderId)
  const peerVersion = e2eeVersionOf(peerId)
  if (!senderVersion) throw fail('Şifreli mesaj göndermek için önce şifreli mesaj anahtarlarını aç.', 409, 'E2EE_NO_KEYS')
  const recipients = new Map([[senderId, senderVersion]])
  if (peerVersion) recipients.set(peerId, peerVersion)
  return validateEnvelope(envelope, { senderId, senderVersion, recipients })
}

// Zarfta girdisi olmayan sohbet katılımcıları: anahtar oluşturunca gönderen onlara yeniden mühürler
export const pendingRecipientsOf = (envelope, userIds) => userIds.filter(id => !envelope.keys.some(item => item.to === id))

// İstemcideki envelopeSigningBytes ile bayt bayt aynı (client/src/utils/e2ee/core.js)
const envelopeSigningBytes = envelope => Buffer.from(JSON.stringify([
  'duckie-e2ee-sig:v1', envelope.v, envelope.sender, envelope.skv, envelope.iv, envelope.ct,
  envelope.keys.map(item => [item.to, item.kv, item.epk.x, item.epk.y, item.iv, item.wk]),
]))
async function verifyEnvelopeSignature(envelope, signJwk) {
  try {
    const key = await globalThis.crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: signJwk.x, y: signJwk.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    return await globalThis.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(envelope.sig, 'base64url'), envelopeSigningBytes(envelope))
  } catch { return false }
}

// "Alıcı ekle" güncellemesi: şifreli içerik (v, skv, iv, ct) ve mevcut alıcı girdileri aynen kalır; yalnızca
// bekleyen ve artık anahtarı olan kullanıcılar için yeni girdi eklenir. Gönderen güncellenmiş zarfı güncel
// imza anahtarıyla yeniden imzalar ve imza burada doğrulanır. Dönen: { envelope, pending }
export async function validateRecipientAddition(stored, next, { senderId, pending }) {
  if (!plainObject(next)) throw fail('Şifreli mesaj zarfı geçersiz.')
  if (Buffer.byteLength(JSON.stringify(next)) > MAX_ENVELOPE_BYTES) throw fail('Şifreli mesaj çok büyük.', 413, 'E2EE_TOO_LARGE')
  if (stored?.sender !== senderId || next.sender !== senderId) throw fail('Yalnızca mesajı gönderen alıcı ekleyebilir.', 403, 'E2EE_SENDER_MISMATCH')
  for (const field of ['v', 'skv', 'iv', 'ct']) if (next[field] !== stored[field]) throw fail('Alıcı eklerken şifreli içerik değiştirilemez.', 400, 'E2EE_RESEAL_CONTENT')
  if (stored.skv !== e2eeVersionOf(senderId)) throw fail('Mesaj eski bir anahtarla şifrelenmiş; alıcı eklenemez.', 409, 'E2EE_KEY_STALE')
  if (!Array.isArray(next.keys) || next.keys.length > MAX_RECIPIENTS) throw fail('Zarfın alıcı listesi geçersiz.')
  const sameEntry = (left, right) => plainObject(left) && left.to === right.to && left.kv === right.kv && left.iv === right.iv && left.wk === right.wk && left.epk?.x === right.epk?.x && left.epk?.y === right.epk?.y
  for (const entry of stored.keys) if (!next.keys.some(item => sameEntry(item, entry))) throw fail('Mevcut alıcı girdileri değiştirilemez.', 400, 'E2EE_RESEAL_KEYS')
  const added = []
  for (const item of next.keys) {
    if (stored.keys.some(entry => sameEntry(item, entry))) continue
    if (!plainObject(item)) throw fail('Zarfın alıcı listesi geçersiz.')
    const to = userIdOf(item.to)
    if (!pending.includes(to) || added.some(entry => entry.to === to) || stored.keys.some(entry => entry.to === to)) throw fail('Yalnızca bekleyen alıcılar eklenebilir.', 400, 'E2EE_RECIPIENTS')
    const version = e2eeVersionOf(to)
    if (!version) throw fail('Bu kullanıcının henüz şifreleme anahtarı yok.', 409, 'E2EE_NO_KEYS')
    if (keyVersion(item.kv) !== version) throw fail('Karşı tarafın şifreleme anahtarı değişti; yeniden dene.', 409, 'E2EE_KEY_STALE')
    added.push({ to, kv: item.kv, epk: cleanPublicJwk(item.epk), iv: iv12(item.iv), wk: b64(item.wk, { exact: 64 }) })
  }
  if (!added.length) throw fail('Eklenecek yeni bir alıcı yok.', 400, 'E2EE_RECIPIENTS')
  const envelope = { ...stored, keys: [...stored.keys, ...added], sig: b64(next.sig, { exact: 86 }) }
  const signJwk = getAccountRecord(senderId)?.e2ee?.publicBundle?.sign
  if (!signJwk || !(await verifyEnvelopeSignature(envelope, signJwk))) throw fail('Zarfın imzası doğrulanamadı.', 400, 'E2EE_BAD_SIGNATURE')
  return { envelope, pending: pending.filter(id => !added.some(entry => entry.to === id)) }
}

// ------------------------------------------------------------------ Anahtar dizini
const publicView = (userId, record) => ({
  userId,
  version: record.version,
  sign: record.publicBundle.sign,
  dh: record.publicBundle.dh,
  history: (record.history || []).map(item => ({ version: item.version, sign: item.sign, dh: item.dh })),
})

export function getPublicKeys(req, res) {
  const userId = String(req.params.userId || '')
  if (getBotRecord(userId)) return res.status(404).json({ message: 'Botların şifreleme anahtarı yoktur.', code: 'E2EE_BOT', bot: true })
  const user = getAccountRecord(userId)
  if (!user) return res.status(404).json({ message: 'Kullanıcı bulunamadı.' })
  if (!user.e2ee?.version) return res.status(404).json({ message: 'Bu kullanıcı henüz şifreli mesajlaşmayı etkinleştirmedi.', code: 'E2EE_NO_KEYS' })
  res.json(publicView(userId, user.e2ee))
}

export function getOwnKeys(req, res) {
  const record = req.authUser.e2ee
  if (!record?.version) return res.json({ keys: null })
  const { version, publicBundle, passwordWrap, recoveryWrap, recoverySealed, updatedAt } = record
  res.json({ keys: { version, publicBundle, passwordWrap, recoveryWrap, recoverySealed, updatedAt } })
}

// shortcut: bellek içi, süreç başına deneme sınırı; çok sunuculu kurulumda paylaşılan bir sayaca taşınmalı.
const passwordFailures = new Map()
async function requirePassword(user, password) {
  const now = Date.now()
  const recent = (passwordFailures.get(user.id) || []).filter(at => now - at < 15 * 60_000)
  if (recent.length >= 8) throw fail('Çok fazla hatalı şifre denemesi. Biraz sonra tekrar dene.', 429, 'E2EE_RATE_LIMITED')
  if (!(await verifyAccountPassword(user, password))) {
    passwordFailures.set(user.id, [...recent, now])
    throw fail('Hesap şifresi hatalı.', 403, 'E2EE_PASSWORD')
  }
  passwordFailures.delete(user.id)
}

const sameBundle = (left, right) => left?.sign?.x === right?.sign?.x && left?.sign?.y === right?.sign?.y && left?.dh?.x === right?.dh?.x && left?.dh?.y === right?.dh?.y

const sendError = (res, error) => res.status(error.status || 500).json({ message: error.status ? error.message : 'Şifreleme anahtarları kaydedilemedi.', code: error.code })

// İlk kurulum, yeniden sarma (kurtarma anahtarıyla geri yükleme / yeni kurtarma anahtarı) ve
// anahtar sıfırlama (sürüm + 1). Her değişiklik hesap şifresini ister: çalınan bir oturum
// tek başına anahtarları değiştiremez.
// onFirstSetup(userId): ilk anahtar kurulumundan sonra çağrılır (DM ortaklarına e2ee:keys-ready)
export async function putOwnKeys(req, res, onFirstSetup) {
  const user = req.authUser
  try {
    if (user.isBot) throw fail('Botlar şifreleme anahtarı oluşturamaz.', 403, 'E2EE_BOT')
    await requirePassword(user, req.body?.password)
    const body = req.body || {}
    const existing = user.e2ee?.version ? user.e2ee : null
    const version = keyVersion(body.version)
    const publicBundle = { sign: cleanPublicJwk(body.publicBundle?.sign), dh: cleanPublicJwk(body.publicBundle?.dh) }
    const sealed = body.recoverySealed === undefined ? undefined : validateEnvelope(body.recoverySealed, { senderId: user.id, senderVersion: version, recipients: new Map([[user.id, version]]) })
    const passwordWrap = body.passwordWrap === undefined ? undefined : cleanWrap(body.passwordWrap, 'password')
    const recoveryWrap = body.recoveryWrap === undefined ? undefined : cleanWrap(body.recoveryWrap, 'recovery')
    if ((recoveryWrap === undefined) !== (sealed === undefined)) throw fail('Kurtarma anahtarı ve kopyası birlikte gönderilmeli.')
    let next
    if (existing && sameBundle(existing.publicBundle, publicBundle)) {
      if (version !== existing.version) throw fail('Anahtar sürümü uyuşmuyor.', 409, 'E2EE_VERSION')
      if (!passwordWrap && !recoveryWrap) throw fail('Güncellenecek bir şey yok.')
      next = { ...existing, ...(passwordWrap ? { passwordWrap } : {}), ...(recoveryWrap ? { recoveryWrap, recoverySealed: sealed } : {}) }
    } else {
      if (version !== (existing ? existing.version + 1 : 1)) throw fail('Yeni anahtar sürümü bir önceki sürümün bir fazlası olmalı.', 409, 'E2EE_VERSION')
      if (!passwordWrap || !recoveryWrap) throw fail('Yeni anahtarlar şifre ve kurtarma anahtarıyla sarılmış olmalı.')
      const history = existing ? [...(existing.history || []), { version: existing.version, ...existing.publicBundle, retiredAt: Date.now() }].slice(-MAX_PUBLIC_HISTORY) : []
      next = { version, publicBundle, passwordWrap, recoveryWrap, recoverySealed: sealed, history, createdAt: Date.now() }
    }
    const previous = user.e2ee
    user.e2ee = { ...next, updatedAt: Date.now() }
    try { await persistAccounts() } catch (error) { user.e2ee = previous; throw error }
    getOwnKeys(req, res)
    if (!existing) try { onFirstSetup?.(user.id) } catch (error) { console.error('[e2ee] keys-ready notification failed:', error?.message || error) }
  } catch (error) { sendError(res, error) }
}

// Şifre değiştirme: yeni şifre ve yeni şifreyle sarılmış anahtar bloğu tek kayıtta birlikte yazılır.
export async function changePassword(req, res) {
  const user = req.authUser
  try {
    if (user.isBot) throw fail('Bot hesabının şifresi yoktur.', 403)
    await requirePassword(user, req.body?.currentPassword)
    const newPassword = String(req.body?.newPassword || '')
    if (newPassword.length < 8 || newPassword.length > 256) throw fail('Yeni şifre 8–256 karakter olmalı.')
    let passwordWrap
    if (user.e2ee?.version) {
      if (req.body?.passwordWrap === undefined) throw fail('Şifreli mesaj anahtarların yeni şifreyle yeniden sarılmalı.', 409, 'E2EE_REWRAP_REQUIRED')
      if (req.body?.keyVersion !== user.e2ee.version) throw fail('Anahtar sürümü uyuşmuyor; sayfayı yenile.', 409, 'E2EE_VERSION')
      passwordWrap = cleanWrap(req.body.passwordWrap, 'password')
    }
    const previous = { passwordSalt: user.passwordSalt, passwordHash: user.passwordHash, e2ee: user.e2ee }
    await setAccountPassword(user, newPassword)
    if (passwordWrap) user.e2ee = { ...user.e2ee, passwordWrap, updatedAt: Date.now() }
    // Şifre değişince diğer cihazlardaki oturumlar kapanır (çalınmış oturumlar da düşer)
    const revokedSessions = revokeOtherSessions(user, req.authSession)
    try { await persistAccounts() } catch (error) { Object.assign(user, previous); throw error }
    if (revokedSessions) req.disconnectSessions?.(user.id)
    void notifyPasswordChanged(user, req)
    res.json({ ok: true, revokedSessions })
  } catch (error) { sendError(res, error) }
}
