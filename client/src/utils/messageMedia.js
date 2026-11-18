import { getAuthToken } from './authSession'
import { apiUrl } from './api'

export const MAX_MESSAGE_UPLOAD_BYTES = 40 * 1024 * 1024
export const SUPPORTED_MESSAGE_MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime', 'audio/ogg', 'audio/mpeg', 'audio/webm', 'audio/wav', 'audio/mp4', 'audio/aac'])

export async function uploadMessageMedia(file, scope) {
  if (!file) throw new Error('Yüklenecek dosya seçilmedi.')
  if (file.size > MAX_MESSAGE_UPLOAD_BYTES) throw new Error('Her dosya en fazla 40 MB olabilir.')
  if (!SUPPORTED_MESSAGE_MEDIA_TYPES.has(file.type)) throw new Error('JPG, PNG, WebP, GIF, MP4, WebM veya MOV dosyası seç.')
  const token = getAuthToken()
  if (!token || token === 'local-token') throw new Error('Dosya ekleri için sunucu oturumu gerekli.')
  const path = scope.kind === 'dm'
    ? `/users/@me/dms/${encodeURIComponent(scope.peerId)}/attachments`
    : `/api/servers/${encodeURIComponent(scope.serverId)}/channels/${encodeURIComponent(scope.channelId)}/attachments`
  const response = await fetch(apiUrl(path), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'Dosya yüklenemedi.')
  return result.attachment
}
