import { create } from 'zustand'
import { loadProfileMedia, uploadSharedProfileMedia } from '../utils/profileMediaStorage'
import { createGuildInvite } from '../utils/guildInvites'
import { applyCustomThemeValues, applyTheme, getCustomThemeValues, getSavedTheme, getThemeById, saveTheme } from './themes'
import { clearAuthSession, getAuthToken, getAuthUser, setAuthSession, setAuthUser } from '../utils/authSession'
import { beginAddingDeviceAccount, deviceAccountToken, forgetDeviceAccount } from '../utils/deviceAccounts'
import { playUiSound } from '../utils/uiSounds'
import { activateWallpaper, deactivateWallpaper } from '../utils/wallpaper'
import { apiUrl } from '../utils/api'
import { getNotificationPreferences } from '../utils/notificationPreferences'
import { channelAllowsNotification } from '../utils/channelNotifications'
import { isDesktopRuntime } from '../utils/isDesktopRuntime'
import { messageLengthError } from '../utils/messageLimits'
import { fetchPublicBundle, forgetIdentity, onKeysChange } from '../utils/e2ee'
import { clearDecryptCache, decryptDirectMessage, decryptDirectMessages, sealDirectMessage, shouldEncryptFor } from '../utils/e2ee/dm'

const localServerMigrations = new Set()
let presenceTimer
const dmLoadVersions = new Map()
const channelLoadVersions = new Map()
// DM araması durumu (DmCallBar.jsx motor anlık görüntüsünden doldurur)
const EMPTY_DM_VOICE = { participants: [], joined: false, connectionState: 'idle', muted: false, deafened: false, cameraOn: false, streaming: false, speaking: false, screenStream: null, cameraStream: null }
let relationshipLoadVersion = 0
const relationshipLoads = new Map()
const friendRequestInFlight = new Set()
const messageNotificationBaselines = new Set()
const notifiedMessageIds = new Set()
let messageSoundQueue = Promise.resolve()

function queueMessageNotificationSound() {
  if (!getNotificationPreferences().messageSound) return
  messageSoundQueue = messageSoundQueue.then(() => new Promise(resolve => {
    let finished = false
    const finish = () => { if (finished) return; finished = true; window.clearTimeout(timeout); resolve() }
    const timeout = window.setTimeout(finish, 8000)
    try {
      const sound = new Audio('/sounds/bildirim.mp3')
      sound.addEventListener('ended', finish, { once: true })
      sound.addEventListener('error', finish, { once: true })
      const playback = sound.play()
      playback?.catch(finish)
    } catch { finish() }
  }))
}

function notifyIncomingMessage(message, user, channelId = '') {
  if (!message?.id || message.author?.id === user?.id || notifiedMessageIds.has(message.id)) return
  notifiedMessageIds.add(message.id)
  if (channelId && !channelAllowsNotification(channelId, message, user?.id)) return
  if (user?.status === 'dnd' && !(message.mentionIds || []).includes(user?.id)) return
  queueMessageNotificationSound()
  const preferences = getNotificationPreferences()
  if (preferences.desktop && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    const notification = new Notification(message.author?.displayName || message.author?.username || 'Yeni mesaj', { body: message.e2ee && message.e2eeState !== 'ok' ? 'Yeni şifreli mesaj' : String(message.content || 'Yeni bir mesaj aldın.').slice(0, 180), tag: `duckie:${message.id}` })
    notification.onclick = () => { window.focus(); notification.close() }
  }
  if (notifiedMessageIds.size > 5000) notifiedMessageIds.delete(notifiedMessageIds.values().next().value)
}

function notifyIncomingMessages(scope, incomingMessages, existingMessages, user) {
  const baselineKey = `${user?.id || 'unknown'}:${scope}`
  const baselineEstablished = messageNotificationBaselines.has(baselineKey)
  const existingIds = new Set((existingMessages || []).map(message => message.id))
  const fresh = (incomingMessages || []).filter(message => message?.id && !existingIds.has(message.id))
  if (!baselineEstablished) {
    messageNotificationBaselines.add(baselineKey)
    for (const message of incomingMessages || []) {
      if (!message?.id) continue
      notifiedMessageIds.add(message.id)
      if (notifiedMessageIds.size > 5000) notifiedMessageIds.delete(notifiedMessageIds.values().next().value)
    }
    return
  }
  const channelId = scope.startsWith('channel:') ? scope.split(':')[2] : ''
  for (const message of fresh) {
    notifyIncomingMessage(message, user, channelId)
  }
}

function mergeDirectMessages(...groups) {
  const messages = new Map()
  for (const group of groups) {
    for (const message of group || []) {
      if (!message?.id || !message.author?.id) continue
      const existing = messages.get(message.id)
      messages.set(message.id, existing ? { ...existing, ...message, author: { ...existing.author, ...message.author } } : message)
    }
  }
  return [...messages.values()].sort((left, right) => {
    const leftTime = new Date(left.timestamp).getTime() || 0
    const rightTime = new Date(right.timestamp).getTime() || 0
    return leftTime - rightTime || String(left.id).localeCompare(String(right.id))
  })
}

const GAME_ART_CACHE_KEY = 'duckie:game-art-schema'
const GAME_ART_CACHE_SCHEMA = '2'

function getMe() {
  try {
    const u = getAuthUser()
    if (u) {
      let legacyMusicDataRemoved = false
      for (const field of ['spot' + 'ifyRefreshToken', 'spot' + 'ifyAccessToken', 'spot' + 'ifyTokenExpiresAt', 'spot' + 'ifyActivity']) {
        if (Object.hasOwn(u, field)) {
          delete u[field]
          legacyMusicDataRemoved = true
        }
      }
      if (['spot' + 'ify', 'music'].includes(u.activity?.type)) {
        u.activity = null
        legacyMusicDataRemoved = true
      }
      // Oyun görseli önbellek şeması: eski sürümde kaydedilen etkinlik görselleri (yerel Steam
      // önbelleği, sürümsüz Steam yolları) atılır; güncel görsel sunucudan yeniden gelir
      try {
        if (localStorage.getItem(GAME_ART_CACHE_KEY) !== GAME_ART_CACHE_SCHEMA) {
          if (u.activity?.type === 'game') { u.activity = null; legacyMusicDataRemoved = true }
          const users = JSON.parse(localStorage.getItem('cord-users') || '{}')
          for (const cached of Object.values(users)) if (cached?.activity?.type === 'game') cached.activity = null
          localStorage.setItem('cord-users', JSON.stringify(users))
          localStorage.setItem(GAME_ART_CACHE_KEY, GAME_ART_CACHE_SCHEMA)
        }
      } catch {}
      if (legacyMusicDataRemoved) {
        setAuthUser(u)
        try { if (localStorage.getItem('user')) localStorage.setItem('user', JSON.stringify(u)) } catch {}
      }
      const user = {
        id: u.id,
        username: u.username,
        displayName: u.displayName || u.username,
        email: u.email || '',
        emailVerified: Boolean(u.emailVerified),
        mfaEnabled: Boolean(u.mfaEnabled),
        phoneNumber: u.phoneNumber || null,
        avatarColor: u.avatarColor || '#5865f2',
        avatar: u.avatarMediaKey?.startsWith('cord-profile-media:') ? null : (u.avatar || null),
        avatarMediaKey: u.avatarMediaKey || null,
        avatarMediaType: u.avatarMediaType || '',
        avatarDecoration: u.avatarDecoration || '',
        banner: u.bannerMediaKey?.startsWith('cord-profile-media:') ? null : (u.banner || null),
        bannerMediaKey: u.bannerMediaKey || null,
        bannerMediaType: u.bannerMediaType || '',
        bio: u.bio || '',
        pronouns: u.pronouns || '',
        bannerColor: u.bannerColor || '#111113',
        customStatus: u.customStatus || '',
        profileTheme: u.profileTheme || null,
        uiTheme: u.uiTheme || null,
        uiThemeColors: u.uiThemeColors || null,
        nameStyle: u.nameStyle || 'classic',
        nameEffect: u.nameEffect || 'static',
        nameColor: u.nameColor || '#f2f3f5',
        profileEffect: u.profileEffect || '',
        nameplate: u.nameplate || '',
        activity: ['spot' + 'ify', 'music'].includes(u.activity?.type) ? null : (u.activity || null),
        activitySharingEnabled: Boolean(u.activitySharingEnabled),
        shareActivityWhenOnline: Boolean(u.shareActivityWhenOnline),
        voice: u.voice || null,
        socialResetAt: Number(u.socialResetAt) || 0,
        createdAt: u.createdAt || null,
        status: u.statusUntil && u.statusUntil <= Date.now() ? 'online' : (u.status || 'online'),
        statusUntil: u.statusUntil && u.statusUntil > Date.now() ? u.statusUntil : null,
      }
      return user
    }
  } catch {}
  return null
}

function getAccountData(accountId, socialResetAt = 0) {
  if (!accountId) return {}
  try {
    const stored = JSON.parse(localStorage.getItem(`cord-account:${accountId}`) || '{}')
    const token = getAuthToken()
    const remoteAccount = Boolean(token && token !== 'local-token')
    if (remoteAccount && (Object.hasOwn(stored, 'messages') || Object.hasOwn(stored, 'directMessages'))) {
      delete stored.messages
      delete stored.directMessages
      localStorage.setItem(`cord-account:${accountId}`, JSON.stringify(stored))
    }
    if (socialResetAt && Number(stored.socialResetAt) !== socialResetAt) return { servers: [], messages: {}, friends: [], pendingIn: [], pendingOut: [], blocked: [], directMessages: {}, mentionReads: {} }
    return {
      servers: Array.isArray(stored.servers) ? stored.servers.filter(server => server?.id).map(server => ({
        ...server,
        id: String(server.id),
        ownerId: server.ownerId ? String(server.ownerId) : server.ownerId,
        channels: (server.channels || []).filter(channel => channel?.id).map(channel => ({ ...channel, id: String(channel.id), categoryId: channel.categoryId ? String(channel.categoryId) : '' })),
      })) : [],
      messages: remoteAccount ? {} : (stored.messages || { genel: [], sohbet: [] }),
      friends: stored.friends || [],
      pendingIn: stored.pendingIn || [],
      pendingOut: stored.pendingOut || [],
      blocked: stored.blocked || [],
      directMessages: remoteAccount ? {} : (stored.directMessages || {}),
      mentionReads: stored.mentionReads || {},
    }
  } catch {
    return {}
  }
}

function everyoneLast(roles) {
  const ordered = [...(roles || [])]
  const index = ordered.findIndex(role => role.name === '@everyone')
  if (index >= 0 && index !== ordered.length - 1) ordered.push(...ordered.splice(index, 1))
  return ordered.map((role, position) => ({ ...role, position }))
}

function mergeMeIntoServers(servers, me) {
  return servers.map(server => {
    const ownerId = server.ownerId || server.members?.[0]?.id || me?.id
    const roles = (server.roles || []).filter(role => role.name !== 'Sunucu Sahibi' && role.id !== `${server.id}-owner`)
    const normalizedRoles = roles.map(role => ({ ...role, permissions: normalizeRolePermissions(role.permissions) }))
    if (!normalizedRoles.some(role => role.name === '@everyone')) normalizedRoles.unshift({ id: `${server.id}-everyone`, name: '@everyone', color: '#9da3ae', style: 'solid', icon: '', permissions: ['viewChannels', 'sendMessages', 'connect', 'speak'] })
    const orderedRoles = everyoneLast(normalizedRoles)
    const removedRoleIds = new Set((server.roles || []).filter(role => !orderedRoles.some(item => item.id === role.id)).map(role => role.id))
    const everyoneId = orderedRoles.find(role => role.name === '@everyone')?.id || `${server.id}-everyone`
    return {
      ...server,
      ownerId,
      settings: server.settings || { welcomeMessage: true, responseEncouragement: true, boostMessage: true, setupTips: true, activityNotifications: true, defaultNotifications: 'all', showMemberList: false, rulesEnabled: false, rules: [], autoMod: false },
      tag: server.tag || { text: '', icon: 'sword', color: '#9b7cff', enabled: false },
      roles: orderedRoles,
      members: (server.members || []).map(member => {
        const savedRoleIds = (member.roleIds || []).filter(id => !removedRoleIds.has(id))
        const current = member.id === me?.id ? { ...member, ...me } : member
        return { ...current, roleIds: savedRoleIds.length ? savedRoleIds : [everyoneId] }
      }),
    }
  })
}

