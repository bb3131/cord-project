import { useCallback, useEffect, useState } from 'react'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import { appAlert, appConfirm } from '../../utils/appDialog'
import styles from './GameConnections.module.css'

// Oyun ve yayın hesabı bağlantıları. "Bağla" sağlayıcının kendi giriş sayfasını açar; giriş yapıp
// onay verince hesap doğrulanmış olarak bağlanır. Sunucu tarafı: server/src/connections.js
export async function connectionRequest(path, options = {}) {
  const response = await fetch(apiUrl(path), { ...options, headers: { Authorization: `Bearer ${getAuthToken()}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) }, cache: 'no-store' })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'İşlem tamamlanamadı.')
  return result
}

const BRAND = { roblox: '#232527', twitch: '#9146ff', epic: '#2a2a2a', riot: '#d13639' }

// Sağlayıcı logoları (sade, tek renk simgeler)
function ProviderLogo({ provider }) {
  if (provider === 'roblox') return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M5.2 2 2 18.8 18.8 22 22 5.2 5.2 2Zm8.4 13.4-4.9-1 1-4.9 4.9 1-1 4.9Z" /></svg>
  if (provider === 'twitch') return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M4.3 2 3 5.4V20h5v2.7h2.8L13.5 20h4l5.5-5.5V2H4.3Zm16.8 11.6-3.2 3.2h-5l-2.7 2.7v-2.7H6V3.9h15.1v9.7ZM16.4 7.2v5.6h1.9V7.2h-1.9Zm-5.2 0v5.6h1.9V7.2h-1.9Z" /></svg>
  if (provider === 'epic') return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M4 2h16v15.6L12 22l-8-4.4V2Zm3 3.2v9.6h5.6v-1.6H8.8V10.6h3.4V9H8.8V6.8h3.8V5.2H7Zm7.2 0v9.6h1.8V5.2h-1.8Z" /></svg>
  if (provider === 'riot') return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M13.5 2 2 7.3l2.9 11 2.2-.3-.6-7 .8-.4 1.4 7.2 3.6-.5-.4-8 .8-.4 1.6 8.1 3.7-.5-.4-9.1.8-.4 1.8 9.2 2.1-.3L22 3.4 13.5 2ZM13 19.6l.2 2.4 7.4-1.2.3-2.4-7.9 1.2Z" /></svg>
  return null
}
export function ProviderMark({ provider, small = false }) {
  return <span className={`${styles.mark} ${small ? styles.markSmall : ''}`} style={{ background: BRAND[provider] || '#5865f2' }} aria-hidden="true"><ProviderLogo provider={provider} /></span>
}

// "Katıl": sunucudan bağlantıyı al, oyun adını kopyala ve oyunu aç
export async function joinFriendGame(userId, provider) {
  try {
    const result = await connectionRequest(`/api/users/${encodeURIComponent(userId)}/connections/${provider}/join`, { method: 'POST' })
    if (result.copy) await navigator.clipboard?.writeText(result.copy).catch(() => {})
    const target = result.launchUrl || result.webUrl
    if (target) window.open(target, result.launchUrl ? '_self' : '_blank', 'noopener')
    await appAlert(result.message, { title: 'Oyuna katıl' })
  } catch (reason) { await appAlert(reason.message, { title: 'Katılınamadı' }) }
}

const RESULT_TEXT = { connected: 'bağlandı.', denied: 'bağlantısı iptal edildi.', failed: 'bağlanamadı. Tekrar dene.' }

export default function GameConnections() {
  const [providers, setProviders] = useState([])
  const [connections, setConnections] = useState({})
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState(null)

  const load = useCallback(() => connectionRequest('/api/connections').then(result => { setProviders(result.providers || []); setConnections(result.connections || {}) }).catch(reason => setNotice({ error: true, text: reason.message })), [])
  useEffect(() => { void load() }, [load])
  // Giriş sayfasından dönüşte sonucu göster ve adresi temizle
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const provider = params.get('connection'), result = params.get('result')
    if (!provider || !result) return
    const label = { roblox: 'Roblox', twitch: 'Twitch', epic: 'Epic Games', riot: 'Riot Games' }[provider] || provider
    setNotice({ error: result !== 'connected', text: `${label} hesabın ${RESULT_TEXT[result] || RESULT_TEXT.failed}` })
    params.delete('connection'); params.delete('result')
    window.history.replaceState(null, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}`)
  }, [])

  const connect = async provider => {
    setBusy(provider.id); setNotice(null)
    try { window.location.assign((await connectionRequest(`/api/connections/${provider.id}/start`, { method: 'POST' })).url) }
    catch (reason) { setNotice({ error: true, text: reason.message }); setBusy('') }
  }
  const toggle = async (provider, field, checked) => {
    setBusy(provider)
    try { setConnections((await connectionRequest(`/api/connections/${provider}`, { method: 'PATCH', body: JSON.stringify({ [field]: checked }) })).connections) }
    catch (reason) { setNotice({ error: true, text: reason.message }) } finally { setBusy('') }
  }
  const remove = async provider => {
    if (!await appConfirm(`${provider.label} bağlantısı kaldırılacak.`, { title: 'Bağlantı kaldırılsın mı?', confirmLabel: 'Kaldır', danger: true })) return
    setBusy(provider.id)
    try { setConnections((await connectionRequest(`/api/connections/${provider.id}`, { method: 'DELETE' })).connections) }
    catch (reason) { setNotice({ error: true, text: reason.message }) } finally { setBusy('') }
  }

  return <div className={styles.wrap}>
    <h2>Oyun ve yayın hesapları</h2>
    <p className={styles.hint}>Hesabını bağlamak için o platformda giriş yapıp onay vermen yeterli. Bağlı hesaplar profilinde görünür; katılım açıkken arkadaşların Duckie üzerinden oyununa katılabilir.</p>
    {notice && <p className={notice.error ? styles.error : styles.success} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    <div className={styles.tiles}>
      {providers.filter(provider => !connections[provider.id]).map(provider => <button key={provider.id} type="button" className={styles.tile} disabled={busy === provider.id} onClick={() => connect(provider)} title={provider.available ? `${provider.label} ile giriş yap` : `${provider.label} bağlantısı henüz etkin değil`}>
        <ProviderMark provider={provider.id} />
        <span>{provider.label}</span>
        <small>{busy === provider.id ? 'Açılıyor…' : provider.available ? 'Giriş yap ve bağla' : 'Yakında'}</small>
      </button>)}
    </div>
    {providers.filter(provider => connections[provider.id]).map(provider => {
      const connection = connections[provider.id]
      return <div key={provider.id} className={styles.item}>
        <div className={styles.row}>
          <div className={styles.brand}><ProviderMark provider={provider.id} /><div><strong>{connection.name}</strong><small>{provider.label}{connection.verified ? <em className={styles.verified}>Doğrulandı</em> : null}</small></div></div>
          <button type="button" className={styles.button} disabled={busy === provider.id} onClick={() => remove(provider)}>Kaldır</button>
        </div>
        <div className={styles.options}>
          <label><input type="checkbox" checked={connection.visible} disabled={busy === provider.id} onChange={event => toggle(provider.id, 'visible', event.target.checked)} /><span>Profilimde göster</span></label>
          {provider.joinable && <label><input type="checkbox" checked={connection.joinEnabled} disabled={busy === provider.id || !connection.visible} onChange={event => toggle(provider.id, 'joinEnabled', event.target.checked)} /><span>Arkadaşlarım oyunuma katılabilsin</span></label>}
        </div>
      </div>
    })}
  </div>
}
