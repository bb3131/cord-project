// Kanal başına bildirim düzeyi (bu cihazda saklanır): 'all' | 'mentions' | 'none'.
// Kanal başlığındaki zil menüsü yazar; bildirim sesi/masaüstü bildirimi ve görev çubuğu rozeti okur.
const KEY = 'duckie-channel-notifications'
const listeners = new Set()

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch { return {} }
}

export function getChannelNotificationLevel(channelId) {
  const level = read()[String(channelId || '')]
  return level === 'mentions' || level === 'none' ? level : 'all'
}

export function setChannelNotificationLevel(channelId, level) {
  const next = read()
  if (level === 'mentions' || level === 'none') next[String(channelId)] = level
  else delete next[String(channelId)]
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch {}
  for (const listener of listeners) listener()
}

export function subscribeChannelNotifications(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Mesaj bu kanalın düzeyine göre bildirim üretmeli mi?
export function channelAllowsNotification(channelId, message, userId) {
  const level = getChannelNotificationLevel(channelId)
  if (level === 'none') return false
  if (level === 'mentions') return (message?.mentionIds || []).includes(userId)
  return true
}
