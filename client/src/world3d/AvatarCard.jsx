import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AvatarPreview from './AvatarPreview'
import { economyRequest, formatCoins, subscribeEconomy } from './economyApi'
import { getRealtimeSocket } from '../components/Voice/DirectCallListener'
import { DEFAULT_OUTFIT } from './catalog'
import CoinIcon from './CoinIcon'

// Ayarlar > Ana Profil: kişinin kendi 3D avatarı.
export default function AvatarCard() {
  const navigate = useNavigate()
  const [economy, setEconomy] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { economyRequest('/api/economy/me').then(setEconomy).catch(reason => setError(reason.message)) }, [])
  useEffect(() => subscribeEconomy(getRealtimeSocket(), setEconomy), [])
  const outfit = economy ? { bodyColor: economy.bodyColor, equipped: economy.equipped } : DEFAULT_OUTFIT
  return <section style={{ marginTop: 22, padding: 16, border: '1px solid var(--border-subtle)', borderRadius: 16, background: 'radial-gradient(circle at 50% 25%, #7b4dd830, transparent 60%), color-mix(in srgb, var(--panel-bg) 86%, transparent)' }} aria-label="3D avatarın">
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <div><h3 style={{ margin: 0, fontSize: 16 }}>3D Avatarın</h3><p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 12.5 }}>Ses kanallarındaki 3D sohbette böyle görünüyorsun. Sürükleyerek çevirebilirsin.</p></div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {economy && <span style={{ padding: '6px 11px', border: '1px solid #ffd75e66', borderRadius: 12, background: '#2a1f08', color: '#ffd75e', fontWeight: 800, fontSize: 13 }}><CoinIcon size={16} /> {formatCoins(economy)}</span>}
        <button type="button" onClick={() => navigate('/shop')} style={{ padding: '8px 14px', border: 0, borderRadius: 10, background: 'var(--accent)', color: '#fff', font: 'inherit', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Dolabı aç</button>
      </div>
    </div>
    {error ? <p style={{ color: '#ff858b', fontSize: 12.5 }}>{error}</p> : <AvatarPreview outfit={outfit} height={320} />}
  </section>
}