function normalizeRolePermissions(permissions = []) {
  const aliases = { view: 'viewChannels', send: 'sendMessages', manage: 'manageServer', moderate: 'moderateMembers' }
  return [...new Set((Array.isArray(permissions) ? permissions : []).map(permission => aliases[permission] || permission))]
}

function normalizeRemoteServerSnapshot(server) {
  return {
    ...server,
    id: String(server.id),
    ownerId: String(server.ownerId || ''),
    channels: (server.channels || []).map(channel => ({ ...channel, id: String(channel.id), categoryId: channel.categoryId ? String(channel.categoryId) : '' })),
    categories: (server.categories || []).map(category => ({ ...category, id: String(category.id) })),
    roles: (server.roles || []).map(role => ({ ...role, id: String(role.id) })),
    members: (server.members || []).map(member => ({ ...member, id: String(member.id), roleIds: (member.roleIds || []).map(String) })),
    bans: (server.bans || []).map(String),
  }
}

function buildJoinedServer(snapshot, existing, me) {
  const removedMemberIds = new Set((snapshot.removedMemberIds || []).map(String))
  const mergedMembers = new Map((snapshot.members || []).filter(member => !removedMemberIds.has(String(member.id))).map(member => [member.id, member]))
  // Keep local-only presentation fields, but let the shared server snapshot
  // win for roles, channels, settings, and member data.
  const source = existing ? { ...existing, ...snapshot, members: [...mergedMembers.values()] } : snapshot
  const ownerId = source.ownerId || source.members?.[0]?.id
  const roles = (source.roles || []).filter(role => role.name !== 'Sunucu Sahibi' && role.id !== `${snapshot.id}-owner`).map(role => ({ ...role, permissions: normalizeRolePermissions(role.permissions) }))
  if (!roles.some(role => role.name === '@everyone')) roles.push({ id: `${snapshot.id}-everyone`, name: '@everyone', color: '#9da3ae', style: 'solid', permissions: ['viewChannels', 'sendMessages', 'connect', 'speak'] })
  const orderedRoles = everyoneLast(roles)
  const everyoneId = orderedRoles.find(role => role.name === '@everyone')?.id || `${snapshot.id}-everyone`
  const currentMembership = source.members?.find(member => member.id === me.id)
  const preservedRoleIds = (currentMembership?.roleIds || []).filter(id => orderedRoles.some(role => role.id === id))
  // Remote member snapshots can predate profile cosmetics; current account data wins.
  const joinedMe = { ...(currentMembership || {}), ...me, roleIds: preservedRoleIds.length ? preservedRoleIds : [everyoneId] }
  return {
    ...source,
    isRemoteSynced: true,
    ownerId,
    roles: orderedRoles,
    settings: source.settings || { welcomeMessage: true, responseEncouragement: true, boostMessage: true, setupTips: true, activityNotifications: true, defaultNotifications: 'all', rulesEnabled: false, rules: [], autoMod: false },
    tag: source.tag || { text: '', icon: 'sword', color: '#9b7cff', enabled: false },
    members: [...(source.members || []).filter(member => member.id !== me.id), joinedMe],
  }
}

function mergeRemoteServerSnapshots(currentServers, snapshots, me) {
  if (!me?.id) return currentServers
  const existingById = new Map(currentServers.map(server => [String(server.id), server]))
  const remoteIds = new Set((snapshots || []).map(server => String(server.id)))
  const remoteServers = (snapshots || []).map(server => {
    const id = String(server.id)
    const existing = existingById.get(id)
    // The backend increments updatedAt for server/member/role changes. Presence
    // and profile changes arrive separately through Socket.IO.
    if (existing?.isRemoteSynced && server.updatedAt && existing.updatedAt === server.updatedAt && Boolean(existing.isOfficial) === Boolean(server.isOfficial)) return existing
    return buildJoinedServer(normalizeRemoteServerSnapshot(server), existing, me)
  })
  const localServers = currentServers.filter(server => !server.isRemoteSynced && !remoteIds.has(String(server.id)))
  const nextServers = [...localServers, ...remoteServers]
  return nextServers.length === currentServers.length && nextServers.every((server, index) => server === currentServers[index])
    ? currentServers
    : nextServers
}


// Mesaj eylemlerinin sunucuya gideceği yol (yalnızca uzak sunuculardaki kanallar için)
function remoteChannelRoute(state, channelId) {
  const token = getAuthToken()
  if (!token || token === 'local-token') return ''
  const server = state.servers.find(item => (item.channels || []).some(channel => String(channel.id) === String(channelId)))
  if (!server || !(server.isRemoteSynced || server.customInviteCode || server.invites?.length)) return ''
  return `/api/servers/${encodeURIComponent(server.id)}/channels/${encodeURIComponent(channelId)}`
}
async function remoteMessageCall(path, method, body) {
  try {
    const response = await fetch(apiUrl(path), { method, headers: { Authorization: `Bearer ${getAuthToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    if (response.ok) return { ok: true }
    const result = await response.json().catch(() => ({}))
    return { ok: false, message: result.message || 'İşlem tamamlanamadı.' }
  } catch { return { ok: false, message: 'Sunucuya ulaşılamadı.' } }
}

async function serverApi(path, method = 'GET', body) {
  const token = getAuthToken()
  if (!token || token === 'local-token') return { ok: false, message: 'Sunucu işlemleri için oturum açman gerekiyor.' }
  try {
    const response = await fetch(apiUrl(path), {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}` },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    })
    const data = await response.json().catch(() => ({}))
    return response.ok ? { ok: true, data } : { ok: false, status: response.status, message: data.message || `Sunucu isteği başarısız (${response.status}).` }
  } catch {
    return { ok: false, message: 'Sunucuya ulaşılamadı.' }
  }
}

