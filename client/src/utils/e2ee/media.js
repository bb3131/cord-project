// Sesli görüşme ve yayınlarda uçtan uca şifreleme (Discord DAVE benzeri). Ses motoru (voiceEngine.js) bunu kullanır.
// 1) İmzalı DTLS: her teklif/cevap hesap imza anahtarıyla imzalanır (rtcAuth.js); alıcı sabitlenmiş (TOFU) anahtarla
//    doğrular, SDP'deki parmak izi imzalıyla aynı değilse o kişiye bağlanmaz.
// 2) Kare şifreleme: her göndericinin kendi AES-GCM-128 anahtarı vardır; odadaki kişilere sealFor ile mühürlenip
//    sinyal kanalından gider. Katılan/ayrılan olunca anahtar yenilenir. Kareler işçide şifrelenir (mediaWorker.js).
// Eski istemci veya anahtarı kilitli kişi: imza yoksa bağlanılır ama "doğrulanmadı" gösterilir, kareler şifrelenmez.
import * as e2ee from './index.js'
import { generateFrameKeyBytes } from './frame.js'
import { checkAuth, createAuth, decodeMediaKey, encodeMediaKey } from './rtcAuth.js'

const KEY_SWITCH_MS = 1000

let sendSignal = async () => {}
let toast = () => {}
let nameOf = id => id
let notify = () => {}
let worker = null
let session = null

export function configureMediaE2ee(options = {}) {
  if (options.send) sendSignal = options.send
  if (options.toast) toast = options.toast
  if (options.nameOf) nameOf = options.nameOf
  if (options.onChange) notify = options.onChange
}

const flag = name => { try { return localStorage.getItem(name) } catch { return null } }
const scriptTransform = () => typeof RTCRtpScriptTransform === 'function' && flag('duckie:e2ee-transform') !== 'legacy'
export const frameTransformSupported = () => typeof Worker === 'function' && typeof RTCRtpSender === 'function' &&
  (scriptTransform() || typeof RTCRtpSender.prototype.createEncodedStreams === 'function')

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./mediaWorker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => { if (data?.type === 'stats') statsWaiters.get(data.id)?.(data.stats) }
  }
  return worker
}
const post = message => { if (session?.fe) getWorker().postMessage(message) }

// Oturum başında: kimlik açık mı, kare şifreleme kullanılabilir mi. Görüşme boyunca değişmez.
export async function beginMediaE2ee({ selfId, room }) {
  const identity = await e2ee.getIdentity().catch(() => null)
  const fe = Boolean(identity) && frameTransformSupported() && flag('duckie:frame-e2ee') !== 'off'
  session = { selfId: String(selfId), room: String(room), signing: Boolean(identity), kv: identity?.keyVersion, fe, peers: new Map(), refused: new Map(), authed: new Set(), nonces: new Set(), epoch: 0, latest: null }
  if (fe) {
    getWorker().postMessage({ type: 'reset' })
    activate(newKey())
  }
  exposeDebug()
  return { fe, signing: session.signing }
}
export function endMediaE2ee() {
  if (session?.fe) worker?.postMessage({ type: 'reset' })
  session = null
}

// createEncodedStreams yolu bağlantı kurulurken bu bayrağı ister
export const mediaRtcConfig = () => (session?.fe && !scriptTransform() ? { encodedInsertableStreams: true } : {})

const attached = new WeakSet()
// Bağlantıdaki tüm verici ve alıcılara dönüşüm ekler (bir kez). Şifreleme kararı işçide kişi başına verilir.
export function attachMediaTransforms(pc, peerId) {
  if (!session?.fe) return
  for (const transceiver of pc.getTransceivers()) {
    const kind = transceiver.receiver?.track?.kind
    if (!kind) continue
    attachOne(transceiver.sender, { peerId: String(peerId), dir: 'send', kind })
    attachOne(transceiver.receiver, { peerId: String(peerId), dir: 'recv', kind })
  }
}
function attachOne(endpoint, options) {
  if (!endpoint || attached.has(endpoint)) return
  attached.add(endpoint)
  try {
    if (scriptTransform()) endpoint.transform = new RTCRtpScriptTransform(getWorker(), options)
    else {
      const { readable, writable } = endpoint.createEncodedStreams()
      getWorker().postMessage({ type: 'stream', readable, writable, options }, [readable, writable])
    }
  } catch (error) { console.warn('[e2ee] medya dönüşümü eklenemedi:', error?.message || error) }
}

