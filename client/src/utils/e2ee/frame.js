// Ses ve görüntü karelerinin uçtan uca şifrelenmesi (SFrame / DAVE benzeri). Saf WebCrypto; DOM yok.
// Hem medya işçisi (mediaWorker.js) hem Node testleri (media.test.mjs) bu dosyayı kullanır.
//
// Kare biçimi (AES-GCM-128, 16 bayt etiket):
//   Ses (Opus) ve genel:  header(6) | şifreli yük | etiket(16)
//   VP8:                  açık VP8 başlığı (anahtar karede 10, ara karede 3 bayt) | header | şifreli | etiket
//   H.264 (Annex B):      her NAL için başlangıç kodu + NAL başlığı (+ dilimde pps_id'ye kadar dilim başlığı) açık;
//                         geri kalanı şifreli ve öykünme önleme (00 00 0x -> 00 00 03 0x) ile kaçışlı, sonuna 0x80.
//                         SPS/PPS/AUD gibi parametre NAL'leri açık kalır. Etiket + header son şifreli NAL'in sonundadır.
// header = [MAGIC, epoch & 0xff, sayaç (u32, büyük uç)]. IV = 8 sıfır bayt | sayaç. Her gönderici anahtarı yeni ve
// rastgeledir, sayaç anahtar başına tek işçide artar; böylece (anahtar, IV) çifti hiç tekrarlanmaz.

export const MAGIC = 0xd5
export const HEADER_BYTES = 6
export const TAG_BYTES = 16
export const KEY_BYTES = 16
const NAL_END = 0x80
const subtle = () => globalThis.crypto.subtle

export const importFrameKey = raw => subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
export const generateFrameKeyBytes = () => globalThis.crypto.getRandomValues(new Uint8Array(KEY_BYTES))

const iv = new Uint8Array(12)
const ivView = new DataView(iv.buffer)
const setIv = counter => { ivView.setUint32(8, counter >>> 0) }

function writeHeader(out, offset, epoch, counter) {
  out[offset] = MAGIC
  out[offset + 1] = epoch & 0xff
  new DataView(out.buffer, out.byteOffset + offset + 2, 4).setUint32(0, counter >>> 0)
}
const readCounter = (data, offset) => new DataView(data.buffer, data.byteOffset + offset + 2, 4).getUint32(0)

// 'opus' | 'vp8' | 'h264' | 'generic'. mimeType kare metadatasından gelir; yoksa bayt yapısından anlaşılır.
export function codecOf(kind, mimeType, data) {
  if (kind === 'audio') return 'opus'
  const mime = String(mimeType || '').toLowerCase()
  if (mime.endsWith('/h264')) return 'h264'
  if (mime.endsWith('/vp8')) return 'vp8'
  if (mime) return 'generic'
  return data.length > 3 && data[0] === 0 && data[1] === 0 && (data[2] === 1 || (data[2] === 0 && data[3] === 1)) ? 'h264' : 'vp8'
}

// VP8 kare etiketinin 0. biti 0 ise anahtar karedir (RFC 6386 9.1)
export const vp8ClearBytes = data => (data.length ? Math.min(data.length, (data[0] & 1) === 0 ? 10 : 3) : 0)

// ------------------------------------------------------------------ Ses, VP8 ve genel
async function encryptSimple(data, clear, key, epoch, counter) {
  const out = new Uint8Array(clear + HEADER_BYTES + data.length - clear + TAG_BYTES)
  out.set(data.subarray(0, clear))
  writeHeader(out, clear, epoch, counter)
  setIv(counter)
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: out.subarray(0, clear + HEADER_BYTES) }, key, data.subarray(clear))
  out.set(new Uint8Array(ct), clear + HEADER_BYTES)
  return out
}
async function decryptSimple(data, clear, keyFor) {
  if (data.length < clear + HEADER_BYTES + TAG_BYTES || data[clear] !== MAGIC) return null
  const epoch = data[clear + 1]
  const key = keyFor(epoch)
  if (!key) return { missing: epoch }
  setIv(readCounter(data, clear))
  let pt
  try { pt = await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: data.subarray(0, clear + HEADER_BYTES) }, key, data.subarray(clear + HEADER_BYTES)) } catch { return null }
  const out = new Uint8Array(clear + pt.byteLength)
  out.set(data.subarray(0, clear))
  out.set(new Uint8Array(pt), clear)
  return { data: out, epoch }
}

