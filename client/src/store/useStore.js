import { create } from 'zustand'
import { loadProfileMedia } from '../utils/profileMediaStorage'
import { applyTheme, getSavedTheme, THEMES } from './themes'

let presenceTimer

function getMe() {
  try {
    const stored = localStorage.getItem('user')
    if (stored) {
      const u = JSON.parse(stored)
      const user = {
        id: u.id,
        username: u.username,
        displayName: u.displayName || u.username,
        email: u.email || '',
        emailVerified: Boolean(u.emailVerified),
        mfaEnabled: Boolean(u.mfaEnabled),
        phoneNumber: u.phoneNumber || null,
        avatarColor: u.avatarColor || '#5865f2',
        avatar: u.avatarMediaKey ? null : (u.avatar || null),
        avatarMediaKey: u.avatarMediaKey || null,
        avatarMediaType: u.avatarMediaType || '',
        banner: u.bannerMediaKey ? null : (u.banner || null),
        bannerMediaKey: u.bannerMediaKey || null,
        bannerMediaType: u.bannerMediaType || '',
        bio: u.bio || '',
        pronouns: u.pronouns || '',
        bannerColor: u.bannerColor || '#111113',
        customStatus: u.customStatus || '',
        createdAt: u.createdAt || null,
        status: u.statusUntil && u.statusUntil <= Date.now() ? 'online' : (u.status || 'online'),
        statusUntil: u.statusUntil && u.statusUntil > Date.now() ? u.statusUntil : null,
      }
      const users = JSON.parse(localStorage.getItem('cord-users') || '{}')
      users[user.id] = user
      localStorage.setItem('cord-users', JSON.stringify(users))
      return user
    }
  } catch {}
  return null
}

function getAccountData(accountId) {
  if (!accountId) return {}
  try {
    const stored = JSON.parse(localStorage.getItem(`cord-account:${accountId}`) || '{}')
    return {
      servers: Array.isArray(stored.servers) ? stored.servers : [],
      messages: stored.messages || { genel: [], sohbet: [] },
      friends: stored.friends || [],
      pendingIn: stored.pendingIn || [],
      pendingOut: stored.pendingOut || [],
      blocked: stored.blocked || [],
      directMessages: stored.directMessages || {},
    }
  } catch {
    return {}
  }
}

