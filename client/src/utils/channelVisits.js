function storageKey(userId) {
  return userId ? `cord-channel-visits:${userId}` : null
}

function readVisits(userId) {
  const key = storageKey(userId)
  if (!key) return {}
  try { return JSON.parse(localStorage.getItem(key) || '{}') } catch { return {} }
}

export function recordChannelVisit(userId, serverId, channelId) {
  if (!userId || !serverId || !channelId) return
  const key = storageKey(userId)
  const visits = readVisits(userId)
  const channelKey = `${serverId}:${channelId}`
  const existing = visits[channelKey] || { count: 0 }
  visits[channelKey] = { count: existing.count + 1, lastVisitedAt: Date.now() }
  try { localStorage.setItem(key, JSON.stringify(visits)) } catch {}
}

export function getChannelVisitCount(userId, serverId, channelId) {
  if (!userId || !serverId || !channelId) return 0
  return Number(readVisits(userId)[`${serverId}:${channelId}`]?.count) || 0
}
