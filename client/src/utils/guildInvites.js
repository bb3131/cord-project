import { getAuthToken } from './authSession'
import { apiUrl } from './api'

const INVITE_REGISTRY_KEY = 'cord-guild-invite-registry'
const INVITE_ORIGIN = String(import.meta.env.VITE_INVITE_ORIGIN || 'https://duckie.com.tr').replace(/\/+$/, '')
const RESERVED_INVITE_CODES = new Set(['login', 'register', 'admin-panel', 'oauth', 'settings', 'join', 'friends', 'dm', 'servers', 'nitro', 'shop', 'quests', 'api', 'auth', 'users', 'admin', 'socket.io', 'v1', 'userinfo', 'assets'])

export function normalizeInviteCode(value) {
  let code = String(value || '').trim()
  if (/^(?:www\.)?(?:duckie\.gg|cord\.gg|duckie\.com\.tr)\//i.test(code)) code = `https://${code}`
  if (/^https?:\/\//i.test(code)) {
    try {
      const url = new URL(code)
      if (!['duckie.gg', 'www.duckie.gg', 'cord.gg', 'www.cord.gg', 'duckie.com.tr', 'www.duckie.com.tr'].includes(url.hostname.toLowerCase())) return ''
      const parts = url.pathname.split('/').filter(Boolean)
      code = parts[0]?.toLocaleLowerCase('en-US') === 'join' ? parts[1] : parts[0]
    } catch { return '' }
  } else {
    code = code.replace(/^\/+|\/+$/g, '')
    if (code.slice(0, 5).toLocaleLowerCase('en-US') === 'join/') code = code.slice(5)
  }
  try { code = decodeURIComponent(code) } catch { return '' }
  return code.normalize('NFC').toLocaleLowerCase('tr-TR')
}

export function isValidInviteCode(value) {
  const code = normalizeInviteCode(value)
  return /^[\p{L}\p{N}-]{3,24}$/u.test(code) && !RESERVED_INVITE_CODES.has(code)
}

export function invitePath(code) {
  return `/${encodeURIComponent(normalizeInviteCode(code))}`
}

export function inviteUrl(code) {
  return `${INVITE_ORIGIN}${invitePath(code)}`
}

export function extractInviteCodes(text) {
  const matcher = /(?:https?:\/\/)?(?:www\.)?(?:duckie\.gg|cord\.gg|duckie\.com\.tr)\/(?:join\/)?([%\p{L}\p{N}-]{3,72})/giu
  return [...String(text || '').matchAll(matcher)].map(match => normalizeInviteCode(match[1])).filter(isValidInviteCode)
}

function readRegistry() {
  try { return JSON.parse(localStorage.getItem(INVITE_REGISTRY_KEY) || '{}') } catch { return {} }
}

export function sanitizeInviteServer(server) {
  return {
    id: server.id,
    name: server.name,
    letter: server.letter || (server.name || 'S').trim().slice(0, 1).toLocaleUpperCase('tr-TR'),
    color: server.color || '#087f73',
    ownerId: server.ownerId,
    description: server.description || '',
    icon: server.icon || null,
    iconColor: server.iconColor,
    banner: server.banner || null,
    channels: (server.channels || []).map(channel => ({ id: channel.id, name: channel.name, type: channel.type, topic: channel.topic, position: channel.position, categoryId: channel.categoryId, slowMode: channel.slowMode, visibility: channel.visibility })),
    categories: (server.categories || []).map(category => ({ id: category.id, name: category.name, position: category.position })),
    roles: (server.roles || []).map(role => ({ id: role.id, name: role.name, color: role.color, style: role.style, icon: role.icon, permissions: role.permissions || [], separateMembers: Boolean(role.separateMembers), position: role.position })),
    settings: server.settings || {},
    tag: server.tag || null,
    members: (server.members || []).map(member => ({
      id: member.id,
      username: member.username,
      displayName: member.displayName,
      avatar: member.avatar || null,
      avatarMediaKey: member.avatarMediaKey || null,
      avatarColor: member.avatarColor,
      avatarMediaType: member.avatarMediaType,
      avatarDecoration: member.avatarDecoration || '',
      nameplate: member.nameplate || '',
      status: member.status,
      customStatus: member.customStatus,
      bio: member.bio,
      pronouns: member.pronouns || '',
      profileTheme: member.profileTheme || null,
      nameStyle: member.nameStyle || 'classic',
      nameEffect: member.nameEffect || 'static',
      nameColor: member.nameColor || '#f2f3f5',
      activitySharingEnabled: Boolean(member.activitySharingEnabled),
      activity: member.activitySharingEnabled ? member.activity || null : null,
      roleIds: member.roleIds || [],
      serverTagClaimed: Boolean(member.serverTagClaimed || server.memberTags?.[member.id]),
    })),
    memberTags: server.memberTags || {},
    invites: server.invites || [],
    customInviteCode: server.customInviteCode || '',
  }
}

export async function registerGuildInvite(server, code) {
  const normalized = normalizeInviteCode(code)
  if (!isValidInviteCode(normalized)) return { ok: false, error: 'Bağlantı 3–24 harf, sayı veya tire içermeli ve uygulama adresleriyle çakışmamalı.' }
  const publicServer = sanitizeInviteServer(server)
  try {
    const response = await fetch(apiUrl('/api/invites'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken() || ''}` },
      body: JSON.stringify({ code: normalized, server: publicServer }),
    })
    const result = await response.json()
    if (!response.ok) return { ok: false, error: result.message || 'Davet bağlantısı kaydedilemedi.' }
  } catch { return { ok: false, error: 'Davet sunucusuna ulaşılamadı. Sunucu uygulamasının çalıştığını kontrol et.' } }
  const registry = readRegistry()
  registry[normalized] = { serverId: server.id, server: publicServer, updatedAt: Date.now() }
  try { localStorage.setItem(INVITE_REGISTRY_KEY, JSON.stringify(registry)) }
  catch { return { ok: false, error: 'Davet bağlantısı bu tarayıcıda saklanamadı.' } }
  // Keep the shared invite URL short; the backend resolves its code for any account.
  const appUrl = inviteUrl(normalized)
  return { ok: true, code: normalized, url: appUrl, appUrl }
}

export async function createGuildInvite(server, requestedCode) {
  const registry = readRegistry()
  let code = normalizeInviteCode(requestedCode)
  if (!code) {
    do { code = globalThis.crypto?.randomUUID?.().replaceAll('-', '').slice(0, 12) || Math.random().toString(36).slice(2, 14) }
    while (registry[code] && registry[code].serverId !== server.id)
  }
  return registerGuildInvite(server, code)
}

export async function findGuildInvite(code) {
  const normalized = normalizeInviteCode(code)
  if (!normalized) return null
  try {
    const response = await fetch(apiUrl(`/api/invites/${encodeURIComponent(normalized)}`), {
    headers: { Authorization: `Bearer ${getAuthToken() || ''}` },
    })
    if (response.ok) return (await response.json()).server
  } catch {}
  return readRegistry()[normalized]?.server || null
}

export async function joinGuildInvite(code) {
  const normalized = normalizeInviteCode(code)
  if (!isValidInviteCode(normalized)) throw new Error('Davet bağlantısı bulunamadı veya geçersiz.')
  const response = await fetch(apiUrl(`/api/invites/${encodeURIComponent(normalized)}/join`), {
    method: 'POST', headers: { Authorization: `Bearer ${getAuthToken() || ''}` },
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.message || 'Davet ile sunucuya katılınamadı.')
  return result.server
}

export async function releaseGuildInvite(code, serverId) {
  const normalized = normalizeInviteCode(code)
  const registry = readRegistry()
  if (registry[normalized]?.serverId !== serverId) return
  try {
    await fetch(apiUrl(`/api/invites/${encodeURIComponent(normalized)}`), {
      method: 'DELETE', headers: { Authorization: `Bearer ${getAuthToken() || ''}` },
    })
  } catch {}
  delete registry[normalized]
  try { localStorage.setItem(INVITE_REGISTRY_KEY, JSON.stringify(registry)) } catch {}
}
