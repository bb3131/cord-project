const KEY = 'duckie-notification-preferences'
const defaults = { messageSound: true, desktop: false }

export function getNotificationPreferences() {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') } }
  catch { return { ...defaults } }
}

export function setNotificationPreferences(patch) {
  const next = { ...getNotificationPreferences(), ...patch }
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch {}
  return next
}
