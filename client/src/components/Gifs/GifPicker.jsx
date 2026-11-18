import { useEffect, useRef, useState } from 'react'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import styles from './GifPicker.module.css'

// GIF seçici (Aven'den uyarlandı): KLIPY, GIPHY ve Favoriler sekmeleri, arama, yıldızla favori.
// Sağlayıcılara istek sunucu üzerinden gider (server/src/gifs.js); API anahtarı tarayıcıya gelmez.

const call = async (path, options = {}) => {
  const response = await fetch(apiUrl(path), { ...options, headers: { Authorization: `Bearer ${getAuthToken()}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) }, cache: 'no-store' })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'GIF isteği başarısız oldu.')
  return result
}

// Favoriler seçicide ve mesajlardaki GIF'lerde ortaktır; değişiklik tüm açık bileşenlere duyurulur
let favoritesCache = null
let favoritesList = []
const listeners = new Set()
async function loadFavorites() {
  if (!favoritesCache) favoritesCache = call('/api/gifs/favorites').then(result => { favoritesList = result.favorites || []; return favoritesList }).catch(error => { favoritesCache = null; throw error })
  return favoritesCache
}
const sameGif = (a, b) => a.provider === b.provider && String(a.id) === String(b.id)
export async function toggleGifFavorite(item) {
  await loadFavorites().catch(() => {})
  const previous = favoritesList
  const next = previous.some(entry => sameGif(entry, item)) ? previous.filter(entry => !sameGif(entry, item)) : [item, ...previous].slice(0, 100)
  favoritesList = next; listeners.forEach(listener => listener(next))
  try { favoritesList = (await call('/api/gifs/favorites', { method: 'PUT', body: JSON.stringify({ favorites: next }) })).favorites; favoritesCache = Promise.resolve(favoritesList) }
  catch { favoritesList = previous }
  listeners.forEach(listener => listener(favoritesList))
}
function useGifFavorites() {
  const [list, setList] = useState(favoritesList)
  useEffect(() => { listeners.add(setList); loadFavorites().then(setList).catch(() => {}); return () => { listeners.delete(setList) } }, [])
  return list
}

export function GifButton({ onClick, active }) {
  return <button type="button" className={`${styles.trigger} ${active ? styles.triggerActive : ''}`} onClick={onClick} aria-label="GIF seç" aria-expanded={active} title="GIF">
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M9.6 10.2H8.2a1.8 1.8 0 0 0 0 3.6h1.4v-1.6H8.8M12 10.2v3.6M14.5 13.8v-3.6h2.4M14.5 12h1.9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </button>
}

export default function GifPicker({ onPick, onClose }) {
  const [tab, setTab] = useState('gifs')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null)
  const [error, setError] = useState('')
  const favorites = useGifFavorites()
  const [sending, setSending] = useState('')
  const panel = useRef(null)
  const searchRef = useRef(null)

  useEffect(() => { searchRef.current?.focus() }, [])
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }
    const onDown = event => { if (panel.current && !panel.current.contains(event.target) && !event.target.closest?.('[aria-label="GIF seç"]')) onClose() }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('mousedown', onDown) }
  }, [onClose])
  // Tek arama: KLIPY ve GIPHY aynı anda aranır, sonuçlar sırayla karıştırılır
  useEffect(() => {
    if (tab !== 'gifs') return undefined
    let active = true
    setResults(null); setError('')
    const timer = setTimeout(async () => {
      const settled = await Promise.allSettled(['klipy', 'giphy'].map(provider => call(`/api/gifs/search?provider=${provider}&q=${encodeURIComponent(query.trim())}`)))
      if (!active) return
      const lists = settled.map(result => result.status === 'fulfilled' ? result.value.items || [] : [])
      const merged = []
      for (let index = 0; index < Math.max(...lists.map(list => list.length)); index++) for (const list of lists) if (list[index]) merged.push(list[index])
      setResults(merged)
      if (settled.every(result => result.status === 'rejected')) setError(settled[0].reason?.message || "GIF'ler yüklenemedi.")
    }, 320)
    return () => { active = false; clearTimeout(timer) }
  }, [tab, query])

  const isFavorite = item => favorites.some(entry => sameGif(entry, item))
  const toggleFavorite = item => toggleGifFavorite(item)
  const pick = async item => {
    if (sending) return
    setSending(`${item.provider}:${item.id}`)
    try { await onPick(item); onClose() } finally { setSending('') }
  }

  const items = tab === 'favorites' ? favorites : results
  return <section ref={panel} className={styles.picker} role="dialog" aria-label="GIF seç">
    <header className={styles.head}>
      <nav className={styles.tabs}>
        {[['gifs', "GIF'ler"], ['favorites', 'Favoriler']].map(([id, label]) => <button key={id} type="button" className={tab === id ? styles.tabActive : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
      </nav>
      <button type="button" className={styles.close} onClick={onClose} aria-label="Kapat">×</button>
    </header>
    {tab !== 'favorites' && <input ref={searchRef} className={styles.search} type="search" value={query} onChange={event => setQuery(event.target.value.slice(0, 50))} placeholder="GIF ara" aria-label="GIF ara" />}
    <div className={styles.body}>
      {tab !== 'favorites' && error && <p className={styles.state}>{error}</p>}
      {items === null && <p className={styles.state}><i className={styles.spinner} />GIF'ler yükleniyor…</p>}
      {items && !items.length && !error && <p className={styles.state}>{tab === 'favorites' ? "Henüz favori GIF'in yok. Bir GIF'in yıldızına basarak ekleyebilirsin." : 'Sonuç bulunamadı.'}</p>}
      {items?.length > 0 && <div className={styles.grid}>{items.map(item => {
        const key = `${item.provider}:${item.id}`
        return <article key={key} className={styles.card}>
          <button type="button" className={styles.gif} onClick={() => pick(item)} disabled={Boolean(sending)} title={item.title} aria-label={`${item.title} gönder`}>
            <img src={item.previewUrl} alt="" loading="lazy" />
            {sending === key && <span className={styles.sending}>Gönderiliyor…</span>}
          </button>
          <button type="button" className={`${styles.star} ${isFavorite(item) ? styles.starOn : ''}`} onClick={() => toggleFavorite(item)} aria-label={isFavorite(item) ? 'Favorilerden çıkar' : 'Favorilere ekle'} aria-pressed={isFavorite(item)}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9L12 3.5Z" fill={isFavorite(item) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
          </button>
        </article>
      })}</div>}
    </div>
  </section>
}

// Mesajdaki GIF
export function MessageGif({ gif }) {
  const favorites = useGifFavorites()
  if (!gif?.url) return null
  const favorite = favorites.some(entry => sameGif(entry, gif))
  const ratio = gif.width && gif.height ? `${gif.width} / ${gif.height}` : undefined
  return <div className={styles.messageGif} style={{ aspectRatio: ratio }}>
    <img src={gif.url} alt={gif.title || 'GIF'} loading="lazy" />
    <span className={styles.badge}>GIF</span>
    <button type="button" className={`${styles.star} ${styles.messageStar} ${favorite ? styles.starOn : ''}`} onClick={() => toggleGifFavorite(gif)} aria-label={favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'} aria-pressed={favorite} title={favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9L12 3.5Z" fill={favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
    </button>
  </div>
}
