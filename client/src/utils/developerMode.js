// Geliştirici modu (Ayarlar > Gelişmiş): açıkken sağ tık menülerinde kullanıcı, kanal, sunucu ve mesaj
// kimliklerini kopyalama seçenekleri görünür. Cihaza özeldir (localStorage).
import { useSyncExternalStore } from 'react'

const KEY = 'duckie:developer-mode'
const EVENT = 'duckie:developer-mode'

export function isDeveloperMode() {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

export function setDeveloperMode(enabled) {
  try { enabled ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY) } catch {}
  window.dispatchEvent(new Event(EVENT))
}

const subscribe = callback => {
  window.addEventListener(EVENT, callback)
  window.addEventListener('storage', callback)
  return () => { window.removeEventListener(EVENT, callback); window.removeEventListener('storage', callback) }
}

export function useDeveloperMode() {
  return useSyncExternalStore(subscribe, isDeveloperMode, () => false)
}

export async function copyId(value) {
  let ok = true
  try { await navigator.clipboard.writeText(String(value)) } catch { ok = false }
  showCopyToast(ok ? 'Kopyalandı' : 'Kopyalanamadı')
  return ok
}

// Kopyalama sonrası ekranın altında kısa süre görünen bildirim (tüm menüler için ortak).
let toastTimer = 0
function showCopyToast(text) {
  if (typeof document === 'undefined') return
  let toast = document.getElementById('duckie-copy-toast')
  if (!toast) {
    toast = document.createElement('div')
    toast.id = 'duckie-copy-toast'
    toast.setAttribute('role', 'status')
    toast.style.cssText = 'position:fixed;left:50%;bottom:104px;z-index:200000;transform:translateX(-50%);padding:8px 14px;border-radius:8px;background:var(--panel-raised,#25262b);border:1px solid var(--border-subtle,#3a3448);color:var(--text-primary,#f2f3f5);font-size:13px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,.28);pointer-events:none;transition:opacity .15s'
    document.body.appendChild(toast)
  }
  toast.textContent = text
  toast.style.opacity = '1'
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { toast.style.opacity = '0' }, 1400)
}
