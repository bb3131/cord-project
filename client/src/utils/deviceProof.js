// Cihaza bağlı oturum: her istek bu cihazın gizli anahtarıyla imzalanır.
//
// Gizli anahtar (ECDSA P-256) "dışa aktarılamaz" olarak üretilir ve IndexedDB'de
// CryptoKey nesnesi olarak saklanır; JavaScript dahil hiçbir yol onu okuyamaz, yalnızca
// imza atabilir. Oturum anahtarı (token) kopyalansa bile başka bir cihazda işe yaramaz.
// Sunucu tarafı: server/src/deviceProof.js
import { apiUrl, getSocketUrl } from './api'
import { clearAuthSession, getAuthToken } from './authSession'

const DB_NAME = 'duckie-device'
const STORE = 'keys'
const KEY_ID = 'session-signing-key'
const LOGIN_PATHS = new Set(['/auth/login', '/auth/complete-login', '/auth/verify-email', '/auth/admin/login', '/api/admin/login', '/api/admin/complete-login', '/auth/passkeys/login/options', '/auth/passkeys/login'])
const INVALID_CODES = new Set(['SESSION_UPGRADE_REQUIRED', 'SESSION_INVALID', 'DEVICE_PROOF_INVALID', 'DEVICE_KEY_REQUIRED'])

let keyPairPromise = null
let publicJwkPromise = null
const tokenHashes = new Map()

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function readKey() {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY_ID)
    request.onsuccess = () => resolve(request.result || null)
    request.onerror = () => reject(request.error)
  })
}
async function writeKey(pair) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    transaction.objectStore(STORE).put(pair, KEY_ID)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  })
}

export function getDeviceKeyPair() {
  if (!keyPairPromise) {
    keyPairPromise = (async () => {
      let pair = null
      try { pair = await readKey() } catch { pair = null }
      if (pair?.privateKey && pair?.publicKey) return pair
      // Gizli anahtar dışa aktarılamaz (extractable: false)
      pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
      try { await writeKey(pair) } catch { /* gizli pencerede yalnızca bu oturum boyunca kalır */ }
      return pair
    })().catch(error => { keyPairPromise = null; throw error })
  }
  return keyPairPromise
}

export function getDevicePublicKey() {
  if (!publicJwkPromise) {
    publicJwkPromise = getDeviceKeyPair()
      .then(pair => crypto.subtle.exportKey('jwk', pair.publicKey))
      .then(jwk => ({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }))
      .catch(error => { publicJwkPromise = null; throw error })
  }
  return publicJwkPromise
}

const toBase64Url = buffer => {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let index = 0; index < bytes.length; index++) binary += String.fromCharCode(bytes[index])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function tokenHash(token) {
  if (tokenHashes.has(token)) return tokenHashes.get(token)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  tokenHashes.set(token, hex)
  return hex
}

// method + yol + zaman + tek kullanımlık nonce + sha256(token) imzalanır
export async function createDeviceProof(method, path, token) {
  const pair = await getDeviceKeyPair()
  const time = Date.now()
  const nonce = toBase64Url(crypto.getRandomValues(new Uint8Array(24)))
  const data = `${String(method).toUpperCase()}\n${path}\n${time}\n${nonce}\n${await tokenHash(token)}`
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(data))
  return { time: String(time), nonce, signature: toBase64Url(signature) }
}

// Gerçek zamanlı bağlantı (Socket.IO) için imza
export async function createSocketProof(token) {
  const proof = await createDeviceProof('SOCKET', '/socket.io', token)
  return { proofTime: proof.time, proofNonce: proof.nonce, proof: proof.signature }
}

function apiOrigins() {
  const origins = new Set([window.location.origin])
  for (const base of [apiUrl(''), getSocketUrl()]) {
    try { if (base) origins.add(new URL(base, window.location.href).origin) } catch {}
  }
  return origins
}

let sessionInvalidHandled = false
function handleInvalidSession(code) {
  if (sessionInvalidHandled) return
  sessionInvalidHandled = true
  const reason = code === 'SESSION_UPGRADE_REQUIRED' ? 'upgrade' : 'device'
  try { sessionStorage.setItem('duckie-login-reason', reason) } catch {}
  window.dispatchEvent(new CustomEvent('duckie:login-reason', { detail: reason }))
  clearAuthSession()
  const target = `/login?reason=${encodeURIComponent(code === 'SESSION_UPGRADE_REQUIRED' ? 'upgrade' : 'device')}`
  if (!window.location.pathname.startsWith('/login')) window.location.replace(target)
}

// Tüm fetch çağrıları: Duckie API'sine giden oturumlu isteklere cihaz imzası eklenir,
// giriş isteklerine bu cihazın açık anahtarı eklenir.
export function installDeviceProofFetch() {
  if (typeof window === 'undefined' || window.__duckieProofFetch || !window.crypto?.subtle) return
  const originalFetch = window.fetch.bind(window)
  const origins = apiOrigins()
  window.__duckieProofFetch = true
  window.fetch = async (input, init = {}) => {
    const request = input instanceof Request ? input : null
    let url
    try { url = new URL(request ? request.url : String(input), window.location.href) } catch { return originalFetch(input, init) }
    if (!origins.has(url.origin)) return originalFetch(input, init)
    const method = String(init.method || request?.method || 'GET').toUpperCase()
    const headers = new Headers(init.headers || request?.headers || undefined)
    let nextInit = { ...init }

    if (method === 'POST' && LOGIN_PATHS.has(url.pathname) && typeof init.body === 'string') {
      try {
        const body = JSON.parse(init.body)
        body.deviceKey = await getDevicePublicKey()
        nextInit.body = JSON.stringify(body)
      } catch { /* JSON değilse dokunma */ }
    }

    const token = /^Bearer\s+(.+)$/i.exec(headers.get('authorization') || '')?.[1]
    if (token && token !== 'local-token') {
      const proof = await createDeviceProof(method, url.pathname + url.search, token)
      headers.set('x-duckie-proof', proof.signature)
      headers.set('x-duckie-proof-time', proof.time)
      headers.set('x-duckie-proof-nonce', proof.nonce)
      nextInit.headers = headers
    }

    const response = await originalFetch(request ? new Request(request, nextInit) : input, nextInit)
    if (response.status === 401 && token) {
      // Yalnızca şu anki oturumun anahtarı reddedildiyse çıkış yap (hesap değiştirme denemeleri etkilemez)
      response.clone().json().then(result => { if (INVALID_CODES.has(result?.code) && token === getAuthToken()) handleInvalidSession(result.code) }).catch(() => {})
    }
    return response
  }
  // Anahtarı önceden hazırla (ilk istek beklemesin)
  getDeviceKeyPair().catch(() => {})
}
