import { useEffect, useRef, useState } from 'react'
import { decompressFrames, parseGIF } from 'gifuct-js'
import useStore from '../../store/useStore'
import Avatar from '../Avatar/Avatar'
import { profileMediaKey, removeProfileMedia, saveProfileMedia } from '../../utils/profileMediaStorage'
import styles from './ProfileEditorModal.module.css'

const BANNER_COLORS = ['#111113', '#5865f2', '#3ba55c', '#faa61a', '#ed4245', '#9b59b6', '#1abc9c', '#e91e63', '#ff5722', '#607d8b']

export default function ProfileEditorModal() {
  const me = useStore(state => state.me)
  const updateMe = useStore(state => state.updateMe)
  const closeProfileEditor = useStore(state => state.closeProfileEditor)
  const avatarInput = useRef(null)
  const bannerInput = useRef(null)
  const [displayName, setDisplayName] = useState(me?.displayName || '')
  const [pronouns, setPronouns] = useState(me?.pronouns || '')
  const [bio, setBio] = useState(me?.bio || '')
  const [bannerColor, setBannerColor] = useState(me?.bannerColor || '#111113')
  const [avatarPreview, setAvatarPreview] = useState(me?.avatar || '')
  const [avatarType, setAvatarType] = useState(me?.avatarMediaType || '')
  const [bannerPreview, setBannerPreview] = useState(me?.banner || '')
  const [bannerType, setBannerType] = useState(me?.bannerMediaType || '')
  const [avatarFile, setAvatarFile] = useState(null)
  const [bannerFile, setBannerFile] = useState(null)
  const [clearAvatar, setClearAvatar] = useState(false)
  const [clearBanner, setClearBanner] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)

  const dirty = displayName !== (me?.displayName || '') || pronouns !== (me?.pronouns || '') ||
    bio !== (me?.bio || '') || bannerColor !== (me?.bannerColor || '#111113') ||
    Boolean(avatarFile || bannerFile || clearAvatar || clearBanner)

  useEffect(() => {
    const closeOnEscape = event => event.key === 'Escape' && closeProfileEditor()
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [closeProfileEditor])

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
      if (duration !== null && duration > maxSeconds) {
        setError(`${kind === 'banner' ? 'Banner' : 'Profil fotoğrafı'} hareketli dosyası en fazla ${maxSeconds} saniye olabilir.`)
        return
      }
      const preview = URL.createObjectURL(file)
      if (kind === 'avatar') {
        setAvatarFile(file)
        setAvatarPreview(preview)
        setAvatarType(file.type)
        setClearAvatar(false)
      } else {
        setBannerFile(file)
        setBannerPreview(preview)
        setBannerType(file.type)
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
      setClearAvatar(true)
    } else {
      setBannerFile(null)
      setBannerPreview('')
      setBannerType('')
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
      const updates = { displayName: displayName.trim(), pronouns: pronouns.trim(), bio: bio.trim(), bannerColor }
      if (avatarFile) {
        const key = profileMediaKey(me.id, 'avatar')
        await saveProfileMedia(me.id, 'avatar', avatarFile)
        updates.avatar = avatarPreview
        updates.avatarMediaKey = key
        updates.avatarMediaType = avatarType
      } else if (clearAvatar) {
        await removeProfileMedia(me.avatarMediaKey)
        Object.assign(updates, { avatar: null, avatarMediaKey: null, avatarMediaType: '' })
      } else if (me.avatarMediaKey) {
        updates.avatarMediaKey = me.avatarMediaKey
        updates.avatarMediaType = me.avatarMediaType
      }
      if (bannerFile) {
        const key = profileMediaKey(me.id, 'banner')
        await saveProfileMedia(me.id, 'banner', bannerFile)
        updates.banner = bannerPreview
        updates.bannerMediaKey = key
        updates.bannerMediaType = bannerType
      } else if (clearBanner) {
        await removeProfileMedia(me.bannerMediaKey)
        Object.assign(updates, { banner: null, bannerMediaKey: null, bannerMediaType: '' })
      } else if (me.bannerMediaKey) {
        updates.bannerMediaKey = me.bannerMediaKey
        updates.bannerMediaType = me.bannerMediaType
      }
      updateMe(updates)
      setAvatarFile(null)
      setBannerFile(null)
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
    pronouns,
    bio,
    avatar: avatarPreview || null,
    avatarMediaType: avatarType,
    banner: bannerPreview || null,
    bannerMediaType: bannerType,
    bannerColor,
  }

  return (
    <div className={styles.overlay} onMouseDown={closeProfileEditor}>
      <section className={styles.editor} aria-label="Profili düzenle" onMouseDown={event => event.stopPropagation()}>
        <aside className={styles.controls}>
          <div className={styles.controlsHeader}>
            <h2>Ana Profil</h2>
            <span aria-hidden="true">⌄</span>
          </div>
          <div className={styles.controlsBody}>
            <section className={styles.field}>
              <label htmlFor="profile-display-name">Görünen Ad</label>
              <input id="profile-display-name" value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={32} />
            </section>

            <section className={styles.field}>
              <label htmlFor="profile-pronouns">Hitap</label>
              <input id="profile-pronouns" value={pronouns} onChange={event => setPronouns(event.target.value)} maxLength={40} placeholder="Hitap ekle" />
            </section>

            <section className={styles.field}>
              <label htmlFor="profile-username">Kullanıcı Adı</label>
              <input id="profile-username" value={me?.username || ''} readOnly aria-readonly="true" />
            </section>

            <section className={styles.field}>
              <label>Avatar ve Dekorasyonu</label>
              <div className={styles.avatarTools}>
                <div className={styles.avatarPreview}>
                  <Avatar user={previewUser} size={72} />
                </div>
                <button type="button" className={styles.uploadTile} onClick={() => avatarInput.current?.click()} title="Profil fotoğrafı seç">
                  <span aria-hidden="true">＋</span>
                  <small>GIF/MP4 en fazla 5 sn</small>
                </button>
                <input ref={avatarInput} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" onChange={event => selectMedia(event, 'avatar')} />
              </div>
              {avatarPreview && <button type="button" className={styles.removeMedia} onClick={() => clearMedia('avatar')}>Avatarı Kaldır</button>}
            </section>

            <section className={styles.field}>
              <label>Profil Afişi</label>
              <button type="button" className={styles.bannerUpload} onClick={() => bannerInput.current?.click()}>
                {bannerPreview ? <MediaPreview src={bannerPreview} type={bannerType} /> : <span>Afiş yükle · GIF/MP4 en fazla 10 sn</span>}
              </button>
              <input ref={bannerInput} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" onChange={event => selectMedia(event, 'banner')} />
              {bannerPreview && <button type="button" className={styles.removeMedia} onClick={() => clearMedia('banner')}>Afişi Kaldır</button>}
            </section>

            <section className={styles.field}>
              <label>Afiş Rengi</label>
              <div className={styles.swatches}>
                {BANNER_COLORS.map(color => <button key={color} type="button" className={`${styles.swatch} ${bannerColor === color ? styles.selected : ''}`} style={{ background: color }} onClick={() => setBannerColor(color)} aria-label={`Afiş rengi ${color}`} />)}
              </div>
            </section>

            <section className={styles.field}>
              <label htmlFor="profile-bio">Hakkımda</label>
              <textarea id="profile-bio" value={bio} onChange={event => setBio(event.target.value)} maxLength={190} rows={4} placeholder="Kendinden bahset" />
              <span className={styles.counter}>{bio.length}/190</span>
            </section>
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

function MediaPreview({ src, type }) {
  return type.startsWith('video/')
    ? <video src={src} autoPlay muted loop playsInline />
    : <img src={src} alt="Afiş önizlemesi" />
}

function ProfilePreview({ user }) {
  return (
    <article className={styles.profileCard}>
      <div className={styles.profileBanner} style={{ backgroundColor: user.bannerColor }}>
        {user.banner && <MediaPreview src={user.banner} type={user.bannerMediaType || ''} />}
      </div>
      <div className={styles.profileAvatar}><Avatar user={user} size={88} /></div>
      <div className={styles.profileBody}>
        <h3>{user.displayName}</h3>
        <p className={styles.profileHandle}>{user.username}{user.pronouns && <span> · {user.pronouns}</span>}</p>
        {user.bio && <p className={styles.profileBio}>{user.bio}</p>}
        {user.customStatus && <p className={styles.profileStatus}>{user.customStatus}</p>}
      </div>
    </article>
  )
}
