import { useEffect, useRef, useState } from 'react'
import { decompressFrames, parseGIF } from 'gifuct-js'
import useStore from '../../store/useStore'
import Avatar from '../Avatar/Avatar'
import { profileMediaKey, removeProfileMedia, saveProfileMedia, uploadSharedProfileMedia } from '../../utils/profileMediaStorage'
import { NAME_COLORS, NAME_EFFECTS, NAME_STYLES, PROFILE_THEMES, nameEffectCss, nameStyleCss, normalizeProfileTheme } from '../../store/profileStyles'
import ProfileThemePicker from './ProfileThemePicker'
import styles from './ProfileEditorModal.module.css'
import { ProfileEffect } from '../CosmeticEffects'
import { resolveProfileMediaUrl } from '../../utils/profileMediaUrl'

const BANNER_COLORS = ['#111113', '#5865f2', '#3ba55c', '#faa61a', '#ed4245', '#9b59b6', '#1abc9c', '#e91e63', '#ff5722', '#607d8b']

export default function ProfileEditorModal({ profile: profileOverride, onSaveProfile, onClose, uploadMedia, title = 'Ana Profil', avatarOnly = false } = {}) {
  const signedInUser = useStore(state => state.me)
  const updateMe = useStore(state => state.updateMe)
  const storeCloseProfileEditor = useStore(state => state.closeProfileEditor)
  const me = profileOverride || signedInUser
  const closeProfileEditor = onClose || storeCloseProfileEditor
  const avatarInput = useRef(null)
  const bannerInput = useRef(null)
  const [displayName, setDisplayName] = useState(me?.displayName || '')
  const [customStatus, setCustomStatus] = useState(me?.customStatus || '')
  const [nameSettingsOpen, setNameSettingsOpen] = useState(false)
  const [pronouns, setPronouns] = useState(me?.pronouns || '')
  const [bio, setBio] = useState(me?.bio || '')
  const [bannerColor, setBannerColor] = useState(me?.bannerColor || '#111113')
  const [profileTheme, setProfileTheme] = useState(normalizeProfileTheme(me?.profileTheme))
  const [nameStyle, setNameStyle] = useState(me?.nameStyle || 'classic')
  const [nameEffect, setNameEffect] = useState(me?.nameEffect || 'static')
  const [nameColor, setNameColor] = useState(me?.nameColor || '#f2f3f5')
  const [avatarPreview, setAvatarPreview] = useState(me?.avatar || '')
  const [avatarType, setAvatarType] = useState(me?.avatarMediaType || '')
  const [avatarClipStart, setAvatarClipStart] = useState(0)
  const [avatarClipDuration, setAvatarClipDuration] = useState(0)
  const [avatarZoom, setAvatarZoom] = useState(1)
  const [avatarPanX, setAvatarPanX] = useState(0)
  const [avatarPanY, setAvatarPanY] = useState(0)
  const [avatarCropOpen, setAvatarCropOpen] = useState(false)
  const [bannerPreview, setBannerPreview] = useState(me?.banner || '')
  const [bannerType, setBannerType] = useState(me?.bannerMediaType || '')
  const [bannerClipStart, setBannerClipStart] = useState(0)
  const [bannerClipDuration, setBannerClipDuration] = useState(0)
  const [avatarFile, setAvatarFile] = useState(null)
  const [bannerFile, setBannerFile] = useState(null)
  const [clearAvatar, setClearAvatar] = useState(false)
  const [clearBanner, setClearBanner] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (bannerFile || clearBanner) return
    setBannerPreview(me?.banner || '')
    setBannerType(me?.bannerMediaType || '')
  }, [me?.banner, me?.bannerMediaType, bannerFile, clearBanner])

  const dirty = displayName !== (me?.displayName || '') || customStatus !== (me?.customStatus || '') || pronouns !== (me?.pronouns || '') ||
    bio !== (me?.bio || '') || bannerColor !== (me?.bannerColor || '#111113') ||
    nameStyle !== (me?.nameStyle || 'classic') || nameEffect !== (me?.nameEffect || 'static') || nameColor !== (me?.nameColor || '#f2f3f5') || JSON.stringify(profileTheme) !== JSON.stringify(normalizeProfileTheme(me?.profileTheme)) ||
    Boolean(avatarFile || bannerFile || clearAvatar || clearBanner)

  useEffect(() => {
    const closeOnEscape = event => {
      if (event.key !== 'Escape') return
      if (avatarCropOpen) setAvatarCropOpen(false)
      else closeProfileEditor()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [avatarCropOpen, closeProfileEditor])

  const selectMedia = async (event, kind) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setNotice('')

    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      setError('PNG, JPG, GIF veya MP4 dosyası seç.')
      return
    }

    const maxSeconds = kind === 'banner' ? 10 : 5
    try {
      const duration = await getAnimationDuration(file)
      if (duration !== null && duration > maxSeconds && !file.type.startsWith('video/')) {
        setError(`${kind === 'banner' ? 'Banner' : 'Profil fotoğrafı'} hareketli dosyası en fazla ${maxSeconds} saniye olabilir.`)
        return
      }
      const preview = URL.createObjectURL(file)
      if (kind === 'avatar') {
        setAvatarFile(file)
        setAvatarPreview(preview)
        setAvatarType(file.type)
        setAvatarClipStart(0)
        setAvatarClipDuration(duration || 0)
        setAvatarZoom(1)
        setAvatarPanX(0)
        setAvatarPanY(0)
        setClearAvatar(false)
        setAvatarCropOpen(file.type.startsWith('image/') && file.type !== 'image/gif')
      } else {
        setBannerFile(file)
        setBannerPreview(preview)
        setBannerType(file.type)
        setBannerClipStart(0)
        setBannerClipDuration(duration || 0)
        setClearBanner(false)
      }
    } catch {
      setError('Dosya okunamadı. Başka bir görsel veya video dene.')
    }
  }

  const clearMedia = kind => {
    if (kind === 'avatar') {
      setAvatarFile(null)
      setAvatarPreview('')
      setAvatarType('')
      setAvatarClipStart(0)
      setAvatarClipDuration(0)
      setAvatarZoom(1)
      setAvatarPanX(0)
      setAvatarPanY(0)
      setAvatarCropOpen(false)
      setClearAvatar(true)
    } else {
      setBannerFile(null)
      setBannerPreview('')
      setBannerType('')
      setBannerClipStart(0)
      setBannerClipDuration(0)
      setClearBanner(true)
    }
    setError('')
  }

  const save = async () => {
    if (!displayName.trim()) {
      setError('Görünen ad boş bırakılamaz.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const updates = { displayName: displayName.trim(), customStatus: customStatus.trim(), pronouns: pronouns.trim(), bio: bio.trim(), bannerColor, profileTheme, nameStyle, nameEffect, nameColor }
      if (avatarFile) {
        const avatarMediaToUpload = avatarFile.type.startsWith('video/') && avatarClipDuration > 5
          ? await createVideoClip(avatarFile, avatarClipStart, 5)
          : avatarFile.type.startsWith('image/') && avatarFile.type !== 'image/gif'
            ? await createCroppedAvatar(avatarFile, { zoom: avatarZoom, panX: avatarPanX, panY: avatarPanY })
            : avatarFile
        const avatarMediaPreview = avatarMediaToUpload === avatarFile ? avatarPreview : URL.createObjectURL(avatarMediaToUpload)
        const shared = uploadMedia
          ? await uploadMedia(avatarMediaToUpload, 'avatar')
          : await uploadSharedProfileMedia(avatarMediaToUpload, 'avatar')
        if (shared) {
          updates.avatar = shared.url
          updates.avatarMediaKey = null
        } else if (!uploadMedia) {
          const key = profileMediaKey(me.id, 'avatar')
          await saveProfileMedia(me.id, 'avatar', avatarMediaToUpload)
          updates.avatar = avatarMediaPreview
          updates.avatarMediaKey = key
        }
        updates.avatarMediaType = shared?.mediaType || avatarMediaToUpload.type
      } else if (clearAvatar) {
        if (!onSaveProfile) await removeProfileMedia(me.avatarMediaKey)
        Object.assign(updates, { avatar: null, avatarMediaKey: null, avatarMediaType: '' })
      } else if (me.avatarMediaKey) {
        updates.avatarMediaKey = me.avatarMediaKey
        updates.avatarMediaType = me.avatarMediaType
      }
      if (bannerFile) {
        const mediaToUpload = bannerFile.type.startsWith('video/') && bannerClipDuration > 10
          ? await createVideoClip(bannerFile, bannerClipStart, 10)
          : bannerFile
        const mediaPreviewUrl = mediaToUpload === bannerFile ? bannerPreview : URL.createObjectURL(mediaToUpload)
        const shared = uploadMedia
          ? await uploadMedia(mediaToUpload, 'banner')
          : await uploadSharedProfileMedia(mediaToUpload, 'banner')
        if (shared) {
          updates.banner = shared.url
          updates.bannerMediaKey = null
        } else if (!uploadMedia) {
          const key = profileMediaKey(me.id, 'banner')
          await saveProfileMedia(me.id, 'banner', mediaToUpload)
          updates.banner = mediaPreviewUrl
          updates.bannerMediaKey = key
        }
        updates.bannerMediaType = shared?.mediaType || mediaToUpload.type
      } else if (clearBanner) {
        if (!onSaveProfile) await removeProfileMedia(me.bannerMediaKey)
        Object.assign(updates, { banner: null, bannerMediaKey: null, bannerMediaType: '' })
      } else if (me.bannerMediaKey) {
        updates.bannerMediaKey = me.bannerMediaKey
        updates.bannerMediaType = me.bannerMediaType
      }
      if (onSaveProfile) await onSaveProfile(updates)
      else updateMe(updates)
      if (avatarFile) {
        setAvatarPreview(updates.avatar)
        setAvatarType(updates.avatarMediaType)
      }
      if (bannerFile?.type.startsWith('video/') && bannerClipDuration > 10) {
        const clippedUrl = updates.banner
        setBannerPreview(clippedUrl)
        setBannerType('video/webm')
        setBannerClipStart(0)
        setBannerClipDuration(10)
      }
      setAvatarFile(null)
      setBannerFile(null)
      setAvatarClipStart(0)
      setAvatarClipDuration(0)
      setClearAvatar(false)
      setClearBanner(false)
      setNotice('Değişiklikler kaydedildi.')
      window.setTimeout(() => setNotice(''), 2600)
    } catch {
      setError('Profil kaydedilemedi. Tekrar dene.')
    } finally {
      setSaving(false)
    }
  }

  const previewUser = {
    ...me,
    displayName: displayName || me?.displayName,
    customStatus,
    pronouns,
    bio,
    avatar: avatarPreview || null,
    avatarMediaType: avatarType,
    banner: bannerPreview || null,
    bannerMediaType: bannerType,
    bannerColor,
    profileTheme,
    nameStyle,
    nameEffect,
    nameColor,
    profileEffect: me?.profileEffect || '',
    avatarDecoration: me?.avatarDecoration || '',
  }

  return (
    <div className={styles.overlay} onMouseDown={closeProfileEditor}>
      <section className={styles.editor} aria-label="Profili düzenle" onMouseDown={event => event.stopPropagation()}>
        <aside className={styles.controls}>
          <div className={styles.controlsHeader}>
          <h2>{title}</h2>
            <span aria-hidden="true">⌄</span>
          </div>
          <div className={styles.controlsBody}>
            {!avatarOnly && <section className={styles.field}>
              <label htmlFor="profile-display-name">Görünen Ad</label>
              <input id="profile-display-name" value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={32} />
            </section>}

            {!avatarOnly && <section className={styles.field}>
              <button type="button" className={styles.accordionTrigger} aria-expanded={nameSettingsOpen} onClick={() => setNameSettingsOpen(value => !value)}>Ad Ayarları <span className={`${styles.accordionArrow} ${nameSettingsOpen ? styles.accordionArrowOpen : ''}`}>⌄</span></button>
              <div className={`${styles.accordionPanel} ${nameSettingsOpen ? styles.accordionPanelOpen : ''}`}><div className={styles.accordionInner}>
                <label>Görünen Ad Stili</label><div className={styles.nameStyles}>{NAME_STYLES.map(style => <button key={style.id} type="button" title={style.label} className={`${styles.nameStyleOption} ${nameStyle === style.id ? styles.selectedStyle : ''}`} style={nameStyleCss(style)} onClick={() => setNameStyle(style.id)}>{displayName || me?.displayName || 'kullanıcı'}</button>)}</div>
                <label>Ad efekti</label><div className={styles.nameEffects}>{NAME_EFFECTS.map(effect => <button key={effect.id} type="button" className={nameEffect === effect.id ? styles.selectedStyle : ''} style={nameEffectCss(effect.id, nameColor, profileTheme.accent)} onClick={() => setNameEffect(effect.id)}>{effect.label}</button>)}</div>
                <label>Ad rengi</label><div className={styles.nameColors}>{NAME_COLORS.map(color => <button key={color} type="button" aria-label={`Ad rengi ${color}`} className={nameColor === color ? styles.selected : ''} style={{ background: color }} onClick={() => setNameColor(color)} />)}<input aria-label="Özel ad rengi" type="color" value={nameColor} onChange={event => setNameColor(event.target.value)} /></div>
              </div></div>
            </section>}

            {!avatarOnly && <section className={styles.field}>
              <label htmlFor="profile-pronouns">Hitap</label>
              <input id="profile-pronouns" value={pronouns} onChange={event => setPronouns(event.target.value)} maxLength={40} placeholder="Hitap ekle" />
            </section>}

            {!avatarOnly && <section className={styles.field}>
              <label htmlFor="profile-custom-status">Durum balonu</label>
              <input id="profile-custom-status" value={customStatus} onChange={event => setCustomStatus(event.target.value)} maxLength={80} placeholder="Şu an ne yapıyorsun?" />
            </section>}

            {!avatarOnly && <section className={styles.field}>
              <label htmlFor="profile-username">Kullanıcı Adı</label>
              <input id="profile-username" value={me?.username || ''} readOnly aria-readonly="true" />
            </section>}

            <section className={styles.field}>
              <label>Avatar ve Dekorasyonu</label>
              <div className={styles.avatarTools}>
                <div className={styles.avatarPreview}>
                  {avatarPreview && avatarType.startsWith('video/')
                    ? <MediaPreview src={avatarPreview} type={avatarType} startTime={avatarClipStart} duration={Math.min(5, avatarClipDuration || 5)} />
                    : <Avatar user={previewUser} size={72} />}
                </div>
                <button type="button" className={styles.uploadTile} onClick={() => avatarInput.current?.click()} title="Profil fotoğrafı seç">
                  <span aria-hidden="true">＋</span>
                  <small>GIF/MP4 en fazla 5 sn</small>
                </button>
                <input ref={avatarInput} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" onChange={event => selectMedia(event, 'avatar')} />
              </div>
              {avatarFile && avatarType.startsWith('image/') && avatarType !== 'image/gif' && <button type="button" className={styles.cropOpen} onClick={() => setAvatarCropOpen(true)}>Görseli konumlandır ve kırp</button>}
              {avatarFile?.type.startsWith('video/') && avatarClipDuration > 5 && <ClipTimeline title="Profil videosu" start={avatarClipStart} onChange={setAvatarClipStart} totalDuration={avatarClipDuration} clipDuration={5} />}
              {avatarPreview && <button type="button" className={styles.removeMedia} onClick={() => clearMedia('avatar')}>Avatarı Kaldır</button>}
            </section>

            {!avatarOnly && <section className={styles.field}>
              <label>Profil Afişi</label>
              <button type="button" className={styles.bannerUpload} onClick={() => bannerInput.current?.click()}>
                {bannerPreview ? <MediaPreview src={bannerPreview} type={bannerType} startTime={bannerClipStart} duration={Math.min(10, bannerClipDuration || 10)} /> : <span>Afiş yükle · Videodan 10 saniyelik bölüm seçebilirsin</span>}
              </button>
              <input ref={bannerInput} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" onChange={event => selectMedia(event, 'banner')} />
              {bannerFile?.type.startsWith('video/') && bannerClipDuration > 10 && <ClipTimeline title="Afiş videosu" start={bannerClipStart} onChange={setBannerClipStart} totalDuration={bannerClipDuration} clipDuration={10} />}
              {bannerPreview && <button type="button" className={styles.removeMedia} onClick={() => clearMedia('banner')}>Afişi Kaldır</button>}
            </section>}

            {!avatarOnly && <section className={styles.field}>
              <label>Afiş Rengi</label>
              <div className={styles.swatches}>
                {BANNER_COLORS.map(color => <button key={color} type="button" className={`${styles.swatch} ${bannerColor === color ? styles.selected : ''}`} style={{ background: color }} onClick={() => setBannerColor(color)} aria-label={`Afiş rengi ${color}`} />)}
              </div>
            </section>}

            {!avatarOnly && <section className={styles.field}>
              <label>Profil Teması</label>
              <div className={styles.profileThemeGrid}>
                {PROFILE_THEMES.map(theme => <button key={theme.id} type="button" className={`${styles.profileThemeOption} ${profileTheme.id === theme.id ? styles.selectedStyle : ''}`} style={{ background: theme.preview }} onClick={() => setProfileTheme(theme)} aria-label={`${theme.label} profil teması`}><span>{theme.label}</span></button>)}
              </div>
              <ProfileThemePicker theme={profileTheme} onChange={setProfileTheme} />
            </section>}

            {!avatarOnly && <section className={styles.field}>
              <label htmlFor="profile-bio">Hakkımda</label>
              <textarea id="profile-bio" value={bio} onChange={event => setBio(event.target.value)} maxLength={190} rows={4} placeholder="Kendinden bahset" />
              <span className={styles.counter}>{bio.length}/190</span>
            </section>}
          </div>
        </aside>

        <div className={styles.previewPane}>
          <button type="button" className={styles.close} onClick={closeProfileEditor} aria-label="Kapat">×</button>
          <div className={styles.previewLabel}>Önizleme</div>
          <ProfilePreview user={previewUser} />
        </div>

        {(dirty || error || notice) && (
          <footer className={styles.footer}>
            <div className={error ? styles.error : styles.notice} role={error ? 'alert' : 'status'}>{error || notice || 'Kaydedilmemiş değişikliklerin var.'}</div>
            {dirty && <button type="button" onClick={save} disabled={saving}>{saving ? 'Kaydediliyor…' : 'Değişiklikleri Kaydet'}</button>}
          </footer>
        )}
      </section>
      {avatarCropOpen && avatarPreview && avatarFile && avatarType.startsWith('image/') && avatarType !== 'image/gif' && <div className={styles.cropOverlay} onMouseDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) setAvatarCropOpen(false) }}>
        <section className={styles.cropDialog} role="dialog" aria-modal="true" aria-labelledby="avatar-crop-title" onMouseDown={event => event.stopPropagation()}>
          <header className={styles.cropHeader}><div><strong id="avatar-crop-title">Profil fotoğrafını ayarla</strong><small>Görseli sürükleyerek konumlandır, çubukla yakınlaştır</small></div><button type="button" onClick={() => setAvatarCropOpen(false)} aria-label="Kırpma penceresini kapat">×</button></header>
          <AvatarCropArea src={avatarPreview} zoom={avatarZoom} panX={avatarPanX} panY={avatarPanY} onPan={(x, y) => { setAvatarPanX(x); setAvatarPanY(y) }} />
          <div className={styles.cropControls}>
            <label><span>Yakınlaştırma</span><input aria-label="Yakınlaştırma" type="range" min="1" max="2.5" step="0.01" value={avatarZoom} onChange={event => setAvatarZoom(Number(event.target.value))} /><small>{avatarZoom.toFixed(2)}×</small></label>
          </div>
          <footer className={styles.cropFooter}><button type="button" className={styles.cropReset} onClick={() => { setAvatarZoom(1); setAvatarPanX(0); setAvatarPanY(0) }}>Sıfırla</button><button type="button" className={styles.cropApply} onClick={() => setAvatarCropOpen(false)}>Uygula</button></footer>
        </section>
      </div>}
    </div>
  )
}