// Kare şifreli biçimde mi (başlık baytı yerinde mi)? H.264 için false: bozuk görüntü karesini çözücü kendisi atar.
// Opus'ta 0xd5 TOC baytı yalnızca 10 ms'lik CELT SWB karede olur; WebRTC 20 ms kullandığı için düz ses karışmaz.
export function looksEncrypted(data, codec) {
  if (codec === 'h264') return false
  const clear = codec === 'vp8' ? vp8ClearBytes(data) : 0
  return data.length >= clear + HEADER_BYTES + TAG_BYTES && data[clear] === MAGIC
}

// ------------------------------------------------------------------ H.264
// Annex B NAL birimleri: { start: başlangıç kodunun ilk baytı, hdr: NAL başlığı, end }
export function nalUnits(data) {
  const units = []
  let i = 0, current = null
  while (i + 2 < data.length) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) {
      const start = i > 0 && data[i - 1] === 0 ? i - 1 : i
      if (current) current.end = start
      current = { start, hdr: i + 3, end: data.length }
      units.push(current)
      i += 3
    } else i++
  }
  return units.filter(unit => unit.end > unit.hdr)
}

// Açık bırakılacak bayt sayısı (NAL başlığı dahil). Dilimlerde (1, 5) first_mb_in_slice, slice_type ve
// pic_parameter_set_id okunur: alıcıdaki H.264 ayrıştırıcısı IDR için pps_id'yi bulamazsa kareyi atar.
export function nalClearBytes(nal) {
  const type = nal[0] & 0x1f
  if (type < 1 || type > 6) return nal.length
  if (type !== 1 && type !== 5) return Math.min(1, nal.length)
  let pos = 1, bit = 0, zeros = 0
  const readBit = () => {
    if (bit === 0 && zeros >= 2 && nal[pos] === 3) { pos++; zeros = 0 }
    if (pos >= nal.length) throw new RangeError('short')
    const value = (nal[pos] >> (7 - bit)) & 1
    if (++bit === 8) { bit = 0; zeros = nal[pos] === 0 ? zeros + 1 : 0; pos++ }
    return value
  }
  const ue = () => {
    let leading = 0
    while (readBit() === 0) if (++leading > 31) throw new RangeError('ue')
    let value = 0
    for (let k = 0; k < leading; k++) value = value * 2 + readBit()
    return value
  }
  try { ue(); ue(); ue() } catch { return nal.length }
  return Math.min(nal.length, bit ? pos + 1 : pos)
}

const trailingZeros = (data, from, to) => { let n = 0; for (let k = to - 1; k >= from && data[k] === 0 && n < 2; k--) n++; return n }

// 00 00 ardından 00-03 gelirse araya 03 girer; şifreli metin başlangıç kodu taklit etmez
export function escapeInto(out, offset, src, zeros = 0) {
  for (let k = 0; k < src.length; k++) {
    const byte = src[k]
    if (zeros >= 2 && byte <= 3) { out[offset++] = 3; zeros = 0 }
    out[offset++] = byte
    zeros = byte === 0 ? zeros + 1 : 0
  }
  return offset
}
export function unescape(src, zeros = 0) {
  const out = new Uint8Array(src.length)
  let n = 0
  for (let k = 0; k < src.length; k++) {
    const byte = src[k]
    if (zeros >= 2 && byte === 3) { zeros = 0; continue }
    out[n++] = byte
    zeros = byte === 0 ? zeros + 1 : 0
  }
  return out.subarray(0, n)
}

function h264Parts(data) {
  return nalUnits(data).map(unit => ({ ...unit, clear: unit.hdr + nalClearBytes(data.subarray(unit.hdr, unit.end)) }))
}
function aadFor(data, encrypted, header) {
  const aad = new Uint8Array(HEADER_BYTES + encrypted.reduce((sum, part) => sum + part.clear - part.hdr, 0))
  aad.set(header)
  let offset = HEADER_BYTES
  for (const part of encrypted) { aad.set(data.subarray(part.hdr, part.clear), offset); offset += part.clear - part.hdr }
  return aad
}

async function encryptH264(data, key, epoch, counter) {
  const parts = h264Parts(data)
  const encrypted = parts.filter(part => part.clear < part.end)
  if (!encrypted.length) return data // yalnızca parametre NAL'leri: korunacak içerik yok
  const header = new Uint8Array(HEADER_BYTES)
  writeHeader(header, 0, epoch, counter)
  const plain = new Uint8Array(encrypted.reduce((sum, part) => sum + part.end - part.clear, 0))
  let offset = 0
  for (const part of encrypted) { plain.set(data.subarray(part.clear, part.end), offset); offset += part.end - part.clear }
  setIv(counter)
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aadFor(data, encrypted, header) }, key, plain))
  // En kötü kaçış her 3 baytta bir 03 ekler
  const out = new Uint8Array(data.length + Math.ceil((ct.length + HEADER_BYTES) / 2) + parts.length + 8)
  let o = 0, c = 0
  const last = encrypted[encrypted.length - 1]
  for (const part of parts) {
    out.set(data.subarray(part.start, part.clear), o); o += part.clear - part.start
    if (part.clear >= part.end) continue
    const length = part === last ? ct.length - c : part.end - part.clear
    const zeros = trailingZeros(data, part.hdr, part.clear)
    if (part === last) {
      const tail = new Uint8Array(length + HEADER_BYTES)
      tail.set(ct.subarray(c)); tail.set(header, length)
      o = escapeInto(out, o, tail, zeros)
    } else o = escapeInto(out, o, ct.subarray(c, c + length), zeros)
    c += length
    out[o++] = NAL_END
  }
  return out.slice(0, o)
}

