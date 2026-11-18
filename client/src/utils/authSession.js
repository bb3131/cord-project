import { isDesktopRuntime } from './isDesktopRuntime'
import { rememberDeviceAccount, updateDeviceAccountProfile } from './deviceAccounts'

const TOKEN_KEY = 'cord-session-token'
const USER_KEY = 'cord-session-user'
const LOGGED_OUT_KEY = 'cord-session-logged-out'
const isDesktopApp = isDesktopRuntime

export function getAuthToken() {
  if (sessionStorage.getItem(LOGGED_OUT_KEY) === '1' || (isDesktopApp() && localStorage.getItem(LOGGED_OUT_KEY) === '1')) return null
  let token = sessionStorage.getItem(TOKEN_KEY)
  if (!token) {
    token = localStorage.getItem(TOKEN_KEY) || localStorage.getItem('token')
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
  }
  return token
}

export function getAuthUser() {
  if (sessionStorage.getItem(LOGGED_OUT_KEY) === '1' || (isDesktopApp() && localStorage.getItem(LOGGED_OUT_KEY) === '1')) return null
  try {
    const current = sessionStorage.getItem(USER_KEY) || localStorage.getItem(USER_KEY)
    if (current) { sessionStorage.setItem(USER_KEY, current); return JSON.parse(current) }
    const legacy = localStorage.getItem('user')
    if (!legacy) return null
    const user = JSON.parse(legacy)
    sessionStorage.setItem(USER_KEY, JSON.stringify(user))
    return user
  } catch { return null }
}

export function setAuthSession(token, user) {
  sessionStorage.removeItem(LOGGED_OUT_KEY)
  localStorage.removeItem(LOGGED_OUT_KEY)
  if (token) sessionStorage.setItem(TOKEN_KEY, token)
  if (user) sessionStorage.setItem(USER_KEY, JSON.stringify(user))
  // Tarayıcı kapatılıp açıldığında oturum sürsün. Oturum cihaza bağlı olduğu için
  // (deviceProof.js) kopyalanan anahtar başka cihazda işe yaramaz.
  if (token) localStorage.setItem(TOKEN_KEY, token)
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
  if (token && user) rememberDeviceAccount(token, user)
}

export function setAuthUser(user) {
  if (user) {
    sessionStorage.setItem(USER_KEY, JSON.stringify(user))
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    updateDeviceAccountProfile(user)
  }
}

export function clearAuthSession() {
  sessionStorage.removeItem(TOKEN_KEY)
  sessionStorage.removeItem(USER_KEY)
  sessionStorage.setItem(LOGGED_OUT_KEY, '1')
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  if (isDesktopApp()) localStorage.setItem(LOGGED_OUT_KEY, '1')
}
