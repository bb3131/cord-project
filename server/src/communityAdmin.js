import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import nodemailer from 'nodemailer'
import { replaceFileAtomically } from './filePersistence.js'
import { canViewServerChannel, getSharedServerForMember } from './invites.js'
import { dataFile } from './dataStorage.js'
import { getDuckieSystemBotProfile, sendSystemDirectMessage, updateDuckieSystemBotProfile } from './directMessages.js'

const announcementsPath = dataFile('announcements.json')
const suggestionsPath = dataFile('suggestions.json')
const changelogPath = dataFile('changelogs.json')
const botSettingsPath = dataFile('duckie-bot-settings.json')
const defaultBotSettings = {
  approvedMessage: 'Merhaba {name}, Duckie topluluğuna gönderdiğin öneri onaylandı. Teşekkürler!',
  rejectedMessage: 'Merhaba {name}, Duckie topluluğuna gönderdiğin öneri bu kez onaylanmadı. Katkın için teşekkürler.',
  welcomeMessage: 'Merhaba {name}, Duckie hesabına hoş geldin. Topluluğa göz atabilir, arkadaşlarınla sohbet edebilirsin.',
  welcomeTourMessage: "Ben Duckie'nin resmi hesabıyım. Arkadaşlarınla özel mesajlaşabilir, sunucu oluşturup ses kanallarında konuşabilir, ekranını paylaşabilir ve Keşfet bölümünden yeni topluluklara katılabilirsin.",
  welcomeTipMessage: "Başlamak için sol üstteki artı düğmesiyle bir arkadaş ekleyebilirsin. İstersen önce Ayarlar bölümünden profil resmini, banner'ını ve hakkında yazını düzenle. İyi sohbetler.",
}
let announcements = []
let suggestions = []
let changelogs = []
let botSettings = { ...defaultBotSettings }
try { announcements = JSON.parse(await readFile(announcementsPath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
try { suggestions = JSON.parse(await readFile(suggestionsPath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
try { changelogs = JSON.parse(await readFile(changelogPath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
try { botSettings = { ...defaultBotSettings, ...JSON.parse(await readFile(botSettingsPath, 'utf8')) } } catch (error) { if (error.code !== 'ENOENT') throw error }
let announcementQueue = Promise.resolve()
let suggestionQueue = Promise.resolve()
let changelogQueue = Promise.resolve()
let botSettingsQueue = Promise.resolve()
const suggestionDecisionsInFlight = new Set()

function save(pathname, value, queue) {
  const write = queue.catch(() => {}).then(() => replaceFileAtomically(pathname, JSON.stringify(value, null, 2), 'utf8'))
  return write
}

export function getAnnouncements(req, res) {
  const locale = ['tr', 'en', 'de'].includes(req.authUser?.language) ? req.authUser.language : 'tr'
  const localized = announcements.filter(item => item.published !== false).map(item => {
    const translation = item.source === 'aven-import' ? item.translations?.[locale] : null
    if (!translation?.title || !translation?.body) return item
    const links = Array.isArray(translation.links) ? translation.links.slice(0, 2).filter(link => /^https:\/\//i.test(String(link?.url || ''))) : []
    const content = [translation.body, ...links.map(link => `${String(link.label || '').slice(0, 60)}: ${String(link.url).slice(0, 500)}`)].filter(Boolean).join('\n\n').slice(0, 4000)
    return { ...item, title: String(translation.title).slice(0, 100), content }
  })
  res.set('Cache-Control', 'no-store').json({ announcements: localized })
}

export function listAdminAnnouncements(_req, res) {
  res.json({ announcements: [...announcements].sort((a, b) => b.createdAt - a.createdAt) })
}

export function getChangelogs(_req, res) {
  res.set('Cache-Control', 'no-store').json({ changelogs })
}

export function listAdminChangelogs(_req, res) {
  res.set('Cache-Control', 'no-store').json({ changelogs })
}

export async function createChangelog(req, res) {
  const title = String(req.body?.title || '').trim()
  const content = String(req.body?.content || '').trim()
  if (title.length < 3 || title.length > 100 || content.length < 3 || content.length > 3000) return res.status(400).json({ message: 'Başlık 3–100, yama özeti 3–3000 karakter olmalı.' })
  const item = { id: randomUUID(), title, content, createdAt: Date.now(), version: String(req.body?.version || '').slice(0, 24) }
  changelogs = [item, ...changelogs].slice(0, 200)
  changelogQueue = save(changelogPath, changelogs, changelogQueue)
  await changelogQueue
  res.status(201).json({ changelog: item })
}

export async function createAnnouncement(req, res) {
  const title = String(req.body?.title || '').trim()
  const content = String(req.body?.content || '').trim()
  if (title.length < 3 || title.length > 100 || content.length < 3 || content.length > 4000) return res.status(400).json({ message: 'Başlık 3–100, duyuru 3–4000 karakter olmalı.' })
  const item = { id: randomUUID(), title, content, published: true, createdAt: Date.now(), createdBy: req.authUser.displayName || req.authUser.username }
  announcements = [item, ...announcements].slice(0, 200)
  announcementQueue = save(announcementsPath, announcements, announcementQueue)
  await announcementQueue
  res.status(201).json({ announcement: item })
}

export async function deleteAnnouncement(req, res) {
  const original = announcements
  announcements = announcements.filter(item => item.id !== req.params.id)
  if (original.length === announcements.length) return res.status(404).json({ message: 'Duyuru bulunamadı.' })
  announcementQueue = save(announcementsPath, announcements, announcementQueue)
  await announcementQueue
  res.json({ ok: true })
}

export async function getMySuggestions(req, res) {
  const server = getSharedServerForMember(req.params.serverId, req.authUser.id)
  const channel = server?.channels?.find(item => item.id === `${server.id}-oneriler` && item.type === 'suggestions')
  if (!server || !channel || !canViewServerChannel(server, channel, req.authUser.id)) return res.status(404).json({ message: 'Öneri kutusu bulunamadı.' })
  res.json({ suggestions: suggestions.filter(item => item.serverId === String(server.id) && item.authorId === req.authUser.id).map(({ id, content, status, createdAt, decisionAt }) => ({ id, content, status, createdAt, decisionAt })) })
}

export async function submitSuggestion(req, res) {
  const server = getSharedServerForMember(req.params.serverId, req.authUser.id)
  const channel = server?.channels?.find(item => item.id === `${server.id}-oneriler` && item.type === 'suggestions')
  if (!server || !channel || !canViewServerChannel(server, channel, req.authUser.id)) return res.status(404).json({ message: 'Öneri kutusu bulunamadı.' })
  const member = server.members?.find(item => String(item.id) === String(req.authUser.id))
  const permissions = new Set((member?.roleIds || []).flatMap(roleId => server.roles?.find(role => String(role.id) === String(roleId))?.permissions || []))
  const canManage = String(server.ownerId) === String(req.authUser.id) || ['administrator', 'manageServer', 'manageChannels'].some(permission => permissions.has(permission))
  if (channel.everyoneCanSend === false && !canManage) return res.status(403).json({ message: 'Bu öneri kanalında gönderim kapalı.' })
  const content = String(req.body?.content || '').trim()
  if (content.length < 10 || content.length > 3000) return res.status(400).json({ message: 'Önerin 10–3000 karakter olmalı.' })
  const item = { id: randomUUID(), serverId: String(server.id), serverName: server.name, authorId: req.authUser.id, authorName: req.authUser.displayName || req.authUser.username, authorEmail: req.authUser.email || '', content, status: 'pending', createdAt: Date.now(), decisionAt: null }
  suggestions = [item, ...suggestions].slice(0, 5000)
  suggestionQueue = save(suggestionsPath, suggestions, suggestionQueue)
  await suggestionQueue
  res.status(201).json({ suggestion: { id: item.id, content, status: item.status, createdAt: item.createdAt } })
}

export function listAdminSuggestions(_req, res) {
  res.set('Cache-Control', 'no-store').json({ suggestions: [...suggestions].sort((a, b) => b.createdAt - a.createdAt) })
}

export function getAdminBotSettings(_req, res) {
  res.set('Cache-Control', 'no-store').json({ settings: botSettings, profile: getDuckieSystemBotProfile() })
}

export async function updateAdminBotSettings(req, res) {
  const approvedMessage = String(req.body?.approvedMessage || '').trim()
  const rejectedMessage = String(req.body?.rejectedMessage || '').trim()
  const welcomeMessage = String(req.body?.welcomeMessage || defaultBotSettings.welcomeMessage).trim()
  const welcomeTourMessage = String(req.body?.welcomeTourMessage ?? botSettings.welcomeTourMessage ?? '').trim()
  const welcomeTipMessage = String(req.body?.welcomeTipMessage ?? botSettings.welcomeTipMessage ?? '').trim()
  if ([approvedMessage, rejectedMessage, welcomeMessage].some(message => message.length < 3 || message.length > 1000) || [welcomeTourMessage, welcomeTipMessage].some(message => message.length > 1000)) {
    return res.status(400).json({ message: 'Bot mesajları 3–1000 karakter olmalı.' })
  }
  let profile
  try { profile = await updateDuckieSystemBotProfile(req.body?.profile || {}) }
  catch (error) { return res.status(error.status || 400).json({ message: error.message || 'Duckie bot profili kaydedilemedi.' }) }
  botSettings = { approvedMessage, rejectedMessage, welcomeMessage, welcomeTourMessage, welcomeTipMessage }
  botSettingsQueue = save(botSettingsPath, botSettings, botSettingsQueue)
  await botSettingsQueue
  res.json({ ok: true, settings: botSettings, profile })
}

export async function sendNewAccountWelcome(user, io) {
  if (!user?.id) return
  const content = botSettings.welcomeMessage
    .replaceAll('{name}', String(user.displayName || user.username || 'Duckie kullanıcısı'))
    .replaceAll('{server}', 'Duckie')
  const fill = template => String(template || '').replaceAll('{name}', String(user.displayName || user.username || 'Duckie kullanıcısı')).replaceAll('{server}', 'Duckie').trim()
  try {
    await sendSystemDirectMessage(user.id, content, io, `welcome:${user.id}`)
    // Karşılama turu: kısa tanıtım ve ilk adım önerisi (boş bırakılan mesaj gönderilmez).
    if (fill(botSettings.welcomeTourMessage)) await sendSystemDirectMessage(user.id, fill(botSettings.welcomeTourMessage), io, `welcome-tour:${user.id}`)
    if (fill(botSettings.welcomeTipMessage)) await sendSystemDirectMessage(user.id, fill(botSettings.welcomeTipMessage), io, `welcome-tip:${user.id}`)
  }
  catch (error) { console.warn('[community] welcome DM could not be delivered:', error?.message || error) }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character])
}

async function sendDecisionEmail(item, decision) {
  const host = process.env.SMTP_HOST
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS
  if (!host || !user || !pass || !item.authorEmail) throw Object.assign(new Error('Öneri sahibine e-posta göndermek için SMTP ayarları ve hesap e-postası gerekli.'), { status: 503 })
  const transporter = nodemailer.createTransport({ host, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === 'true', auth: { user, pass } })
  const approved = decision === 'approved'
  const name = escapeHtml(item.authorName)
  const serverName = escapeHtml(item.serverName)
  const safeContent = escapeHtml(item.content).replace(/\n/g, '<br>')
  await transporter.sendMail({
    from: process.env.SMTP_FROM || user, to: item.authorEmail,
    subject: `Duckie öneriniz ${approved ? 'onaylandı' : 'reddedildi'}`,
    text: `Merhaba ${item.authorName},\n\n${item.serverName} sunucusuna gönderdiğiniz öneri ${approved ? 'onaylandı' : 'reddedildi'}.\n\nÖneriniz: ${item.content}`,
    html: `<div style="background:#10110f;padding:32px;font-family:Arial,sans-serif;color:#f6f1e6"><div style="max-width:560px;margin:auto;padding:28px;border:1px solid #4d3b1d;border-radius:18px;background:#191a17"><div style="color:#f2bd4e;font-size:11px;font-weight:bold;letter-spacing:2px">DUCKIE · ÖNERİ GERİ BİLDİRİMİ</div><h1 style="font-size:22px">Merhaba ${name}</h1><p><b>${serverName}</b> sunucusuna gönderdiğin öneri <b>${approved ? 'onaylandı' : 'reddedildi'}</b>.</p><blockquote style="margin:18px 0;padding:14px;border-left:3px solid #eab13f;background:#10110f;line-height:1.6">${safeContent}</blockquote></div></div>`,
  })
}

export async function decideSuggestion(req, res, io) {
  const item = suggestions.find(entry => entry.id === req.params.id)
  const decision = String(req.body?.decision || '')
  if (!item) return res.status(404).json({ message: 'Öneri bulunamadı.' })
  if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ message: 'Karar onay veya ret olmalı.' })
  if (suggestionDecisionsInFlight.has(item.id)) return res.status(409).json({ message: 'Bu öneri şu anda başka bir yönetici tarafından değerlendiriliyor.' })
  if (item.status !== 'pending') return res.status(409).json({ message: 'Bu öneri daha önce değerlendirilmiş.' })
  suggestionDecisionsInFlight.add(item.id)
  const template = decision === 'approved' ? botSettings.approvedMessage : botSettings.rejectedMessage
  const dmContent = template.replaceAll('{name}', item.authorName).replaceAll('{server}', item.serverName)
  try {
    await sendSystemDirectMessage(item.authorId, dmContent, io, `suggestion:${item.id}:${decision}`)
    let emailSent = false
    try { await sendDecisionEmail(item, decision); emailSent = true } catch { /* DM is the primary decision notice; email is optional. */ }
    item.status = decision
    item.decisionAt = Date.now()
    suggestionQueue = save(suggestionsPath, suggestions, suggestionQueue)
    await suggestionQueue
    res.json({ ok: true, dmSent: true, emailSent, suggestion: item })
  } catch (error) {
    res.status(500).json({ message: 'Öneri kararı Duckie DM’i gönderilemediği için kaydedilemedi.' })
  } finally {
    suggestionDecisionsInFlight.delete(item.id)
  }
}
