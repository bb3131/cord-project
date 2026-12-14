// Çalıştır: node --test client/src/utils/e2ee/   (Node 20+, globalThis.crypto.subtle)
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateIdentityKeys, signBytes, verifyBytes } from './core.js'
import { KeyRing, decryptFrame, encryptFrame, escapeInto, generateFrameKeyBytes, importFrameKey, looksEncrypted, nalClearBytes, nalUnits, unescape, vp8ClearBytes, codecOf } from './frame.js'
import { checkAuth, createAuth, decodeMediaKey, encodeMediaKey, sdpFingerprints } from './rtcAuth.js'

const SDP = (fp = 'AB:CD:EF:01:23') => `v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=fingerprint:sha-256 ${fp}\r\na=setup:actpass\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=fingerprint:sha-256 ${fp}\r\n`

async function signer() {
  const keys = await generateIdentityKeys()
  return { keys, sign: bytes => signBytes(keys.signPrivate, bytes), verify: (_id, bytes, sig) => verifyBytes(keys.publicBundle.sign, bytes, sig) }
}

test('DTLS parmak izi imzası doğrulanır; değiştirilen parmak izi, oda veya imza reddedilir', async () => {
  const alice = await signer(), mallory = await signer()
  const description = { type: 'offer', sdp: SDP() }
  assert.deepEqual(sdpFingerprints(description.sdp), ['sha-256 ab:cd:ef:01:23'])
  const auth = await createAuth({ sign: alice.sign, kv: 1, from: 'alice', to: 'bob', room: 'voice:s:c', description, fe: true })
  const base = { verify: alice.verify, from: 'alice', to: 'bob', room: 'voice:s:c', auth }
  assert.deepEqual(await checkAuth({ ...base, description }), { ok: true })
  // Sunucu SDP'deki parmak izini kendi sertifikasıyla değiştirir
  const tampered = { type: 'offer', sdp: SDP('99:99:99:99:99') }
  assert.equal((await checkAuth({ ...base, description: tampered })).reason, 'fingerprint-mismatch')
  // ...ve imzalı listeyi de değiştirir: imza tutmaz
  assert.equal((await checkAuth({ ...base, description: tampered, auth: { ...auth, fp: sdpFingerprints(tampered.sdp) } })).reason, 'bad-signature')
  // Kendi anahtarıyla yeniden imzalar: alıcı Alice'in sabitlenmiş anahtarıyla doğrular
  const forged = await createAuth({ sign: mallory.sign, kv: 1, from: 'alice', to: 'bob', room: 'voice:s:c', description: tampered, fe: true })
  assert.equal((await checkAuth({ ...base, description: tampered, auth: forged })).reason, 'bad-signature')
  // Başka odaya / başka alıcıya / cevap olarak yeniden oynatma
  assert.equal((await checkAuth({ ...base, room: 'voice:s:other', description })).reason, 'bad-signature')
  assert.equal((await checkAuth({ ...base, to: 'carol', description })).reason, 'bad-signature')
  assert.equal((await checkAuth({ ...base, description: { ...description, type: 'answer' } })).reason, 'bad-signature')
  // Yetenek bayrağı imzalı: sunucu fe'yi kapatamaz
  assert.equal((await checkAuth({ ...base, description, auth: { ...auth, fe: false } })).reason, 'bad-signature')
  assert.equal((await checkAuth({ ...base, description, now: auth.ts + 11 * 60_000 })).reason, 'stale')
  assert.equal((await checkAuth({ ...base, description, seenNonce: () => true })).reason, 'replay')
  assert.equal((await checkAuth({ ...base, description, auth: null })).reason, 'malformed')
})

test('medya anahtarı mesajı oda ve alıcıya bağlıdır', () => {
  const key = generateFrameKeyBytes()
  const bytes = encodeMediaKey({ room: 'r', to: 'bob', epoch: 3, key })
  assert.deepEqual(decodeMediaKey(bytes, { room: 'r', to: 'bob' }), { epoch: 3, key })
  assert.equal(decodeMediaKey(bytes, { room: 'r2', to: 'bob' }), null)
  assert.equal(decodeMediaKey(bytes, { room: 'r', to: 'carol' }), null)
})