async function updateRemoteServerMember(serverId, userId, operation, details = {}) {
  const token = getAuthToken()
  if (!token || token === 'local-token') return { ok: true, local: true }
  try {
    const response = await fetch(apiUrl(`/api/servers/${encodeURIComponent(serverId)}/members/${encodeURIComponent(userId)}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ operation, ...details }),
    })
    const result = await response.json().catch(() => ({}))
    return response.ok ? { ok: true } : { ok: false, message: result.message || 'Üye işlemi kaydedilemedi.' }
  } catch {
    return { ok: false, message: 'Sunucuya ulaşılamadı; üye işlemi kaydedilemedi.' }
  }
}

const initialMe = getMe()
const initialAccountData = getAccountData(initialMe?.id, initialMe?.socialResetAt)
const initialTheme = initialMe?.uiTheme ? getThemeById(initialMe.uiTheme, initialMe.id) : getSavedTheme(initialMe?.id)
applyTheme(initialTheme)
activateWallpaper(initialMe?.id, initialTheme)
const initialDirectMessages = Object.fromEntries(Object.entries(initialAccountData.directMessages || {}).filter(([userId]) => userId !== initialMe?.id))

const useStore = create((set, get) => ({
  me: initialMe,

  // Gerçek arkadaşlar backend'den gelecek, şimdilik boş
  friends: initialAccountData.friends || [],
  pendingIn: initialAccountData.pendingIn || [],
  pendingOut: initialAccountData.pendingOut || [],
  pendingDmRequests: [],
  blocked: initialAccountData.blocked || [],
  directMessages: initialDirectMessages,
  mentionReads: initialAccountData.mentionReads || {},
  contactSettings: { hiddenDmUserIds: [], personalizations: {} },

  // Ana sayfa ilk açılışta boş gelir. Kullanıcılar kendi sunucularını oluşturur.
  servers: mergeMeIntoServers(initialAccountData.servers || [], initialMe),

  messages: initialAccountData.messages || { genel: [], sohbet: [] },

  // Ses/video durumu
  muted: false,
  deafened: false,
  cameraOn: false,
  streaming: false,
  cameraStream: null,
  screenStream: null,
  mediaError: '',
  inVoiceChannel: null, // { channelId, channelName, serverId }
  voiceConnectionState: 'idle',
  voiceMediaState: 'idle',
  voiceSessionId: null,
  voiceSessionRevision: 0,
  isSpeaking: false,
  voiceParticipants: [],
  voicePresence: [],
  voicePresenceRevisions: {},
  voicePresenceEpoch: null,
  pendingVoiceWatchUserId: null,
  voiceViewOpen: false,
  incomingDmCall: null,
  dmCall: null,
  // DM araması sunucu sesinden ayrı motorla yürür (components/Voice/DmCallBar.jsx); kendi susturma/sağırlaştırma durumu vardır
  dmVoice: { ...EMPTY_DM_VOICE },
  dmActionHandlers: null,
  voiceActionHandlers: null,

  // Profil modalı
  modal: null,
  serverSettingsServerId: null,
  profileModal: null, // 'self' | userId
  serverContextMenuId: null,
  serverContextMenuPosition: null,
  profileEditorOpen: false,
  themeId: initialTheme.id,

  // Actions
  toggleMute: () => set(s => ({ muted: !s.muted })),
  toggleDeaf: () => set(s => ({ deafened: !s.deafened, muted: !s.deafened ? true : s.muted })),
  toggleCamera: () => set(s => ({ cameraOn: !s.cameraOn })),
  toggleStream: () => set(s => ({ streaming: !s.streaming })),
  setCameraStream: (cameraStream) => set({ cameraStream }),
  setScreenStream: (screenStream) => set({ screenStream }),
  setMediaError: (mediaError) => set({ mediaError }),
  setCameraOn: (cameraOn) => set({ cameraOn }),
  setStreaming: (streaming) => set({ streaming }),
  setSpeaking: (isSpeaking) => set({ isSpeaking }),
  setVoiceParticipants: (voiceParticipants) => set({ voiceParticipants }),
  setVoiceConnectionState: voiceConnectionState => set({ voiceConnectionState }),
  setVoiceMediaState: voiceMediaState => set({ voiceMediaState }),
  setVoiceSession: (voiceSessionId, voiceSessionRevision = 0) => set({ voiceSessionId: voiceSessionId || null, voiceSessionRevision: Number(voiceSessionRevision) || 0 }),
  setVoicePresence: (voicePresence) => set(state => ({
    voicePresence,
    ...(Array.isArray(voicePresence) ? { voicePresenceRevisions: {}, voicePresenceEpoch: null } : {}),
  })),
  setVoicePresenceSnapshot: (users, revision, epoch) => set(state => {
    const snapshotRevision = Number(revision)
    if (!Number.isSafeInteger(snapshotRevision) || snapshotRevision < 0 || !Array.isArray(users)) return state
    const snapshotEpoch = typeof epoch === 'string' && epoch ? epoch : null
    const epochChanged = Boolean(snapshotEpoch && snapshotEpoch !== state.voicePresenceEpoch)
    const next = new Map()
    const revisions = epochChanged ? {} : { ...state.voicePresenceRevisions }
    const currentUsers = epochChanged ? [] : state.voicePresence
    for (const user of currentUsers) {
      const id = String(user.id)
      const lastRevision = Number(revisions[id] ?? user.voice?.presenceRevision ?? 0)
      if (lastRevision > snapshotRevision) next.set(id, user)
      else revisions[id] = snapshotRevision
    }
    for (const user of users) {
      if (!user?.id) continue
      const id = String(user.id)
      const lastRevision = Number(revisions[id] || 0)
      if (lastRevision > snapshotRevision) continue
      next.set(id, { ...user, voice: { ...(user.voice || {}), presenceRevision: snapshotRevision, ...(snapshotEpoch ? { presenceEpoch: snapshotEpoch } : {}) } })
      revisions[id] = snapshotRevision
    }
    return {
      voicePresence: [...next.values()],
      voicePresenceRevisions: revisions,
      ...(snapshotEpoch ? { voicePresenceEpoch: snapshotEpoch } : {}),
    }
  }),
  requestVoiceWatch: (userId) => set({ pendingVoiceWatchUserId: userId || null }),
  clearVoiceWatchRequest: () => set({ pendingVoiceWatchUserId: null }),
  upsertVoicePresence: (user) => set(state => {
    if (!user?.id) return state
    const id = String(user.id)
    const incomingEpoch = typeof user.voice?.presenceEpoch === 'string' && user.voice.presenceEpoch
      ? user.voice.presenceEpoch
      : typeof user.presenceEpoch === 'string' && user.presenceEpoch ? user.presenceEpoch : null
    if (incomingEpoch && incomingEpoch !== state.voicePresenceEpoch) {
      // A new server process starts a new revision sequence. Drop old-process
      // users/tombstones before accepting events from the new epoch.
      state = { ...state, voicePresence: [], voicePresenceRevisions: {}, voicePresenceEpoch: incomingEpoch }
    }
    const incomingPresenceRevision = Number(user.voice?.presenceRevision)
    const knownPresenceRevision = Number(state.voicePresenceRevisions[id] || 0)
    const previous = state.voicePresence.find(item => String(item.id) === String(user.id))
    // Presence revisions are globally monotonic on the server. Once a leave
    // event records revision N, a delayed join/update carrying revision N (or
    // an older packet) must not resurrect the user and cause sidebar flicker.
    // A duplicate update is harmless only while the user is still present.
    if (Number.isSafeInteger(incomingPresenceRevision)
      && incomingPresenceRevision <= knownPresenceRevision
      && !previous) return state
    if (Number.isSafeInteger(incomingPresenceRevision) && incomingPresenceRevision < knownPresenceRevision) return state
    const previousGeneration = Number(previous?.voice?.voiceGeneration)
    const nextGeneration = Number(user?.voice?.voiceGeneration)
    const previousSessionId = previous?.voice?.voiceSessionId
    const nextSessionId = user?.voice?.voiceSessionId
    if (Number.isSafeInteger(previousGeneration)) {
      // Ignore late events from an older logical voice session. For updates in
      // the same session, also reject revisions that arrive out of order.
      if (!Number.isSafeInteger(nextGeneration) || nextGeneration < previousGeneration) return state
      if (nextGeneration === previousGeneration && nextSessionId !== previousSessionId) return state
      if (nextGeneration === previousGeneration && Number(user.voice?.revision) < Number(previous.voice?.revision)) return state
    } else if (previousSessionId && nextSessionId === previousSessionId
      && Number(user?.voice?.revision) < Number(previous?.voice?.revision)) {
      return state
    }
    const sameSession = previousSessionId && previousSessionId === nextSessionId
    const nextUser = sameSession && previous?.voice && user?.voice && !Object.hasOwn(user.voice, 'streamPreview')
      ? { ...user, voice: { ...user.voice, streamPreview: previous.voice.streamPreview } }
      : user
    return {
      voicePresence: [...state.voicePresence.filter(item => String(item.id) !== String(user.id)), nextUser],
      ...(incomingEpoch ? { voicePresenceEpoch: incomingEpoch } : {}),
      ...(Number.isSafeInteger(incomingPresenceRevision)
        ? { voicePresenceRevisions: { ...state.voicePresenceRevisions, [id]: Math.max(knownPresenceRevision, incomingPresenceRevision) } }
        : {}),
    }
  }),
  updateVoicePreview: (user) => set(state => ({
    voicePresence: state.voicePresence.map(item => String(item.id) === String(user?.id) ? {
      ...item,
      voice: {
        ...(item.voice || {}),
        streamPreview: user?.voice?.streamPreview ?? null,
        ...(typeof user?.voice?.streamPreviewEnabled === 'boolean' ? { streamPreviewEnabled: user.voice.streamPreviewEnabled } : {}),
      },
    } : item),
  })),
  removeVoicePresence: (userId, voiceSessionId, presenceRevision, presenceEpoch) => set(state => {
    const id = String(userId ?? '')
    if (!id) return state
    const incomingEpoch = typeof presenceEpoch === 'string' && presenceEpoch ? presenceEpoch : null
    if (incomingEpoch && state.voicePresenceEpoch && incomingEpoch !== state.voicePresenceEpoch) return state
    if (incomingEpoch && incomingEpoch !== state.voicePresenceEpoch) {
      state = { ...state, voicePresence: [], voicePresenceRevisions: {}, voicePresenceEpoch: incomingEpoch }
    }
    const incomingRevision = Number(presenceRevision)
    const knownRevision = Number(state.voicePresenceRevisions[id] || 0)
    if (Number.isSafeInteger(incomingRevision) && incomingRevision < knownRevision) return state
    const current = state.voicePresence.find(user => String(user.id) === id)
    if (current && voiceSessionId && current.voice?.voiceSessionId && current.voice.voiceSessionId !== voiceSessionId) return state
    return {
      voicePresence: state.voicePresence.filter(user => String(user.id) !== id),
      ...(Number.isSafeInteger(incomingRevision)
        ? { voicePresenceRevisions: { ...state.voicePresenceRevisions, [id]: Math.max(knownRevision, incomingRevision) } }
        : {}),
    }
  }),
  setVoiceViewOpen: (voiceViewOpen) => set({ voiceViewOpen }),
  setIncomingDmCall: (incomingDmCall) => set({ incomingDmCall }),
  setDmCall: (dmCall) => set({ dmCall }),
  // DM aramasını başlat veya kabul et: sunucu ses kanalı açık kalır
  beginDmCall: dmCall => {
    if (!get().dmCall && !get().inVoiceChannel) playUiSound('voice-connect')
    set({ dmCall, dmVoice: { ...EMPTY_DM_VOICE, connectionState: 'joining' } })
  },
  patchDmVoice: patch => set(state => ({ dmVoice: { ...state.dmVoice, ...patch } })),
  setDmActionHandlers: dmActionHandlers => set({ dmActionHandlers }),
  leaveDmCall: () => {
    const { dmCall, dmVoice } = get()
    if (!dmCall) return
    playUiSound('voice-disconnect')
    dmVoice.cameraStream?.getTracks().forEach(track => track.stop())
    dmVoice.screenStream?.getTracks().forEach(track => track.stop())
    set({ dmCall: null, dmVoice: { ...EMPTY_DM_VOICE } })
  },
  setVoiceActionHandlers: (voiceActionHandlers) => set({ voiceActionHandlers }),
  receiveIncomingMessage: payload => {
    const { me } = get()
    const message = payload?.message
    // Sunucunun adımıza oluşturduğu mesajlar (karar sonucu, kart, kapsül...) yerelde eklenmediği için yankısı da alınır
    if (!me?.id || !message?.id || (message.author?.id === me.id && !(payload.kind === 'channel' && message.nextGen))) return
    if (payload.kind === 'dm' && payload.userId) {
      const friendId = payload.userId
      if (get().directMessages[friendId]?.messages?.some(item => item.id === message.id)) return
      // Şifreli DM yalnızca bu cihazda çözülür; bildirim çözülmüş metinle (ya da "Yeni şifreli mesaj") gösterilir
      void decryptDirectMessage(message).then(decrypted => {
        if (get().me?.id !== me.id || get().directMessages[friendId]?.messages?.some(item => item.id === message.id)) return
        notifyIncomingMessage(decrypted, me)
        set(state => ({ directMessages: {
          ...state.directMessages,
          [friendId]: { ...(state.directMessages[friendId] || {}), user: state.directMessages[friendId]?.user || decrypted.author, messages: mergeDirectMessages(state.directMessages[friendId]?.messages, [decrypted]) },
        } }))
      })
      return
    }
    if (payload.kind === 'channel' && payload.channelId && payload.serverId) {
      if ((get().messages[payload.channelId] || []).some(item => item.id === message.id)) return
      notifyIncomingMessage(message, me, payload.channelId)
      set(state => ({ messages: { ...state.messages, [payload.channelId]: [...(state.messages[payload.channelId] || []), message] } }))
    }
  },

  // Kendi gönderdiğimiz ve sunucunun onayladığı mesajı ekler (GIF gibi doğrudan gönderilenler)
  receiveOwnChannelMessage: (channelId, message) => {
    if (!channelId || !message?.id) return
    set(state => (state.messages[channelId] || []).some(item => item.id === message.id) ? state : { messages: { ...state.messages, [channelId]: [...(state.messages[channelId] || []), message] } })
  },
  receiveOwnDirectMessage: async (friendId, message) => {
    if (!friendId || !message?.id) return
    message = await decryptDirectMessage(message)
    set(state => ({ directMessages: { ...state.directMessages, [friendId]: { ...(state.directMessages[friendId] || {}), messages: mergeDirectMessages(state.directMessages[friendId]?.messages, [message]) } } }))
  },
  // Görüldü: karşı taraf mesajları okuduğunda (dm:read olayı)
  applyDirectMessageRead: payload => {
    if (!payload?.userId || !payload.readAt) return
    set(state => state.directMessages[payload.userId] ? { directMessages: { ...state.directMessages, [payload.userId]: { ...state.directMessages[payload.userId], peerReadAt: payload.readAt } } } : state)
  },
  // Sunucudan gelen mesaj güncellemesi (düzenleme, tepki, sabitleme, bot yanıtı)
  applyMessageUpdate: payload => {
    const message = payload?.message
    if (payload?.kind === 'dm' && payload.userId && payload.message?.id) {
      const peerId = String(payload.userId)
      void decryptDirectMessage(payload.message).then(updated => set(state => {
        const conversation = state.directMessages[peerId] || {}
        const list = conversation.messages || []
        const next = list.some(item => item.id === updated.id) ? list.map(item => item.id === updated.id ? { ...item, ...updated, pending: false } : item) : [...list, updated]
        return { directMessages: { ...state.directMessages, [peerId]: { ...conversation, messages: next } } }
      }))
      return
    }
    if (payload?.kind !== 'channel' || !payload.channelId || !message?.id) return
    set(state => {
      const list = state.messages[payload.channelId] || []
      if (!list.some(item => item.id === message.id)) return state
      return { messages: { ...state.messages, [payload.channelId]: list.map(item => item.id === message.id ? { ...item, ...message, pending: false } : item) } }
    })
  },
  applyMessageDelete: payload => {
    const ids = new Set((payload?.messageIds || [payload?.messageId]).filter(Boolean).map(String))
    if (payload?.kind === 'dm' && payload.userId && ids.size) {
      const peerId = String(payload.userId)
      set(state => state.directMessages[peerId] ? { directMessages: { ...state.directMessages, [peerId]: { ...state.directMessages[peerId], messages: (state.directMessages[peerId].messages || []).filter(item => !ids.has(String(item.id))) } } } : state)
      return
    }
    if (!payload?.channelId || !ids.size) return
    set(state => ({ messages: { ...state.messages, [payload.channelId]: (state.messages[payload.channelId] || []).filter(item => !ids.has(String(item.id))) } }))
  },
  // Yalnızca bu kullanıcının gördüğü bot yanıtları; saklanmaz, sayfa yenilenince kaybolur
  receiveEphemeralMessage: payload => {
    const message = payload?.message
    if (payload?.kind === 'dm' && payload.userId && payload.message?.id) {
      const peerId = String(payload.userId)
      set(state => {
        const conversation = state.directMessages[peerId] || {}
        const list = conversation.messages || []
        const next = list.some(item => item.id === payload.message.id) ? list.map(item => item.id === payload.message.id ? { ...item, ...payload.message, pending: false } : item) : [...list, payload.message]
        return { directMessages: { ...state.directMessages, [peerId]: { ...conversation, messages: next } } }
      })
      return
    }
    if (!payload?.channelId || !message?.id) return
    set(state => {
      const list = state.messages[payload.channelId] || []
      const next = list.some(item => item.id === message.id) ? list.map(item => item.id === message.id ? message : item) : [...list, message]
      return { messages: { ...state.messages, [payload.channelId]: next } }
    })
  },

  openDirectMessage: (friend) => {
    if (!friend?.id || friend.id === get().me?.id) return
    set(state => ({ directMessages: {
      ...state.directMessages,
      [friend.id]: { ...(state.directMessages[friend.id] || {}), user: friend, messages: state.directMessages[friend.id]?.messages || [] },
    } }))
  },
  loadDirectMessages: async (friendId) => {
    const token = getAuthToken()
    const accountId = get().me?.id
    if (!accountId || friendId === accountId || !token || token === 'local-token') return
    const key = `${accountId}:${friendId}`
    const messagesAtRequestStart = new Set((get().directMessages[friendId]?.messages || []).map(message => message.id))
    const version = (dmLoadVersions.get(key) || 0) + 1
    dmLoadVersions.set(key, version)
    try {
      const response = await fetch(apiUrl(`/users/@me/dms/${encodeURIComponent(friendId)}`), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      const result = await response.json()
      if (!response.ok) {
        if (result.blocked && get().me?.id === accountId && getAuthToken() === token) set(state => ({ directMessages: { ...state.directMessages, [friendId]: { ...(state.directMessages[friendId] || {}), blocked: true } } }))
        return
      }
      result.messages = await decryptDirectMessages(result.messages)
      if (get().me?.id !== accountId || getAuthToken() !== token || dmLoadVersions.get(key) !== version) return
      const peer = (result.messages || []).find(message => message.author?.id === friendId)?.author
      notifyIncomingMessages(`dm:${friendId}`, result.messages, get().directMessages[friendId]?.messages, get().me)
      set(state => {
        const current = state.directMessages[friendId]
        const arrivedDuringRequest = (current?.messages || []).filter(message => !messagesAtRequestStart.has(message.id))
        const messages = mergeDirectMessages(result.messages, arrivedDuringRequest)
        const directMessages = { ...state.directMessages }
        if (!messages.length && !result.user) delete directMessages[friendId]
        else directMessages[friendId] = { ...current, user: current?.user || result.user || peer, messages, blocked: Boolean(result.blocked), requestRequired: Boolean(result.requestRequired), requestPending: Boolean(result.requestPending), peerReadAt: result.peerReadAt || null }
        return { directMessages }
      })
    } catch {}
  },
  loadChannelMessages: async (serverId, channelId) => {
    const token = getAuthToken()
    const accountId = get().me?.id
    if (!accountId || !token || token === 'local-token') return
    const server = get().servers.find(item => String(item.id) === String(serverId))
    if (!server || !(server.isRemoteSynced || server.customInviteCode || server.invites?.length)) return
    const loadKey = `${accountId}:${serverId}:${channelId}`
    const version = (channelLoadVersions.get(loadKey) || 0) + 1
    channelLoadVersions.set(loadKey, version)
    const messagesAtRequestStart = new Set((get().messages[channelId] || []).map(message => message.id))
    try {
      const response = await fetch(apiUrl(`/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}/messages`), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return
      const result = await response.json()
      if (get().me?.id !== accountId || getAuthToken() !== token || channelLoadVersions.get(loadKey) !== version) return
      // Server channels are shared data: the backend history is authoritative.
      // Merging per-account local history made each member see a different chat.
      notifyIncomingMessages(`channel:${serverId}:${channelId}`, result.messages, get().messages[channelId], get().me)
      set(state => {
        // Gönderimi süren (pending) ve yalnızca bana görünen (ephemeral) mesajlar sunucu geçmişinde yok;
        // eskiden 30 sn yoklaması bunları siliyordu. Sunucuya ulaşmış bekleyen kopya ise atlanır.
        const confirmed = new Set((result.messages || []).map(message => message.clientMessageId).filter(Boolean))
        const keep = (state.messages[channelId] || []).filter(message => (!messagesAtRequestStart.has(message.id) || message.pending || message.ephemeral) && !(message.pending && confirmed.has(message.clientMessageId)))
        return { messages: { ...state.messages, [channelId]: mergeDirectMessages(result.messages, keep) } }
      })
    } catch {}
  },
  loadDirectMessageInbox: async () => {
    const token = getAuthToken()
    const accountId = get().me?.id
    if (!accountId || !token || token === 'local-token') return
    try {
      const response = await fetch(apiUrl('/users/@me/dms'), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return
      const result = await response.json()
      for (const item of result.conversations || []) item.messages = await decryptDirectMessages(item.messages)
      if (get().me?.id !== accountId || getAuthToken() !== token) return
      const stateBeforeUpdate = get()
      for (const item of result.conversations || []) {
        notifyIncomingMessages(`dm:${item.userId}`, item.messages, stateBeforeUpdate.directMessages[item.userId]?.messages, stateBeforeUpdate.me)
      }
      set(state => {
        const directMessages = { ...state.directMessages }
        for (const item of result.conversations || []) {
          const current = directMessages[item.userId]
          const merged = mergeDirectMessages(current?.messages, item.messages)
          const peer = item.user || (item.messages || []).find(message => message.author?.id === item.userId)?.author
          const friend = state.friends.find(user => user.id === item.userId)
          directMessages[item.userId] = { ...current, user: friend || current?.user || peer, messages: merged }
        }
        return { directMessages }
      })
    } catch {}
  },
  loadDirectMessageRequests: async () => {
    const token = getAuthToken()
    const accountId = get().me?.id
    if (!accountId || !token || token === 'local-token') return
    try {
      const response = await fetch(apiUrl('/users/@me/dm-requests'), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      const result = await response.json()
      const requests = await Promise.all((result.requests || []).map(async request => request.e2ee ? { ...request, body: (await decryptDirectMessage({ id: `request-${request.id}`, e2ee: request.e2ee })).content } : request))
      if (response.ok && get().me?.id === accountId && getAuthToken() === token) set({ pendingDmRequests: requests })
    } catch {}
  },
  sendDirectMessageRequest: async (userId, content) => {
    const token = getAuthToken()
    if (!get().me?.id || !token || token === 'local-token') return { ok: false, message: 'Oturum açılmadığı için istek gönderilemedi.' }
    try {
      const peer = { id: userId, isBot: get().directMessages[userId]?.user?.isBot }
      const peerBundle = await fetchPublicBundle(userId).catch(() => null)
      const body = await shouldEncryptFor(peer, peerBundle) ? { e2ee: await sealDirectMessage(userId, { text: String(content || '').trim() }) } : { content }
      const response = await fetch(apiUrl(`/users/@me/dms/${encodeURIComponent(userId)}/request`), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
      const result = await response.json()
      if (!response.ok) return { ok: false, message: result.message || 'Mesaj isteği gönderilemedi.' }
      set(state => ({ directMessages: { ...state.directMessages, [userId]: { ...(state.directMessages[userId] || {}), requestRequired: true, requestPending: true } } }))
      return { ok: true, pending: true }
    } catch (error) { return { ok: false, message: error?.code === 'LOCKED' ? error.message : 'Sunucuya ulaşılamadı; mesaj isteği gönderilemedi.', code: error?.code } }
  },
  decideDirectMessageRequest: async (requestId, action) => {
    const token = getAuthToken()
    if (!token || token === 'local-token') return { ok: false, message: 'Oturum açılmadığı için istek işlenemedi.' }
    try {
      const response = await fetch(apiUrl(`/users/@me/dm-requests/${encodeURIComponent(requestId)}/${action}`), { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
      const result = await response.json()
      if (!response.ok) return { ok: false, message: result.message || 'Mesaj isteği işlenemedi.' }
      set(state => ({ pendingDmRequests: state.pendingDmRequests.filter(item => item.id !== requestId) }))
      return { ok: true, message: result.message }
    } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; istek işlenemedi.' } }
  },
  sendDirectMessage: async (friendId, content, mentionIds = [], attachments = [], replyTo = null, gif = null) => {
    const text = String(content || '').trim()
    if (!text && !attachments.length && !gif) return { ok: false, message: 'Mesaj boş olamaz.' }
    const token = getAuthToken()
    const accountId = get().me?.id
    if (!accountId) return { ok: false, message: 'Oturum açılmadığı için mesaj gönderilemedi.' }
    if (friendId === accountId) return { ok: false, message: 'Kendi hesabına direkt mesaj gönderemezsin.' }
    if (get().blocked.some(user => user.id === friendId) || get().directMessages[friendId]?.blocked) return { ok: false, message: 'Engeli kaldırmadan bu kullanıcıya mesaj gönderemezsin.' }
    const localMessageId = `local-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`
    let message = {
      id: localMessageId,
      author: get().me,
      content: text,
      mentionIds,
      attachments,
      replyTo,
      ...(gif ? { gif } : {}),
      timestamp: new Date().toISOString(),
    }
    const appendMessage = item => set(state => ({ directMessages: {
      ...state.directMessages,
      [friendId]: { ...(state.directMessages[friendId] || {}), messages: mergeDirectMessages(state.directMessages[friendId]?.messages, [item]) },
    } }))
    const removeOptimisticMessage = () => set(state => ({ directMessages: {
      ...state.directMessages,
      [friendId]: { ...(state.directMessages[friendId] || {}), messages: (state.directMessages[friendId]?.messages || []).filter(item => item.id !== localMessageId) },
    } }))
    if (token && token !== 'local-token') {
      // Render the outgoing message immediately; persistence and network ACK
      // can take longer because the server encrypts and writes the chat store.
      appendMessage({ ...message, pending: true })
      try {
        // Uçtan uca şifreleme: zarf varsa sunucuya yalnızca o gider (bkz. utils/e2ee/dm.js)
        const peer = get().directMessages[friendId]?.user || get().friends.find(user => user.id === friendId) || { id: friendId }
        const peerBundle = peer.isBot ? null : await fetchPublicBundle(friendId).catch(() => null)
        const encrypted = attachments.some(item => item.e2ee) || await shouldEncryptFor(peer, peerBundle)
        const body = encrypted
          ? { e2ee: await sealDirectMessage(friendId, { text, gif, attachments, replyTo, mentionIds }), attachments: attachments.map(item => ({ id: item.id })), replyTo: replyTo ? { id: replyTo.id } : null }
          : { content: text, mentionIds, attachments, replyTo, ...(gif ? { gif } : {}) }
        const response = await fetch(apiUrl(`/users/@me/dms/${encodeURIComponent(friendId)}`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(body),
        })
        const result = await response.json()
        if (!response.ok) {
          if (get().me?.id === accountId) removeOptimisticMessage()
          return { ok: false, message: result.message || 'Mesaj gönderilemedi.', code: result.code }
        }
        message = await decryptDirectMessage(result.message)
      } catch (error) {
        if (error?.code === 'LOCKED' || error?.code === 'NO_KEYS') {
          if (get().me?.id === accountId) removeOptimisticMessage()
          return { ok: false, message: error.message, code: error.code }
        }
        if (get().me?.id === accountId) removeOptimisticMessage()
        return { ok: false, message: 'Sunucuya ulaşılamadı; mesaj gönderilemedi.' }
      }
    }
    if (get().me?.id !== accountId || getAuthToken() !== token) return { ok: false, message: 'Hesap değiştiği için mesaj açık konuşmaya eklenmedi.' }
    if (token && token !== 'local-token') {
      set(state => ({ directMessages: {
        ...state.directMessages,
        [friendId]: { ...(state.directMessages[friendId] || {}), messages: mergeDirectMessages((state.directMessages[friendId]?.messages || []).filter(item => item.id !== localMessageId), [message]) },
      } }))
    } else appendMessage(message)
    return { ok: true }
  },

  deleteDirectMessage: async (friendId, messageId) => {
    const state = get()
    const message = state.directMessages[friendId]?.messages?.find(item => item.id === messageId)
    if (!message || message.author?.id !== state.me?.id) return { ok: false, message: 'Yalnızca kendi mesajını silebilirsin.' }
    const token = getAuthToken()
    if (token && token !== 'local-token') {
      try {
        const response = await fetch(apiUrl(`/users/@me/dms/${encodeURIComponent(friendId)}/messages/${encodeURIComponent(messageId)}`), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) return { ok: false, message: result.message || 'Mesaj silinemedi.' }
      } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; mesaj silinemedi.' } }
    }
    set(current => ({ directMessages: { ...current.directMessages, [friendId]: { ...current.directMessages[friendId], messages: (current.directMessages[friendId]?.messages || []).filter(item => item.id !== messageId) } } }))
    return { ok: true }
  },

  editDirectMessage: async (friendId, messageId, content) => {
    const text = String(content || '').trim()
    if (!text) return { ok: false, message: 'Mesaj boş olamaz.' }
    const lengthError = messageLengthError(text)
    if (lengthError) return { ok: false, message: lengthError }
    const state = get()
    const message = state.directMessages[friendId]?.messages?.find(item => item.id === messageId)
    if (!message || message.author?.id !== state.me?.id) return { ok: false, message: 'Yalnızca kendi mesajını düzenleyebilirsin.' }
    const token = getAuthToken()
    let updated = { ...message, content: text, edited: true }
    if (token && token !== 'local-token') {
      try {
        // Şifreli mesaj yeniden şifrelenir; ekler, GIF ve alıntı aynı kalır
        const body = message.e2ee
          ? { e2ee: await sealDirectMessage(friendId, { text, gif: message.gif, attachments: message.attachments || [], replyTo: message.replyTo?.content !== undefined ? message.replyTo : null, mentionIds: message.mentionIds || [] }) }
          : { content: text }
        const response = await fetch(apiUrl(`/users/@me/dms/${encodeURIComponent(friendId)}/messages/${encodeURIComponent(messageId)}`), { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
        const result = await response.json().catch(() => ({}))
        if (!response.ok || !result.message) return { ok: false, message: result.message || 'Mesaj düzenlenemedi.' }
        updated = await decryptDirectMessage(result.message)
      } catch (error) { return { ok: false, message: error?.code ? error.message : 'Sunucuya ulaşılamadı; mesaj düzenlenemedi.' } }
    }
    set(current => ({ directMessages: { ...current.directMessages, [friendId]: { ...current.directMessages[friendId], messages: (current.directMessages[friendId]?.messages || []).map(item => item.id === messageId ? updated : item) } } }))
    return { ok: true }
  },

  joinVoice: (channelId, channelName, serverId) => {
    const current = get()
    const sameChannel = String(current.inVoiceChannel?.serverId || '') === String(serverId || '')
      && String(current.inVoiceChannel?.channelId || '') === String(channelId || '')
    if (sameChannel && ['joining', 'connecting', 'joined', 'reconnecting'].includes(current.voiceConnectionState)) return false
    const voice = { channelId, channelName, serverId, startedAt: new Date().toISOString(), requestedAt: performance.now(), joinRequestId: crypto.randomUUID() }
    if (!current.inVoiceChannel) playUiSound('voice-connect')
    try {
      const accountId = get().me?.id
      if (accountId) {
        const key = `duckie:voice-desired:${accountId}`
        if (String(serverId) === 'dm') localStorage.removeItem(key)
        else localStorage.setItem(key, JSON.stringify({ serverId: String(serverId), channelId: String(channelId) }))
      }
    } catch {}
    set({ inVoiceChannel: voice, voiceParticipants: [], voiceConnectionState: 'joining', voiceMediaState: 'idle', voiceSessionId: null, voiceSessionRevision: 0, mediaError: '' })
    return true
  },
  restoreDesiredVoice: () => {
    const accountId = get().me?.id
    if (!accountId || get().inVoiceChannel) return false
    try {
      const key = `duckie:voice-desired:${accountId}`
      const desired = JSON.parse(localStorage.getItem(key) || 'null')
      if (!desired?.serverId || !desired?.channelId) return false
      const server = get().servers.find(item => String(item.id) === String(desired.serverId))
      const channel = server?.channels?.find(item => String(item.id) === String(desired.channelId) && item.type === 'voice')
      if (!server || !channel) {
        localStorage.removeItem(key)
        return false
      }
      const voice = { channelId: String(channel.id), channelName: channel.name, serverId: String(server.id), startedAt: new Date().toISOString(), requestedAt: performance.now(), joinRequestId: crypto.randomUUID() }
      set({ inVoiceChannel: voice, voiceParticipants: [], voiceConnectionState: 'joining', voiceMediaState: 'idle', voiceSessionId: null, voiceSessionRevision: 0, mediaError: '' })
      return true
    } catch {
      return false
    }
  },
  leaveVoice: () => {
    const currentVoiceSessionId = get().voiceSessionId
    const currentUserId = get().me?.id
    try {
      if (currentUserId) localStorage.removeItem(`duckie:voice-desired:${currentUserId}`)
    } catch {}
    if (currentUserId) get().removeVoicePresence(currentUserId, currentVoiceSessionId)
    if (get().inVoiceChannel) playUiSound('voice-disconnect')
    get().cameraStream?.getTracks().forEach(track => track.stop())
    get().screenStream?.getTracks().forEach(track => track.stop())
    set({ inVoiceChannel: null, voiceConnectionState: 'idle', voiceMediaState: 'idle', voiceSessionId: null, voiceSessionRevision: 0, cameraOn: false, streaming: false, cameraStream: null, screenStream: null, voiceParticipants: [], voiceViewOpen: false })
    get().updateMe({ voice: null })
  },

  openModal: (name) => set({ modal: name }),
  markMentionsRead: key => set(state => ({ mentionReads: { ...state.mentionReads, [key]: Date.now() } })),
  closeModal: () => set({ modal: null }),

  openServerSettings: (serverId) => set({ serverSettingsServerId: serverId }),
  openServerContextMenu: (serverId, position = null) => set({ serverContextMenuId: serverId, serverContextMenuPosition: position }),
  closeServerContextMenu: () => set({ serverContextMenuId: null, serverContextMenuPosition: null }),
  closeServerSettings: () => set({ serverSettingsServerId: null }),

  openProfileModal: (who) => set({ profileModal: who }),
  closeProfileModal: () => set({ profileModal: null }),
  openProfileEditor: () => set({ profileModal: null, profileEditorOpen: true }),
  closeProfileEditor: () => set({ profileEditorOpen: false }),
  setTheme: (themeId) => {
    const accountId = get().me?.id
    const theme = getThemeById(themeId, accountId)
    if (!theme || theme.id !== themeId) return
    applyTheme(theme)
    saveTheme(theme.id, accountId)
    set({ themeId: theme.id })
    get().updateMe({ uiTheme: theme.id, uiThemeColors: getCustomThemeValues(accountId) })
  },
  applyThemeFromServer: (themeId, customColors) => {
    const accountId = get().me?.id
    if (!accountId || typeof themeId !== 'string') return
    applyCustomThemeValues(customColors, accountId)
    const theme = getThemeById(themeId, accountId)
    if (theme.id !== themeId) return
    saveTheme(theme.id, accountId)
    applyTheme(theme)
    const me = { ...get().me, uiTheme: theme.id }
    setAuthUser({ ...(getAuthUser() || {}), uiTheme: theme.id, uiThemeColors: customColors || getCustomThemeValues(accountId) })
    set({ me: { ...me, uiThemeColors: customColors || me.uiThemeColors }, themeId: theme.id })
  },
  applyAccountUpdate: (profile) => {
    if (!profile?.id || profile.id !== get().me?.id) return
    if (profile.uiTheme) get().applyThemeFromServer(profile.uiTheme, profile.uiThemeColors)
    const me = { ...get().me, ...profile }
    setAuthUser({ ...(getAuthUser() || {}), ...profile })
    set(state => ({ me, servers: mergeMeIntoServers(state.servers, me) }))
  },
  applyPresence: (presence) => {
    if (!presence?.id) return
    const mergeUser = user => user?.id === presence.id ? { ...user, ...presence } : user
    set(state => ({
      // Kendi durumun başkalarına "çevrimdışı" görünebilir (görünmez mod); yerel seçimi koru.
      me: state.me?.id === presence.id ? { ...state.me, ...presence, status: state.me.status, statusUntil: state.me.statusUntil } : state.me,
      friends: state.friends.map(mergeUser),
      pendingIn: state.pendingIn.map(mergeUser),
      pendingOut: state.pendingOut.map(mergeUser),
      servers: state.servers.map(server => ({ ...server, members: (server.members || []).map(mergeUser) })),
      directMessages: Object.fromEntries(Object.entries(state.directMessages).map(([id, conversation]) => [id, { ...conversation, user: mergeUser(conversation.user) }])),
      voiceParticipants: state.voiceParticipants.map(participant => ({ ...participant, user: mergeUser(participant.user) })),
      voicePresence: state.voicePresence.map(mergeUser),
    }))
    if (get().me?.id === presence.id) setAuthUser({ ...(getAuthUser() || {}), ...presence })
  },
  setPresence: (status, durationMs = null) => {
    if (presenceTimer) window.clearTimeout(presenceTimer)
    const statusUntil = durationMs ? Date.now() + durationMs : null
    get().updateMe({ status, statusUntil })
    if (durationMs && status !== 'online') {
      presenceTimer = window.setTimeout(() => get().updateMe({ status: 'online', statusUntil: null }), durationMs)
    }
  },

  setMe: (me) => {
    if (!me) return
    localStorage.setItem('user', JSON.stringify(me))
    try {
      const users = JSON.parse(localStorage.getItem('cord-users') || '{}')
      users[me.id] = me
      localStorage.setItem('cord-users', JSON.stringify(users))
    } catch {}
    const accountData = getAccountData(me.id, me.socialResetAt)
    const directMessages = Object.fromEntries(Object.entries(accountData.directMessages || {}).filter(([userId]) => userId !== me.id))
    const theme = me.uiTheme ? getThemeById(me.uiTheme, me.id) : getSavedTheme(me.id)
    if (me.uiTheme) saveTheme(theme.id, me.id)
    if (me.uiThemeColors) applyCustomThemeValues(me.uiThemeColors, me.id)
    const resolvedTheme = me.uiTheme ? getThemeById(me.uiTheme, me.id) : theme
    activateWallpaper(me.id, resolvedTheme)
    set({ ...accountData, mentionReads: accountData.mentionReads || {}, directMessages, contactSettings: { hiddenDmUserIds: [], personalizations: {} }, servers: mergeMeIntoServers(accountData.servers || [], me), me, themeId: resolvedTheme.id })
    void get().loadContactSettings()
  },

  loadContactSettings: async () => {
    const token = getAuthToken()
    const accountId = get().me?.id
    if (!accountId || !token || token === 'local-token') return
    try {
      const response = await fetch(apiUrl('/users/@me/contact-settings'), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return
      const settings = await response.json()
      if (get().me?.id !== accountId || getAuthToken() !== token) return
      set({ contactSettings: {
        hiddenDmUserIds: Array.isArray(settings.hiddenDmUserIds) ? settings.hiddenDmUserIds.map(String) : [],
        personalizations: settings.personalizations && typeof settings.personalizations === 'object' ? settings.personalizations : {},
      } })
    } catch {}
  },

  updateContactSettings: async (userId, updates) => {
    const token = getAuthToken()
    const accountId = get().me?.id
    if (!accountId || !userId || !token || token === 'local-token') return { ok: false, message: 'Bu ayar için çevrimiçi oturum gerekiyor.' }
    try {
      const response = await fetch(apiUrl(`/users/@me/contact-settings/${encodeURIComponent(userId)}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(updates),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) return { ok: false, message: result.message || 'Kişi ayarı kaydedilemedi.' }
      if (get().me?.id !== accountId || getAuthToken() !== token) return { ok: false, message: 'Hesap değişti; ayar uygulanmadı.' }
      set(state => ({ contactSettings: {
        hiddenDmUserIds: Array.isArray(result.hiddenDmUserIds) ? result.hiddenDmUserIds.map(String) : state.contactSettings.hiddenDmUserIds,
        personalizations: result.personalization
          ? { ...state.contactSettings.personalizations, [userId]: result.personalization }
          : state.contactSettings.personalizations,
      } }))
      return { ok: true }
    } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; ayar kaydedilemedi.' } }
  },

  // Profil güncelle (localStorage + store)
  updateMe: (updates) => {
    set(s => {
      const me = { ...s.me, ...updates }
      return {
        me,
        servers: s.servers.map(server => ({
          ...server,
          members: (server.members || []).map(member => member.id === me.id ? { ...member, ...updates } : member),
        })),
        friends: s.friends.map(friend => friend.id === me.id ? { ...friend, ...updates } : friend),
      }
    })
    try {
      const user = { ...(getAuthUser() || {}), ...updates }
      setAuthUser(user)
      const token = getAuthToken()
      const serverUpdates = Object.fromEntries(Object.entries(updates).filter(([key]) => [
        'displayName', 'bio', 'pronouns', 'bannerColor', 'customStatus', 'profileTheme', 'uiTheme', 'uiThemeColors', 'nameStyle', 'nameEffect', 'nameColor', 'profileEffect', 'avatarDecoration', 'nameplate', 'status', 'statusUntil', 'activity', 'activitySharingEnabled', 'shareActivityWhenOnline', 'voice', 'avatar', 'avatarColor', 'avatarMediaKey', 'avatarMediaType', 'banner', 'bannerMediaKey', 'bannerMediaType', 'mfaEnabled',
      ].includes(key)))
      if (typeof serverUpdates.avatar === 'string' && serverUpdates.avatar.startsWith('blob:')) delete serverUpdates.avatar
      if (typeof serverUpdates.banner === 'string' && serverUpdates.banner.startsWith('blob:')) delete serverUpdates.banner
      if (token && token !== 'local-token' && Object.keys(serverUpdates).length) {
        fetch(apiUrl('/users/@me'), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(serverUpdates),
        }).catch(() => {})
      }
    } catch {}
  },

  loadRelationships: async () => {
    const token = getAuthToken()
    const accountId = get().me?.id
    if (!accountId || !token || token === 'local-token') return
    const requestKey = `${accountId}:${token}`
    const pendingRequest = relationshipLoads.get(requestKey)
    if (pendingRequest) return pendingRequest

    const version = ++relationshipLoadVersion
    const request = (async () => {
      try {
        const response = await fetch(apiUrl('/users/@me/relationships'), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
        if (!response.ok) return
        const relationships = await response.json()
        if (version !== relationshipLoadVersion || get().me?.id !== accountId || getAuthToken() !== token) return
        const friends = relationships.friends || []
        const friendsById = new Map(friends.map(friend => [friend.id, friend]))
        set(state => ({
          friends,
          pendingIn: relationships.pendingIn || [],
          pendingOut: relationships.pendingOut || [],
          blocked: relationships.blocked || [],
          directMessages: Object.fromEntries(Object.entries(state.directMessages).map(([id, conversation]) => [id, {
            ...conversation,
            user: friendsById.get(id) || conversation.user,
          }])),
        }))
      } catch {}
    })()
    relationshipLoads.set(requestKey, request)
    try {
      await request
    } finally {
      if (relationshipLoads.get(requestKey) === request) relationshipLoads.delete(requestKey)
    }
  },

  syncSocialReset: async () => {
    const token = getAuthToken()
    const accountId = get().me?.id
    if (!token || token === 'local-token' || !accountId) return
    try {
      const response = await fetch(apiUrl('/users/@me'), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return
      const remoteUser = await response.json()
      if (get().me?.id !== accountId || getAuthToken() !== token) return
      const current = get().me
      const me = { ...current, ...remoteUser }
      const socialDataWasReset = Boolean(remoteUser.socialResetAt) && Number(current?.socialResetAt) !== Number(remoteUser.socialResetAt)
      setAuthUser(me)
      if (remoteUser.uiTheme) get().applyThemeFromServer(remoteUser.uiTheme, remoteUser.uiThemeColors)
      else if (!isDesktopRuntime() && get().themeId) {
        me.uiTheme = get().themeId
        me.uiThemeColors = getCustomThemeValues(accountId)
        get().updateMe({ uiTheme: me.uiTheme, uiThemeColors: me.uiThemeColors })
      }
      if (!socialDataWasReset) {
        set(state => ({ me, servers: mergeMeIntoServers(state.servers, me) }))
        return
      }
      const theme = me.uiTheme ? getThemeById(me.uiTheme, me.id) : getSavedTheme(me.id)
      activateWallpaper(me.id, theme)
      set({ me, servers: [], messages: {}, friends: [], pendingIn: [], pendingOut: [], blocked: [], directMessages: {}, mentionReads: {}, contactSettings: { hiddenDmUserIds: [], personalizations: {} }, themeId: theme.id })
    } catch {}
  },

  loadJoinedServers: async () => {
    const token = getAuthToken()
    if (!token || token === 'local-token') return false
    try {
      const me = get().me
      // Fetch and render the server list before migrating old local-only profile
      // media. Uploading a large avatar/banner must not block app startup.
      const response = await fetch(apiUrl('/users/@me/servers'), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return false
      const result = await response.json()
      set(state => {
        const servers = mergeRemoteServerSnapshots(state.servers, result.servers || [], state.me)
        return servers === state.servers ? state : { servers }
      })

      if (me?.id) void (async () => {
        const mediaUpdates = {}
        await Promise.all([
          ['avatar', 'avatarMediaKey', 'avatar', 'avatarMediaType'],
          ['banner', 'bannerMediaKey', 'banner', 'bannerMediaType'],
        ].map(async ([kind, keyField, valueField, typeField]) => {
          const key = me[keyField]
          if (!key?.startsWith('cord-profile-media:')) return
          try {
            const blob = await loadProfileMedia(key)
            if (!blob) return
            const shared = await uploadSharedProfileMedia(blob, kind)
            if (shared) Object.assign(mediaUpdates, { [valueField]: shared.url, [keyField]: null, [typeField]: shared.mediaType })
          } catch {}
        }))
        if (!Object.keys(mediaUpdates).length || get().me?.id !== me.id || getAuthToken() !== token) return
        const mediaResponse = await fetch(apiUrl('/users/@me'), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(mediaUpdates),
        })
        if (!mediaResponse.ok || get().me?.id !== me.id || getAuthToken() !== token) return
        const updatedMe = { ...get().me, ...mediaUpdates }
        setAuthUser({ ...(getAuthUser() || {}), ...mediaUpdates })
        set(state => ({ me: updatedMe, servers: state.servers.map(server => ({ ...server, members: (server.members || []).map(member => member.id === updatedMe.id ? { ...member, ...mediaUpdates } : member) })) }))
      })().catch(() => {})
      return true
    } catch { return false }
  },

  refreshJoinedServers: async () => {
    const token = getAuthToken()
    if (!token || token === 'local-token') return
    try {
      const response = await fetch(apiUrl('/users/@me/servers'), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return
      const result = await response.json()
      set(state => {
        const servers = mergeRemoteServerSnapshots(state.servers, result.servers || [], state.me)
        return servers === state.servers ? state : { servers }
      })
      // Eski sürümde yalnızca bu tarayıcıda oluşturulan sunucuları bir kez backend'e aktar.
      const me = get().me
      const localOnly = get().servers.filter(server => !server.isRemoteSynced && String(server.ownerId) === String(me?.id) && !server.isOfficial)
      for (const server of localOnly) {
        if (localServerMigrations.has(String(server.id))) continue
        localServerMigrations.add(String(server.id))
        const migrated = await createGuildInvite(server, server.customInviteCode || '')
        if (migrated.ok) {
          const fetched = await serverApi(`/api/servers/${encodeURIComponent(server.id)}`)
          if (fetched.ok) get().joinServer(fetched.data.server)
        }
      }
    } catch {}
  },

  sendFriendRequest: async (username) => {
    const { friends, pendingOut, pendingIn, blocked } = get()
    const tag = username.trim().toLowerCase()
    if (!tag) return { ok: false, msg: 'Kullanıcı adı boş olamaz.' }
    if (friends.some(f => f.username.toLowerCase() === tag))
      return { ok: false, msg: `${username} zaten arkadaşın.` }
    if (pendingOut.some(f => f.username.toLowerCase() === tag))
      return { ok: false, msg: 'Bu kullanıcıya zaten istek gönderdin.' }
    if (blocked.some(f => f.username.toLowerCase() === tag))
      return { ok: false, msg: 'Bu kullanıcıyı engelledin.' }
    if (friendRequestInFlight.has(tag)) return { ok: false, msg: 'İstek gönderiliyor, lütfen bekle.' }
    friendRequestInFlight.add(tag)
    const token = getAuthToken()
    try {
      const response = await fetch(apiUrl('/users/@me/friend-requests'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token || ''}` },
        body: JSON.stringify({ username: tag }),
      })
      const result = await response.json()
      if (!response.ok) {
        if (response.status === 409) await get().loadRelationships()
        return { ok: false, msg: result.message || 'Arkadaşlık isteği gönderilemedi.' }
      }
      if (result.status === 'accepted') {
        set(state => ({ friends: [...state.friends.filter(item => item.id !== result.user.id), result.user], pendingIn: state.pendingIn.filter(item => item.id !== result.user.id), pendingOut: state.pendingOut.filter(item => item.id !== result.user.id) }))
      } else set(state => ({ pendingOut: [...state.pendingOut.filter(item => item.id !== result.user.id), result.user] }))
      return { ok: true, msg: result.message }
    } catch { return { ok: false, msg: 'Sunucuya ulaşılamadı; arkadaşlık isteği gönderilemedi.' } }
    finally { friendRequestInFlight.delete(tag) }
  },

  cancelFriendRequest: async (id) => {
    const token = getAuthToken()
    try {
      const response = await fetch(apiUrl(`/users/@me/friend-requests/${encodeURIComponent(id)}`), { method: 'DELETE', headers: { Authorization: `Bearer ${token || ''}` } })
      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        if (response.status === 404) {
          await get().loadRelationships()
          if (!get().pendingOut.some(friend => friend.id === id)) return { ok: true }
          return { ok: false, message: 'Sunucu bu iptal isteğini tanımadı. Sunucu sürecini yeniden başlatıp tekrar dene.' }
        }
        return { ok: false, message: result.message || `İstek iptal edilemedi (HTTP ${response.status}).` }
      }
      set(state => ({ pendingOut: state.pendingOut.filter(friend => friend.id !== id) }))
      await get().loadRelationships()
      return { ok: true }
    } catch (error) {
      return { ok: false, message: `Sunucuya ulaşılamadı; istek iptal edilemedi. ${error?.message || ''}`.trim() }
    }
  },

  acceptFriend: async (id) => {
    const req = get().pendingIn.find(f => f.id === id)
    if (!req) return { ok: false, message: 'Arkadaşlık isteği bulunamadı.' }
    const token = getAuthToken()
    try {
      const response = await fetch(apiUrl(`/users/@me/friend-requests/${encodeURIComponent(id)}/accept`), { method: 'POST', headers: { Authorization: `Bearer ${token || ''}` } })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) return { ok: false, message: result.message || 'Arkadaşlık isteği kabul edilemedi.' }
      const acceptedUser = result.user ? { ...req, ...result.user } : req
      set(state => ({
        friends: [...state.friends.filter(friend => friend.id !== id), acceptedUser],
        pendingIn: state.pendingIn.filter(friend => friend.id !== id),
        directMessages: state.directMessages[id] ? { ...state.directMessages, [id]: { ...state.directMessages[id], user: acceptedUser } } : state.directMessages,
      }))
      await get().loadRelationships()
      return { ok: true, user: acceptedUser }
    } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; istek kabul edilemedi.' } }
  },

  declineFriend: async (id) => {
    const request = get().pendingIn.find(friend => friend.id === id)
    if (!request) return
    const token = getAuthToken()
    try {
      const response = await fetch(apiUrl(`/users/@me/friend-requests/${encodeURIComponent(id)}/decline`), { method: 'POST', headers: { Authorization: `Bearer ${token || ''}` } })
      if (!response.ok) return
      set(state => ({ pendingIn: state.pendingIn.filter(friend => friend.id !== id) }))
    } catch {}
  },

  removeFriend: async (id) => {
    const token = getAuthToken()
    try {
      const response = await fetch(apiUrl(`/users/@me/friends/${encodeURIComponent(id)}`), { method: 'DELETE', headers: { Authorization: `Bearer ${token || ''}` } })
      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        return { ok: false, message: result.message || 'Arkadaş kaldırılamadı.' }
      }
      set(state => ({ friends: state.friends.filter(friend => friend.id !== id), pendingIn: state.pendingIn.filter(friend => friend.id !== id), pendingOut: state.pendingOut.filter(friend => friend.id !== id) }))
      return { ok: true }
    } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; arkadaş kaldırılamadı.' } }
  },

  blockUser: async (id) => {
    const all = [...get().friends, ...get().pendingIn, ...get().pendingOut]
    const user = all.find(f => f.id === id) || get().servers.flatMap(server => server.members || []).find(member => member.id === id)
    const token = getAuthToken()
    try {
      const response = await fetch(apiUrl(`/users/@me/blocked/${encodeURIComponent(id)}`), { method: 'POST', headers: { Authorization: `Bearer ${token || ''}` } })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) return { ok: false, message: result.message || 'Kullanıcı engellenemedi.' }
    } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; kullanıcı engellenemedi.' } }
    set(s => ({
      friends: s.friends.filter(f => f.id !== id),
      pendingIn: s.pendingIn.filter(f => f.id !== id),
      pendingOut: s.pendingOut.filter(f => f.id !== id),
      blocked: user ? [...s.blocked.filter(item => item.id !== id), user] : s.blocked,
      directMessages: s.directMessages[id] ? { ...s.directMessages, [id]: { ...s.directMessages[id], blocked: true, messages: (s.directMessages[id].messages || []).map(message => message.author?.id === id ? { ...message, content: 'Engellediğin kullanıcıdan gelen mesaj gizlendi.', attachments: [], censored: true } : message) } } : s.directMessages,
    }))
    return { ok: true }
  },

  unblockUser: async id => {
    const token = getAuthToken()
    try {
      const response = await fetch(apiUrl(`/users/@me/blocked/${encodeURIComponent(id)}`), { method: 'DELETE', headers: { Authorization: `Bearer ${token || ''}` } })
      if (!response.ok) return { ok: false, message: 'Engel kaldırılamadı.' }
    } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; engel kaldırılamadı.' } }
    set(s => ({ blocked: s.blocked.filter(f => f.id !== id), directMessages: s.directMessages[id] ? { ...s.directMessages, [id]: { ...s.directMessages[id], blocked: false } } : s.directMessages }))
    await get().loadRelationships()
    return { ok: true }
  },

  sendMessage: async (channelId, text, attachments = [], replyTo = null, mentionIds = []) => {
    if (!text.trim() && attachments.length === 0) return
    const state = get()
    const { me } = state
    const channel = state.servers.flatMap(server => server.channels.map(item => ({ ...item, server }))).find(item => String(item.id) === String(channelId))
    if (channel) {
      const member = (channel.server.members || []).find(item => item.id === me?.id)
      if (member?.timeoutUntil && new Date(member.timeoutUntil).getTime() > Date.now()) return
    }
    const clientMessageId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const msg = {
      id: `local:${clientMessageId}`,
      clientMessageId,
      pending: true,
      author: me,
      content: text.trim(),
      mentionIds,
      attachments,
      replyTo,
      reactions: [],
      pinned: false,
      timestamp: new Date(),
    }
    const token = getAuthToken()
    if (token && token !== 'local-token' && channel?.server && (channel.server.isRemoteSynced || channel.server.customInviteCode || channel.server.invites?.length)) {
      set(s => ({ messages: { ...s.messages, [channelId]: [...(s.messages[channelId] || []), msg] } }))
      try {
        const post = () => fetch(apiUrl(`/api/servers/${encodeURIComponent(channel.server.id)}/channels/${encodeURIComponent(channelId)}/messages`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ content: msg.content, mentionIds, clientMessageId, ...(replyTo?.id ? { replyTo: { messageId: replyTo.id } } : {}), attachments: attachments.map(({ id, name, size, type }) => ({ id, name, size, type })) }),
        })
        // Ağ hatasında bir kez yeniden denenir; sunucu aynı clientMessageId'yi ikinci kez kaydetmez
        const response = await post().catch(() => new Promise(resolve => setTimeout(resolve, 1500)).then(post))
        const result = await response.json().catch(() => ({}))
        if (!response.ok || !result.message) {
          set(s => ({ messages: { ...s.messages, [channelId]: (s.messages[channelId] || []).filter(item => item.clientMessageId !== clientMessageId) } }))
          return { ok: false, message: result.message || 'Mesaj gönderilemedi.' }
        }
        // Aynı mesaj yoklamayla zaten geldiyse ikinci kopya oluşmasın
        set(s => ({ messages: { ...s.messages, [channelId]: (s.messages[channelId] || []).filter(item => item.id !== result.message.id).map(item => item.clientMessageId === clientMessageId ? { ...result.message, pending: false } : item) } }))
      } catch {
        set(s => ({ messages: { ...s.messages, [channelId]: (s.messages[channelId] || []).filter(item => item.clientMessageId !== clientMessageId) } }))
        return { ok: false, message: 'Sunucuya ulaşılamadı; mesaj gönderilemedi.' }
      }
      return { ok: true }
    }
    set(s => ({ messages: { ...s.messages, [channelId]: [...(s.messages[channelId] || []), msg] } }))
    return { ok: true }
  },

  editMessage: async (channelId, messageId, content) => {
    const previous = (get().messages[channelId] || []).find(message => message.id === messageId)
    set(state => ({ messages: { ...state.messages, [channelId]: (state.messages[channelId] || []).map(message => message.id === messageId ? { ...message, content, edited: true } : message) } }))
    const remote = remoteChannelRoute(get(), channelId)
    if (!remote) return { ok: true }
    const result = await remoteMessageCall(`${remote}/messages/${encodeURIComponent(messageId)}`, 'PATCH', { content })
    if (!result.ok && previous) set(state => ({ messages: { ...state.messages, [channelId]: (state.messages[channelId] || []).map(message => message.id === messageId ? previous : message) } }))
    return result
  },

  deleteMessage: async (channelId, messageId) => {
    const state = get()
    const message = (state.messages[channelId] || []).find(item => item.id === messageId)
    if (!message) return { ok: false, message: 'Mesaj bulunamadı.' }
    const channelEntry = state.servers.flatMap(server => (server.channels || []).map(channel => ({ server, channel }))).find(entry => String(entry.channel.id) === String(channelId))
    const token = getAuthToken()
    if (token && token !== 'local-token' && channelEntry?.server && (channelEntry.server.isRemoteSynced || channelEntry.server.customInviteCode || channelEntry.server.invites?.length)) {
      try {
        const response = await fetch(apiUrl(`/api/servers/${encodeURIComponent(channelEntry.server.id)}/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) return { ok: false, message: result.message || 'Mesaj silinemedi.' }
      } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; mesaj silinemedi.' } }
    }
    set(current => ({ messages: { ...current.messages, [channelId]: (current.messages[channelId] || []).filter(item => item.id !== messageId) } }))
    return { ok: true }
  },

  toggleMessagePin: async (channelId, messageId) => {
    const message = (get().messages[channelId] || []).find(item => item.id === messageId)
    if (!message) return { ok: false }
    const pinned = !message.pinned
    const remote = remoteChannelRoute(get(), channelId)
    if (remote) {
      const result = await remoteMessageCall(`${remote}/pins/${encodeURIComponent(messageId)}`, pinned ? 'PUT' : 'DELETE')
      if (!result.ok) return result
    }
    set(state => ({ messages: { ...state.messages, [channelId]: (state.messages[channelId] || []).map(item => item.id === messageId ? { ...item, pinned } : item) } }))
    return { ok: true }
  },

  toggleMessageReaction: (channelId, messageId, emoji, userId) => {
    const message = (get().messages[channelId] || []).find(item => item.id === messageId)
    const remote = remoteChannelRoute(get(), channelId)
    if (remote && message && !message.ephemeral) {
      const reacted = (message.reactions || []).some(reaction => reaction.emoji === emoji && reaction.userIds.includes(userId))
      void remoteMessageCall(`${remote}/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}/@me`, reacted ? 'DELETE' : 'PUT').then(result => {
        if (!result.ok) get().toggleLocalReaction(channelId, messageId, emoji, userId)
      })
    }
    get().toggleLocalReaction(channelId, messageId, emoji, userId)
  },

  toggleLocalReaction: (channelId, messageId, emoji, userId) => set(state => ({
    messages: {
      ...state.messages,
      [channelId]: (state.messages[channelId] || []).map(message => {
        if (message.id !== messageId) return message
        const reactions = message.reactions || []
        const current = reactions.find(reaction => reaction.emoji === emoji)
        if (!current) return { ...message, reactions: [...reactions, { emoji, userIds: [userId] }] }
        const userIds = current.userIds.includes(userId)
          ? current.userIds.filter(id => id !== userId)
          : [...current.userIds, userId]
        return { ...message, reactions: userIds.length
          ? reactions.map(reaction => reaction === current ? { ...reaction, userIds } : reaction)
          : reactions.filter(reaction => reaction !== current) }
      }),
    },
  })),

  forwardMessage: (message, channelId, senderName) => set(state => ({
    messages: {
      ...state.messages,
      [channelId]: [...(state.messages[channelId] || []), {
        ...message,
        id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        author: state.me,
        timestamp: new Date(),
        replyTo: null,
        reactions: [],
        pinned: false,
        forwardedFrom: senderName,
      }],
    },
  })),

  addServer: async (name, options = {}) => {
    if (!String(name || '').trim()) return null
    const result = await serverApi('/api/servers', 'POST', { name: String(name).trim(), ...(options.icon ? { icon: options.icon } : {}) })
    if (!result.ok) return { error: result.message }
    return get().joinServer(result.data.server)
  },

  updateServer: async (serverId, updates, action = 'Sunucu ayarları güncellendi') => {
    const currentServer = get().servers.find(server => String(server.id) === String(serverId))
    if (!currentServer) return { ok: false, message: 'Sunucu bulunamadı.' }
    // Resmi Duckie topluluğunun kanal ve izinleri sunucu tarafından yönetilir.
    if (currentServer.isOfficial && ['channels', 'categories', 'roles'].some(field => Object.hasOwn(updates || {}, field))) return { ok: false, message: 'Resmi sunucunun yapısı değiştirilemez.' }
    const normalizedUpdates = updates.roles
      ? { ...updates, roles: updates.roles.map((role, position) => ({ ...role, position })) }
      : updates
    // Kişisel alanlar (notlar, yok sayılanlar) yalnızca bu cihazda tutulur.
    const personalFields = ['memberNotes', 'ignoredMemberIds', 'mutedChannelIds', 'collapsedCategories']
    const sharedUpdates = Object.fromEntries(Object.entries(normalizedUpdates).filter(([key]) => !personalFields.includes(key)))
    set(state => ({
      servers: state.servers.map(server => server.id === serverId ? { ...server, ...normalizedUpdates } : server),
    }))
    if (!Object.keys(sharedUpdates).length) return { ok: true }
    const result = await serverApi(`/api/servers/${encodeURIComponent(serverId)}`, 'PATCH', { updates: sharedUpdates, action })
    if (!result.ok) {
      get().refreshJoinedServers()
      return { ok: false, message: result.message }
    }
    get().joinServer(result.data.server)
    return { ok: true }
  },

  removeServer: (serverId) => set(state => ({ servers: state.servers.filter(server => server.id !== serverId) })),

  // confirmation: { name } veya iki adımlı doğrulama açıksa { code }; sunucu tarafı da doğrular
  deleteServer: async (serverId, confirmation = {}) => {
    const server = get().servers.find(item => item.id === serverId)
    if (!server) return { ok: false, message: 'Sunucu bulunamadı.' }
    const token = getAuthToken()
    if (token && token !== 'local-token' && (server.isRemoteSynced || server.customInviteCode || server.invites?.length)) {
      try {
        const response = await fetch(apiUrl(`/api/servers/${encodeURIComponent(serverId)}`), { method: 'DELETE', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(confirmation) })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) {
          const codes = [...new Set([server.customInviteCode, ...(server.invites || []).map(invite => invite.code)].filter(Boolean))]
          // Compatibility with an already-running server process that predates DELETE /api/servers/:id.
          if (response.status === 404 && server.ownerId === get().me?.id && codes.length) {
            for (const code of codes) {
              const inviteResponse = await fetch(apiUrl(`/api/invites/${encodeURIComponent(code)}`), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
              const inviteResult = await inviteResponse.json().catch(() => ({}))
              if (!inviteResponse.ok) return { ok: false, message: inviteResult.message || `Sunucu daveti silinemedi (${inviteResponse.status}).` }
            }
          } else {
            const detail = result.message || (response.status === 404 ? 'Sunucu API kaydı bulunamadı; backend sürecini yeniden başlat.' : `Sunucu silinemedi (${response.status}).`)
            return { ok: false, message: detail, code: result.code || '' }
          }
        }
      } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; sunucu silinemedi.' } }
    }
    set(state => ({ servers: state.servers.filter(item => item.id !== serverId), serverContextMenuId: null, serverContextMenuPosition: null }))
    return { ok: true }
  },

  leaveServer: async serverId => {
    const server = get().servers.find(item => item.id === serverId)
    const me = get().me
    if (!server || !me || server.ownerId === me.id) return { ok: false, message: 'Sunucu sahibi sunucudan ayrılamaz.' }
    const result = await updateRemoteServerMember(serverId, me.id, 'leave')
    if (!result.ok) return result
    set(state => ({ servers: state.servers.filter(item => item.id !== serverId) }))
    return { ok: true }
  },

  claimServerTag: async (serverId, claimed) => {
    const me = get().me
    if (!me) return
    const result = await updateRemoteServerMember(serverId, me.id, 'tag', { claimed })
    if (!result.ok) return result
    set(state => ({ servers: state.servers.map(server => server.id === serverId ? {
      ...server,
      memberTags: { ...(server.memberTags || {}), [me.id]: claimed },
      members: (server.members || []).map(member => member.id === me.id ? { ...member, serverTagClaimed: claimed } : member),
    } : server) }))
    return { ok: true }
  },

  setMemberRole: async (serverId, userId, roleId, enabled) => {
    const result = await updateRemoteServerMember(serverId, userId, 'role', { roleId, enabled })
    if (!result.ok) return result
    set(state => ({
      servers: state.servers.map(server => server.id === serverId ? {
        ...server,
        members: (server.members || []).map(member => member.id !== userId ? member : {
          ...member,
          roleIds: enabled ? [...new Set([...(member.roleIds || []), roleId])] : (member.roleIds || []).filter(id => id !== roleId),
        }),
      } : server),
    }))
    return result
  },

  timeoutServerMember: async (serverId, userId, durationMs) => {
    const result = await updateRemoteServerMember(serverId, userId, 'timeout', { durationMs })
    if (!result.ok) return result
    set(state => ({
      servers: state.servers.map(server => server.id !== serverId ? server : {
        ...server,
        members: (server.members || []).map(member => member.id === userId ? { ...member, timeoutUntil: durationMs ? Date.now() + durationMs : null } : member),
      }),
    }))
    return result
  },

  kickServerMember: async (serverId, userId) => {
    const result = await updateRemoteServerMember(serverId, userId, 'kick')
    if (!result.ok) return result
    set(state => ({ servers: state.servers.map(server => server.id !== serverId ? server : {
      ...server,
      members: (server.members || []).filter(member => member.id !== userId),
    }) }))
    return result
  },

  banServerMember: async (serverId, userId) => {
    const result = await updateRemoteServerMember(serverId, userId, 'ban')
    if (!result.ok) return result
    set(state => ({ servers: state.servers.map(server => server.id !== serverId ? server : {
      ...server,
      bans: [...new Set([...(server.bans || []), userId])],
      members: (server.members || []).filter(member => member.id !== userId),
    }) }))
    return result
  },

  addChannel: async (serverId, details) => {
    const result = await serverApi(`/api/servers/${encodeURIComponent(serverId)}/channels`, 'POST', {
      name: String(details?.name || '').trim(),
      type: details?.type || 'text',
      categoryId: details?.categoryId || '',
      topic: details?.topic || '',
    })
    if (!result.ok) return { error: result.message }
    get().joinServer(result.data.server)
    return result.data.channel
  },

  updateChannel: async (serverId, channelId, updates) => {
    set(state => ({
      servers: state.servers.map(server => server.id === serverId
        ? { ...server, channels: server.channels.map(channel => channel.id === channelId ? { ...channel, ...updates } : channel) }
        : server),
    }))
    const result = await serverApi(`/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}`, 'PATCH', updates)
    if (!result.ok) {
      get().refreshJoinedServers()
      return { ok: false, message: result.message }
    }
    get().joinServer(result.data.server)
    return { ok: true }
  },

  removeChannel: async (serverId, channelId) => {
    const previous = get().servers
    set(state => ({
      servers: state.servers.map(server => server.id === serverId
        ? { ...server, channels: server.channels.filter(channel => channel.id !== channelId) }
        : server),
    }))
    const result = await serverApi(`/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}`, 'DELETE')
    if (!result.ok) {
      set({ servers: previous })
      return { ok: false, message: result.message }
    }
    get().joinServer(result.data.server)
    return { ok: true }
  },

  joinServer: (server) => {
    const { me } = get()
    if (!server?.id || !me) return null
    if ((server.bans || []).some(id => String(id) === String(me.id))) return null
    const existing = get().servers.find(item => String(item.id) === String(server.id))
    if (existing?.isRemoteSynced && server.updatedAt && existing.updatedAt === server.updatedAt && Boolean(existing.isOfficial) === Boolean(server.isOfficial)) return existing
    const joinedServer = buildJoinedServer(normalizeRemoteServerSnapshot(server), existing, me)
    set(state => {
      return {
        servers: existing
          ? state.servers.map(item => String(item.id) === String(server.id) ? joinedServer : item)
          : [...state.servers, joinedServer],
      }
    })
    return joinedServer
  },

  logout: async () => {
    const token = getAuthToken()
    const accountId = get().me?.id
    if (token && token !== 'local-token') {
      await fetch(apiUrl('/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {})
    }
    if (accountId) forgetDeviceAccount(accountId)
    // Şifreli mesaj anahtarları bu cihazdan silinir; yeniden girişte şifreyle tekrar açılır
    if (accountId) await forgetIdentity(accountId).catch(() => {})
    deactivateWallpaper()
    clearAuthSession()
    window.location.href = '/login'
  },

  // Bu cihazda kayıtlı başka bir hesaba geç (oturum kapatılmaz).
  switchDeviceAccount: async userId => {
    const target = String(userId || '')
    if (!target || target === String(get().me?.id)) return { ok: false, message: 'Bu hesap zaten açık.' }
    const token = deviceAccountToken(target)
    if (!token) return { ok: false, message: 'Bu hesap bu cihazda kayıtlı değil.' }
    try {
      const response = await fetch(apiUrl('/users/@me'), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) forgetDeviceAccount(target)
        return { ok: false, message: response.status === 401 ? 'Bu hesabın oturumu sona ermiş; yeniden giriş yapman gerekiyor.' : (result.message || 'Hesaba geçilemedi.') }
      }
      if (get().inVoiceChannel) get().leaveVoice()
      get().leaveDmCall()
      deactivateWallpaper()
      setAuthSession(token, result.user || result)
      window.location.href = '/friends'
      return { ok: true }
    } catch {
      return { ok: false, message: 'Duckie sunucusuna ulaşılamadı.' }
    }
  },

  addDeviceAccount: () => {
    beginAddingDeviceAccount()
    if (get().inVoiceChannel) get().leaveVoice()
    get().leaveDmCall()
    deactivateWallpaper()
    clearAuthSession()
    window.location.href = '/login'
  },
}))

