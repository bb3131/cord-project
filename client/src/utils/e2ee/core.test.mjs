// Çalıştır: node --test client/src/utils/e2ee/   (Node 20+, globalThis.crypto.subtle)
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  E2eeError, computeSafetyNumber, createPasswordWrap, createRecoveryWrap, decryptBlob, encryptBlob, formatRecoveryKey, fromUtf8,
  generateIdentityKeys, generateRecoveryBytes, lockKeys, openEnvelope, openPasswordWrap, openRecoveryWrap, parseRecoveryKey, sealEnvelope, utf8,
} from './core.js'

const account = async (userId, version = 1) => ({ userId, version, ...await generateIdentityKeys() })
const recipient = user => ({ userId: user.userId, version: user.version, dh: user.publicBundle.dh })
const rejectsCode = (promise, code) => assert.rejects(promise, error => error instanceof E2eeError && error.code === code)

test('şifreyle sarılan anahtarlar aynı şifreyle açılır, yanlış şifreyle açılmaz ve dışa aktarılamaz', async () => {
  const alice = await account('alice')
  const wrap = await createPasswordWrap(alice, 'dogru-sifre-1', 'alice', 1)
  assert.ok(wrap.iterations >= 600_000)
  const opened = await openPasswordWrap(wrap, 'dogru-sifre-1', 'alice', 1)
  assert.equal(opened.signPrivate.extractable, false)
  assert.equal(opened.dhPrivate.extractable, false)
  await rejectsCode(openPasswordWrap(wrap, 'yanlis-sifre', 'alice', 1), 'WRAP_MISMATCH')
  // Başka hesaba / sürüme taşınan blob açılmaz (AAD)
  await rejectsCode(openPasswordWrap(wrap, 'dogru-sifre-1', 'mallory', 1), 'WRAP_MISMATCH')
  await rejectsCode(openPasswordWrap({ ...wrap, iterations: 1000 }, 'dogru-sifre-1', 'alice', 1), 'WEAK_KDF')
  // Açılan anahtar gerçekten çalışır
  const envelope = await sealEnvelope({ userId: 'alice', version: 1, signPrivate: opened.signPrivate }, [recipient(alice)], utf8('merhaba'))
  assert.equal(fromUtf8(await openEnvelope({ userId: 'alice', version: 1, dhPrivate: opened.dhPrivate }, envelope, alice.publicBundle.sign)), 'merhaba')
})

test('kurtarma anahtarı biçimi, sağlaması ve kurtarma anahtarıyla açma', async () => {
  const alice = await account('alice')
  const bytes = generateRecoveryBytes()
  const text = await formatRecoveryKey(bytes)
  assert.match(text, /^([0-9A-Z]{4}-){6}[0-9A-Z]{4}$/)
  assert.deepEqual(await parseRecoveryKey(text.toLowerCase().replace(/-/g, ' ')), bytes)
  const typo = text.slice(0, -1) + (text.at(-1) === '0' ? '1' : '0')
  await rejectsCode(parseRecoveryKey(typo), 'RECOVERY_CHECKSUM')
  const wrap = await createRecoveryWrap(alice, bytes, 'alice', 1)
  const opened = await openRecoveryWrap(wrap, await parseRecoveryKey(text), 'alice', 1)
  assert.equal(opened.dhPrivate.extractable, false)
  await rejectsCode(openRecoveryWrap(wrap, generateRecoveryBytes(), 'alice', 1), 'WRAP_MISMATCH')
})

test('şifre değişince yeniden sarma: eski mesajlar yeni şifreyle açılan anahtarla okunur', async () => {
  const alice = await account('alice')
  const oldWrap = await createPasswordWrap(alice, 'eski-sifre-1', 'alice', 1)
  const envelope = await sealEnvelope({ userId: 'alice', version: 1, signPrivate: alice.signPrivate }, [recipient(alice)], utf8('geçmiş'))
  // Şifre değiştirme akışı: eski şifreyle dışa aktarılabilir aç, yeni şifreyle sar
  const extractable = await openPasswordWrap(oldWrap, 'eski-sifre-1', 'alice', 1, { extractable: true })
  const newWrap = await createPasswordWrap(extractable, 'yeni-sifre-2', 'alice', 1)
  await rejectsCode(openPasswordWrap(newWrap, 'eski-sifre-1', 'alice', 1), 'WRAP_MISMATCH')
  const reopened = await openPasswordWrap(newWrap, 'yeni-sifre-2', 'alice', 1)
  assert.equal(fromUtf8(await openEnvelope({ userId: 'alice', version: 1, dhPrivate: reopened.dhPrivate }, envelope, alice.publicBundle.sign)), 'geçmiş')
})