const random = n => globalThis.crypto.getRandomValues(new Uint8Array(n))
const keyFor = (key, epoch) => byte => (byte === (epoch & 0xff) ? key : null)

test('Opus karesi: tamamı şifreli, başlık ve etiket eklenir, bozulan kare açılmaz', async () => {
  const key = await importFrameKey(generateFrameKeyBytes())
  const frame = random(120)
  const out = await encryptFrame(frame, 'opus', key, 7, 1)
  assert.equal(out.length, frame.length + 6 + 16)
  assert.equal(out[0], 0xd5); assert.equal(out[1], 7)
  const back = await decryptFrame(out, 'opus', keyFor(key, 7))
  assert.deepEqual(back.data, frame)
  for (const index of [0, 1, 3, 10, out.length - 1]) {
    const bad = out.slice(); bad[index] ^= 1
    assert.ok(!(await decryptFrame(bad, 'opus', keyFor(key, 7)))?.data, `bayt ${index} değişince açılmamalı`)
  }
  assert.deepEqual(await decryptFrame(out, 'opus', () => null), { missing: 7 })
})

test('VP8 karesi: anahtar karede 10, ara karede 3 bayt açık kalır', async () => {
  const key = await importFrameKey(generateFrameKeyBytes())
  const keyframe = random(4000); keyframe[0] &= 0xfe; keyframe.set([0x9d, 0x01, 0x2a], 3)
  const delta = random(900); delta[0] |= 1
  assert.equal(vp8ClearBytes(keyframe), 10); assert.equal(vp8ClearBytes(delta), 3)
  for (const [frame, clear] of [[keyframe, 10], [delta, 3]]) {
    const out = await encryptFrame(frame, 'vp8', key, 1, 5)
    assert.deepEqual(out.subarray(0, clear), frame.subarray(0, clear))
    assert.notDeepEqual(out.subarray(clear + 6, clear + 30), frame.subarray(clear, clear + 24))
    assert.deepEqual((await decryptFrame(out, 'vp8', keyFor(key, 1))).data, frame)
    const bad = out.slice(); bad[1] ^= 0x10 // açık başlık da AAD ile korunur
    assert.equal(await decryptFrame(bad, 'vp8', keyFor(key, 1)), null)
  }
})

test('öykünme önleme kaçışı: çıktıda başlangıç kodu yok, geri dönüş birebir', () => {
  const samples = [new Uint8Array(64), Uint8Array.from([0, 0, 1, 0, 0, 0, 0, 0, 2, 0, 0, 3, 0, 0]), Uint8Array.from([0, 0]), random(5000)]
  for (let k = 0; k < 50; k++) { const s = random(300); for (let j = 0; j < 300; j += 7) s[j] = 0; samples.push(s) }
  for (const sample of samples) for (const zeros of [0, 1, 2]) {
    const out = new Uint8Array(sample.length * 2 + 4)
    const n = escapeInto(out, 0, sample, zeros)
    const escaped = out.subarray(0, n)
    // önceki açık baytlarla birlikte bakıldığında 00 00 0{0,1,2} oluşmaz
    const joined = Uint8Array.from([...new Array(zeros).fill(0), ...escaped, 0x80])
    for (let i = 0; i + 2 < joined.length; i++) assert.ok(!(joined[i] === 0 && joined[i + 1] === 0 && joined[i + 2] <= 2), `başlangıç kodu öykünmesi @${i}`)
    assert.deepEqual(unescape(escaped, zeros), sample)
  }
})

