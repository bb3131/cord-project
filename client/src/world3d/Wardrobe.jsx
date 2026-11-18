import { useEffect, useMemo, useState } from 'react'
import { economyRequest } from './economyApi'
import AvatarPreview from './AvatarPreview'
import { DEFAULT_OUTFIT, WARDROBE_LOOKS, WARDROBE_SLOTS } from './catalog'
import styles from './Wardrobe.module.css'
import CoinIcon from './CoinIcon'
import { cachedThumbnail, itemThumbnail } from './thumbnails'

// Eşyanın 3D küçük resmi (karakterin üzerinde, slota göre kadrajlı)
function ItemThumb({ slot, itemId, bodyColor, fallback }) {
  const [url, setUrl] = useState(() => cachedThumbnail(slot, itemId, bodyColor))
  useEffect(() => {
    let active = true
    setUrl(cachedThumbnail(slot, itemId, bodyColor))
    itemThumbnail(slot, itemId, bodyColor).then(next => { if (active) setUrl(next) }).catch(() => {})
    return () => { active = false }
  }, [slot, itemId, bodyColor])
  if (url) return <img src={url} alt="" draggable="false" />
  return <span style={{ background: fallback.model === 'none' ? 'transparent' : fallback.color || '#888', borderColor: fallback.accent || '#ffffff55' }} />
}


// Dolap: DuckCoin ile kıyafet al, giy, karakter rengini seç.
export default function Wardrobe({ onCoinsChange }) {
  const [economy, setEconomy] = useState(null)
  const [catalog, setCatalog] = useState([])
  const [bodyColors, setBodyColors] = useState([])
  const [slot, setSlot] = useState('hat')
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    economyRequest('/api/economy/me').then(result => {
      setEconomy(result); setCatalog(result.catalog || []); setBodyColors(result.bodyColors || [])
      onCoinsChange?.(result.coins)
    }).catch(error => setMessage(error.message))
  }, [])

  const apply = result => { setEconomy(current => ({ ...current, ...result })); onCoinsChange?.(result.coins) }
  const outfit = useMemo(() => {
    const equipped = { ...DEFAULT_OUTFIT.equipped, ...(economy?.equipped || {}) }
    if (preview) equipped[preview.slot] = preview.id
    return { bodyColor: economy?.bodyColor || DEFAULT_OUTFIT.bodyColor, equipped }
  }, [economy?.equipped, economy?.bodyColor, preview])

  const act = async (item, kind) => {
    setBusy(item.id); setMessage('')
    try {
      const result = await economyRequest(`/api/economy/${kind}`, 'POST', { itemId: item.id })
      apply(result); setPreview(null)
      setMessage(kind === 'buy' ? `${item.name} dolabına eklendi ve giyildi.` : `${item.name} giyildi.`)
    } catch (error) { setMessage(error.message) }
    finally { setBusy('') }
  }
  const setColor = async color => {
    setBusy(color); setMessage('')
    try { apply(await economyRequest('/api/economy/body-color', 'POST', { bodyColor: color })) }
    catch (error) { setMessage(error.message) }
    finally { setBusy('') }
  }

  if (!economy) return <p className={styles.loading}>{message || 'Dolap yükleniyor…'}</p>
  const items = catalog.filter(item => item.slot === slot)
  return <section className={styles.wardrobe} aria-label="Dolap">
    <div className={styles.stage}>
      <AvatarPreview outfit={outfit} height={380} />
      <div className={styles.colors} aria-label="Karakter rengi">
        {bodyColors.map(color => <button type="button" key={color} aria-label={`Karakter rengi ${color}`} aria-pressed={economy.bodyColor === color} className={economy.bodyColor === color ? styles.colorActive : ''} style={{ background: color }} disabled={busy === color} onClick={() => setColor(color)} />)}
      </div>
      {preview && <p className={styles.previewNote}>Deniyorsun: <strong>{preview.name}</strong> <button type="button" onClick={() => setPreview(null)}>Geri al</button></p>}
      <p className={styles.earn}>3D sohbette geçirdiğin her dakika ve tamamladığın görevler DuckCoin kazandırır.</p>
    </div>
    <div className={styles.shelf}>
      <nav className={styles.slots} aria-label="Kıyafet türü">
        {WARDROBE_SLOTS.map(item => <button type="button" key={item.id} className={slot === item.id ? styles.slotActive : ''} onClick={() => setSlot(item.id)}>{item.label}</button>)}
      </nav>
      {message && <p className={styles.message} role="status">{message}</p>}
      <div className={styles.grid}>
        {items.map(item => {
          const owned = economy.owned.includes(item.id)
          const equipped = economy.equipped[item.slot] === item.id
          const look = WARDROBE_LOOKS[item.id] || {}
          const affordable = economy.unlimited || economy.coins >= item.price
          return <article key={item.id} className={`${styles.card} ${equipped ? styles.cardEquipped : ''} ${preview?.id === item.id ? styles.cardPreview : ''}`}>
            <button type="button" className={styles.swatch} onClick={() => setPreview(owned && equipped ? null : item)} aria-label={`${item.name} dene`}>
              <ItemThumb slot={item.slot} itemId={item.id} bodyColor={economy.bodyColor} fallback={look} />
            </button>
            <strong>{item.name}</strong>
            <small>{owned ? (equipped ? 'Giyiliyor' : 'Dolabında') : item.price ? <><CoinIcon size={14} /> {item.price}</> : 'Ücretsiz'}</small>
            {owned
              ? <button type="button" className={styles.equip} disabled={equipped || busy === item.id} onClick={() => act(item, 'equip')}>{equipped ? 'Giyili' : 'Giy'}</button>
              : <button type="button" className={styles.buy} disabled={!affordable || busy === item.id} onClick={() => act(item, 'buy')} title={affordable ? '' : 'Yeterli DuckCoin yok'}>{affordable ? 'Satın al' : 'Yetersiz'}</button>}
          </article>
        })}
      </div>
    </div>
  </section>
}
