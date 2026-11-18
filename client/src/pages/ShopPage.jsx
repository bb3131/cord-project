import { useEffect, useState } from 'react'
import Avatar from '../components/Avatar/Avatar'
import { Nameplate, ProfileEffect, useCustomCosmetics, useNameplates } from '../components/CosmeticEffects'
import { normalizeProfileTheme } from '../store/profileStyles'
import { resolveProfileMediaUrl } from '../utils/profileMediaUrl'
import useStore from '../store/useStore'
import styles from './ShopPage.module.css'
import { lazy, Suspense } from 'react'
import { economyRequest, formatCoins, subscribeEconomy } from '../world3d/economyApi'
import { getRealtimeSocket } from '../components/Voice/DirectCallListener'
import CoinIcon from '../world3d/CoinIcon'
const Wardrobe = lazy(() => import('../world3d/Wardrobe'))

export default function ShopPage() {
  const me = useStore(state => state.me)
  const updateMe = useStore(state => state.updateMe)
  const nameplates = useNameplates()
  const [preview, setPreview] = useState(me?.nameplate || '')
  useEffect(() => setPreview(me?.nameplate || ''), [me?.id, me?.nameplate])
  const [tab, setTab] = useState('nameplates')
  const [economy, setEconomy] = useState(null)
  useEffect(() => { economyRequest('/api/economy/me').then(setEconomy).catch(() => {}) }, [me?.id])
  useEffect(() => subscribeEconomy(getRealtimeSocket(), setEconomy), [])
  const setCoins = coins => setEconomy(current => current ? { ...current, coins } : { coins })

  return <main className={styles.page}>
    <header className={`${styles.heading} ${styles.headingRow}`}><div><span>DUCKIE KOLEKSİYONU</span><h1>{tab === 'wardrobe' ? 'Dolap' : tab === 'decorations' ? 'Avatar Dekorasyonları' : tab === 'effects' ? 'Profil Efektleri' : 'İsim Plakaları'}</h1><p>{tab === 'wardrobe' ? '3D karakterini kıyafet, şapka, gözlük ve ayakkabılarla özelleştir.' : 'Plakaları profilde ve mesajlarda önizle, ardından hesabına uygula.'}</p></div><div className={styles.coinBadge} title="DuckCoin: 3D sohbette geçirdiğin her dakika ve tamamladığın görevler kazandırır."><CoinIcon size={22} /><strong>{formatCoins(economy)}</strong><small>DuckCoin</small></div></header>
    <nav className={styles.tabs} aria-label="Mağaza bölümleri"><button type="button" className={tab === 'nameplates' ? styles.tabActive : ''} onClick={() => setTab('nameplates')}>İsim Plakaları</button><button type="button" className={tab === 'decorations' ? styles.tabActive : ''} onClick={() => setTab('decorations')}>Avatar Dekorasyonları</button><button type="button" className={tab === 'effects' ? styles.tabActive : ''} onClick={() => setTab('effects')}>Profil Efektleri</button><button type="button" className={tab === 'wardrobe' ? styles.tabActive : ''} onClick={() => setTab('wardrobe')}>Dolap</button></nav>
    {tab === 'decorations' || tab === 'effects' ? <CosmeticShelf kind={tab} me={me} updateMe={updateMe} /> : tab === 'wardrobe' ? <Suspense fallback={<p>Dolap yükleniyor…</p>}><Wardrobe onCoinsChange={setCoins} /></Suspense> : <>
    <section className={styles.preview} aria-label="İsim plakası önizlemesi">
      <span className={styles.previewLabel}>ÖNİZLEME</span>
      <div className={styles.previewUser}>
        {preview && <Nameplate key={preview} nameplate={preview} wide fill backgroundOnly />}
        <Avatar user={me} size={48} showStatus />
        <div className={styles.previewMessage}><strong>{me?.displayName || me?.username || 'Duckie kullanıcısı'}</strong><small>@{me?.username || 'duckie'}</small></div>
      </div>
    </section>
    <section className={styles.grid} aria-label="İsim plakaları">
      {nameplates.map(item => {
        const selected = preview === item.id
        const equipped = me?.nameplate === item.id
        return <article className={`${styles.card} ${selected ? styles.selected : ''}`} key={item.id}>
          <button type="button" className={styles.platePreview} onClick={() => setPreview(item.id)} aria-label={`${item.name} önizle`}>
            <Nameplate nameplate={item.id} wide fill backgroundOnly />
            <Avatar user={me} size={32} showStatus />
            <span><strong>{me?.displayName || me?.username || 'Duckie kullanıcısı'}</strong><small>@{me?.username || 'duckie'}</small></span>
          </button>
          <div className={styles.cardInfo}><strong>{item.name}</strong><small>{equipped ? 'Kullanımda' : 'Önizleyip hesabına uygula'}</small></div>
          <div className={styles.cardActions}><button type="button" className={styles.previewButton} onClick={() => setPreview(item.id)}>Önizle</button><button type="button" className={styles.useButton} disabled={equipped} onClick={() => { setPreview(item.id); updateMe({ nameplate: item.id }) }}>{equipped ? 'Kullanımda' : 'Kullan'}</button></div>
        </article>
      })}
      <article className={`${styles.card} ${preview === '' ? styles.selected : ''}`}>
        <button type="button" className={styles.platePreview} onClick={() => setPreview('')} aria-label="İsim plakasız önizle"><Avatar user={me} size={32} showStatus /><span><strong>{me?.displayName || me?.username || 'Duckie kullanıcısı'}</strong><small className={styles.noPlate}>İsim plakası yok</small></span></button>
        <div className={styles.cardInfo}><strong>Plakasız</strong><small>Varsayılan görünüm</small></div>
        <div className={styles.cardActions}><button type="button" className={styles.previewButton} onClick={() => setPreview('')}>Önizle</button><button type="button" className={styles.useButton} disabled={!me?.nameplate} onClick={() => { setPreview(''); updateMe({ nameplate: '' }) }}>{me?.nameplate ? 'Kullan' : 'Kullanımda'}</button></div>
      </article>
    </section>
    </>}
  </main>
}