// ------------------------------------------------------------------ Gönderici anahtarları
function newKey() { session.epoch += 1; session.latest = { epoch: session.epoch, raw: generateFrameKeyBytes() }; return session.latest }
function activate(key) { post({ type: 'send-key', epoch: key.epoch, raw: key.raw }) }

async function deliver(peerId, key) {
  const entry = session?.peers.get(peerId)
  if (!entry?.fe || entry.deliveredEpoch >= key.epoch) return
  entry.deliveredEpoch = key.epoch
  const current = session
  try {
    const envelope = await e2ee.sealFor([peerId], encodeMediaKey({ room: current.room, to: peerId, epoch: key.epoch, key: key.raw }))
    if (session === current) await sendSignal(peerId, { mediaKey: envelope })
  } catch (error) {
    if (entry.deliveredEpoch === key.epoch) entry.deliveredEpoch = -1
    console.warn('[e2ee] medya anahtarı gönderilemedi:', error?.message || error)
  }
}

// Biri katıldı/ayrıldı: yeni anahtar herkese gider, kısa süre sonra kullanılmaya başlar (DAVE gibi):
// ayrılan sonraki kareleri, katılan önceki kareleri açamaz.
export function rotateMediaKey() {
  if (!session?.fe) return
  const next = newKey()
  for (const [peerId, entry] of session.peers) if (entry.fe) deliver(peerId, next)
  const current = session
  setTimeout(() => { if (session === current && current.latest === next) activate(next) }, KEY_SWITCH_MS)
}

export async function receiveMediaKey(peerId, envelope) {
  const id = String(peerId), current = session
  if (!current?.fe || current.refused.has(id)) return
  const opened = await e2ee.open(envelope).catch(() => null)
  if (!opened || String(opened.senderId) !== id || session !== current) return
  const message = decodeMediaKey(opened.plaintext, { room: current.room, to: current.selfId })
  if (message) post({ type: 'peer-key', peerId: id, epoch: message.epoch, raw: message.key })
}

// ------------------------------------------------------------------ İmzalı DTLS
export async function signMediaDescription(peerId, description) {
  if (!session?.signing) return null
  try { return await createAuth({ sign: e2ee.sign, kv: session.kv, from: session.selfId, to: String(peerId), room: session.room, description, fe: session.fe }) }
  catch (error) { console.warn('[e2ee] bağlantı imzalanamadı:', error?.message || error); return null }
}

const entryOf = id => {
  if (!session.peers.has(id)) session.peers.set(id, { state: 'pending', fe: false, authSeen: false, deliveredEpoch: -1, reason: null })
  return session.peers.get(id)
}
function setState(id, state, fe, reason = null) {
  const entry = entryOf(id)
  Object.assign(entry, { state, fe, reason })
  post({ type: 'peer', peerId: id, enabled: fe })
  notify()
}
const REFUSAL_TEXT = {
  'key-changed': name => `${name} kullanıcısının güvenlik anahtarı değişti. Güvenlik kodunu başka bir yoldan karşılaştırıp yeni anahtarı onaylayana kadar bu kişiyle ses bağlantısı kurulmadı.`,
  default: name => `${name} ile ses bağlantısı kurulmadı: bağlantı bilgisinin imzası doğrulanamadı. Sunucu ya da ağdaki biri araya girmeye çalışıyor olabilir (ortadaki adam saldırısı). Bu kişinin sesi ve yayını kapatıldı.`,
}
function refuse(id, reason) {
  const first = !session.refused.has(id)
  session.refused.set(id, reason)
  setState(id, 'mitm', false, reason)
  post({ type: 'forget', peerId: id })
  if (first) toast((REFUSAL_TEXT[reason] || REFUSAL_TEXT.default)(nameOf(id) || 'Bir katılımcı'))
  return false
}

