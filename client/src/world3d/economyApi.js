import { apiUrl } from '../utils/api'
import { getAuthToken } from '../utils/authSession'

// DuckCoin ve dolap API çağrıları (Three.js'i ana pakete çekmemek için ayrı modül).
export async function economyRequest(path, method = 'GET', body) {
  const response = await fetch(apiUrl(path), {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${getAuthToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'İşlem tamamlanamadı.')
  return result
}

// Bakiye metni: yönetici hesaplarında "Sınırsız".
export function formatCoins(economy) {
  if (!economy) return '—'
  if (economy.unlimited) return 'Sınırsız'
  return Number(economy.coins || 0).toLocaleString('tr-TR')
}

// Bakiye değişince (dakika ödülü, yönetici gönderimi, rozet) canlı güncelle.
export function subscribeEconomy(socket, onChange) {
  if (!socket) return () => {}
  const updated = snapshot => onChange(current => ({ ...(current || {}), ...snapshot }))
  const coins = ({ coins }) => onChange(current => current ? { ...current, coins } : current)
  socket.on('economy:updated', updated)
  socket.on('world:coins', coins)
  return () => { socket.off('economy:updated', updated); socket.off('world:coins', coins) }
}
