import { readFileSync } from 'node:fs'
import { dataFile } from './dataStorage.js'
import { replaceFileAtomically } from './filePersistence.js'

// Destek talepleri: kullanıcı talep açar, yönetim yanıtlar ve durumunu yönetir.
// Yanıtsız talepler 24 saat, kapatılan talepler 1 saat sonra silinir.
const storePath = dataFile('support-tickets.json')
const TICKET_UNANSWERED_MS = 24 * 60 * 60 * 1000
const TICKET_CLOSED_MS = 60 * 60 * 1000
let store = { nextId: 1, tickets: [] }
try {
  const saved = JSON.parse(readFileSync(storePath, 'utf8'))
  if (saved && Array.isArray(saved.tickets)) store = { nextId: Number(saved.nextId) || 1, tickets: saved.tickets }
} catch (error) { if (error.code !== 'ENOENT') throw error }
let writeQueue = Promise.resolve()
const persist = () => {
  const snapshot = JSON.stringify(store, null, 2)
  writeQueue = writeQueue.catch(() => {}).then(() => replaceFileAtomically(storePath, snapshot, 'utf8'))
  return writeQueue
}
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max)
const summary = ticket => ({
  id: ticket.id, subject: ticket.subject, status: ticket.status, kind: ticket.kind || 'support',
  createdAt: ticket.createdAt, updatedAt: ticket.updatedAt, closedAt: ticket.closedAt || null,
  messageCount: ticket.messages.length,
})
const publicMessages = ticket => ticket.messages.map(message => ({ id: message.id, authorType: message.authorType, body: message.body, createdAt: message.createdAt }))
const appealAttempts = new Map()

