import { apiUrl } from './api'

// Rozet görselleri API üzerinden sunulur; masaüstü uygulamasında da doğru
// sunucu adresine gitmesi için göreli /api yolları API adresiyle birleştirilir.
export function badgeImageUrl(image, id = '') {
  const value = typeof image === 'string' && image ? image : id ? `/api/badges/media/${encodeURIComponent(id)}` : ''
  return value.startsWith('/api/') ? apiUrl(value) : value
}