// Avatar dekorasyonları ve profil efektleri: yönetim panelinden eklenenler
function CosmeticShelf({ kind, me, updateMe }) {
  const custom = useCustomCosmetics()
  const field = kind === 'decorations' ? 'avatarDecoration' : 'profileEffect'
  const list = custom.filter(item => item.kind === (kind === 'decorations' ? 'decoration' : 'effect')).map(item => ({ id: item.id, name: item.name, description: item.description || 'Yeni eklenen' }))
  const current = me?.[field] || ''
  return <section className={styles.grid} aria-label={kind === 'decorations' ? 'Avatar dekorasyonları' : 'Profil efektleri'}>
    {list.map(item => {
      const equipped = current === item.id
      return <article key={item.id} className={`${styles.card} ${equipped ? styles.selected : ''}`}>
        <MyProfilePreview me={me} field={field} value={item.id} />
        <div className={styles.cardInfo}><strong>{item.name}</strong><small>{equipped ? 'Kullanımda' : item.description}</small></div>
        <div className={styles.cardActions}><button type="button" className={styles.useButton} disabled={equipped} onClick={() => updateMe({ [field]: item.id })}>{equipped ? 'Kullanımda' : 'Kullan'}</button></div>
      </article>
    })}
    <article className={`${styles.card} ${!current ? styles.selected : ''}`}>
      <MyProfilePreview me={me} field={field} value="" />
      <div className={styles.cardInfo}><strong>{kind === 'decorations' ? 'Dekorasyonsuz' : 'Efektsiz'}</strong><small>Varsayılan görünüm</small></div>
      <div className={styles.cardActions}><button type="button" className={styles.useButton} disabled={!current} onClick={() => updateMe({ [field]: '' })}>{current ? 'Kullan' : 'Kullanımda'}</button></div>
    </article>
  </section>
}

// Önizleme kişinin kendi profil kartı üzerinde yapılır (banner, avatar, ad ve seçilen kozmetik)
function MyProfilePreview({ me, field, value }) {
  const theme = normalizeProfileTheme(me?.profileTheme)
  // Dekorasyon önizlemesinde takılı profil efekti gösterilmez; yalnızca dekorasyon görünür
  const user = { ...me, ...(field === 'avatarDecoration' ? { profileEffect: '' } : {}), [field]: value }
  return <div className={styles.profilePreview} style={{ background: `linear-gradient(160deg,${theme.primary},${theme.secondary})` }}>
    <div className={styles.profilePreviewBanner} style={{ background: me?.bannerColor || theme.primary }}>
      {me?.banner && (me.bannerMediaType?.startsWith('video/') ? <video src={resolveProfileMediaUrl(me.banner)} autoPlay muted loop playsInline /> : <img src={resolveProfileMediaUrl(me.banner)} alt="" />)}
    </div>
    <div className={styles.profilePreviewAvatar}><Avatar user={user} size={64} /></div>
    <strong>{me?.displayName || me?.username || 'Sen'}</strong>
    <small>@{me?.username || 'kullanici'}</small>
    <ProfileEffect key={`${field}-${user.profileEffect}`} effect={user.profileEffect} />
  </div>
}
