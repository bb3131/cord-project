import { useEffect, useState, useRef } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import GameConnections from '../../components/Connections/GameConnections'
import PrivacySettings from './PrivacySettings'
import AccountProtection, { RecoveryCodesBox } from './AccountProtection'
import E2eeSettings from '../../components/E2ee/E2eeSettings'
import { getOverlayPrefs, setOverlayPrefs, registerOverlayHotkey, getOverlayStatus } from '../../utils/gameOverlay'
import useStore from '../../store/useStore'
import Avatar from '../../components/Avatar/Avatar'
import { getCustomThemes, getThemeCatalog, saveCustomTheme } from '../../store/themes'
import { NAME_COLORS, NAME_EFFECTS, NAME_STYLES, PROFILE_THEMES, nameEffectCss, nameStyleCss, normalizeProfileTheme } from '../../store/profileStyles'
import ProfileThemePicker from '../../components/Profile/ProfileThemePicker'
import WelcomeOnboarding from '../../components/Onboarding/WelcomeOnboarding'
import SupportSettings from './SupportSettings'
import { lazy, Suspense } from 'react'
const AvatarCard = lazy(() => import('../../world3d/AvatarCard'))
import styles from './Settings.module.css'
import { getAuthToken, getAuthUser } from '../../utils/authSession'
import { getSoundPreferences, setSoundPreferences } from '../../utils/uiSounds'
import { getVoiceProcessingPreferences, getVoiceProcessingStatus, setVoiceProcessingPreferences } from '../../utils/voiceProcessing'
import { getNotificationPreferences, setNotificationPreferences } from '../../utils/notificationPreferences'
import { useI18n } from '../../utils/i18n'
import { activateWallpaper, clearWallpaper, getWallpaperQuality, inspectWallpaper, loadWallpaper, saveWallpaper, setWallpaperQuality } from '../../utils/wallpaper'
import { apiUrl } from '../../utils/api'
import { profileMediaKey, saveProfileMedia, uploadSharedProfileMedia } from '../../utils/profileMediaStorage'
import { isDesktopRuntime } from '../../utils/isDesktopRuntime'
import { setDeveloperMode, useDeveloperMode } from '../../utils/developerMode'

const SECTIONS = [
  { id: 'my-account', label: 'Ana Profil', group: 'Kullanıcı Ayarları' },
  { id: 'profiles', label: 'Profiller', group: null },
  { id: 'activity', label: 'Hesap Etkinliği', group: 'Sosyal' },
  { id: 'connections', label: 'Bağlantılar', group: 'Sosyal' },
  { id: 'privacy', label: 'Gizlilik & Güvenlik', group: null },
  { id: 'e2ee', label: 'Şifreli Mesajlar', group: null },
  { id: 'blocked', label: 'Engellenenler', group: null },
  { id: 'voice-video', label: 'Ses ve Görüntü', group: 'Uygulama Ayarları' },
  { id: 'notifications', label: 'Bildirimler', group: null },
  { id: 'appearance', label: 'Görünüm', group: null },
  { id: 'language', label: 'Dil', group: null },
  { id: 'desktop', label: 'Masaüstü Uygulaması', group: null },
  { id: 'advanced', label: 'Gelişmiş', group: null },
  { id: 'support', label: 'Destek', group: 'Yardım' },
]
const SECTION_MARKS = { support: '?', 'my-account': '◎', profiles: '◈', activity: '⌁', connections: '↔', privacy: '◇', blocked: '⊘', 'voice-video': '♫', notifications: '◉', appearance: '◐', language: '文', desktop: '▣', advanced: '⌘' }

export default function Settings() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const me = useStore(s => s.me)
  const updateMe = useStore(s => s.updateMe)
  const logout = useStore(s => s.logout)
  const themeId = useStore(s => s.themeId)
  const setTheme = useStore(s => s.setTheme)
  const [active, setActive] = useState(searchParams.get('section') || 'my-account')
  const { language, setLanguage, t } = useI18n()
  const desktopRuntime = isDesktopRuntime()

  return (
    <div className={styles.page}>
      {/* Sol sidebar */}
      <div className={styles.sidebar}>
        <div className={styles.settingsBrand}><span><img src="/assets/duckie-logo.png" alt="" /></span><div><strong>Ayarlar</strong></div></div>
        <div className={styles.userCard}>
          <Avatar user={me} size={40} showStatus />
          <div className={styles.userInfo}>
            <div className={styles.displayName}>{me?.displayName}</div>
            <div className={styles.username}>@{me?.username}</div>
          </div>
          <button className={styles.editBtn} onClick={() => setActive('profiles')} aria-label="Profili düzenle">✎</button>
        </div>

        <div className={styles.search}>
          <input placeholder="Ara" className={styles.searchInput} />
        </div>

        <nav className={styles.nav}>
          {SECTIONS.filter(section => section.id !== 'desktop' || desktopRuntime).map((s, i, visibleSections) => (
            <div key={s.id}>
              {s.group && s.group !== visibleSections[i - 1]?.group && <div className={styles.group}>{t(s.group)}</div>}
              <button
                className={`${styles.navItem} ${active === s.id ? styles.active : ''}`}
                onClick={() => setActive(s.id)}
              >
                <span className={styles.navMark} aria-hidden="true">{SECTION_MARKS[s.id]}</span><span>{t(s.label)}</span><span className={styles.navArrow} aria-hidden="true">›</span>
              </button>
            </div>
          ))}
          <div className={styles.divider} />
          <button className={`${styles.navItem} ${styles.logoutItem}`} onClick={logout}>
            <span className={styles.navMark} aria-hidden="true">↗</span><span>Çıkış Yap</span>
          </button>
        </nav>
      </div>

      {/* İçerik */}
      <div className={styles.content}>
        <button className={styles.close} onClick={() => navigate('/friends', { replace: true })} aria-label="Ayarları kapat" title="Kapat">✕</button>

        {active === 'my-account' && <><MyAccount me={me} updateMe={updateMe} logout={logout} /><Suspense fallback={null}><AvatarCard /></Suspense></>}
        {active === 'profiles' && <Profiles me={me} updateMe={updateMe} />}
        {active === 'activity' && <ActivitySettings me={me} updateMe={updateMe} />}
        {active === 'connections' && <ConnectionsSettings />}
        {active === 'blocked' && <BlockedUsers />}
        {active === 'voice-video' && <VoiceVideo />}
        {active === 'notifications' && <NotificationSettings />}
        {active === 'privacy' && <PrivacySettings onOpenSecurity={() => setActive('my-account')} />}
        {active === 'e2ee' && <section className={styles.section}><E2eeSettings /></section>}
        {active === 'appearance' && <AppearanceSettings themeId={themeId} setTheme={setTheme} accountId={me?.id || getAuthUser()?.id} />}
        {active === 'language' && <section className={styles.section}><h2>{t('Dil')}</h2><p className={styles.hint}>{t('Uygulamanın arayüz dilini seç.')}</p><label className={styles.fieldLabel}>{t('Uygulama dili')}<select className={styles.select} value={language} onChange={event => setLanguage(event.target.value)}><option value="tr">{t('Türkçe')}</option><option value="en">{t('İngilizce')}</option></select></label></section>}
        {active === 'desktop' && desktopRuntime && <DesktopSettings />}
        {active === 'advanced' && <AdvancedSettings />}
        {active === 'support' && <SupportSettings />}
      </div>
    </div>
  )
}

