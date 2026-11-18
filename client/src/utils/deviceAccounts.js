// Bu cihazda kayıtlı Duckie hesapları: tek tıkla hesap değiştirme.
// Her kayıt kendi oturum anahtarını taşır; en fazla iki hesap tutulur.
const STORAGE_KEY = 'duckie:device-accounts'
const ADDING_KEY = 'duckie:device-accounts:adding'
export const MAX_DEVICE_ACCOUNTS = 2

const read = () => {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(value) ? value.filter(item => item?.id && typeof item.token === 'string' && item.token) : []
  } catch { return [] }
}
const write = accounts => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts.slice(0, MAX_DEVICE_ACCOUNTS))) } catch {}
  try { window.dispatchEvent(new CustomEvent('duckie:device-accounts')) } catch {}
}
const summary = (token, user) => ({
  id: String(user.id),
  token,
  username: String(user.username || ''),
  displayName: String(user.displayName || user.username || 'Duckie kullanıcısı'),
  avatar: typeof user.avatar === 'string' && user.avatar.length <= 8_192 ? user.avatar : null,
  avatarColor: user.avatarColor || '#5865f2',
  avatarMediaKey: user.avatarMediaKey || null,
  avatarMediaType: user.avatarMediaType || '',
  lastUsedAt: Date.now(),
})

export function listDeviceAccounts() {
  return read().map(({ token, ...account }) => account)
}

export function rememberDeviceAccount(token, user) {
  if (!token || token === 'local-token' || !user?.id) return
  const accounts = read().filter(item => item.id !== String(user.id))
  write([summary(token, user), ...accounts])
  try { sessionStorage.removeItem(ADDING_KEY) } catch {}
}

export function updateDeviceAccountProfile(user) {
  if (!user?.id) return
  const accounts = read()
  const index = accounts.findIndex(item => item.id === String(user.id))
  if (index < 0) return
  accounts[index] = { ...summary(accounts[index].token, user), lastUsedAt: accounts[index].lastUsedAt }
  write(accounts)
}

export function forgetDeviceAccount(userId) {
  write(read().filter(item => item.id !== String(userId)))
}

export function deviceAccountToken(userId) {
  return read().find(item => item.id === String(userId))?.token || null
}

export function canAddDeviceAccount() {
  return read().length < MAX_DEVICE_ACCOUNTS
}

// "Hesap ekle": mevcut hesabı kayıtlı listede bırakıp giriş ekranına geç.
export function beginAddingDeviceAccount() {
  try { sessionStorage.setItem(ADDING_KEY, '1') } catch {}
}
export function isAddingDeviceAccount() {
  try { return sessionStorage.getItem(ADDING_KEY) === '1' } catch { return false }
}
