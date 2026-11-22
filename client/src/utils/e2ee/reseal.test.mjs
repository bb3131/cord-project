// Bekleyen alıcıya yeniden mühürleme (addEnvelopeRecipients). Çalıştır: node --test "client/src/utils/e2ee/*.test.mjs"
import test from 'node:test'
import assert from 'node:assert/strict'
import { E2eeError, addEnvelopeRecipients, fromUtf8, generateIdentityKeys, openEnvelope, sealEnvelope, utf8 } from './core.js'

const account = async (userId, version = 1) => ({ userId, version, ...await generateIdentityKeys() })
const recipient = user => ({ userId: user.userId, version: user.version, dh: user.publicBundle.dh })
const rejectsCode = (promise, code) => assert.rejects(promise, error => error instanceof E2eeError && error.code === code)

test('gönderen, yalnızca kendine şifrelenmiş mesajı sonradan anahtar oluşturan alıcıya mühürler', async () => {
  const alice = await account('alice')
  const bob = await account('bob')
  const sealed = await sealEnvelope(alice, [recipient(alice)], utf8('bekleyen mesaj'))
  await rejectsCode(openEnvelope({ userId: 'bob', version: 1, dhPrivate: bob.dhPrivate }, sealed, alice.publicBundle.sign), 'NOT_RECIPIENT')

  const resealed = await addEnvelopeRecipients(alice, sealed, alice.publicBundle.sign, [recipient(bob)])
  // İçerik ve mevcut girdi değişmez, yalnızca bir girdi eklenir ve imza yenilenir
  for (const field of ['v', 'sender', 'skv', 'iv', 'ct']) assert.equal(resealed[field], sealed[field])
  assert.deepEqual(resealed.keys[0], sealed.keys[0])
  assert.equal(resealed.keys.length, 2)
  assert.equal(resealed.keys[1].to, 'bob')
  assert.notEqual(resealed.sig, sealed.sig)
  assert.equal(fromUtf8(await openEnvelope({ userId: 'bob', version: 1, dhPrivate: bob.dhPrivate }, resealed, alice.publicBundle.sign)), 'bekleyen mesaj')
  assert.equal(fromUtf8(await openEnvelope({ userId: 'alice', version: 1, dhPrivate: alice.dhPrivate }, resealed, alice.publicBundle.sign)), 'bekleyen mesaj')
  // Zaten alıcı olan tekrar eklenmez
  assert.equal((await addEnvelopeRecipients(alice, resealed, alice.publicBundle.sign, [recipient(bob)])).keys.length, 2)
})

test('yeniden mühürleme: uydurma zarf, değiştirilmiş içerik, başkasının zarfı, eski anahtar ve kilitli kimlik reddedilir', async () => {
  const alice = await account('alice')
  const bob = await account('bob')
  const mallory = await account('mallory')
  const sealed = await sealEnvelope(alice, [recipient(alice)], utf8('gizli'))
  // Sunucu alice'e şifreli uydurma bir zarfı alice'e imzalatmaya çalışırsa imza doğrulanmaz
  const forged = await sealEnvelope({ userId: 'alice', version: 1, signPrivate: mallory.signPrivate }, [recipient(alice)], utf8('uydurma'))
  await rejectsCode(addEnvelopeRecipients(alice, forged, alice.publicBundle.sign, [recipient(bob)]), 'BAD_SIGNATURE')
  await rejectsCode(addEnvelopeRecipients(alice, { ...sealed, ct: sealed.ct.slice(0, -2) + (sealed.ct.endsWith('AA') ? 'BB' : 'AA') }, alice.publicBundle.sign, [recipient(bob)]), 'BAD_SIGNATURE')
  await rejectsCode(addEnvelopeRecipients(bob, sealed, bob.publicBundle.sign, [recipient(bob)]), 'NOT_SENDER')
  await rejectsCode(addEnvelopeRecipients({ ...alice, version: 2 }, sealed, alice.publicBundle.sign, [recipient(bob)]), 'OLD_KEY')
  await rejectsCode(addEnvelopeRecipients({ userId: 'alice', version: 1 }, sealed, alice.publicBundle.sign, [recipient(bob)]), 'LOCKED')
})