// Uzak teklif/cevap uygulanmadan önce çağrılır. false: bu kişiye bağlanma.
export async function verifyMediaDescription(peerId, description, auth) {
  const current = session
  if (!current) return true
  const id = String(peerId)
  if (current.refused.has(id)) return false
  const entry = entryOf(id)
  if (!auth) {
    // Aynı görüşmede imzalı gelmiş kişinin imzasız teklifi: sunucu imzayı silmiş olabilir
    if (entry.authSeen) return refuse(id, 'downgrade')
    setState(id, 'plain', false, 'no-auth')
    return true
  }
  const bundle = await e2ee.fetchPublicBundle(id).catch(() => undefined)
  if (session !== current) return false
  if (bundle === undefined) {
    // Görüşme ortasında anahtar sunucusuna geçici olarak ulaşılamadı: bu kişi bu görüşmede zaten doğrulandı.
    // Şifresize düşürmek, karşı taraf şifreli göndermeyi sürdürürken iki yönde cızırtıya yol açıyordu.
    // Kareler mühürlü anahtarlarla şifreli kalır; durum korunur.
    if (entry.authSeen || current.authed.has(id)) {
      const fe = current.fe && auth.fe === true
      setState(id, entry.state === 'verified' ? 'verified' : 'encrypted', fe)
      if (fe && current.latest) deliver(id, current.latest)
      return true
    }
    setState(id, 'plain', false, 'unverifiable')
    return true
  }
  if (!bundle) return refuse(id, 'no-keys')
  if (bundle.changed) return refuse(id, 'key-changed')
  const result = await checkAuth({
    verify: async (from, bytes, signature, version) => (await e2ee.verifyPinned(from, bytes, signature, { version })).ok,
    from: id, to: current.selfId, room: current.room, description, auth,
    seenNonce: nonce => { const key = `${id}:${nonce}`; if (current.nonces.has(key)) return true; current.nonces.add(key); return false },
  })
  if (session !== current) return false
  if (!result.ok) return refuse(id, result.reason)
  entry.authSeen = true
  current.authed.add(id)
  const fe = current.fe && auth.fe === true
  setState(id, bundle.verified ? 'verified' : 'encrypted', fe)
  if (fe && current.latest) deliver(id, current.latest)
  return true
}

export const isMediaPeerRefused = peerId => Boolean(session?.refused.has(String(peerId)))
// Bağlantı kapandı (yeniden kurulacak olabilir): anahtarlar unutulur, yeni el sıkışmada yeniden gelir
export function forgetMediaPeer(peerId) {
  const id = String(peerId)
  if (!session?.peers.has(id)) return
  session.peers.delete(id)
  post({ type: 'forget', peerId: id })
  notify()
}
// Kişi odadan ayrıldı: reddetme kaydı da silinir (yeniden katılınca baştan doğrulanır)
export function mediaPeerLeft(peerId) {
  session?.refused.delete(String(peerId))
  session?.authed.delete(String(peerId))
  forgetMediaPeer(peerId)
}
// Kullanıcı anahtar değişikliğini onayladı
export async function acceptMediaPeerKey(peerId) {
  await e2ee.acceptKeyChange(peerId)
  mediaPeerLeft(peerId)
}

// Arayüz için: kişi -> { state: 'pending' | 'plain' | 'encrypted' | 'verified' | 'mitm', frames, reason }
export function mediaSecurity() {
  const out = new Map()
  for (const [id, entry] of session?.peers || []) out.set(id, { state: entry.state, frames: entry.fe, reason: entry.reason })
  for (const [id, reason] of session?.refused || []) out.set(id, { state: 'mitm', frames: false, reason })
  return out
}
export const mediaSessionInfo = () => (session ? { frames: session.fe, signing: session.signing } : null)

// Doğrulama durumunu yeniden okumak için (güvenlik kodu "doğrulandı" işaretlenince)
export async function refreshMediaVerification(peerId) {
  const id = String(peerId), entry = session?.peers.get(id)
  if (!entry || !['encrypted', 'verified'].includes(entry.state)) return
  const bundle = await e2ee.fetchPublicBundle(id, { force: true }).catch(() => null)
  if (bundle && !bundle.changed && session?.peers.get(id) === entry) { entry.state = bundle.verified ? 'verified' : 'encrypted'; notify() }
}

e2ee.onKeysChange(detail => { if (detail?.type === 'pin-changed' && detail.userId) refreshMediaVerification(detail.userId) })

// ------------------------------------------------------------------ Tanı (localStorage 'duckie:debug-e2ee')
const statsWaiters = new Map()
let statsId = 0
export function mediaE2eeStats() {
  if (!worker) return Promise.resolve(null)
  const id = ++statsId
  return new Promise(resolve => {
    statsWaiters.set(id, value => { statsWaiters.delete(id); resolve(value) })
    worker.postMessage({ type: 'stats', id })
    setTimeout(() => { if (statsWaiters.delete(id)) resolve(null) }, 2000)
  })
}
function exposeDebug() {
  if (typeof window === 'undefined' || !flag('duckie:debug-e2ee')) return
  window.__duckieMediaE2ee = { stats: mediaE2eeStats, security: () => Object.fromEntries(mediaSecurity()), session: mediaSessionInfo }
}