async function decryptH264(data, keyFor) {
  const parts = h264Parts(data)
  const encrypted = parts.filter(part => part.clear < part.end)
  // Gönderici her karede en az bir dilimi şifreler; şifresiz kare (ör. bozulmuş başlangıç kodu) kabul edilmez
  if (!encrypted.length) return null
  const bodies = []
  for (const part of encrypted) {
    if (data[part.end - 1] !== NAL_END) return null
    bodies.push(unescape(data.subarray(part.clear, part.end - 1), trailingZeros(data, part.hdr, part.clear)))
  }
  const lastBody = bodies[bodies.length - 1]
  if (lastBody.length < HEADER_BYTES + TAG_BYTES) return null
  const header = lastBody.subarray(lastBody.length - HEADER_BYTES)
  if (header[0] !== MAGIC) return null
  const epoch = header[1]
  const key = keyFor(epoch)
  if (!key) return { missing: epoch }
  bodies[bodies.length - 1] = lastBody.subarray(0, lastBody.length - HEADER_BYTES)
  const ct = new Uint8Array(bodies.reduce((sum, body) => sum + body.length, 0))
  let offset = 0
  for (const body of bodies) { ct.set(body, offset); offset += body.length }
  setIv(readCounter(header, 0))
  let pt
  try { pt = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: aadFor(data, encrypted, header) }, key, ct)) } catch { return null }
  const out = new Uint8Array(data.length)
  let o = 0, p = 0
  for (const part of parts) {
    out.set(data.subarray(part.start, part.clear), o); o += part.clear - part.start
    if (part.clear >= part.end) continue
    const length = encrypted.indexOf(part) === encrypted.length - 1 ? pt.length - p : bodies[encrypted.indexOf(part)].length
    out.set(pt.subarray(p, p + length), o); o += length; p += length
  }
  return { data: out.subarray(0, o), epoch }
}

// encryptFrame(data, codec, key, epoch, counter) -> Uint8Array
export function encryptFrame(data, codec, key, epoch, counter) {
  if (codec === 'h264') return encryptH264(data, key, epoch, counter)
  return encryptSimple(data, codec === 'vp8' ? vp8ClearBytes(data) : 0, key, epoch, counter)
}
// decryptFrame(data, codec, keyFor(epochByte) -> CryptoKey | null) -> { data, epoch } | { missing } | null (bozuk / sahte)
export function decryptFrame(data, codec, keyFor) {
  if (codec === 'h264') return decryptH264(data, keyFor)
  return decryptSimple(data, codec === 'vp8' ? vp8ClearBytes(data) : 0, keyFor)
}

// ------------------------------------------------------------------ Anahtar halkası (bir göndericinin anahtarları)
// Yeni epoch gelince eskisi graceMs boyunca (yoldaki kareler için) tutulur, sonra silinir. Eski ya da aynı epoch reddedilir.
export class KeyRing {
  constructor({ graceMs = 10_000 } = {}) { this.graceMs = graceMs; this.keys = new Map(); this.latest = -1 }
  add(epoch, key, now = Date.now()) {
    if (!Number.isSafeInteger(epoch) || epoch <= this.latest) return false
    for (const entry of this.keys.values()) entry.supersededAt ??= now
    this.keys.set(epoch & 0xff, { epoch, key, supersededAt: null })
    this.latest = epoch
    this.prune(now)
    return true
  }
  get(epochByte, now = Date.now()) {
    const entry = this.keys.get(epochByte)
    if (!entry) return null
    if (entry.supersededAt != null && now - entry.supersededAt > this.graceMs) { this.keys.delete(epochByte); return null }
    return entry.key
  }
  prune(now = Date.now()) {
    for (const [byte, entry] of this.keys) if (entry.supersededAt != null && now - entry.supersededAt > this.graceMs) this.keys.delete(byte)
  }
  get size() { return this.keys.size }
}
