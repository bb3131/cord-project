// Uçtan uca şifreleme: hesap kimliği, açık anahtar dizini (TOFU) ve mühürleme API'si.
// Belgeler: ./README.md. Saf kripto: ./core.js. Sunucu: server/src/e2ee.js
import { createStore, del, get, set } from 'idb-keyval'
import { apiUrl } from '../api'
import { getAuthToken, getAuthUser } from '../authSession'
import * as core from './core.js'

export { E2eeError } from './core.js'

const identityStore = createStore('duckie-e2ee-identity', 'identity')
const pinStore = createStore('duckie-e2ee-pins', 'pins')
const events = new EventTarget()
const KEYS_EVENT = 'keys-change'
const BUNDLE_TTL_MS = 60_000

let current = null // { userId, keyVersion, signPrivate, dhPrivate, publicBundle }
let loading = null
let pendingRecoveryKey = null
const bundleCache = new Map()
const knownBots = new Set()
// Sunucu bu kullanıcının bot olduğunu söyledi (bot sohbetleri şifrelenmez)
export const isKnownBot = userId => knownBots.has(String(userId))

const authUserId = () => String(getAuthUser()?.id || '')

async function api(method, path, body) {
  const token = getAuthToken()
  if (!token || token === 'local-token') throw new core.E2eeError('NO_SESSION', 'Oturum yok.')
  const response = await fetch(apiUrl(path), {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new core.E2eeError(result.code || `HTTP_${response.status}`, result.message || 'Şifreleme isteği başarısız.'), { status: response.status })
  return result
}

function emit(detail) {
  bundleCache.clear()
  events.dispatchEvent(new CustomEvent(KEYS_EVENT, { detail }))
}

// Anahtar değişim olayı: { type: 'unlocked' | 'locked' | 'reset' | 'pin-changed' | 'recovery-key', userId }
export function onKeysChange(callback) {
  const listener = event => callback(event.detail)
  events.addEventListener(KEYS_EVENT, listener)
  return () => events.removeEventListener(KEYS_EVENT, listener)
}

// ------------------------------------------------------------------ Kimlik (bu cihaz)
async function storeIdentity(userId, version, keys, publicBundle) {
  current = { userId, keyVersion: version, signPrivate: keys.signPrivate, dhPrivate: keys.dhPrivate, publicBundle: { ...publicBundle, version } }
  // CryptoKey nesneleri IndexedDB'ye yapılandırılmış kopya olarak yazılır; extractable: false korunur
  try { await set(userId, { version, signPrivate: keys.signPrivate, dhPrivate: keys.dhPrivate, publicBundle }, identityStore) } catch { /* gizli pencere: yalnızca bu oturum */ }
  emit({ type: 'unlocked', userId })
}

// getIdentity() -> { userId, keyVersion, signPrivate, dhPrivate, publicBundle: { sign, dh, version } } veya kilitliyse null
export async function getIdentity() {
  const userId = authUserId()
  if (!userId) return null
  if (current?.userId === userId) return current
  if (!loading) {
    loading = get(userId, identityStore).then(record => {
      if (record?.signPrivate && record?.dhPrivate && authUserId() === userId) {
        current = { userId, keyVersion: record.version, signPrivate: record.signPrivate, dhPrivate: record.dhPrivate, publicBundle: { ...record.publicBundle, version: record.version } }
      }
    }).catch(() => {}).finally(() => { loading = null })
  }
  await loading
  return current?.userId === userId ? current : null
}

// Çıkışta bu cihazdaki anahtarlar silinir
export async function forgetIdentity(userId = authUserId()) {
  if (!userId) return
  if (current?.userId === userId) current = null
  pendingRecoveryKey = null
  try { await del(userId, identityStore) } catch {}
  emit({ type: 'locked', userId })
}

// Durum: 'unlocked' | 'locked' (hesapta anahtar var, bu cihazda yok) | 'none' (hesapta anahtar yok)
export async function getStatus() {
  await unlocking?.catch(() => {})
  if (await getIdentity()) return 'unlocked'
  const { keys } = await api('GET', '/users/@me/e2ee')
  return keys ? 'locked' : 'none'
}

async function freshRecovery(keys, userId, version) {
  const bytes = core.generateRecoveryBytes()
  const self = { userId, version, signPrivate: keys.signPrivate }
  return {
    bytes,
    text: await core.formatRecoveryKey(bytes),
    recoveryWrap: await core.createRecoveryWrap(keys, bytes, userId, version),
    recoverySealed: await core.sealEnvelope(self, [{ userId, version, dh: keys.publicBundle.dh }], bytes),
  }
}

async function createIdentity(userId, password, version) {
  const keys = await core.generateIdentityKeys()
  const recovery = await freshRecovery(keys, userId, version)
  await api('PUT', '/users/@me/e2ee', {
    password, version, publicBundle: keys.publicBundle,
    passwordWrap: await core.createPasswordWrap(keys, password, userId, version),
    recoveryWrap: recovery.recoveryWrap, recoverySealed: recovery.recoverySealed,
  })
  pendingRecoveryKey = recovery.text
  // Cihaza dışa aktarılamaz kopya yazılır
  await storeIdentity(userId, version, await core.lockKeys(keys), keys.publicBundle)
  emit({ type: 'recovery-key', userId })
  return { status: 'created', recoveryKey: recovery.text }
}

// Girişte (ve kilit açma bandında) yazılan şifreyle çağrılır. Anahtar yoksa oluşturur.
// Şifre anahtarları açmazsa (ör. şifre başka yoldan sıfırlandıysa) WRAP_MISMATCH fırlatır.
let unlocking = null
export function unlockWithPassword(password, userId = authUserId()) {
  const attempt = unlockOnce(password, userId)
  unlocking = attempt.finally(() => { if (unlocking === attempt) unlocking = null })
  return attempt
}
async function unlockOnce(password, userId) {
  const { keys } = await api('GET', '/users/@me/e2ee')
  if (!keys) return createIdentity(userId, password, 1)
  const opened = await core.openPasswordWrap(keys.passwordWrap, password, userId, keys.version)
  await storeIdentity(userId, keys.version, opened, keys.publicBundle)
  return { status: 'unlocked' }
}

// Şifremi unuttum sonrası: kurtarma anahtarıyla aç, mevcut hesap şifresiyle yeniden sar
export async function restoreWithRecoveryKey(recoveryKeyText, password, userId = authUserId()) {
  const { keys } = await api('GET', '/users/@me/e2ee')
  if (!keys) throw new core.E2eeError('NO_KEYS', 'Hesabında şifreli mesaj anahtarı yok.')
  const bytes = await core.parseRecoveryKey(recoveryKeyText)
  const extractable = await core.openRecoveryWrap(keys.recoveryWrap, bytes, userId, keys.version, { extractable: true })
  const passwordWrap = await core.createPasswordWrap(extractable, password, userId, keys.version)
  await api('PUT', '/users/@me/e2ee', { password, version: keys.version, publicBundle: keys.publicBundle, passwordWrap })
  await storeIdentity(userId, keys.version, await core.lockKeys(extractable), keys.publicBundle)
  return { status: 'restored' }
}

// Kurtarma anahtarı da yoksa: yeni anahtarlar, sürüm + 1. Eski mesajlar açılamaz hale gelir.
export async function resetIdentity(password, userId = authUserId()) {
  const { keys } = await api('GET', '/users/@me/e2ee')
  const result = await createIdentity(userId, password, (keys?.version || 0) + 1)
  emit({ type: 'reset', userId })
  return result
}

// Şifre değiştirme: anahtarlar eski şifreyle açılıp yeni şifreyle sarılır; sunucu ikisini tek kayıtta yazar
export async function changePassword(currentPassword, newPassword, userId = authUserId()) {
  const { keys } = await api('GET', '/users/@me/e2ee')
  const body = { currentPassword, newPassword }
  if (keys) {
    const extractable = await core.openPasswordWrap(keys.passwordWrap, currentPassword, userId, keys.version, { extractable: true })
    body.keyVersion = keys.version
    body.passwordWrap = await core.createPasswordWrap(extractable, newPassword, userId, keys.version)
  }
  await api('POST', '/users/@me/password', body)
  return { ok: true }
}

// Kurtarma anahtarını yeniden göster (cihazda anahtarlar açıkken)
export async function revealRecoveryKey() {
  const identity = await getIdentity()
  if (!identity) throw new core.E2eeError('LOCKED', 'Önce şifreli mesaj anahtarlarını aç.')
  const { keys } = await api('GET', '/users/@me/e2ee')
  if (!keys?.recoverySealed) throw new core.E2eeError('NO_KEYS', 'Kurtarma anahtarı bulunamadı.')
  const bytes = await core.openEnvelope({ userId: identity.userId, version: identity.keyVersion, dhPrivate: identity.dhPrivate }, keys.recoverySealed, identity.publicBundle.sign)
  return core.formatRecoveryKey(bytes)
}

// Yeni kurtarma anahtarı üret (eskisi geçersiz olur); hesap şifresi gerekir
export async function regenerateRecoveryKey(password, userId = authUserId()) {
  const { keys } = await api('GET', '/users/@me/e2ee')
  if (!keys) throw new core.E2eeError('NO_KEYS', 'Hesabında şifreli mesaj anahtarı yok.')
  const extractable = await core.openPasswordWrap(keys.passwordWrap, password, userId, keys.version, { extractable: true })
  const recovery = await freshRecovery({ ...extractable, publicBundle: keys.publicBundle }, userId, keys.version)
  await api('PUT', '/users/@me/e2ee', { password, version: keys.version, publicBundle: keys.publicBundle, recoveryWrap: recovery.recoveryWrap, recoverySealed: recovery.recoverySealed })
  return recovery.text
}

// İlk oluşturmada bir kez gösterilecek kurtarma anahtarı ("kaydettim" ile temizlenir)
export const takePendingRecoveryKey = () => pendingRecoveryKey
export function acknowledgeRecoveryKey() { pendingRecoveryKey = null }

// ------------------------------------------------------------------ Açık anahtar dizini + TOFU
// fetchPublicBundle(userId) -> { userId, version, sign, dh, history, changed, verified } veya anahtarı yoksa null.
// İlk görülen anahtar sabitlenir. Sunucu sonradan başka bir anahtar verirse changed: true döner ve
// kullanıcı acceptKeyChange() ile onaylayana kadar eski sabitleme korunur.
export async function fetchPublicBundle(userId, { force = false } = {}) {
  userId = String(userId)
  const cached = bundleCache.get(userId)
  if (!force && cached && Date.now() - cached.at < BUNDLE_TTL_MS) return cached.promise
  const promise = (async () => {
    let remote
    try { remote = await api('GET', `/users/${encodeURIComponent(userId)}/e2ee-keys`) } catch (error) {
      if (error.code === 'E2EE_BOT') knownBots.add(userId)
      if (error.code === 'E2EE_NO_KEYS' || error.code === 'E2EE_BOT') return null
      throw error
    }
    const bundle = { userId, version: remote.version, sign: remote.sign, dh: remote.dh, history: remote.history || [] }
    if (userId === authUserId()) return { ...bundle, changed: false, verified: true }
    let pin = null
    try { pin = await get(userId, pinStore) } catch {}
    const fingerprint = core.bundleFingerprint(bundle)
    if (!pin) {
      pin = { version: bundle.version, sign: bundle.sign, dh: bundle.dh, fingerprint, verified: false, pinnedAt: Date.now() }
      try { await set(userId, pin, pinStore) } catch {}
    }
    const changed = pin.fingerprint !== fingerprint
    return { ...bundle, changed, verified: !changed && Boolean(pin.verified), pinned: { version: pin.version, sign: pin.sign } }
  })()
  bundleCache.set(userId, { at: Date.now(), promise })
  promise.catch(() => bundleCache.delete(userId))
  return promise
}

export async function acceptKeyChange(userId) {
  const bundle = await fetchPublicBundle(userId, { force: true })
  if (!bundle) return
  try { await set(String(userId), { version: bundle.version, sign: bundle.sign, dh: bundle.dh, fingerprint: core.bundleFingerprint(bundle), verified: false, pinnedAt: Date.now() }, pinStore) } catch {}
  emit({ type: 'pin-changed', userId: String(userId) })
}

export async function markVerified(userId, verified = true) {
  const bundle = await fetchPublicBundle(userId, { force: true })
  if (!bundle || bundle.changed) return false
  try { await set(String(userId), { version: bundle.version, sign: bundle.sign, dh: bundle.dh, fingerprint: core.bundleFingerprint(bundle), verified, pinnedAt: Date.now() }, pinStore) } catch { return false }
  emit({ type: 'pin-changed', userId: String(userId) })
  return true
}

// Belirli bir anahtar sürümünün imza anahtarı (eski mesajların doğrulanması için geçmişten)
async function signKeyFor(userId, version) {
  const identity = await getIdentity()
  if (identity && String(userId) === identity.userId && version === identity.keyVersion) return identity.publicBundle.sign
  const bundle = await fetchPublicBundle(userId)
  if (!bundle) return null
  // Sabitlenmiş (TOFU) anahtar sunucunun verdiğinden önce gelir; onaylanmamış yeni anahtarla imza doğrulanmaz
  if (bundle.pinned?.version === version) return bundle.pinned.sign
  if (bundle.version === version) return bundle.changed ? null : bundle.sign
  return bundle.history.find(item => item.version === version)?.sign || null
}

// ------------------------------------------------------------------ İmza ve mühürleme
const asBytes = data => (typeof data === 'string' ? core.utf8(data) : data instanceof Uint8Array ? data : new Uint8Array(data))

export async function sign(data) {
  const identity = await getIdentity()
  if (!identity) throw new core.E2eeError('LOCKED', 'Şifreleme anahtarların kilitli.')
  return core.signBytes(identity.signPrivate, asBytes(data))
}

export async function verify(userId, data, signature, { version } = {}) {
  const bundle = await fetchPublicBundle(userId)
  if (!bundle) return false
  const jwk = version && version !== bundle.version ? bundle.history.find(item => item.version === version)?.sign : bundle.sign
  return Boolean(jwk) && core.verifyBytes(jwk, asBytes(data), signature)
}

// Sabitlenmiş (TOFU) anahtarla doğrulama: anahtar değiştiyse ve onaylanmadıysa ok: false, bundle.changed: true
export async function verifyPinned(userId, data, signature, { version } = {}) {
  const bundle = await fetchPublicBundle(userId)
  if (!bundle) return { ok: false, bundle: null }
  const jwk = await signKeyFor(userId, version)
  return { ok: Boolean(jwk) && await core.verifyBytes(jwk, asBytes(data), signature), bundle }
}

// Alıcılar kullanıcı kimlikleridir; gönderen (bu hesap) her zaman eklenir ki kendi geçmişini okuyabilsin.
// allowPending: anahtarı olmayan alıcı atlanır (sunucu onu bekleyen alıcı yapar, anahtar oluşturunca addRecipients)
export async function sealFor(recipientIds, plaintextBytes, { allowPending = false } = {}) {
  const identity = await getIdentity()
  if (!identity) throw new core.E2eeError('LOCKED', 'Şifreli mesaj göndermek için anahtarlarını aç.')
  const ids = [...new Set([identity.userId, ...recipientIds.map(String)])]
  const recipients = []
  for (const id of ids) {
    if (id === identity.userId) { recipients.push({ userId: id, version: identity.keyVersion, dh: identity.publicBundle.dh }); continue }
    const bundle = await fetchPublicBundle(id)
    if (!bundle && allowPending) continue
    if (!bundle) throw new core.E2eeError('NO_KEYS', 'Karşı taraf şifreli mesajlaşmayı henüz etkinleştirmedi.')
    recipients.push({ userId: id, version: bundle.version, dh: bundle.dh })
  }
  return core.sealEnvelope({ userId: identity.userId, version: identity.keyVersion, signPrivate: identity.signPrivate }, recipients, asBytes(plaintextBytes))
}

// Kendi gönderdiğim zarfı, sonradan anahtar oluşturan alıcılara da mühürler (ct değişmez, imza yenilenir).
// Anahtarı olmayan veya onaylanmamış anahtar değişikliği olan alıcı atlanır; eklenecek kimse yoksa null.
export async function addRecipients(envelope, recipientIds) {
  const identity = await getIdentity()
  if (!identity) throw new core.E2eeError('LOCKED', 'Şifreleme anahtarların kilitli.')
  const recipients = []
  for (const id of recipientIds.map(String)) {
    const bundle = await fetchPublicBundle(id, { force: true }).catch(() => null)
    if (bundle && !bundle.changed) recipients.push({ userId: id, version: bundle.version, dh: bundle.dh })
  }
  if (!recipients.length) return null
  return core.addEnvelopeRecipients({ userId: identity.userId, version: identity.keyVersion, signPrivate: identity.signPrivate, dhPrivate: identity.dhPrivate }, envelope, identity.publicBundle.sign, recipients)
}

// Karşı taraf anahtar oluşturdu (e2ee:keys-ready): önbellek temizlenir, DM ekranları durumu yeniler
export function refreshPeer(userId) {
  emit({ type: 'peer-keys', userId: String(userId) })
}

// open(envelope) -> { plaintext: Uint8Array, senderId, verified: true }; hata kodları: LOCKED, OLD_KEY, NOT_RECIPIENT, BAD_SIGNATURE, DECRYPT_FAILED
export async function open(envelope) {
  const identity = await getIdentity()
  if (!identity) throw new core.E2eeError('LOCKED', 'Şifreleme anahtarların kilitli.')
  const signJwk = await signKeyFor(envelope?.sender, envelope?.skv).catch(() => null)
  const plaintext = await core.openEnvelope({ userId: identity.userId, version: identity.keyVersion, dhPrivate: identity.dhPrivate }, envelope, signJwk)
  return { plaintext, senderId: envelope.sender, verified: true }
}

export async function safetyNumber(userIdA, userIdB) {
  const identity = await getIdentity()
  const bundleOf = id => (identity && String(id) === identity.userId ? identity.publicBundle : fetchPublicBundle(id))
  const [left, right] = await Promise.all([bundleOf(userIdA), bundleOf(userIdB)])
  if (!left || !right) return null
  return core.computeSafetyNumber(String(userIdA), left, String(userIdB), right)
}

export { encryptBlob, decryptBlob, formatRecoveryKey } from './core.js'
