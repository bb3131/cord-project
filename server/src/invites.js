import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const storePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/invites.json')
let invites = {}
try { invites = JSON.parse(await readFile(storePath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }

async function persist() {
  await mkdir(path.dirname(storePath), { recursive: true })
  const temporaryFile = `${storePath}.${process.pid}.tmp`
  await writeFile(temporaryFile, JSON.stringify(invites, null, 2), 'utf8')
  await rename(temporaryFile, storePath)
}

export async function registerInvite(req, res) {
  const code = String(req.body?.code || '').trim().toLowerCase()
  const server = req.body?.server
  if (!/^[a-z0-9-]{3,24}$/.test(code) || !server?.id || !Array.isArray(server.members)) {
    return res.status(400).json({ message: 'Davet kodu veya sunucu bilgisi geçersiz.' })
  }
  if (server.ownerId !== req.authUser.id) return res.status(403).json({ message: 'Bu sunucunun sahibi davet oluşturabilir.' })
  const existing = invites[code]
  if (existing && existing.serverId !== server.id) return res.status(409).json({ message: 'Bu davet kodu başka bir sunucuda kullanılıyor.' })
  const sharedServer = { ...server }
  if (existing?.serverId === server.id) {
    const members = new Map((existing.server.members || []).map(member => [member.id, member]))
    for (const member of server.members || []) members.set(member.id, { ...members.get(member.id), ...member })
    sharedServer.members = [...members.values()]
  }
  invites[code] = { code, serverId: server.id, server: sharedServer, updatedAt: Date.now() }
  await persist()
  res.json({ ok: true })
}

function clientServer(server, code) {
  return {
    id: server.id, name: server.name, ownerId: server.ownerId, description: server.description || '',
    icon: server.icon || null, iconColor: server.iconColor, banner: server.banner || null,
    channels: (server.channels || []).map(({ id, name, type, topic, position, categoryId }) => ({ id, name, type, topic, position, categoryId })),
    roles: (server.roles || []).map(({ id, name, color, style, icon, permissions }) => ({ id, name, color, style, icon, permissions: permissions || [] })),
    settings: server.settings || {}, tag: server.tag || null,
    members: (server.members || []).map(member => ({
      id: member.id, username: member.username, displayName: member.displayName,
      avatar: member.avatar || null, avatarColor: member.avatarColor, avatarMediaType: member.avatarMediaType,
      avatarMediaKey: member.avatarMediaKey || null,
      status: member.status, customStatus: member.customStatus, bio: member.bio,
      roleIds: member.roleIds || [], serverTagClaimed: Boolean(member.serverTagClaimed),
    })),
    memberTags: server.memberTags || {}, customInviteCode: server.customInviteCode || '',
    invites: (server.invites || []).filter(invite => invite.code === code),
  }
}

export function getInvite(req, res) {
  const invite = invites[String(req.params.code || '').toLowerCase()]
  if (!invite) return res.status(404).json({ message: 'Davet bağlantısı bulunamadı veya geçersiz.' })
  res.json({ server: clientServer(invite.server, invite.code) })
}

export async function joinInvite(req, res) {
  const code = String(req.params.code || '').toLowerCase()
  const invite = invites[code]
  if (!invite) return res.status(404).json({ message: 'Davet bağlantısı bulunamadı veya geçersiz.' })
  const details = (invite.server.invites || []).find(item => item.code === code)
  if (!details || (details.expiresAt && details.expiresAt < Date.now()) || (details.maxUses && details.uses >= details.maxUses)) {
    return res.status(410).json({ message: 'Bu davet bağlantısının süresi dolmuş veya kullanım sınırına ulaşılmış.' })
  }
  if ((invite.server.bans || []).includes(req.authUser.id)) return res.status(403).json({ message: 'Bu sunucudan engellendiğin için katılamazsın.' })
  details.uses = (details.uses || 0) + 1
  const serverId = invite.server.id
  const everyoneId = invite.server.roles?.find(role => role.name === '@everyone')?.id || `${serverId}-everyone`
  const member = {
    id: req.authUser.id,
    username: req.authUser.username,
    displayName: req.authUser.displayName || req.authUser.username,
    avatar: req.authUser.avatar || null,
    avatarMediaKey: req.authUser.avatarMediaKey || null,
    avatarMediaType: req.authUser.avatarMediaType || '',
    avatarColor: req.authUser.avatarColor || '#5865f2',
    status: req.authUser.status || 'online',
    customStatus: req.authUser.customStatus || '',
    bio: req.authUser.bio || '',
    roleIds: [everyoneId],
  }
  for (const storedInvite of Object.values(invites)) {
    if (storedInvite.serverId !== serverId) continue
    const members = storedInvite.server.members || []
    const currentIndex = members.findIndex(existing => existing.id === member.id)
    if (currentIndex < 0) members.push(member)
    else members[currentIndex] = { ...members[currentIndex], ...member, roleIds: members[currentIndex].roleIds?.length ? members[currentIndex].roleIds : member.roleIds }
    storedInvite.server.members = members
    storedInvite.updatedAt = Date.now()
  }
  await persist()
  res.json({ server: clientServer(invite.server, code) })
}

export function getJoinedServers(req, res) {
  const byId = new Map()
  for (const invite of Object.values(invites)) {
    if (!invite.server?.members?.some(member => member.id === req.authUser.id)) continue
    const current = byId.get(invite.serverId)
    if (!current || invite.updatedAt > current.updatedAt) {
      byId.set(invite.serverId, { updatedAt: invite.updatedAt, server: clientServer(invite.server, invite.code) })
    }
  }
  res.json({ servers: [...byId.values()].map(item => item.server) })
}

export async function deleteInvite(req, res) {
  const code = String(req.params.code || '').toLowerCase()
  const invite = invites[code]
  if (!invite) return res.json({ ok: true })
  if (invite.server?.ownerId !== req.authUser.id) return res.status(403).json({ message: 'Bu davet bağlantısını kaldırma yetkin yok.' })
  delete invites[code]
  await persist()
  res.json({ ok: true })
}