// Annex B H.264 örnek karesi: SPS, PPS, IDR dilimi (+ isteğe bağlı ikinci dilim)
function h264Frame({ idr = true, slices = 1, size = 3000, zeroRich = false } = {}) {
  const sps = [0, 0, 0, 1, 0x67, 0x42, 0xe0, 0x1f, 0x8d, 0x68, 0x0a, 0x03, 0xda]
  const pps = [0, 0, 0, 1, 0x68, 0xce, 0x3c, 0x80]
  const parts = idr ? [...sps, ...pps] : []
  for (let s = 0; s < slices; s++) {
    // first_mb_in_slice = s*40, slice_type = 7 (I) / 5 (P), pps_id = 0, ardından rastgele yük
    const body = random(size)
    if (zeroRich) for (let j = 0; j < size; j += 5) body[j] = 0
    for (let j = 0; j + 2 < size; j++) if (body[j] === 0 && body[j + 1] === 0 && body[j + 2] <= 3) body[j + 2] = 4 // geçerli RBSP (EPB'siz)
    const header = s === 0 ? [0x88, 0x80 | (body[0] & 0x7f)] : [0x02, 0x92, 0x30 | (body[0] & 0x0f)]
    parts.push(0, 0, 1, idr ? 0x65 : 0x41, ...header, ...body.subarray(1), 0x80)
  }
  return Uint8Array.from(parts)
}

test('H.264 dilim başlığı pps_id dahil açık kalır', () => {
  assert.equal(nalClearBytes(Uint8Array.from([0x65, 0x88, 0x80, 0x11, 0x22])), 3)
  assert.equal(nalClearBytes(Uint8Array.from([0x67, 1, 2, 3])), 4) // SPS tamamen açık
  assert.equal(nalClearBytes(Uint8Array.from([0x06, 1, 2, 3])), 1) // SEI: yalnız NAL başlığı
  assert.equal(nalClearBytes(Uint8Array.from([0x65])), 1)
})

test('H.264 karesi: SPS/PPS ve NAL başlıkları açık, yük şifreli, alıcıdaki 4 baytlık başlangıç kodu ve eklenen SPS/PPS ile açılır', async () => {
  const key = await importFrameKey(generateFrameKeyBytes())
  for (const options of [{}, { slices: 3 }, { idr: false, size: 600 }, { zeroRich: true, size: 8000 }, { slices: 2, size: 40 }]) {
    for (let round = 0; round < 20; round++) {
      const frame = h264Frame(options)
      const out = await encryptFrame(frame, 'h264', key, 2, round)
      const inUnits = nalUnits(frame), outUnits = nalUnits(out)
      assert.equal(outUnits.length, inUnits.length, 'şifreli metin başlangıç kodu öykünmemeli')
      for (let u = 0; u < inUnits.length; u++) assert.equal(out[outUnits[u].hdr], frame[inUnits[u].hdr], 'NAL başlığı açık')
      if (options.idr !== false) assert.deepEqual(out.subarray(0, 21), frame.subarray(0, 21), 'SPS + PPS açık')
      assert.equal(codecOf('video', '', out), 'h264')
      assert.deepEqual((await decryptFrame(out, 'h264', keyFor(key, 2))).data, frame)
      // Alıcı tarafı: paketten çözücü 4 baytlık başlangıç kodları yazar ve IDR önüne SPS/PPS ekleyebilir
      const receiver = []
      for (const unit of outUnits) receiver.push(0, 0, 0, 1, ...out.subarray(unit.hdr, unit.end))
      const restored = await decryptFrame(Uint8Array.from(receiver), 'h264', keyFor(key, 2))
      const expected = []
      for (const unit of inUnits) expected.push(0, 0, 0, 1, ...frame.subarray(unit.hdr, unit.end))
      assert.deepEqual(restored.data, Uint8Array.from(expected))
    }
  }
  const out = await encryptFrame(h264Frame(), 'h264', key, 2, 99)
  const bad = out.slice(); bad[bad.length - 40] ^= 4
  assert.equal(await decryptFrame(bad, 'h264', keyFor(key, 2)), null)
  const header = out.slice(); header[25] ^= 1 // dilim başlığı (AAD)
  assert.equal(await decryptFrame(header, 'h264', keyFor(key, 2)), null)
  const startCode = out.slice(); startCode[23] ^= 1 // başlangıç kodu bozulunca kare "şifresiz" görünür: reddedilir
  assert.equal(await decryptFrame(startCode, 'h264', keyFor(key, 2)), null)
  // Yalnızca parametre NAL'leri olan kare değişmeden gönderilir, alıcı şifresiz kareyi kabul etmez
  const params = h264Frame().subarray(0, 21)
  assert.deepEqual(await encryptFrame(params, 'h264', key, 2, 100), params)
  assert.equal(await decryptFrame(params, 'h264', keyFor(key, 2)), null)
})

