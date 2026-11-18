import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dataFile } from './dataStorage.js'
import { replaceFileAtomically } from './filePersistence.js'

// Yönetim paneli: e-posta gönderimleri ve ses/bağlantı sağlığı.
const campaignsFile = dataFile('admin-email-campaigns.json')
let campaigns = []
try { campaigns = JSON.parse(readFileSync(campaignsFile, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
if (!Array.isArray(campaigns)) campaigns = []
let campaignWrite = Promise.resolve()
const persistCampaigns = () => {
  const snapshot = JSON.stringify(campaigns.slice(0, 200), null, 2)
  campaignWrite = campaignWrite.catch(() => {}).then(() => replaceFileAtomically(campaignsFile, snapshot, 'utf8'))
  return campaignWrite
}
let campaignRunning = false

const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character])

async function createTransport() {
  const host = process.env.SMTP_HOST, user = process.env.SMTP_USER, pass = process.env.SMTP_PASS
  if (!host || !user || !pass) throw Object.assign(new Error('E-posta göndermek için .env içinde SMTP_HOST, SMTP_USER ve SMTP_PASS ayarlanmalı.'), { status: 503 })
  const { default: nodemailer } = await import('nodemailer')
  return { transporter: nodemailer.createTransport({ host, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === 'true', auth: { user, pass } }), from: process.env.SMTP_FROM || user }
}

const mailHtml = (name, subject, body) => `<div style="background:#0b0d13;padding:32px;font-family:Arial,sans-serif;color:#eff2fa"><div style="max-width:560px;margin:auto;padding:28px;border:1px solid #242a38;border-radius:18px;background:#11141d"><div style="color:#92a4ff;font-size:11px;font-weight:bold;letter-spacing:2px">DUCKIE</div><h1 style="font-size:22px">${escapeHtml(subject)}</h1><p>Merhaba ${escapeHtml(name)},</p><div style="line-height:1.65">${escapeHtml(body).replace(/\n/g, '<br>')}</div></div></div>`

export function listEmailCampaigns(_req, res) {
  res.set('Cache-Control', 'no-store').json({ campaigns: campaigns.map(({ failures, ...item }) => ({ ...item, failureCount: failures?.length || 0 })) })
}

export function createEmailCampaignHandler({ getRecipients }) {
  return async (req, res) => {
    const audience = req.body?.audience === 'all' ? 'all' : 'single'
    const subject = String(req.body?.subject || '').replace(/[\r\n]/g, ' ').trim().slice(0, 140)
    const body = String(req.body?.body || '').trim().slice(0, 10_000)
    if (subject.length < 3 || body.length < 3) return res.status(400).json({ message: 'Konu ve mesaj en az 3 karakter olmalı.' })
    const recipients = audience === 'all'
      ? getRecipients({})
      : getRecipients({ userId: String(req.body?.userId || ''), email: String(req.body?.email || '') })
    if (!recipients.length) return res.status(404).json({ message: audience === 'all' ? 'E-posta gönderilecek doğrulanmış üye yok.' : 'Bu e-posta veya kullanıcıya ait etkin bir hesap bulunamadı.' })
    if (audience === 'all' && campaignRunning) return res.status(409).json({ message: 'Başka bir toplu gönderim sürüyor.' })
    let mail
    try { mail = await createTransport() } catch (error) { return res.status(error.status || 500).json({ message: error.message }) }
    const campaign = { id: randomUUID(), audience, subject, body, createdAt: Date.now(), createdBy: req.authUser.username || req.authUser.id, total: recipients.length, sent: 0, failed: 0, status: 'sending', failures: [] }
    campaigns.unshift(campaign)
    await persistCampaigns()
    const run = async () => {
      campaignRunning = audience === 'all'
      for (const recipient of recipients) {
        try {
          await mail.transporter.sendMail({ from: mail.from, to: recipient.email, subject, text: `Merhaba ${recipient.displayName},\n\n${body}`, html: mailHtml(recipient.displayName, subject, body) })
          campaign.sent += 1
        } catch (error) {
          campaign.failed += 1
          campaign.failures.push({ userId: recipient.id, error: String(error?.message || error).slice(0, 200) })
        }
        if (recipients.length > 1) await new Promise(resolve => setTimeout(resolve, 250))
      }
      campaign.status = campaign.failed && !campaign.sent ? 'failed' : 'done'
      campaign.finishedAt = Date.now()
      campaignRunning = false
      await persistCampaigns().catch(() => {})
    }
    if (audience === 'single') {
      await run()
      const { failures, ...summary } = campaign
      return res.status(campaign.sent ? 200 : 502).json({ campaign: summary, message: campaign.sent ? 'E-posta gönderildi.' : `E-posta gönderilemedi: ${failures[0]?.error || 'bilinmeyen hata'}` })
    }
    run().catch(error => { campaign.status = 'failed'; campaignRunning = false; console.error('[admin] email campaign failed:', error) })
    const { failures, ...summary } = campaign
    res.status(202).json({ campaign: summary, message: `${recipients.length} üyeye gönderim başlatıldı.` })
  }
}

export function createOperationsHandler({ voiceRooms, io, turnAvailable }) {
  return (_req, res) => {
    let activeVoiceRooms = 0, voiceParticipants = 0, dmCalls = 0
    const rooms = []
    for (const [key, room] of voiceRooms.rooms) {
      if (!room.size) continue
      activeVoiceRooms++
      voiceParticipants += room.size
      const sample = room.values().next().value
      if (key.startsWith('voice:dm:')) dmCalls++
      else rooms.push({ label: sample?.channelName || 'Ses kanalı', participantCount: room.size, speaking: [...room.values()].filter(item => item.speaking).length, streaming: [...room.values()].filter(item => item.streaming).length })
    }
    res.set('Cache-Control', 'no-store').json({
      sampledAt: Date.now(),
      connectedSockets: io.sockets.sockets.size,
      activeVoiceRooms, voiceParticipants, dmCalls,
      ringingCalls: [...voiceRooms.calls.values()].filter(call => call.state === 'ringing').length,
      turnAvailable,
      rooms: rooms.sort((left, right) => right.participantCount - left.participantCount).slice(0, 10),
    })
  }
}