useStore.subscribe((state) => {
  if (!state.me?.id) return
  try {
    const token = getAuthToken()
    const remoteAccount = Boolean(token && token !== 'local-token')
    localStorage.setItem(`cord-account:${state.me.id}`, JSON.stringify({
      servers: state.servers,
      messages: remoteAccount ? {} : state.messages,
      friends: state.friends,
      pendingIn: state.pendingIn,
      pendingOut: state.pendingOut,
      blocked: state.blocked,
      directMessages: remoteAccount ? {} : state.directMessages,
      mentionReads: state.mentionReads,
      socialResetAt: state.me.socialResetAt || 0,
    }))
  } catch {}
})

if (initialMe && (initialMe.avatarMediaKey || initialMe.bannerMediaKey)) {
  Promise.all([
    loadProfileMedia(initialMe.avatarMediaKey),
    loadProfileMedia(initialMe.bannerMediaKey),
  ]).then(([avatarBlob, bannerBlob]) => {
    const updates = {}
    if (avatarBlob) updates.avatar = URL.createObjectURL(avatarBlob)
    if (bannerBlob) updates.banner = URL.createObjectURL(bannerBlob)
    if (Object.keys(updates).length) useStore.setState(state => {
      const me = { ...state.me, ...updates }
      return { me, servers: mergeMeIntoServers(state.servers, me) }
    })
  }).catch(() => {})
}

if (initialMe?.id) void useStore.getState().loadContactSettings()

// Anahtarlar açılınca / değişince şifreli DM'ler yeniden çözülür (kilitli, doğrulanamadı vb.)
onKeysChange(async ({ type } = {}) => {
  clearDecryptCache()
  if (type === 'locked') return
  const { directMessages } = useStore.getState()
  for (const [peerId, conversation] of Object.entries(directMessages)) {
    if (!(conversation?.messages || []).some(message => message.e2ee)) continue
    const messages = await decryptDirectMessages(conversation.messages)
    useStore.setState(state => state.directMessages[peerId] ? { directMessages: { ...state.directMessages, [peerId]: { ...state.directMessages[peerId], messages: mergeDirectMessages(state.directMessages[peerId].messages, messages) } } } : state)
  }
  void useStore.getState().loadDirectMessageRequests()
})

export default useStore