function AdvancedSettings() {
  const enabled = useDeveloperMode()
  return <section className={styles.section}>
    <h2>Gelişmiş</h2>
    <div className={styles.activitySettings}><div className={styles.activityRow}>
      <div className={styles.activityCopy}><strong>Geliştirici Modu</strong><p>Açıkken kullanıcı, kanal ve mesajlara sağ tıkladığında kimliklerini (ID) kopyalama seçenekleri görünür. Bot geliştirirken ya da destek isterken işine yarar. Bu ayar yalnızca bu cihazda saklanır.</p></div>
      <button type="button" role="switch" aria-checked={enabled} aria-label="Geliştirici modu" className={`${styles.activitySwitch} ${enabled ? styles.activitySwitchOn : ''}`} onClick={() => setDeveloperMode(!enabled)}><span /></button>
    </div></div>
  </section>
}

function BlockedUsers() {
  const blocked = useStore(state => state.blocked)
  const unblockUser = useStore(state => state.unblockUser)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')

  const unblock = async user => {
    setBusyId(user.id)
    setError('')
    const result = await unblockUser(user.id)
    if (!result?.ok) setError(result?.message || 'Engel kaldırılamadı. Tekrar dene.')
    setBusyId(null)
  }

  return <section className={`${styles.section} ${styles.blockedSection}`}>
    <h2>Engellenenler</h2>
    <p className={styles.hint}>Engellediğin kişiler burada görünür. Engelini kaldırdığında bu kişi sana yeniden mesaj gönderebilir.</p>
    {error && <p className={styles.blockedError} role="alert">{error}</p>}
    {blocked.length === 0
      ? <div className={styles.blockedEmpty}><span aria-hidden="true">✓</span><strong>Engellenen kimse yok</strong><p>Engellediğin kişiler bu listede görünecek.</p></div>
      : <div className={styles.blockedList}>{blocked.map(user => <article className={styles.blockedRow} key={user.id}>
          <Avatar user={user} size={42} />
          <div className={styles.blockedIdentity}><strong>{user.displayName || user.username || 'Duckie kullanıcısı'}</strong><small>{user.username ? `@${user.username}` : 'Engellenen kullanıcı'}</small></div>
          <button type="button" className={styles.unblockButton} disabled={busyId === user.id} onClick={() => unblock(user)}>{busyId === user.id ? 'Kaldırılıyor…' : 'Engeli Kaldır'}</button>
        </article>)}</div>}
  </section>
}

function ConnectionsSettings() {
  const [choicesOpen, setChoicesOpen] = useState(false)
  const onboardingChoices = useStore(state => state.me?.onboardingChoices)
  return <section className={`${styles.section} ${styles.connections}`}>
    <h2>Birleşik hesap</h2>
    <p className={styles.hint}>Duckie hesabın profilini, arkadaşlarını ve topluluklarını tek yerde yönetir.</p>
    <div className={styles.connectionRow}>
      <div className={styles.connectionBrand}><span aria-hidden="true" className={styles.duckieMark}><img src="/assets/duckie-logo.png" alt="" /></span><div><strong>Duckie hesabı</strong><small>Tek profil · Tek arkadaş listesi · Tek topluluk ağı</small></div></div>
      <span className={styles.connectionButton} role="status">Ayrı bağlantı gerekmez</span>
    </div>
    <div className={styles.connectionRow}>
      <div className={styles.connectionBrand}><span aria-hidden="true" className={styles.duckieMark}>♫</span><div><strong>Film ve müzik seçimleri</strong><small>{onboardingChoices ? `${(onboardingChoices.movies || []).length} film/dizi · ${(onboardingChoices.music || []).length} sanatçı profilinde görünüyor` : 'Profilinde görünecek favorilerini seç'}</small></div></div>
      {onboardingChoices ? <span className={styles.connectionButton} role="status">Kaydedildi</span> : <button type="button" className={styles.connectionButton} onClick={() => setChoicesOpen(true)}>Seçimleri yap</button>}
    </div>
    {choicesOpen && <WelcomeOnboarding includeIntro={false} onClose={() => setChoicesOpen(false)} />}
    <GameConnections />
    <div className={styles.connectionRow}>
      <div className={styles.connectionBrand}><span aria-hidden="true" className={styles.duckieMark}><img src="/assets/duckie-logo.png" alt="" /></span><div><strong>Geliştirici Portalı</strong><small>Kendi botunu oluştur ve sunucularına ekle</small></div></div>
      <Link to="/developer" className={styles.connectionButton} style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Portalı aç</Link>
    </div>
    <p className={styles.connectionPrivacy}>Hesap ve topluluk verilerin Duckie içinde saklanır ve yönetilir.</p>
  </section>
}