function mergeMeIntoServers(servers, me) {
  return servers.map(server => {
    const ownerId = server.ownerId || server.members?.[0]?.id || me?.id
    const roles = (server.roles || []).filter(role => role.name !== 'Sunucu Sahibi' && role.id !== `${server.id}-owner`)
    const normalizedRoles = roles.map(role => ({ ...role, permissions: normalizeRolePermissions(role.permissions) }))
    if (!normalizedRoles.some(role => role.name === '@everyone')) normalizedRoles.unshift({ id: `${server.id}-everyone`, name: '@everyone', color: '#9da3ae', style: 'solid', icon: '', permissions: ['view', 'send'] })
    const removedRoleIds = new Set((server.roles || []).filter(role => !normalizedRoles.some(item => item.id === role.id)).map(role => role.id))
    const everyoneId = normalizedRoles.find(role => role.name === '@everyone')?.id || `${server.id}-everyone`
    return {
      ...server,
      ownerId,
      settings: server.settings || { welcomeMessage: true, responseEncouragement: true, boostMessage: true, setupTips: true, activityNotifications: true, defaultNotifications: 'all', showMemberList: false, rulesEnabled: false, rules: [], autoMod: false },
      tag: server.tag || { text: '', icon: 'sword', color: '#9b7cff', enabled: false },
      roles: normalizedRoles,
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

const initialMe = getMe()
const initialAccountData = getAccountData(initialMe?.id)
const initialTheme = getSavedTheme()
applyTheme(initialTheme)

const useStore = create((set, get) => ({
  me: initialMe,

  // Gerçek arkadaşlar backend'den gelecek, şimdilik boş
  friends: initialAccountData.friends || [],
  pendingIn: initialAccountData.pendingIn || [],
  pendingOut: initialAccountData.pendingOut || [],
  blocked: initialAccountData.blocked || [],
  directMessages: initialAccountData.directMessages || {},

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
  isSpeaking: false,
  voiceParticipants: [],
  voiceViewOpen: false,
  incomingDmCall: null,

  // Profil modalı
  modal: null,
  serverSettingsServerId: null,
  profileModal: null, // 'self' | userId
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
  setVoiceViewOpen: (voiceViewOpen) => set({ voiceViewOpen }),
  setIncomingDmCall: (incomingDmCall) => set({ incomingDmCall }),

  openDirectMessage: (friend) => {
    if (!friend?.id) return
    set(state => ({ directMessages: {
      ...state.directMessages,
      [friend.id]: { ...(state.directMessages[friend.id] || {}), user: friend, messages: state.directMessages[friend.id]?.messages || [] },
    } }))
  },
  loadDirectMessages: async (friendId) => {
    const token = localStorage.getItem('token')
    if (!token || token === 'local-token') return
    try {
      const response = await fetch(`http://localhost:3001/users/@me/dms/${encodeURIComponent(friendId)}`, { headers: { Authorization: `Bearer ${token}` } })
      const result = await response.json()
      if (!response.ok) return
      set(state => ({ directMessages: {
        ...state.directMessages,
        [friendId]: { ...(state.directMessages[friendId] || {}), messages: result.messages || [] },
      } }))
    } catch {}
  },
  sendDirectMessage: async (friendId, content) => {
    const text = String(content || '').trim()
    if (!text) return { ok: false, message: 'Mesaj boş olamaz.' }
    const token = localStorage.getItem('token')
    let message = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      author: get().me,
      content: text,
      timestamp: new Date().toISOString(),
    }
    if (token && token !== 'local-token') {
      try {
        const response = await fetch(`http://localhost:3001/users/@me/dms/${encodeURIComponent(friendId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ content: text }),
        })
        const result = await response.json()
        if (!response.ok) return { ok: false, message: result.message || 'Mesaj gönderilemedi.' }
        message = result.message
      } catch { return { ok: false, message: 'Sunucuya ulaşılamadı; mesaj gönderilemedi.' } }
    }
    set(state => ({ directMessages: {
      ...state.directMessages,
      [friendId]: { ...(state.directMessages[friendId] || {}), messages: [...(state.directMessages[friendId]?.messages || []), message] },
    } }))
    return { ok: true }
  },

  joinVoice: (channelId, channelName, serverId) => set({ inVoiceChannel: { channelId, channelName, serverId } }),
  leaveVoice: () => {
    get().cameraStream?.getTracks().forEach(track => track.stop())
    get().screenStream?.getTracks().forEach(track => track.stop())
    set({ inVoiceChannel: null, cameraOn: false, streaming: false, cameraStream: null, screenStream: null, voiceParticipants: [], voiceViewOpen: false })
  },

  openModal: (name) => set({ modal: name }),
  closeModal: () => set({ modal: null }),

  openServerSettings: (serverId) => set({ serverSettingsServerId: serverId }),
  closeServerSettings: () => set({ serverSettingsServerId: null }),

  openProfileModal: (who) => set({ profileModal: who }),
  closeProfileModal: () => set({ profileModal: null }),
  openProfileEditor: () => set({ profileModal: null, profileEditorOpen: true }),
  closeProfileEditor: () => set({ profileEditorOpen: false }),
  setTheme: (themeId) => {
    const theme = THEMES.find(item => item.id === themeId)
    if (!theme) return
    applyTheme(theme)
    localStorage.setItem('cord-theme', theme.id)
    set({ themeId: theme.id })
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
    const accountData = getAccountData(me.id)
    set({ ...accountData, servers: mergeMeIntoServers(accountData.servers || [], me), me })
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
      const stored = JSON.parse(localStorage.getItem('user') || '{}')
      const user = { ...stored, ...updates }
      localStorage.setItem('user', JSON.stringify(user))
      const users = JSON.parse(localStorage.getItem('cord-users') || '{}')
      users[user.id] = user
      localStorage.setItem('cord-users', JSON.stringify(users))
      const token = localStorage.getItem('token')
      const serverUpdates = Object.fromEntries(Object.entries(updates).filter(([key]) => [
        'displayName', 'bio', 'pronouns', 'bannerColor', 'customStatus', 'status', 'statusUntil', 'avatar', 'avatarColor', 'avatarMediaKey', 'avatarMediaType', 'banner', 'bannerMediaKey', 'bannerMediaType', 'phoneNumber', 'mfaEnabled',
      ].includes(key)))
      if (typeof serverUpdates.avatar === 'string' && serverUpdates.avatar.startsWith('blob:')) delete serverUpdates.avatar
      if (typeof serverUpdates.banner === 'string' && serverUpdates.banner.startsWith('blob:')) delete serverUpdates.banner
      if (token && token !== 'local-token' && Object.keys(serverUpdates).length) {
        fetch('http://localhost:3001/users/@me', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(serverUpdates),
        }).catch(() => {})
      }
    } catch {}
  },

  loadRelationships: async () => {
    const token = localStorage.getItem('token')
    if (!token || token === 'local-token') return
    try {
      const response = await fetch('http://localhost:3001/users/@me/relationships', { headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return
      const relationships = await response.json()
      set({ friends: relationships.friends || [], pendingIn: relationships.pendingIn || [], pendingOut: relationships.pendingOut || [] })
    } catch {}
  },

  loadJoinedServers: async () => {
    const token = localStorage.getItem('token')
    if (!token || token === 'local-token') return
    try {
      const me = get().me
      const mediaMetadata = Object.fromEntries(Object.entries({
        avatarMediaKey: me?.avatarMediaKey,
        avatarMediaType: me?.avatarMediaType,
        bannerMediaKey: me?.bannerMediaKey,
        bannerMediaType: me?.bannerMediaType,
      }).filter(([, value]) => value !== undefined && value !== null))
      if (Object.keys(mediaMetadata).length) {
        await fetch('http://localhost:3001/users/@me', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(mediaMetadata),
        })
      }
      const response = await fetch('http://localhost:3001/users/@me/servers', { headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return
      const result = await response.json()
      for (const server of result.servers || []) get().joinServer(server)
    } catch {}
  },

  refreshJoinedServers: async () => {
    const token = localStorage.getItem('token')
    if (!token || token === 'local-token') return
    try {
      const response = await fetch('http://localhost:3001/users/@me/servers', { headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return
      const result = await response.json()
      for (const server of result.servers || []) get().joinServer(server)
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
    const token = localStorage.getItem('token')
    try {
      const response = await fetch('http://localhost:3001/users/@me/friend-requests', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token || ''}` },
        body: JSON.stringify({ username: tag }),
      })
      const result = await response.json()
      if (!response.ok) return { ok: false, msg: result.message || 'Arkadaşlık isteği gönderilemedi.' }
      if (result.status === 'accepted') {
        set(state => ({ friends: [...state.friends.filter(item => item.id !== result.user.id), result.user], pendingIn: state.pendingIn.filter(item => item.id !== result.user.id), pendingOut: state.pendingOut.filter(item => item.id !== result.user.id) }))
      } else set(state => ({ pendingOut: [...state.pendingOut.filter(item => item.id !== result.user.id), result.user] }))
      return { ok: true, msg: result.message }
    } catch { return { ok: false, msg: 'Sunucuya ulaşılamadı; arkadaşlık isteği gönderilemedi.' } }
  },

  acceptFriend: async (id) => {
    const req = get().pendingIn.find(f => f.id === id)
    if (!req) return
    const token = localStorage.getItem('token')
    try {
      const response = await fetch(`http://localhost:3001/users/@me/friend-requests/${encodeURIComponent(id)}/accept`, { method: 'POST', headers: { Authorization: `Bearer ${token || ''}` } })
      if (!response.ok) return
    } catch { return }
    set(s => ({ friends: [...s.friends, req], pendingIn: s.pendingIn.filter(f => f.id !== id) }))
  },

  declineFriend: async (id) => {
    const request = get().pendingIn.find(friend => friend.id === id)
    if (!request) return
    const token = localStorage.getItem('token')
    try {
      const response = await fetch(`http://localhost:3001/users/@me/friend-requests/${encodeURIComponent(id)}/decline`, { method: 'POST', headers: { Authorization: `Bearer ${token || ''}` } })
      if (!response.ok) return
      set(state => ({ pendingIn: state.pendingIn.filter(friend => friend.id !== id) }))
    } catch {}
  },

  removeFriend: async (id) => {
    const token = localStorage.getItem('token')
    try {
      const response = await fetch(`http://localhost:3001/users/@me/friends/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token || ''}` } })
      if (!response.ok) return
      set(state => ({ friends: state.friends.filter(friend => friend.id !== id), pendingIn: state.pendingIn.filter(friend => friend.id !== id), pendingOut: state.pendingOut.filter(friend => friend.id !== id) }))
    } catch {}
  },

  blockUser: (id) => {
    const all = [...get().friends, ...get().pendingIn, ...get().pendingOut]
    const user = all.find(f => f.id === id) || get().servers.flatMap(server => server.members || []).find(member => member.id === id)
    set(s => ({
      friends: s.friends.filter(f => f.id !== id),
      pendingIn: s.pendingIn.filter(f => f.id !== id),
      pendingOut: s.pendingOut.filter(f => f.id !== id),
      blocked: user ? [...s.blocked.filter(item => item.id !== id), user] : s.blocked,
    }))
  },

  unblockUser: (id) => set(s => ({ blocked: s.blocked.filter(f => f.id !== id) })),

  sendMessage: (channelId, text, attachments = [], replyTo = null) => {
    if (!text.trim() && attachments.length === 0) return
    const state = get()
    const { me } = state
    const channel = state.servers.flatMap(server => server.channels.map(item => ({ ...item, server }))).find(item => item.id === channelId)
    if (channel) {
      const member = (channel.server.members || []).find(item => item.id === me?.id)
      if (member?.timeoutUntil && new Date(member.timeoutUntil).getTime() > Date.now()) return
    }
    const msg = {
      id: Date.now().toString(),
      author: me,
      content: text.trim(),
      attachments,
      replyTo,
      reactions: [],
      pinned: false,
      timestamp: new Date(),
    }
    set(s => ({ messages: { ...s.messages, [channelId]: [...(s.messages[channelId] || []), msg] } }))
  },

  editMessage: (channelId, messageId, content) => set(state => ({
    messages: {
      ...state.messages,
      [channelId]: (state.messages[channelId] || []).map(message => message.id === messageId
        ? { ...message, content, edited: true }
        : message),
    },
  })),

  deleteMessage: (channelId, messageId) => set(state => ({
    messages: {
      ...state.messages,
      [channelId]: (state.messages[channelId] || []).filter(message => message.id !== messageId),
    },
  })),

  toggleMessagePin: (channelId, messageId) => set(state => ({
    messages: {
      ...state.messages,
      [channelId]: (state.messages[channelId] || []).map(message => message.id === messageId
        ? { ...message, pinned: !message.pinned }
        : message),
    },
  })),

  toggleMessageReaction: (channelId, messageId, emoji, userId) => set(state => ({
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

  addServer: (name) => {
    if (!name.trim()) return
    const { me } = get()
    const serverId = Date.now().toString()
    const newServer = {
      id: serverId,
      ownerId: me?.id,
      createdAt: Date.now(),
      name: name.trim(),
      letter: name.trim()[0].toUpperCase(),
      color: '#5865f2',
      description: '',
      banner: '',
      icon: '',
      features: ['', '', '', '', ''],
      tag: { text: '', icon: 'sword', color: '#9b7cff', enabled: false },
      communityEnabled: false,
      access: 'invite',
      settings: { welcomeMessage: true, responseEncouragement: true, boostMessage: true, setupTips: true, activityNotifications: true, defaultNotifications: 'all', showMemberList: false, rulesEnabled: false, rules: [], autoMod: false },
      roles: [
        { id: `${serverId}-everyone`, name: '@everyone', color: '#9da3ae', style: 'solid', icon: '', permissions: ['viewChannels', 'sendMessages'] },
      ],
      memberTags: {},
      invites: [],
      emojis: [],
      stickers: [],
      voiceSounds: [],
      integrations: [],
      auditLog: [],
      channels: [
        { id: `${serverId}-genel`, name: 'genel', type: 'text' },
        { id: `${serverId}-ses`, name: 'Genel', type: 'voice' },
      ],
      members: me ? [{ ...me, roleIds: [`${serverId}-everyone`] }] : [],
    }
    set(s => ({ servers: [...s.servers, newServer] }))
    return newServer
  },

  updateServer: (serverId, updates, action = 'Sunucu ayarları güncellendi') => set(state => ({
    servers: state.servers.map(server => server.id === serverId ? {
      ...server,
      ...updates,
      auditLog: [{ id: `${Date.now()}-${Math.random()}`, action, actor: state.me?.displayName || state.me?.username || 'Kullanıcı', timestamp: Date.now() }, ...(server.auditLog || [])].slice(0, 100),
    } : server),
  })),

  removeServer: (serverId) => set(state => ({ servers: state.servers.filter(server => server.id !== serverId) })),

  claimServerTag: (serverId, claimed) => {
    const me = get().me
    if (!me) return
    set(state => ({ servers: state.servers.map(server => server.id === serverId ? {
      ...server,
      memberTags: { ...(server.memberTags || {}), [me.id]: claimed },
      members: (server.members || []).map(member => member.id === me.id ? { ...member, serverTagClaimed: claimed } : member),
    } : server) }))
  },

  setMemberRole: (serverId, userId, roleId, enabled) => set(state => ({
    servers: state.servers.map(server => server.id === serverId ? {
      ...server,
      members: (server.members || []).map(member => member.id !== userId ? member : {
        ...member,
        roleIds: enabled ? [...new Set([...(member.roleIds || []), roleId])] : (member.roleIds || []).filter(id => id !== roleId),
      }),
    } : server),
  })),

  timeoutServerMember: (serverId, userId, durationMs) => set(state => ({
    servers: state.servers.map(server => server.id !== serverId ? server : {
      ...server,
      members: (server.members || []).map(member => member.id === userId ? { ...member, timeoutUntil: Date.now() + durationMs } : member),
    }),
  })),

  kickServerMember: (serverId, userId) => set(state => ({
    servers: state.servers.map(server => server.id !== serverId ? server : {
      ...server,
      members: (server.members || []).filter(member => member.id !== userId),
    }),
  })),

  banServerMember: (serverId, userId) => set(state => ({
    servers: state.servers.map(server => server.id !== serverId ? server : {
      ...server,
      bans: [...new Set([...(server.bans || []), userId])],
      members: (server.members || []).filter(member => member.id !== userId),
    }),
  })),

  addChannel: (serverId, details) => {
    const channel = {
      id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name: details.name.trim(),
      type: details.type,
      topic: '',
      slowMode: 'off',
      visibility: 'default',
    }
    set(state => ({
      servers: state.servers.map(server => server.id === serverId
        ? { ...server, channels: [...server.channels, channel] }
        : server),
    }))
    return channel
  },

  updateChannel: (serverId, channelId, updates) => set(state => ({
    servers: state.servers.map(server => server.id === serverId
      ? { ...server, channels: server.channels.map(channel => channel.id === channelId ? { ...channel, ...updates } : channel) }
      : server),
  })),

  removeChannel: (serverId, channelId) => set(state => ({
    servers: state.servers.map(server => server.id === serverId
      ? { ...server, channels: server.channels.filter(channel => channel.id !== channelId) }
      : server),
  })),

  joinServer: (server) => {
    const { me } = get()
    if (!server?.id || !me) return null
    if ((server.bans || []).includes(me.id)) return null
    let joinedServer
    set(state => {
      const existing = state.servers.find(item => item.id === server.id)
      const mergedMembers = new Map((server.members || []).map(member => [member.id, member]))
      for (const member of existing?.members || []) mergedMembers.set(member.id, { ...mergedMembers.get(member.id), ...member })
      const source = existing ? { ...server, ...existing, members: [...mergedMembers.values()] } : server
      const ownerId = source.ownerId || source.members?.[0]?.id
      const roles = (source.roles || []).filter(role => role.name !== 'Sunucu Sahibi' && role.id !== `${server.id}-owner`).map(role => ({ ...role, permissions: normalizeRolePermissions(role.permissions) }))
      if (!roles.some(role => role.name === '@everyone')) roles.unshift({ id: `${server.id}-everyone`, name: '@everyone', color: '#9da3ae', style: 'solid', permissions: ['view', 'send'] })
      const everyoneId = roles.find(role => role.name === '@everyone')?.id || `${server.id}-everyone`
      const currentMembership = source.members?.find(member => member.id === me.id)
      const preservedRoleIds = (currentMembership?.roleIds || []).filter(id => roles.some(role => role.id === id))
      const joinedMe = { ...me, ...(currentMembership || {}), roleIds: preservedRoleIds.length ? preservedRoleIds : [everyoneId] }
      joinedServer = {
        ...source,
        ownerId,
        roles,
        settings: source.settings || { welcomeMessage: true, responseEncouragement: true, boostMessage: true, setupTips: true, activityNotifications: true, defaultNotifications: 'all', rulesEnabled: false, rules: [], autoMod: false },
        tag: source.tag || { text: '', icon: 'sword', color: '#9b7cff', enabled: false },
        members: [...(source.members || []).filter(member => member.id !== me.id), joinedMe],
      }
      return {
        servers: existing
          ? state.servers.map(item => item.id === server.id ? joinedServer : item)
          : [...state.servers, joinedServer],
      }
    })
    return joinedServer
  },

  logout: async () => {
    const token = localStorage.getItem('token')
    if (token && token !== 'local-token') {
      await fetch('http://localhost:3001/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {})
    }
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    window.location.href = '/login'
  },
}))

useStore.subscribe((state) => {
  if (!state.me?.id) return
  try {
    localStorage.setItem(`cord-account:${state.me.id}`, JSON.stringify({
      servers: state.servers,
      messages: state.messages,
      friends: state.friends,
      pendingIn: state.pendingIn,
      pendingOut: state.pendingOut,
      blocked: state.blocked,
      directMessages: state.directMessages,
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

export default useStore
