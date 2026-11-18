import { del, get, set } from 'idb-keyval'
import { getAuthToken } from './authSession'
import { apiUrl } from './api'

export function profileMediaKey(userId, kind) {
  return `cord-profile-media:${userId}:${kind}`
}

export function saveProfileMedia(userId, kind, file) {
  return set(profileMediaKey(userId, kind), file)
}

export function loadProfileMedia(key) {
  return key ? get(key) : Promise.resolve(null)
}

export function removeProfileMedia(key) {
  return key ? del(key) : Promise.resolve()
}

export async function uploadSharedProfileMedia(file, kind) {
  const token = getAuthToken()
  if (!token || token === 'local-token') return null
  if (!['avatar', 'banner'].includes(kind)) throw new Error('Profil görseli türü geçersiz.')
  if (file.size > 8 * 1024 * 1024) throw new Error('Profil görseli en fazla 8 MB olabilir.')
  const response = await fetch(apiUrl(`/users/@me/media/${kind}`), {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': file.type },
    body: file,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'Profil görseli sunucuya yüklenemedi.')
  return result
}