async function getAnimationDuration(file) {
  if (file.type === 'image/gif') {
    const parsed = parseGIF(await file.arrayBuffer())
    const frames = decompressFrames(parsed, false)
    return frames.reduce((total, frame) => total + (frame.delay || 0), 0) / 1000
  }
  if (file.type.startsWith('video/')) {
    const url = URL.createObjectURL(file)
    try {
      return await new Promise((resolve, reject) => {
        const video = document.createElement('video')
        video.preload = 'metadata'
        video.onloadedmetadata = () => resolve(video.duration)
        video.onerror = () => reject(new Error('Video metadata unavailable'))
        video.src = url
      })
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  return null
}

function MediaPreview({ src, type, startTime = 0, duration = Infinity }) {
  const videoRef = useRef(null)
  useEffect(() => {
    const video = videoRef.current
    if (!video || !type.startsWith('video/')) return
    const seek = () => { video.currentTime = Math.min(startTime, Math.max(0, video.duration - 0.05)); video.play().catch(() => {}) }
    video.addEventListener('loadedmetadata', seek)
    if (video.readyState >= 1) seek()
    return () => video.removeEventListener('loadedmetadata', seek)
  }, [src, type, startTime])
  return type.startsWith('video/')
    ? <video ref={videoRef} src={src} autoPlay muted playsInline onTimeUpdate={event => { if (Number.isFinite(duration) && event.currentTarget.currentTime >= startTime + duration) event.currentTarget.currentTime = startTime }} />
    : <img src={src} alt="Afiş önizlemesi" />
}

function formatTime(seconds) { const value = Math.floor(Number(seconds) || 0); return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}` }

async function createVideoClip(file, startTime, duration) {
  const video = document.createElement('video')
  video.preload = 'auto'
  video.src = URL.createObjectURL(file)
  try {
    await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = reject })
    if (typeof video.captureStream !== 'function' || typeof MediaRecorder === 'undefined') throw new Error('Video kırpma desteklenmiyor.')
    video.currentTime = Math.min(startTime, Math.max(0, video.duration - 0.1))
    await new Promise((resolve, reject) => { video.onseeked = resolve; video.onerror = reject })
    const stream = video.captureStream()
    const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type))
    if (!mimeType) throw new Error('Tarayıcı video kırpmayı desteklemiyor.')
    const recorder = new MediaRecorder(stream, { mimeType })
    const chunks = []
    const complete = new Promise((resolve, reject) => { recorder.ondataavailable = event => event.data.size && chunks.push(event.data); recorder.onerror = reject; recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' })) })
    recorder.start(200)
    await video.play()
    await new Promise(resolve => window.setTimeout(resolve, Math.min(duration, video.duration - video.currentTime) * 1000))
    video.pause()
    recorder.stop()
    const blob = await complete
    if (!blob.size) throw new Error('Video bölümü oluşturulamadı.')
    return new File([blob], file.name.replace(/\.[^.]+$/, '.webm'), { type: 'video/webm' })
  } finally {
    URL.revokeObjectURL(video.src)
    video.src = ''
  }
}

async function createCroppedAvatar(file, crop) {
  const image = new Image()
  const source = URL.createObjectURL(file)
  try {
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = source })
    const size = 512
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')
    // Önizlemeyle aynı hesap: görsel kareyi kaplar, pan çerçeve boyunun kesri olarak kaydırır
    const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight) * crop.zoom
    context.translate(size / 2 + crop.panX * size, size / 2 + crop.panY * size)
    context.scale(scale, scale)
    context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2)
    const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Avatar kırpılamadı.')), 'image/png'))
    return new File([blob], file.name.replace(/\.[^.]+$/, '.png'), { type: 'image/png' })
  } finally { URL.revokeObjectURL(source) }
}

function ClipTimeline({ title, start, onChange, totalDuration, clipDuration }) {
  const maxStart = Math.max(0, totalDuration - clipDuration)
  const selectionLeft = totalDuration ? (start / totalDuration) * 100 : 0
  const selectionWidth = totalDuration ? (clipDuration / totalDuration) * 100 : 100
  return <div className={styles.videoTrim}>
    <div><strong>{title} · başlangıç</strong><span>{formatTime(start)} – {formatTime(Math.min(start + clipDuration, totalDuration))}</span></div>
    <div className={styles.waveTrack}>
      <div className={styles.waveBars} aria-hidden="true">{Array.from({ length: 72 }, (_, index) => <i key={index} style={{ height: `${18 + Math.abs(Math.sin(index * 1.73) * Math.cos(index * .37)) * 82}%` }} />)}</div>
      <div className={styles.waveSelection} style={{ left: `${selectionLeft}%`, width: `${selectionWidth}%` }} />
      <input type="range" min="0" max={maxStart} step="0.1" value={Math.min(start, maxStart)} onChange={event => onChange(Number(event.target.value))} aria-label={`${title} için ${clipDuration} saniyelik bölümü seç`} />
    </div>
    <small>Kaydedilecek bölüm · {clipDuration} saniye</small>
  </div>
}

function ProfilePreview({ user }) {
  const theme = normalizeProfileTheme(user.profileTheme)
  const nameVisual = NAME_STYLES.find(style => style.id === user.nameStyle) || NAME_STYLES[0]
  return (
    <article className={styles.profileCard} style={{ '--theme-a': theme.primary, '--theme-b': theme.secondary, '--theme-accent': theme.accent, background: `linear-gradient(155deg,${theme.primary},${theme.secondary})`, borderColor: `color-mix(in srgb,${theme.primary} 42%,#303039)` }}>
      <ProfileEffect effect={user.profileEffect} />
      <div className={styles.profileBanner} style={{ background: `linear-gradient(135deg,${theme.primary},${theme.secondary})` }}>
        {user.banner && <MediaPreview src={resolveProfileMediaUrl(user.banner)} type={user.bannerMediaType || ''} />}
      </div>
        <div className={styles.profileAvatar} style={{ background: `color-mix(in srgb,${theme.primary} 36%,#292038)` }}><Avatar user={user} size={88} /></div>
      {user.customStatus && <div className={styles.previewStatusBubble}>{user.customStatus}</div>}
      <div className={styles.profileBody} style={{ background: `linear-gradient(155deg,${theme.primary},${theme.secondary})` }}>
        <h3 style={{ ...nameStyleCss(nameVisual), ...nameEffectCss(user.nameEffect, user.nameColor || theme.accent, theme.accent) }}>{user.displayName}</h3>
        <p className={styles.profileHandle}>{user.username}{user.pronouns && <span> · {user.pronouns}</span>}</p>
        {user.bio && <p className={styles.profileBio}>{user.bio}</p>}
      </div>
    </article>
  )
}

// Kırpma alanı: daire çıktının tamamıdır. Görsel sürüklenerek kaydırılır; daireyi her zaman doldurur.
function AvatarCropArea({ src, zoom, panX, panY, onPan }) {
  const frame = useRef(null)
  const [natural, setNatural] = useState({ width: 1, height: 1 })
  const ratio = natural.width / natural.height
  const spanX = (ratio > 1 ? ratio : 1) * zoom, spanY = (ratio < 1 ? 1 / ratio : 1) * zoom
  const clamp = (value, span) => Math.max(-(span - 1) / 2, Math.min((span - 1) / 2, value))
  const drag = useRef(null)
  // Uzaklaştırınca konum sınır dışında kalmasın (çıktı da aynı değeri kullanır)
  useEffect(() => { const x = clamp(panX, spanX), y = clamp(panY, spanY); if (x !== panX || y !== panY) onPan(x, y) })
  const width = frame.current?.clientWidth || 230
  return <div ref={frame} className={styles.cropCanvas}
    onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, panX, panY } }}
    onPointerMove={event => { if (!drag.current) return; const size = frame.current.clientWidth; onPan(clamp(drag.current.panX + (event.clientX - drag.current.x) / size, spanX), clamp(drag.current.panY + (event.clientY - drag.current.y) / size, spanY)) }}
    onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
    <img src={src} alt="Profil fotoğrafı kırpma önizlemesi" draggable="false" onLoad={event => setNatural({ width: event.currentTarget.naturalWidth || 1, height: event.currentTarget.naturalHeight || 1 })}
      style={{ width: `${spanX * 100}%`, height: `${spanY * 100}%`, left: '50%', top: '50%', transform: `translate(calc(-50% + ${clamp(panX, spanX) * width}px), calc(-50% + ${clamp(panY, spanY) * width}px))` }} />
    <span aria-hidden="true" />
  </div>
}