test('anahtar dönüşü: yeni epoch eskisini kısa süre tutar, eski/yinelenen epoch reddedilir', () => {
  const ring = new KeyRing({ graceMs: 1000 })
  assert.ok(ring.add(1, 'k1', 0))
  assert.equal(ring.get(1, 5000), 'k1') // tek anahtar süresiz
  assert.ok(ring.add(2, 'k2', 10_000))
  assert.equal(ring.get(1, 10_500), 'k1') // yoldaki kareler için
  assert.equal(ring.get(2, 10_500), 'k2')
  assert.equal(ring.get(1, 11_001), null) // süre doldu
  assert.equal(ring.add(2, 'tekrar', 12_000), false)
  assert.equal(ring.add(1, 'geri-alma', 12_000), false)
  // 256 epoch sonra bayt sarmalanır; aynı bayttaki eski giriş zaten silinmiştir
  assert.ok(ring.add(257, 'k257', 20_000))
  assert.equal(ring.get(2, 20_000), 'k2')
  assert.equal(ring.get(257 & 0xff, 20_000), 'k257')
  assert.equal(ring.get(2, 21_001), null)
})

test('farklı epoch anahtarıyla şifrelenmiş kare yeni üyeye açılmaz', async () => {
  const oldKey = await importFrameKey(generateFrameKeyBytes()), newKey = await importFrameKey(generateFrameKeyBytes())
  const frame = random(80)
  const before = await encryptFrame(frame, 'opus', oldKey, 4, 1)
  // Katılan üye yalnızca epoch 5 anahtarını alır
  assert.deepEqual(await decryptFrame(before, 'opus', keyFor(newKey, 5)), { missing: 4 })
  // Epoch baytını 5 yapmak AAD'yi bozar
  const forged = before.slice(); forged[1] = 5
  assert.equal(await decryptFrame(forged, 'opus', keyFor(newKey, 5)), null)
})

test('şifreli kare tanınır: düz Opus/VP8 karesi şifreli sayılmaz, şifreli kare çözücüye düz diye gitmez', async () => {
  const key = await importFrameKey(generateFrameKeyBytes())
  // WebRTC'nin 20 ms Opus TOC baytları (SILK, hibrit, CELT) şifreli sayılmamalı
  for (const toc of [0x08, 0x78, 0x7c, 0xf8, 0xfc]) {
    const plain = random(80); plain[0] = toc
    assert.equal(looksEncrypted(plain, 'opus'), false, `TOC ${toc.toString(16)}`)
    assert.equal(looksEncrypted(await encryptFrame(plain, 'opus', key, 3, 9), 'opus'), true)
  }
  const vp8 = random(200); vp8[0] &= ~1
  assert.equal(looksEncrypted(vp8, 'vp8'), vp8[10] === 0xd5)
  assert.equal(looksEncrypted(await encryptFrame(vp8, 'vp8', key, 3, 10), 'vp8'), true)
  assert.equal(looksEncrypted(Uint8Array.of(0xd5, 1, 2), 'opus'), false) // başlık + etiketten kısa
  assert.equal(looksEncrypted(random(100), 'h264'), false)
})