test('1:1 mühürleme/açma: iki taraf da okur, üçüncü kişi okuyamaz', async () => {
  const alice = await account('alice'), bob = await account('bob'), eve = await account('eve')
  const envelope = await sealEnvelope({ userId: 'alice', version: 1, signPrivate: alice.signPrivate }, [recipient(alice), recipient(bob)], utf8('selam bob'))
  assert.equal(envelope.v, 1)
  assert.equal(envelope.keys.length, 2)
  assert.ok(!JSON.stringify(envelope).includes('selam'))
  for (const user of [alice, bob]) assert.equal(fromUtf8(await openEnvelope(user, envelope, alice.publicBundle.sign)), 'selam bob')
  await rejectsCode(openEnvelope(eve, envelope, alice.publicBundle.sign), 'NOT_RECIPIENT')
})

test('grup mühürleme/açma: her alıcı aynı içeriği açar', async () => {
  const members = await Promise.all(['a', 'b', 'c', 'd'].map(id => account(id)))
  const envelope = await sealEnvelope({ userId: 'a', version: 1, signPrivate: members[0].signPrivate }, members.map(recipient), utf8('grup mesajı'))
  assert.equal(envelope.keys.length, 4)
  for (const member of members) assert.equal(fromUtf8(await openEnvelope(member, envelope, members[0].publicBundle.sign)), 'grup mesajı')
})

test('imza hatası yakalanır: değiştirilmiş zarf, yanlış gönderen anahtarı veya sahte imza', async () => {
  const alice = await account('alice'), bob = await account('bob'), mallory = await account('mallory')
  const envelope = await sealEnvelope({ userId: 'alice', version: 1, signPrivate: alice.signPrivate }, [recipient(alice), recipient(bob)], utf8('gerçek'))
  const flipped = envelope.ct.slice(0, -2) + (envelope.ct.at(-2) === 'A' ? 'B' : 'A') + envelope.ct.at(-1)
  await rejectsCode(openEnvelope(bob, { ...envelope, ct: flipped }, alice.publicBundle.sign), 'BAD_SIGNATURE')
  await rejectsCode(openEnvelope(bob, envelope, mallory.publicBundle.sign), 'BAD_SIGNATURE')
  // Sunucu açık anahtarları bildiği için alice adına zarf üretebilir; ama imzalayamaz
  const forged = await sealEnvelope({ userId: 'alice', version: 1, signPrivate: mallory.signPrivate }, [recipient(bob)], utf8('sahte'))
  await rejectsCode(openEnvelope(bob, forged, alice.publicBundle.sign), 'BAD_SIGNATURE')
})

test('eski anahtar sürümü açık bir hata verir', async () => {
  const alice = await account('alice'), bobOld = await account('bob', 1)
  const envelope = await sealEnvelope({ userId: 'alice', version: 1, signPrivate: alice.signPrivate }, [recipient(alice), recipient(bobOld)], utf8('eski'))
  const bobNew = await account('bob', 2)
  await assert.rejects(openEnvelope(bobNew, envelope, alice.publicBundle.sign), error => error.code === 'OLD_KEY' && /eski bir anahtarla şifrelenmiş/.test(error.message))
})

test('güvenlik kodu 60 hanedir ve iki tarafta aynıdır', async () => {
  const alice = await account('alice'), bob = await account('bob'), carol = await account('carol')
  const ab = await computeSafetyNumber('alice', alice.publicBundle, 'bob', bob.publicBundle)
  const ba = await computeSafetyNumber('bob', bob.publicBundle, 'alice', alice.publicBundle)
  assert.match(ab, /^\d{60}$/)
  assert.equal(ab, ba)
  assert.notEqual(ab, await computeSafetyNumber('alice', alice.publicBundle, 'carol', carol.publicBundle))
})

test('cihaza yazılan kopya dışa aktarılamaz ama çalışır', async () => {
  const alice = await account('alice')
  const locked = await lockKeys(alice)
  assert.equal(locked.signPrivate.extractable, false)
  await assert.rejects(crypto.subtle.exportKey('jwk', locked.dhPrivate))
  const envelope = await sealEnvelope({ userId: 'alice', version: 1, signPrivate: locked.signPrivate }, [recipient(alice)], utf8('cihaz'))
  assert.equal(fromUtf8(await openEnvelope({ userId: 'alice', version: 1, dhPrivate: locked.dhPrivate }, envelope, alice.publicBundle.sign)), 'cihaz')
})

test('ek şifreleme: blob anahtarla açılır, yanlış anahtarla açılmaz', async () => {
  const data = utf8('x'.repeat(5000))
  const sealed = await encryptBlob(data)
  assert.deepEqual(await decryptBlob(sealed.ciphertext, sealed.key, sealed.iv), data)
  const other = await encryptBlob(data)
  await assert.rejects(decryptBlob(sealed.ciphertext, other.key, sealed.iv))
})
