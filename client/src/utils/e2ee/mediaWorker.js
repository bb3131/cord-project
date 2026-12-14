// Medya karelerini şifreleyen/çözen işçi. Bütün dönüşümler (her bağlantının her verici/alıcısı) bu tek işçide
// çalışır; gönderici sayacı anahtar başına tek yerde artar. Ana iş parçacığı yalnızca anahtar ve eş durumu yollar.
import { KeyRing, codecOf, decryptFrame, encryptFrame, importFrameKey, looksEncrypted } from './frame.js'

let send = null // { epoch, key, counter }
const peers = new Map() // userId -> { enabled, ring, waiters }
const stats = { encrypted: 0, decrypted: 0, passthrough: 0, dropped: 0, missingKey: 0, authFailed: 0, cryptoMs: 0, byCodec: {} }
const KEY_WAIT_MS = 1500

const peer = id => {
  if (!peers.has(id)) peers.set(id, { enabled: false, ring: new KeyRing(), waiters: new Set() })
  return peers.get(id)
}
const wake = target => { for (const resolve of target.waiters) resolve(); target.waiters.clear() }

self.onmessage = async ({ data: message }) => {
  switch (message?.type) {
    case 'send-key': {
      const key = await importFrameKey(message.raw)
      if (!send || message.epoch > send.epoch) send = { epoch: message.epoch, key, counter: 0 }
      return
    }
    case 'peer': peer(message.peerId).enabled = Boolean(message.enabled); return
    case 'peer-key': {
      // Önce içe aktar, sonra eşi bul: arada gelen 'forget' eski nesneye anahtar eklenmesine yol açmasın
      const key = await importFrameKey(message.raw)
      const target = peer(message.peerId)
      if (target.ring.add(message.epoch, key)) wake(target)
      return
    }
    case 'forget': { const target = peers.get(message.peerId); peers.delete(message.peerId); if (target) wake(target); return }
    case 'reset': send = null; for (const target of peers.values()) wake(target); peers.clear(); return
    case 'stream': pipe(message.readable, message.writable, message.options); return
    case 'probe-stats': self.postMessage({ type: 'probe-stats', id: message.id, counts: probes.get(message.probe) || {} }); probes.delete(message.done); return
    case 'stats': self.postMessage({ type: 'stats', id: message.id, stats: { ...stats, sendEpoch: send?.epoch ?? null, peers: [...peers].map(([id, item]) => ({ id, enabled: item.enabled, epochs: item.ring.size, latest: item.ring.latest })) } }); return
    default:
  }
}
// RTCRtpScriptTransform (Safari, Firefox, yeni Chromium)
self.onrtctransform = event => pipe(event.transformer.readable, event.transformer.writable, event.transformer.options)

// Kopyasız: dizi tamponun tamamını kaplıyorsa tampon doğrudan kareye verilir
const own = bytes => (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer)
const count = codec => { stats.byCodec[codec] = (stats.byCodec[codec] || 0) + 1 }

// Yol denemesi (media.js detectTransformMode): gönderen kareye işaret baytı ekler, alan işareti doğrulayıp siler.
// Kareler gerçekten bu işçiden geçiyorsa iki yönde de "ok" sayılır; tarayıcı dönüşümü atlıyorsa sayılmaz.
const PROBE_TAG = 0xa7
const probes = new Map()
function probePipe(readable, writable, { probe, side, dir }) {
  const counts = probes.get(probe) || {}
  probes.set(probe, counts)
  const add = key => { counts[key] = (counts[key] || 0) + 1 }
  readable.pipeThrough(new TransformStream({
    transform(frame, controller) {
      const data = new Uint8Array(frame.data)
      if (dir === 'send') {
        const out = new Uint8Array(data.length + 1)
        out[0] = PROBE_TAG; out.set(data, 1)
        frame.data = out.buffer
        add(`${side}-send`)
      } else if (data[0] === PROBE_TAG) { frame.data = data.slice(1).buffer; add(`${side}-recv-ok`) } else add(`${side}-recv-raw`)
      controller.enqueue(frame)
    },
  })).pipeTo(writable).catch(() => {})
}

function pipe(readable, writable, options) {
  if (options?.probe) { probePipe(readable, writable, options); return }
  const { peerId, dir, kind } = options
  let waitUntil = 0
  const transform = dir === 'send'
    ? async (frame, controller) => {
      if (!peers.get(peerId)?.enabled) { stats.passthrough++; controller.enqueue(frame); return }
      if (!send) { stats.dropped++; return }
      const { key, epoch } = send
      const counter = send.counter++
      const started = performance.now()
      const codec = codecOf(kind, frame.getMetadata?.().mimeType, new Uint8Array(frame.data))
      frame.data = own(await encryptFrame(new Uint8Array(frame.data), codec, key, epoch, counter))
      stats.cryptoMs += performance.now() - started
      stats.encrypted++; count(codec)
      controller.enqueue(frame)
    }
    : async (frame, controller) => {
      const source = peers.get(peerId)
      const data = new Uint8Array(frame.data)
      const codec = codecOf(kind, frame.getMetadata?.().mimeType, data)
      if (!source?.enabled) {
        // Karşı taraf hâlâ şifreli gönderiyor olabilir (bu taraf onu şifresiz saydı ya da unuttu). Şifreli kare
        // çözücüye giderse kulak tırmalayan cızırtı olur: açılabiliyorsa açılır, açılamıyorsa atılır.
        if (!looksEncrypted(data, codec)) { stats.passthrough++; controller.enqueue(frame); return }
        const opened = source?.ring.size ? await decryptFrame(data, codec, epoch => source.ring.get(epoch)) : null
        if (!opened?.data) { stats.dropped++; return }
        frame.data = own(opened.data)
        stats.decrypted++; count(codec)
        controller.enqueue(frame)
        return
      }
      const started = performance.now()
      let result = await decryptFrame(data, codec, epoch => source.ring.get(epoch))
      // Görüşmenin başında anahtar karelerden kısa süre sonra gelebilir: ilk anahtar kareyi kaybetmemek için bekle
      if (result?.missing != null && !source.ring.size) {
        waitUntil ||= Date.now() + KEY_WAIT_MS
        const left = waitUntil - Date.now()
        if (left > 0) {
          await new Promise(resolve => { source.waiters.add(resolve); setTimeout(resolve, left) })
          result = await decryptFrame(data, codec, epoch => source.ring.get(epoch))
        }
      }
      stats.cryptoMs += performance.now() - started
      if (result?.missing != null) { stats.missingKey++; return }
      if (!result) { stats.authFailed++; return }
      frame.data = own(result.data)
      stats.decrypted++; count(codec)
      controller.enqueue(frame)
    }
  readable.pipeThrough(new TransformStream({ transform })).pipeTo(writable).catch(() => {})
}