export function createSupportHandlers({ notifyUser = async () => {}, findUserByEmail = () => null, profileFor = () => null }) {
  const cleanup = async () => {
    const now = Date.now()
    const expired = store.tickets.filter(ticket => ticket.status === 'open' && ticket.createdAt < now - TICKET_UNANSWERED_MS && !ticket.messages.some(message => message.authorType === 'admin'))
    const closed = store.tickets.filter(ticket => ticket.status === 'closed' && (ticket.closedAt || ticket.updatedAt) < now - TICKET_CLOSED_MS)
    if (!expired.length && !closed.length) return
    const removed = new Set([...expired, ...closed].map(ticket => ticket.id))
    store.tickets = store.tickets.filter(ticket => !removed.has(ticket.id))
    await persist()
    for (const ticket of expired) await notifyUser(ticket.userId, `"${ticket.subject}" konulu destek talebin 24 saat içinde yanıtlanamadığı için kapatıldı. Gerekirse yeni bir talep oluşturabilirsin.`, `support-expired:${ticket.id}`).catch(() => {})
  }
  setInterval(() => { cleanup().catch(error => console.error('[support] cleanup failed:', error)) }, 2 * 60 * 1000).unref()
  setTimeout(() => { cleanup().catch(() => {}) }, 4000).unref()

  return {
    listMine(req, res) {
      const userId = String(req.authUser.id)
      res.set('Cache-Control', 'no-store').json({ tickets: store.tickets.filter(ticket => ticket.userId === userId).sort((a, b) => b.updatedAt - a.updatedAt).map(summary) })
    },
    async create(req, res) {
      const userId = String(req.authUser.id)
      const subject = clean(req.body?.subject, 200).replace(/\s+/g, ' ')
      const message = clean(req.body?.message, 4001)
      if (subject.length < 4 || subject.length > 100) return res.status(400).json({ message: 'Konu 4-100 karakter olmalı.' })
      if (message.length < 5 || message.length > 4000) return res.status(400).json({ message: 'Mesaj 5-4000 karakter olmalı.' })
      if (store.tickets.filter(ticket => ticket.userId === userId && ticket.createdAt > Date.now() - 3_600_000).length >= 5) return res.status(429).json({ message: 'Son bir saatte çok fazla talep oluşturdun. Lütfen biraz sonra tekrar dene.' })
      const now = Date.now()
      const ticket = { id: store.nextId++, userId, subject, status: 'open', kind: 'support', createdAt: now, updatedAt: now, messages: [{ id: 1, authorType: 'user', body: message, createdAt: now }] }
      store.tickets.push(ticket)
      await persist()
      res.status(201).json({ id: ticket.id, status: ticket.status })
    },
    getMine(req, res) {
      const ticket = store.tickets.find(item => item.id === Number(req.params.id) && item.userId === String(req.authUser.id))
      if (!ticket) return res.status(404).json({ message: 'Destek talebi bulunamadı.' })
      res.set('Cache-Control', 'no-store').json({ ticket: summary(ticket), messages: publicMessages(ticket) })
    },
    async appeal(req, res) {
      const ip = req.ip || req.socket?.remoteAddress || 'unknown'
      const recent = (appealAttempts.get(ip) || []).filter(stamp => stamp > Date.now() - 3_600_000)
      if (recent.length >= 10) return res.status(429).json({ message: 'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar dene.' })
      appealAttempts.set(ip, [...recent, Date.now()])
      const email = clean(req.body?.email, 120).toLowerCase()
      const subject = clean(req.body?.subject, 200).replace(/\s+/g, ' ')
      const message = clean(req.body?.message, 4001)
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ message: 'Geçerli bir e-posta adresi gir.' })
      if (subject.length < 4 || subject.length > 100) return res.status(400).json({ message: 'Konu 4-100 karakter olmalı.' })
      if (message.length < 10 || message.length > 4000) return res.status(400).json({ message: 'Mesaj 10-4000 karakter olmalı.' })
      const target = findUserByEmail(email)
      if (!target?.disabledAt) return res.status(404).json({ message: 'Bu e-posta adresiyle ilişkili kapatılmış bir hesap bulunamadı.' })
      const userId = String(target.id)
      if (store.tickets.some(ticket => ticket.userId === userId && ticket.kind === 'appeal' && ticket.status !== 'closed')) return res.status(409).json({ message: 'Yanıt bekleyen bir itirazın zaten var. Ekibin incelemesini bekle.' })
      if (store.tickets.filter(ticket => ticket.userId === userId && ticket.kind === 'appeal' && ticket.createdAt > Date.now() - 86_400_000).length >= 3) return res.status(429).json({ message: 'Bugün için itiraz hakkını doldurdun. Lütfen yarın tekrar dene.' })
      const now = Date.now()
      store.tickets.push({ id: store.nextId++, userId, subject, status: 'open', kind: 'appeal', createdAt: now, updatedAt: now, messages: [{ id: 1, authorType: 'user', body: message, createdAt: now }] })
      await persist()
      res.json({ ok: true })
    },
    adminList(req, res) {
      const all = req.query?.status === 'all'
      const tickets = store.tickets.filter(ticket => all || ticket.status !== 'closed').sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 250).map(ticket => {
        const profile = profileFor(ticket.userId)
        return { ...summary(ticket), username: profile?.username || '', displayName: profile?.displayName || profile?.username || 'Kullanıcı', email: profile?.email || '', lastMessage: ticket.messages.at(-1)?.body?.slice(0, 200) || '' }
      })
      res.set('Cache-Control', 'no-store').json({ tickets, openCount: store.tickets.filter(ticket => ticket.status === 'open').length })
    },
    adminGet(req, res) {
      const ticket = store.tickets.find(item => item.id === Number(req.params.id))
      if (!ticket) return res.status(404).json({ message: 'Destek talebi bulunamadı.' })
      const profile = profileFor(ticket.userId)
      res.set('Cache-Control', 'no-store').json({ ticket: { ...summary(ticket), username: profile?.username || '', displayName: profile?.displayName || 'Kullanıcı', email: profile?.email || '' }, messages: publicMessages(ticket) })
    },
    async adminReply(req, res) {
      const ticket = store.tickets.find(item => item.id === Number(req.params.id))
      if (!ticket) return res.status(404).json({ message: 'Destek talebi bulunamadı.' })
      const message = clean(req.body?.message, 4001)
      if (message.length < 1 || message.length > 4000) return res.status(400).json({ message: 'Yanıt 1-4000 karakter olmalı.' })
      const now = Date.now()
      ticket.messages.push({ id: (ticket.messages.at(-1)?.id || 0) + 1, authorType: 'admin', authorUserId: String(req.authUser.id), body: message, createdAt: now })
      ticket.status = 'answered'
      ticket.updatedAt = now
      await persist()
      let notified = false
      if (ticket.kind !== 'appeal') {
        try { await notifyUser(ticket.userId, `"${ticket.subject}" konulu destek talebine yanıt geldi:\n\n${message}`, `support-reply:${ticket.id}:${now}`); notified = true } catch {}
      }
      res.json({ ok: true, notified })
    },
    async adminSetStatus(req, res) {
      const ticket = store.tickets.find(item => item.id === Number(req.params.id))
      if (!ticket) return res.status(404).json({ message: 'Destek talebi bulunamadı.' })
      const status = String(req.body?.status || '')
      if (!['open', 'answered', 'closed'].includes(status)) return res.status(400).json({ message: 'Geçersiz talep durumu.' })
      const now = Date.now(), justClosed = status === 'closed' && ticket.status !== 'closed'
      ticket.status = status
      ticket.updatedAt = now
      ticket.closedAt = status === 'closed' ? (justClosed ? now : ticket.closedAt || now) : null
      await persist()
      if (justClosed && ticket.kind !== 'appeal') await notifyUser(ticket.userId, `"${ticket.subject}" konulu destek talebin kapatıldı. Yardımcı olabileceğimiz başka bir konu olursa yeni talep oluşturabilirsin.`, `support-closed:${ticket.id}`).catch(() => {})
      res.json({ ok: true, status })
    },
  }
}
