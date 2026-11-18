import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

process.env.DUCKIE_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'duckie-support-'))
const { createSupportHandlers } = await import('../src/support.js')

const notifications = []
const disabledUser = { id: 'closed-1', email: 'kapali@example.com', disabledAt: Date.now() }
const support = createSupportHandlers({
  notifyUser: async (userId, content) => { notifications.push({ userId, content }) },
  findUserByEmail: email => email === disabledUser.email ? disabledUser : null,
  profileFor: id => ({ id, username: `u${id}`, displayName: `Kullanıcı ${id}`, email: '' }),
})
const call = async (handler, req) => {
  let status = 200, payload
  const res = { status(code) { status = code; return res }, set() { return res }, json(value) { payload = value; return res } }
  await handler({ params: {}, body: {}, query: {}, ip: '127.0.0.1', ...req }, res)
  return { status, payload }
}

test('kullanıcı talep açar, yalnızca kendi talebini görür; yönetim yanıtlayıp kapatır', async () => {
  const created = await call(support.create, { authUser: { id: 'u1' }, body: { subject: 'Ses sorunu', message: 'Mikrofonum çalışmıyor.' } })
  assert.equal(created.status, 201)
  const id = created.payload.id
  assert.equal((await call(support.getMine, { authUser: { id: 'u2' }, params: { id } })).status, 404)
  assert.equal((await call(support.getMine, { authUser: { id: 'u1' }, params: { id } })).payload.messages.length, 1)

  const reply = await call(support.adminReply, { authUser: { id: 'admin' }, params: { id }, body: { message: 'Tarayıcı iznini kontrol eder misin?' } })
  assert.equal(reply.status, 200)
  assert.ok(notifications.some(item => item.userId === 'u1' && item.content.includes('yanıt geldi')))
  const mine = await call(support.listMine, { authUser: { id: 'u1' } })
  assert.equal(mine.payload.tickets[0].status, 'answered')

  assert.equal((await call(support.adminSetStatus, { authUser: { id: 'admin' }, params: { id }, body: { status: 'closed' } })).status, 200)
  assert.ok(notifications.some(item => item.userId === 'u1' && item.content.includes('kapatıldı')))
  assert.equal((await call(support.adminList, { authUser: { id: 'admin' } })).payload.tickets.some(ticket => ticket.id === id), false)
  assert.equal((await call(support.adminList, { authUser: { id: 'admin' }, query: { status: 'all' } })).payload.tickets.some(ticket => ticket.id === id), true)
})

test('saatte en fazla 5 talep açılabilir', async () => {
  for (let index = 0; index < 5; index++) assert.equal((await call(support.create, { authUser: { id: 'spam' }, body: { subject: `Konu ${index}`, message: 'Bir mesaj daha.' } })).status, 201)
  assert.equal((await call(support.create, { authUser: { id: 'spam' }, body: { subject: 'Konu 6', message: 'Bir mesaj daha.' } })).status, 429)
})

test('itiraz yalnızca kapatılmış hesap için ve tek açık itiraz olarak kabul edilir', async () => {
  const body = { email: 'kapali@example.com', subject: 'Hesap itirazı', message: 'Hesabımın yanlışlıkla kapatıldığını düşünüyorum.' }
  assert.equal((await call(support.appeal, { body: { ...body, email: 'baska@example.com' } })).status, 404)
  assert.equal((await call(support.appeal, { body })).status, 200)
  assert.equal((await call(support.appeal, { body })).status, 409)
})