// ---- My Account ----
function MyAccount({ me, updateMe, logout }) {
  const [editing, setEditing] = useState(null)
  const [val, setVal] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const setMe = useStore(state => state.setMe)

  const startEdit = (field) => {
    setEditing(field)
    setVal(field === 'displayName' ? me.displayName : me.email || '')
    setError('')
  }

  const save = () => {
    setSaving(true)
    updateMe({ [editing]: val })
    setEditing(null)
    setSaving(false)
  }

  return (
    <div className={styles.section}>
      <h2>Ana Profil</h2>

      <div className={styles.profileBanner}>
        <div className={styles.bannerBg} style={{ background: me?.avatarColor }} />
        <div className={styles.bannerAvatar}>
          <Avatar user={me} size={80} />
        </div>
        <div className={styles.profileBannerCopy}>
          <strong>{me?.displayName || me?.username}</strong>
          <small>@{me?.username} · Profil ayarların</small>
        </div>
      </div>

      <div className={styles.card}>
        <div className={styles.field}>
          <div className={styles.fieldLeft}>
            <div className={styles.fieldLabel}>GÖRÜNEN AD</div>
            <div className={styles.fieldValue}>{me?.displayName}</div>
          </div>
          <button className={styles.fieldBtn} onClick={() => startEdit('displayName')}>Düzenle</button>
        </div>
        <div className={styles.separator} />
        <div className={styles.field}>
          <div className={styles.fieldLeft}>
            <div className={styles.fieldLabel}>KULLANICI ADI</div>
            <div className={styles.fieldValue}>{me?.username}</div>
          </div>
        </div>
        <div className={styles.separator} />
        <div className={styles.field}>
          <div className={styles.fieldLeft}>
            <div className={styles.fieldLabel}>E-POSTA</div>
            <div className={styles.fieldValue}>{me?.email} {me?.emailVerified && <span className={styles.verified}>Doğrulandı</span>}</div>
          </div>
        </div>
      </div>

      <AuthenticatorSettings me={me} setMe={setMe} />
      <AccountProtection me={me} logout={logout} />

      {editing && (
        <div className={styles.editModal}>
          <h3>Görünen Adı Değiştir</h3>
          {error && <div className={styles.error}>{error}</div>}
          <label>YENİ GÖRÜNEN AD</label>
          <input value={val} onChange={e => setVal(e.target.value)} autoFocus />
          <div className={styles.editBtns}>
            <button onClick={() => setEditing(null)}>İptal</button>
            <button className={styles.saveBtn} onClick={save} disabled={saving}>
              {saving ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function AuthenticatorSettings({ me, setMe }) {
  const [setup, setSetup] = useState(null)
  const [recoveryCodes, setRecoveryCodes] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const send = async (url, body = {}) => {
    const response = await fetch(apiUrl(url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
      body: JSON.stringify(body),
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.message || 'İşlem tamamlanamadı.')
    return result
  }

  const startSetup = async () => {
    setBusy(true)
    setError('')
    try {
      setSetup(await send('/auth/mfa/setup'))
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  const verify = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await send(me?.mfaEnabled ? '/auth/mfa/disable' : '/auth/mfa/enable', /^\d{6}$/.test(code) ? { code } : { recoveryCode: code })
      setMe(result.user)
      setRecoveryCodes(result.recoveryCodes || null)
      setSetup(null)
      setCode('')
      setMessage(result.message)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.securityCard}>
      <div className={styles.securityHeader}>
        <div><h3>Çok Aşamalı Doğrulama</h3><p>Girişlerde authenticator uygulamasındaki 6 haneli kodu kullan.</p></div>
        <span className={me?.mfaEnabled ? styles.verified : styles.securityOff}>{me?.mfaEnabled ? 'Etkin' : 'Kapalı'}</span>
      </div>
      {!me?.mfaEnabled && !setup && <button className={styles.fieldBtn} onClick={startSetup} disabled={busy}>{busy ? 'Hazırlanıyor…' : 'Authenticator Bağla'}</button>}
      {setup && !me?.mfaEnabled && <div className={styles.totpSetup}>
        <img src={setup.qrCode} alt="Authenticator uygulaması için QR kod" />
        <div><p>Authenticator uygulamasıyla QR kodu okut. QR okuyamıyorsan anahtarı elle gir:</p><code>{setup.secret}</code></div>
      </div>}
      {me?.mfaEnabled && <p className={styles.securityHint}>Yeni bir cihazda giriş yaparken authenticator kodun sorulur. Kapatmak için kurtarma kodu da kullanabilirsin.</p>}
      {recoveryCodes && <RecoveryCodesBox codes={recoveryCodes} onDone={() => setRecoveryCodes(null)} />}
      {(setup || me?.mfaEnabled) && <form className={styles.inlineForm} onSubmit={verify}>
        {me?.mfaEnabled
          ? <input autoComplete="one-time-code" maxLength={9} placeholder="6 haneli kod veya kurtarma kodu" aria-label="Authenticator veya kurtarma kodu" value={code} onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 9))} required />
          : <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" placeholder="6 haneli doğrulama kodu" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required />}
        <button className={styles.fieldBtn} disabled={busy}>{me?.mfaEnabled ? 'Doğrulamayı Kapat' : 'Etkinleştir'}</button>
      </form>}
      {error && <p className={styles.errorText} role="alert">{error}</p>}
      {message && <p className={styles.successText} role="status">{message}</p>}
    </section>
  )
}

// ---- Profiles ----
function Profiles({ me, updateMe }) {
  const [displayName, setDisplayName] = useState(me?.displayName || '')
  const [bio, setBio] = useState(me?.bio || '')
  const [customStatus, setCustomStatus] = useState(me?.customStatus || '')
  const [profileTheme, setProfileTheme] = useState(normalizeProfileTheme(me?.profileTheme))
  const [nameStyle, setNameStyle] = useState(me?.nameStyle || 'classic')
  const [nameEffect, setNameEffect] = useState(me?.nameEffect || 'static')
  const [nameColor, setNameColor] = useState(me?.nameColor || '#f2f3f5')
  const [saving, setSaving] = useState(false)
  const [avatarError, setAvatarError] = useState('')
  const fileRef = useRef(null)

  const COLORS = ['#5865f2','#3ba55c','#faa61a','#ed4245','#9b59b6','#1abc9c','#e91e63','#ff5722','#607d8b','#000000']

  const save = () => {
    setSaving(true)
    updateMe({ displayName, bio, customStatus, profileTheme, nameStyle, nameEffect, nameColor })
    setSaving(false)
  }

  const handleColor = (color) => updateMe({ bannerColor: color })

  return (
    <div className={styles.section}>
      <h2>Ana Profil</h2>
      <div className={styles.profilesLayout}>
        <div className={styles.profilesLeft}>
          {/* Display Name */}
          <div className={styles.formGroup}>
            <label>GÖRÜNEN AD</label>
            <input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={32} />
          </div>

          <div className={styles.formGroup}>
            <label>İSİM PLAKASI</label>
            <div className={styles.nameplate}>◉ <span>{displayName || me?.displayName || 'Kullanıcı'}</span> <b>+</b></div>
          </div>

          <div className={styles.formGroup}>
            <label>GÖRÜNEN AD STİLİ</label>
            <div className={styles.settingsNameStyles}>{NAME_STYLES.map(style => <button type="button" title={style.label} key={style.id} className={`${styles.settingsNameStyle} ${nameStyle === style.id ? styles.settingsNameStyleActive : ''}`} style={nameStyleCss(style)} onClick={() => setNameStyle(style.id)}>{displayName || me?.displayName || 'Kullanıcı'}</button>)}</div>
          </div>
          <div className={styles.formGroup}><label>AD EFEKTİ</label><div className={styles.settingsNameEffects}>{NAME_EFFECTS.map(effect => <button type="button" key={effect.id} className={nameEffect === effect.id ? styles.settingsNameStyleActive : ''} style={nameEffectCss(effect.id, nameColor, profileTheme.accent)} onClick={() => setNameEffect(effect.id)}>{effect.label}</button>)}</div><label>AD RENGİ</label><div className={styles.settingsNameColors}>{NAME_COLORS.map(color => <button type="button" key={color} aria-label={`Ad rengi ${color}`} className={nameColor === color ? styles.colorSelected : ''} style={{ background: color }} onClick={() => setNameColor(color)} />)}<input type="color" aria-label="Özel ad rengi" value={nameColor} onChange={event => setNameColor(event.target.value)} /></div></div>

          {/* Avatar */}
          <div className={styles.formGroup}>
            <label>AVATAR</label>
            <div className={styles.avatarActions}>
              <button onClick={() => fileRef.current.click()}>Avatar Değiştir</button>
              <input type="file" ref={fileRef} hidden accept="image/*" onChange={async e => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                setAvatarError('')
                try {
                  const shared = await uploadSharedProfileMedia(file, 'avatar')
                  if (shared) {
                    updateMe({ avatar: shared.url, avatarMediaKey: null, avatarMediaType: shared.mediaType || file.type })
                  } else {
                    const key = profileMediaKey(me.id, 'avatar')
                    await saveProfileMedia(me.id, 'avatar', file)
                    updateMe({ avatar: URL.createObjectURL(file), avatarMediaKey: key, avatarMediaType: file.type })
                  }
                } catch (error) {
                  setAvatarError(error?.message || 'Avatar yüklenemedi.')
                }
              }} />
              {avatarError && <p className={styles.hint} role="alert">{avatarError}</p>}
            </div>
          </div>

          <div className={styles.formGroup}>
            <label>ÖZEL DURUM</label>
            <input value={customStatus} onChange={e => setCustomStatus(e.target.value)} maxLength={32} placeholder="Bir durum belirle" />
          </div>

          {/* Banner Color */}
          <div className={styles.formGroup}>
            <label>BANNER RENGİ</label>
            <div className={styles.colorPicker}>
              {COLORS.map(c => (
                <div
                  key={c}
                  className={`${styles.colorSwatch} ${(me?.bannerColor || '#111113') === c ? styles.selected : ''}`}
                  style={{ background: c }}
                  onClick={() => handleColor(c)}
                />
              ))}
            </div>
          </div>

          <div className={styles.formGroup}>
            <label>PROFİL TEMASI</label>
            <div className={styles.profileThemeSettings}>{PROFILE_THEMES.map(theme => <button type="button" key={theme.id} className={`${styles.profileThemeSetting} ${profileTheme.id === theme.id ? styles.settingsNameStyleActive : ''}`} style={{ background: theme.preview }} onClick={() => setProfileTheme(theme)}>{theme.label}</button>)}</div>
            <ProfileThemePicker theme={profileTheme} onChange={setProfileTheme} />
          </div>

          {/* Bio */}
          <div className={styles.formGroup}>
            <label>BIO</label>
            <p className={styles.hint}>Markdown ve linkler kullanabilirsin.</p>
            <textarea
              value={bio}
              onChange={e => setBio(e.target.value)}
              maxLength={190}
              rows={4}
              placeholder="Kendinizden bahsedin..."
            />
            <span className={styles.charCount}>{bio.length}/190</span>
          </div>

          <button className={styles.saveChanges} onClick={save} disabled={saving}>
            {saving ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}
          </button>
        </div>

        {/* Preview */}
        <div className={styles.preview}>
          <div className={styles.previewLabel}>ÖNİZLEME</div>
          <div className={styles.previewCard} style={{ background: `linear-gradient(155deg,color-mix(in srgb,${profileTheme.primary} 24%,var(--panel-raised)),color-mix(in srgb,${profileTheme.secondary} 28%,var(--panel-bg)))`, borderColor: `${profileTheme.primary}66` }}>
            <div className={styles.previewBanner} style={{ background: `linear-gradient(135deg,${profileTheme.primary},${profileTheme.secondary})` }} />
            <div className={styles.previewAvatarWrap}>
              <div className={styles.previewAvatar} style={{ background: me?.avatarColor }}>
                {me?.avatar ? <img src={me.avatar} alt="" /> : me?.displayName?.[0]?.toUpperCase()}
              </div>
            </div>
            <div className={styles.previewBody} style={{ background: `linear-gradient(155deg,color-mix(in srgb,${profileTheme.primary} 20%,var(--panel-raised)),color-mix(in srgb,${profileTheme.secondary} 25%,var(--panel-bg)))` }}>
              <div className={styles.previewName} style={{ ...nameStyleCss(NAME_STYLES.find(style => style.id === nameStyle) || NAME_STYLES[0]), ...nameEffectCss(nameEffect, nameColor || profileTheme.accent, profileTheme.accent) }}>{displayName || me?.displayName}</div>
              <div className={styles.previewUsername}>@{me?.username}</div>
              {bio && <div className={styles.previewBio}>{bio}</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---- Voice & Video ----
function ActivitySettings({ me, updateMe }) {
  return <div className={styles.section}>
    <h2>Paylaştığım Etkinlikler</h2>
    <div className={styles.activitySettings}>
      <div className={styles.activityRow}>
        <div className={styles.activityCopy}><strong>Etkinliğimi paylaş</strong><p>Windows masaüstü uygulaması Steam ve Epic kitaplıklarındaki kurulu oyunları bu cihazda bulup çalışan oyunla eşleştirmeye çalışır. Sunucuya yalnızca eşleşen oyun adı ve paylaşım açıkken etkinlik gönderilir; dosya yolları ile süreç listesi gönderilmez. Tarayıcı sürümü bilgisayardaki oyunları tarayamaz.</p></div>
        <button type="button" role="switch" aria-checked={Boolean(me?.activitySharingEnabled)} aria-label="Etkinliğimi paylaş" className={`${styles.activitySwitch} ${me?.activitySharingEnabled ? styles.activitySwitchOn : ''}`} onClick={() => updateMe({ activitySharingEnabled: !me?.activitySharingEnabled, activity: me?.activitySharingEnabled ? null : me?.activity || null })}><span /></button>
      </div>
      <div className={styles.activityRow}>
        <div className={styles.activityCopy}><strong>Çevrimiçi olduğumda paylaş</strong><p>Arkadaşlarının sen çevrimiçi olduğunda anlık bildirim almasına izin ver.</p></div>
        <button type="button" role="switch" aria-checked={Boolean(me?.shareActivityWhenOnline)} aria-label="Çevrimiçi olduğumda paylaş" className={`${styles.activitySwitch} ${me?.shareActivityWhenOnline ? styles.activitySwitchOn : ''}`} onClick={() => updateMe({ shareActivityWhenOnline: !me?.shareActivityWhenOnline })}><span /></button>
      </div>
    </div>
  </div>
}

function DesktopSettings() {
  const [enabled, setEnabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    import('@tauri-apps/api/core').then(({ invoke }) => invoke('get_launch_on_startup'))
      .then(value => { if (active) setEnabled(Boolean(value)) })
      .catch(loadError => { if (active) setError(loadError?.message || 'Başlangıç ayarı okunamadı.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])
  const change = async () => {
    setLoading(true)
    setError('')
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('set_launch_on_startup', { enabled: !enabled })
      setEnabled(!enabled)
    } catch (changeError) {
      setError(changeError?.message || 'Başlangıç ayarı kaydedilemedi.')
    } finally { setLoading(false) }
  }
  return <section className={styles.section}>
    <h2>Masaüstü Uygulaması</h2>
    <p className={styles.hint}>Başlangıç tercihi yalnızca bu Windows kullanıcı hesabında uygulanır.</p>
    <div className={styles.activitySettings}><div className={styles.activityRow}>
      <div className={styles.activityCopy}><strong>Bilgisayar açıldığında Duckie’yi başlat</strong><p>Açıkken Windows oturum açılışında Duckie otomatik başlar. Kapalıyken otomatik başlatma kaydı kaldırılır.</p></div>
      <button type="button" role="switch" aria-checked={enabled} aria-label="Bilgisayar açıldığında Duckie’yi başlat" disabled={loading} className={`${styles.activitySwitch} ${enabled ? styles.activitySwitchOn : ''}`} onClick={change}><span /></button>
    </div>{error && <p className={styles.errorText} role="alert">{error}</p>}</div>
    <OverlaySettings />
  </section>
}

const OVERLAY_POSITIONS = [['top-left', 'Sol üst'], ['top-right', 'Sağ üst'], ['middle-left', 'Sol orta'], ['middle-right', 'Sağ orta'], ['bottom-left', 'Sol alt'], ['bottom-right', 'Sağ alt']]
const OVERLAY_SIZES = [['sm', 'Küçük'], ['md', 'Orta'], ['lg', 'Büyük']]
const OVERLAY_MONITORS = [['auto', 'Oyunun ekranı'], ['primary', 'Ana ekran']]
const choiceStyle = active => ({ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-strong)', background: active ? 'var(--accent-soft)' : 'transparent', color: 'var(--text-primary)', cursor: 'pointer' })

function OverlaySettings() {
  const [prefs, setPrefs] = useState(getOverlayPrefs)
  const [hotkey, setHotkey] = useState(prefs.hotkey)
  const [hotkeyError, setHotkeyError] = useState('')
  const [exclusiveSeen, setExclusiveSeen] = useState(false)
  useEffect(() => { getOverlayStatus().then(status => setExclusiveSeen(Boolean(status?.exclusive))) }, [])
  const update = next => setPrefs(setOverlayPrefs(next))
  const saveHotkey = async () => {
    const value = hotkey.trim()
    if (value === prefs.hotkey) return
    setHotkeyError('')
    try {
      await registerOverlayHotkey(value)
      update({ hotkey: value })
    } catch {
      setHotkeyError('Bu kısayol kaydedilemedi; geçersiz olabilir veya başka bir uygulama kullanıyor olabilir. Örnek: Ctrl+Shift+O')
      registerOverlayHotkey(prefs.hotkey).catch(() => {})
    }
  }
  const choices = (label, options, field, columns) => <div role="radiogroup" aria-label={label} style={{ display: columns ? 'grid' : 'flex', gridTemplateColumns: columns ? `repeat(${columns}, auto)` : undefined, gap: 6, flexWrap: 'wrap' }}>
    {options.map(([value, text]) => <button key={value} type="button" role="radio" aria-checked={prefs[field] === value} style={choiceStyle(prefs[field] === value)} onClick={() => update({ [field]: value })}>{text}</button>)}
  </div>
  const toggle = (field, title, text, label) => <div className={styles.activityRow}>
    <div className={styles.activityCopy}><strong>{title}</strong><p>{text}</p></div>
    <button type="button" role="switch" aria-checked={prefs[field]} aria-label={label} className={`${styles.activitySwitch} ${prefs[field] ? styles.activitySwitchOn : ''}`} onClick={() => update({ [field]: !prefs[field] })}><span /></button>
  </div>
  return <>
    <h2>Oyun İçi Katman</h2>
    <p className={styles.hint}>Sesli kanaldayken ve bir oyun ya da tam ekran uygulama açıkken kimlerin konuştuğunu ekranın köşesinde gösterir. Tıklamalar katmandan geçer, oyuna gider. Oyuna hiçbir şey eklenmez; ayrı bir pencere olarak çalışır.</p>
    <p className={styles.hint}>İpucu: Katman pencere modunda ve kenarlıksız tam ekranda görünür. Özel tam ekran (exclusive fullscreen) modunda Windows başka pencereleri oyunun üstünde göstermez; oyunun görüntü ayarından “Kenarlıksız” veya “Tam ekran pencere” seç.{exclusiveSeen ? ' Son oyunda özel tam ekran algılandı.' : ''}</p>
    <div className={styles.activitySettings}>
      {toggle('enabled', 'Katmanı göster', 'Sesli kanaldayken bir oyun açılınca görünür, oyundan çıkınca gizlenir. Kısayol ile elle açıp kapatabilirsin.', 'Oyun içi katmanı göster')}
      {toggle('speakersOnly', 'Yalnızca konuşanlar', 'Sessiz kalanlar kısa bir süre sonra solarak kaybolur.', 'Yalnızca konuşanları göster')}
      {toggle('showIcons', 'Susturma simgeleri', 'Mikrofonu veya sesi kapalı olanların yanında simge gösterir.', 'Susturma simgelerini göster')}
      <div className={styles.activityRow}>
        <div className={styles.activityCopy}><strong>Konum</strong></div>
        {choices('Katman konumu', OVERLAY_POSITIONS, 'position', 2)}
      </div>
      <div className={styles.activityRow}>
        <div className={styles.activityCopy}><strong>Boyut</strong></div>
        {choices('Katman boyutu', OVERLAY_SIZES, 'size')}
      </div>
      <div className={styles.activityRow}>
        <div className={styles.activityCopy}><strong>Ekran</strong><p>Birden çok ekranda katmanın nerede görüneceği.</p></div>
        {choices('Katman ekranı', OVERLAY_MONITORS, 'monitor')}
      </div>
      <div className={styles.activityRow}>
        <div className={styles.activityCopy}><strong>Saydamlık</strong><p>%{Math.round(prefs.opacity * 100)}</p></div>
        <input type="range" min="20" max="100" step="5" value={Math.round(prefs.opacity * 100)} aria-label="Katman saydamlığı" onChange={event => update({ opacity: Number(event.target.value) / 100 })} />
      </div>
      <div className={styles.activityRow}>
        <div className={styles.activityCopy}><strong>Aç/kapa kısayolu</strong><p>Oyundayken de çalışır. Boş bırakırsan kısayol kapanır.</p></div>
        <input type="text" value={hotkey} aria-label="Katman kısayolu" placeholder="Ctrl+Shift+O" onChange={event => setHotkey(event.target.value)} onBlur={saveHotkey} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} style={{ width: 140, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'transparent', color: 'var(--text-primary)' }} />
      </div>
    </div>{hotkeyError && <p className={styles.errorText} role="alert">{hotkeyError}</p>}
  </>
}

// ---- Voice & Video ----
function VoiceVideo() {
  const [micVol, setMicVol] = useState(100)
  const [spkVol, setSpkVol] = useState(100)
  const [testing, setTesting] = useState(false)
  const [devices, setDevices] = useState([])
  const [microphoneId, setMicrophoneId] = useState(() => localStorage.getItem('cord-microphone-device-id') || '')
  const [speakerId, setSpeakerId] = useState(() => { try { return localStorage.getItem('cord-speaker-device-id') || '' } catch { return '' } })
  const [cameraId, setCameraId] = useState('')
  const [cameraOn, setCameraOn] = useState(false)
  const [micLevel, setMicLevel] = useState(0)
  const [deviceError, setDeviceError] = useState('')
  const meterRef = useRef(null)
  const cameraRef = useRef(null)
  const cameraVideoRef = useRef(null)

  useEffect(() => {
    const refreshDevices = async () => {
      const mediaDevices = navigator.mediaDevices
      if (!mediaDevices?.enumerateDevices) return
      const list = await mediaDevices.enumerateDevices()
      setDevices(list)
      setMicrophoneId(current => current || list.find(device => device.kind === 'audioinput')?.deviceId || '')
      setSpeakerId(current => current || list.find(device => device.kind === 'audiooutput')?.deviceId || '')
      setCameraId(current => current || list.find(device => device.kind === 'videoinput')?.deviceId || '')
    }
    refreshDevices().catch(() => {})
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices)
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices)
  }, [])

  useEffect(() => {
    const previous = localStorage.getItem('cord-microphone-device-id') || ''
    if (microphoneId) localStorage.setItem('cord-microphone-device-id', microphoneId)
    else localStorage.removeItem('cord-microphone-device-id')
    // Sesteyken mikrofon değişirse ses motoru yeni cihaza hemen geçsin.
    if (previous !== (microphoneId || '')) window.dispatchEvent(new CustomEvent('duckie:voice-input', { detail: { deviceId: microphoneId || '' } }))
  }, [microphoneId])

  useEffect(() => {
    try {
      if (speakerId) localStorage.setItem('cord-speaker-device-id', speakerId)
      else localStorage.removeItem('cord-speaker-device-id')
    } catch {}
    window.dispatchEvent(new CustomEvent('duckie:voice-output', { detail: speakerId || '' }))
  }, [speakerId])

  useEffect(() => {
    try {
      if (cameraId) localStorage.setItem('cord-camera-device-id', cameraId)
      else localStorage.removeItem('cord-camera-device-id')
    } catch {}
  }, [cameraId])

  useEffect(() => {
    if (!cameraOn) return undefined
    let stream
    let stopped = false
    const openCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: cameraId ? { deviceId: { exact: cameraId } } : true })
        if (stopped) return stream.getTracks().forEach(track => track.stop())
        cameraRef.current = stream
        if (cameraVideoRef.current) cameraVideoRef.current.srcObject = stream
        setDeviceError('')
      } catch {
        setCameraOn(false)
        setDeviceError('Kameraya erişilemiyor. Tarayıcı iznini ve cihazı kontrol et.')
      }
    }
    openCamera()
    return () => {
      stopped = true
      stream?.getTracks().forEach(track => track.stop())
      cameraRef.current = null
    }
  }, [cameraOn, cameraId])

  const stopMicTest = () => {
    cancelAnimationFrame(meterRef.current?.frame)
    meterRef.current?.stream.getTracks().forEach(track => track.stop())
    meterRef.current?.context.close()
    meterRef.current = null
    setTesting(false)
    setMicLevel(0)
  }

  const startMicTest = async () => {
    try {
      const processing = getVoiceProcessingPreferences()
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: microphoneId
          ? { deviceId: { exact: microphoneId }, echoCancellation: processing.echoCancellation, noiseSuppression: processing.noiseSuppression }
          : { echoCancellation: processing.echoCancellation, noiseSuppression: processing.noiseSuppression },
      })
      const AudioContextClass = window.AudioContext || window.webkitAudioContext
      if (!AudioContextClass) throw new Error('AudioContext is unavailable')
      const context = new AudioContextClass()
      const analyser = context.createAnalyser()
      analyser.fftSize = 512
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Uint8Array(analyser.fftSize)
      const meter = { stream, context, frame: null }
      meterRef.current = meter
      setTesting(true)
      setDeviceError('')
      const measure = () => {
        if (meterRef.current !== meter) return
        analyser.getByteTimeDomainData(samples)
        const rms = Math.sqrt(samples.reduce((sum, sample) => sum + (sample - 128) ** 2, 0) / samples.length) / 128
        setMicLevel(Math.min(1, rms * (micVol / 100) * 5))
        meter.frame = requestAnimationFrame(measure)
      }
      measure()
      await navigator.mediaDevices.enumerateDevices().then(setDevices)
    } catch {
      setDeviceError('Mikrofona erişilemiyor. Tarayıcı iznini ve cihazı kontrol et.')
      stopMicTest()
    }
  }

  useEffect(() => () => {
    cancelAnimationFrame(meterRef.current?.frame)
    meterRef.current?.stream.getTracks().forEach(track => track.stop())
    meterRef.current?.context.close()
    cameraRef.current?.getTracks().forEach(track => track.stop())
  }, [])

  return (
    <div className={styles.section}>
      <h2>Ses ve Görüntü</h2>

      <section className={styles.voiceSection}><h3>Arayüz sesleri</h3><SoundPreferences /></section>

      <div className={styles.voiceSection}>
        <h3>Ses</h3>
        <VoiceProcessingPreferences />
        <div className={styles.deviceRow}>
          <div className={styles.deviceGroup}>
            <label>MİKROFON</label>
            <select className={styles.select} value={microphoneId} onChange={e => setMicrophoneId(e.target.value)}>
              {devices.filter(device => device.kind === 'audioinput').map(device => <option key={device.deviceId} value={device.deviceId}>{device.label || 'Varsayılan Mikrofon'}</option>)}
              {devices.every(device => device.kind !== 'audioinput') && <option value="">Varsayılan Mikrofon</option>}
            </select>
          </div>
          <div className={styles.deviceGroup}>
            <label>HOPARLÖR</label>
            <select className={styles.select} value={speakerId} onChange={e => setSpeakerId(e.target.value)}>
              {devices.filter(device => device.kind === 'audiooutput').map(device => <option key={device.deviceId} value={device.deviceId}>{device.label || 'Varsayılan Hoparlör'}</option>)}
              {devices.every(device => device.kind !== 'audiooutput') && <option value="">Varsayılan Hoparlör</option>}
            </select>
          </div>
        </div>

        <div className={styles.sliderRow}>
          <div className={styles.sliderGroup}>
            <label>MİKROFON SES SEVİYESİ</label>
            <input type="range" min={0} max={200} value={micVol} onChange={e => setMicVol(Number(e.target.value))} className={styles.slider} />
            <span>{micVol}%</span>
          </div>
          <div className={styles.sliderGroup}>
            <label>HOPARLÖR SES SEVİYESİ</label>
            <input type="range" min={0} max={200} value={spkVol} onChange={e => setSpkVol(Number(e.target.value))} className={styles.slider} />
            <span>{spkVol}%</span>
          </div>
        </div>

        <div className={styles.micTest}>
          <button
            className={`${styles.micTestBtn} ${testing ? styles.testing : ''}`}
            onClick={testing ? stopMicTest : startMicTest}
          >
            {testing ? 'Testi Durdur' : 'Mic Testi'}
          </button>
          <div className={styles.micBar} aria-label="Mikrofon seviyesi">
            {Array.from({ length: 32 }).map((_, i) => (
              <div key={i} className={`${styles.micBarItem} ${micLevel > i / 32 ? styles.active : ''}`} />
            ))}
          </div>
        </div>
        {deviceError && <p className={styles.deviceError}>{deviceError}</p>}
      </div>

      <div className={styles.voiceSection}>
        <h3>Video</h3>
        <div className={styles.deviceGroup}>
          <label>KAMERA</label>
          <select className={styles.select} value={cameraId} onChange={e => setCameraId(e.target.value)}>
            {devices.filter(device => device.kind === 'videoinput').map(device => <option key={device.deviceId} value={device.deviceId}>{device.label || 'Varsayılan Kamera'}</option>)}
            {devices.every(device => device.kind !== 'videoinput') && <option value="">Varsayılan Kamera</option>}
          </select>
        </div>
        <button className={styles.micTestBtn} onClick={() => setCameraOn(value => !value)}>{cameraOn ? 'Kamerayı Kapat' : 'Kamerayı Test Et'}</button>
        {cameraOn && <video ref={cameraVideoRef} className={styles.cameraPreview} autoPlay playsInline muted />}
      </div>
    </div>
  )
}

function SoundPreferences() {
  const [prefs, setPrefs] = useState(getSoundPreferences)
  const change = key => event => setPrefs(setSoundPreferences({ [key]: event.target.checked }))
  return <div className={styles.soundPrefs}>
    <label><input type="checkbox" checked={prefs.voice} onChange={change('voice')} /> Ses kanalına girme/çıkma efekti</label>
    <label><input type="checkbox" checked={prefs.typing} onChange={change('typing')} /> Yazarken tuş sesi</label>
    <label><input type="checkbox" checked={prefs.home} onChange={change('home')} /> Ana sayfa logosuna tıklayınca vak sesi</label>
    <small>Sesler yalnızca bu cihazda çalınır.</small>
  </div>
}

function VoiceProcessingPreferences() {
  const [prefs, setPrefs] = useState(getVoiceProcessingPreferences)
  const [status, setStatus] = useState(getVoiceProcessingStatus)
  useEffect(() => {
    const update = event => setStatus(event.detail || getVoiceProcessingStatus())
    window.addEventListener('duckie:voice-processing-status', update)
    return () => window.removeEventListener('duckie:voice-processing-status', update)
  }, [])
  const change = key => event => setPrefs(setVoiceProcessingPreferences({ [key]: event.target.checked }))
  return <div className={styles.soundPrefs}>
    <label><input type="checkbox" checked={prefs.aiNoiseSuppression !== false} onChange={change('aiNoiseSuppression')} /> Gelişmiş gürültü azaltma (yapay zekâ)</label>
    <small>Klavye, fan ve arka plan uğultusu gibi sesleri mikrofonun karşıya gitmeden önce bu cihazda temizler. Seste iken açıp kapatabilirsin.</small>
    <label><input type="checkbox" checked={prefs.noiseSuppression} onChange={change('noiseSuppression')} /> Tarayıcı gürültü azaltma</label>
    <label><input type="checkbox" checked={prefs.echoCancellation} onChange={change('echoCancellation')} /> Yankı engelleme</label>
    <small className={status.state === 'partial' ? styles.voiceProcessingWarning : styles.voiceProcessingStatus} role="status">{status.message}</small>
  </div>
}

function NotificationSettings() {
  const [prefs, setPrefs] = useState(getNotificationPreferences)
  const [soundPrefs, setSoundPrefs] = useState(getSoundPreferences)
  const [notice, setNotice] = useState('')
  const change = key => event => setPrefs(setNotificationPreferences({ [key]: event.target.checked }))
  const changeSound = event => setSoundPrefs(setSoundPreferences({ home: event.target.checked }))
  const enableDesktop = async event => {
    if (!event.target.checked) { setPrefs(setNotificationPreferences({ desktop: false })); setNotice(''); return }
    if (!('Notification' in window)) { setNotice('Bu tarayıcı masaüstü bildirimlerini desteklemiyor.'); return }
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (permission === 'granted') { setPrefs(setNotificationPreferences({ desktop: true })); setNotice('Tarayıcı bildirimleri etkinleştirildi.') }
    else { setPrefs(setNotificationPreferences({ desktop: false })); setNotice('Tarayıcı bildirim izni verilmedi.') }
  }
  return <div className={styles.section}>
    <h2>Bildirimler</h2>
    <p className={styles.hint}>Mesaj uyarılarını bu cihazda nasıl almak istediğini seç. Rahatsız Etmeyin durumunda yalnızca etiketlendiğin mesajlar bildirilir.</p>
    <div className={styles.voiceSection}><div className={styles.soundPrefs}>
      <label><input type="checkbox" checked={prefs.messageSound} onChange={change('messageSound')} /> Yeni mesajlarda bildirim sesi</label>
      <label><input type="checkbox" checked={prefs.desktop} onChange={enableDesktop} /> Tarayıcı masaüstü bildirimi</label>
      <label><input type="checkbox" checked={soundPrefs.home} onChange={changeSound} /> Duckie logosuna tıklama sesi</label>
      <small>Masaüstü bildirimleri yalnızca bu tarayıcı desteklediğinde ve izin verdiğinde gösterilir. Ses ve bildirim tercihleri bu cihazda saklanır.</small>
      {notice && <small role="status">{notice}</small>}
    </div></div>
  </div>
}

function Simple({ title }) {
  return (
    <div className={styles.section}>
      <h2>{title}</h2>
      <p style={{ color: '#949ba4', marginTop: 16 }}>Bu bölüm yakında eklenecek.</p>
    </div>
  )
}

function AppearanceSettings({ themeId, setTheme, accountId }) {
  const { t } = useI18n()
  const [customThemes, setCustomThemes] = useState(() => getCustomThemes(accountId))
  const [slot, setSlot] = useState('custom-a')
  const selectedCustom = customThemes.find(theme => theme.id === slot) || customThemes[0]
  const [accent, setAccent] = useState(selectedCustom.accent)
  const [bright, setBright] = useState(selectedCustom.bright)
  const wallpaperInput = useRef(null)
  const [wallpaperName, setWallpaperName] = useState('')
  const [wallpaperError, setWallpaperError] = useState('')
  const [wallpaperBusy, setWallpaperBusy] = useState(false)
  const [wallpaperQuality, setWallpaperQualityState] = useState(() => getWallpaperQuality(accountId))
  const [wallpaperSource, setWallpaperSource] = useState(null)

  useEffect(() => {
    let current = true
    setWallpaperName('')
    setWallpaperSource(null)
    loadWallpaper(accountId).then(async file => {
      if (!current || !file) return
      setWallpaperName(file.name || 'Arka plan etkin')
      setWallpaperSource(await inspectWallpaper(file))
    })
    setWallpaperQualityState(getWallpaperQuality(accountId))
    const next = getCustomThemes(accountId)
    setCustomThemes(next)
    const selected = next.find(theme => theme.id === slot) || next[0]
    setAccent(selected.accent)
    setBright(selected.bright)
    return () => { current = false }
  }, [accountId])

  useEffect(() => {
    const theme = customThemes.find(item => item.id === slot) || customThemes[0]
    setAccent(theme.accent)
    setBright(theme.bright)
  }, [customThemes, slot])

  const selectSlot = nextSlot => {
    setSlot(nextSlot)
    const theme = customThemes.find(item => item.id === nextSlot)
    setAccent(theme.accent)
    setBright(theme.bright)
  }

  const saveCustom = () => {
    saveCustomTheme(slot, { accent, bright }, accountId)
    const next = getCustomThemes(accountId)
    setCustomThemes(next)
    setTheme(slot)
  }

  const chooseWallpaper = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setWallpaperBusy(true)
    setWallpaperError('')
    try {
      const saved = await saveWallpaper(file, accountId)
      setWallpaperName(saved.name || file.name)
      await activateWallpaper(accountId)
      const source = await inspectWallpaper(saved)
      setWallpaperSource(source)
      if (source) {
        const current = getWallpaperQuality(accountId)
        const next = { ...current, resolution: source.resolution }
        setWallpaperQualityState(next)
        await setWallpaperQuality(next, accountId)
      }
    } catch (error) {
      setWallpaperError(error.message || 'Arka plan kaydedilemedi.')
    } finally {
      setWallpaperBusy(false)
    }
  }

  const removeWallpaper = async () => {
    await clearWallpaper(accountId)
    setWallpaperName('')
    setWallpaperSource(null)
    setWallpaperError('')
  }

  const changeWallpaperQuality = async update => {
    const next = { ...wallpaperQuality, ...update }
    setWallpaperQualityState(next)
    await setWallpaperQuality(next, accountId)
  }

  return (
    <div className={styles.section}>
      <h2>{t('Görünüm')}</h2>
      <section className={styles.themeSection}>
        <div className={styles.themeHeading}>
          <div>
            <h3>{t('Temalar')}</h3>
            <p>{t('Bir renk geçişi seç; seçim tüm arayüze anında uygulanır.')}</p>
          </div>
          <span>{t('Ücretsiz')}</span>
        </div>
        <div className={styles.themeGrid}>
          {getThemeCatalog(accountId).map(theme => (
            <button
              key={theme.id}
              type="button"
              className={`${styles.themeTile} ${themeId === theme.id ? styles.themeSelected : ''}`}
              style={{ '--theme-preview': theme.preview }}
              onClick={() => setTheme(theme.id)}
              aria-pressed={themeId === theme.id}
            >
              <span className={styles.themeSample}>
                <i /><i /><i />
              </span>
              <span className={styles.themeName}>{t(theme.label)}</span>
              {themeId === theme.id && <span className={styles.themeCheck} aria-label={t('Seçili')}>✓</span>}
            </button>
          ))}
        </div>
        <div className={styles.customThemeEditor}>
          <div className={styles.customThemeHeading}><div><h4>{t('Custom paletler')}</h4><p>{t('İki renk kombinasyonu oluştur; seçimin hesabınla web ve masaüstünde eşitlensin.')}</p></div><span>{t('Özel')}</span></div>
          <div className={styles.customSlots}>
            {customThemes.map(theme => <button type="button" key={theme.id} className={`${styles.customSlot} ${slot === theme.id ? styles.customSlotActive : ''}`} onClick={() => selectSlot(theme.id)}><i style={{ background: `linear-gradient(135deg,${theme.accent},${theme.bright})` }} /><span>{t(theme.label)}</span></button>)}
          </div>
          <div className={styles.customInputs}>
            <label>{t('Vurgu rengi')} <input type="color" value={accent} onChange={event => setAccent(event.target.value)} /></label>
            <label>{t('İkinci renk')} <input type="color" value={bright} onChange={event => setBright(event.target.value)} /></label>
            <button type="button" className={styles.customSave} onClick={saveCustom}>{t('Paleti Uygula')}</button>
          </div>
        </div>
        <div className={styles.wallpaperEditor}>
          <div className={styles.customThemeHeading}>
            <div><h4>Hareketli duvar kâğıdı</h4><p>Yüklediğin video veya animasyon arka planda oynar; paneller temanınla uyumlu ve yarı saydam görünür.</p></div>
            <span>5 MB’a kadar</span>
          </div>
          <input ref={wallpaperInput} className={styles.wallpaperInput} type="file" accept="video/mp4,video/webm,image/gif,image/webp,.mp4,.webm,.gif,.webp" onChange={chooseWallpaper} />
          <div className={styles.wallpaperActions}>
            <button type="button" className={styles.wallpaperUpload} onClick={() => wallpaperInput.current?.click()} disabled={wallpaperBusy}>{wallpaperBusy ? 'Yükleniyor…' : wallpaperName ? 'Duvar kâğıdını değiştir' : 'Video veya animasyon seç'}<span>↗</span></button>
            <button type="button" className={styles.wallpaperRemove} onClick={removeWallpaper} disabled={!wallpaperName || wallpaperBusy}>Kaldır</button>
            {wallpaperName && <small title={wallpaperName}>{wallpaperName}</small>}
          </div>
          <div className={styles.wallpaperQuality}>
            <label>Görüntü kalitesi<select value={wallpaperQuality.resolution} onChange={event => changeWallpaperQuality({ resolution: Number(event.target.value) })}><option value={480}>480p</option><option value={720}>720p</option><option value={1080}>1080p</option><option value={1440}>1440p</option><option value={2160}>4K</option></select></label>
            <label>Kare hızı<select value={wallpaperQuality.fps} onChange={event => changeWallpaperQuality({ fps: Number(event.target.value) })}><option value={15}>15 FPS</option><option value={30}>30 FPS</option><option value={60}>60 FPS</option></select></label>
          </div>
          {wallpaperSource && <p className={styles.wallpaperHint}>Kaynak dosya: {wallpaperSource.width} × {wallpaperSource.height} · Başlangıç kalitesi {wallpaperSource.resolution === 2160 ? '4K' : `${wallpaperSource.resolution}p`}; istersen kaliteyi yükseltebilirsin.</p>}
          {wallpaperError && <p className={styles.wallpaperError} role="alert">{wallpaperError}</p>}
          <p className={styles.wallpaperHint}>MP4, WebM, GIF ve WebP · Dosya bu cihazda saklanır.</p>
        </div>
      </section>
    </div>
  )
}
