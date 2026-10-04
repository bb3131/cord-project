const INVITE_REGISTRY_KEY = 'cord-guild-invite-registry'

function readRegistry() {
  try { return JSON.parse(localStorage.getItem(INVITE_REGISTRY_KEY) || '{}') } catch { return {} }
}

export function sanitizeInviteServer(server) {
  return {
    id: server.id,
    name: server.name,
    ownerId: server.ownerId,
    description: server.description || '',
    icon: server.icon || null,
    iconColor: server.iconColor,
    banner: server.banner || null,
    channels: (server.channels || []).map(channel => ({ id: channel.id, name: channel.name, type: channel.type, topic: channel.topic, position: channel.position, categoryId: channel.categoryId })),
    roles: (server.roles || []).map(role => ({ id: role.id, name: role.name, color: role.color, style: role.style, icon: role.icon, permissions: role.permissions || [] })),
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
      status: member.status,
      customStatus: member.customStatus,
      bio: member.bio,
      roleIds: member.roleIds || [],
      serverTagClaimed: Boolean(member.serverTagClaimed || server.memberTags?.[member.id]),
    })),
    memberTags: server.memberTags || {},
    invites: server.invites || [],
    customInviteCode: server.customInviteCode || '',
  }
}

export async function registerGuildInvite(server, code) {
  const normalized = String(code || '').trim().toLowerCase()
  if (!/^[a-z0-9-]{3,24}$/.test(normalized)) return { ok: false, error: 'Bağlantı en az 3 karakter olmalı; harf, sayı ve tire kullan.' }
  const publicServer = sanitizeInviteServer(server)
  try {
    const response = await fetch('http://localhost:3001/api/invites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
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
  return { ok: true, code: normalized, url: `https://cord.gg/${encodeURIComponent(normalized)}`, appUrl: `${window.location.origin}/join/${encodeURIComponent(normalized)}` }
}

export async function createGuildInvite(server, requestedCode) {
  const registry = readRegistry()
  let code = String(requestedCode || '').trim().toLowerCase()
  if (!code) {
    do { code = globalThis.crypto?.randomUUID?.().replaceAll('-', '').slice(0, 12) || Math.random().toString(36).slice(2, 14) }
    while (registry[code] && registry[code].serverId !== server.id)
  }
  return registerGuildInvite(server, code)
}

export async function findGuildInvite(code) {
  const normalized = String(code || '').trim().toLowerCase()
  if (!normalized) return null
  try {
    const response = await fetch(`http://localhost:3001/api/invites/${encodeURIComponent(normalized)}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
    })
    if (response.ok) return (await response.json()).server
  } catch {}
  return readRegistry()[normalized]?.server || null
}

export async function joinGuildInvite(code) {
  const normalized = String(code || '').trim().toLowerCase()
  const response = await fetch(`http://localhost:3001/api/invites/${encodeURIComponent(normalized)}/join`, {
    method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.message || 'Davet ile sunucuya katılınamadı.')
  return result.server
}

export async function releaseGuildInvite(code, serverId) {
  const normalized = String(code || '').trim().toLowerCase()
  const registry = readRegistry()
  if (registry[normalized]?.serverId !== serverId) return
  try {
    await fetch(`http://localhost:3001/api/invites/${encodeURIComponent(normalized)}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
    })
  } catch {}
  delete registry[normalized]
  try { localStorage.setItem(INVITE_REGISTRY_KEY, JSON.stringify(registry)) } catch {}
}
