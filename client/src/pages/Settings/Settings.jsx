import { useEffect, useState, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import useStore from '../../store/useStore'
import Avatar from '../../components/Avatar/Avatar'
import { THEMES } from '../../store/themes'
import styles from './Settings.module.css'

const SECTIONS = [
  { id: 'my-account', label: 'Ana Profil', group: 'Kullanıcı Ayarları' },
  { id: 'profiles', label: 'Profiller', group: null },
  { id: 'privacy', label: 'Gizlilik & Güvenlik', group: null },
  { id: 'voice-video', label: 'Ses ve Görüntü', group: 'Uygulama Ayarları' },
  { id: 'notifications', label: 'Bildirimler', group: null },
  { id: 'appearance', label: 'Görünüm', group: null },
]

export default function Settings() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const me = useStore(s => s.me)
  const updateMe = useStore(s => s.updateMe)
  const logout = useStore(s => s.logout)
  const themeId = useStore(s => s.themeId)
  const setTheme = useStore(s => s.setTheme)
  const [active, setActive] = useState(searchParams.get('section') === 'profiles' ? 'profiles' : 'my-account')

  return (
    <div className={styles.page}>
      {/* Sol sidebar */}
      <div className={styles.sidebar}>
        <div className={styles.userCard}>
          <Avatar user={me} size={40} showStatus />
          <div className={styles.userInfo}>
            <div className={styles.displayName}>{me?.displayName}</div>
            <div className={styles.username}>@{me?.username}</div>
          </div>
          <button className={styles.editBtn} onClick={() => setActive('profiles')}>✏️</button>
        </div>

        <div className={styles.search}>
          <input placeholder="Ara" className={styles.searchInput} />
        </div>

        <nav className={styles.nav}>
          {SECTIONS.map((s, i) => (
            <div key={s.id}>
              {s.group && <div className={styles.group}>{s.group}</div>}
              <button
                className={`${styles.navItem} ${active === s.id ? styles.active : ''}`}
                onClick={() => setActive(s.id)}
              >
                {s.label}
              </button>
            </div>
          ))}
          <div className={styles.divider} />
          <button className={styles.navItem} onClick={logout} style={{ color: '#ed4245' }}>
            Çıkış Yap
          </button>
        </nav>
      </div>

      {/* İçerik */}
      <div className={styles.content}>
        <button className={styles.close} onClick={() => navigate(-1)}>✕</button>

        {active === 'my-account' && <MyAccount me={me} updateMe={updateMe} logout={logout} />}
        {active === 'profiles' && <Profiles me={me} updateMe={updateMe} />}
        {active === 'voice-video' && <VoiceVideo />}
        {active === 'notifications' && <Simple title="Bildirimler" />}
        {active === 'privacy' && <Simple title="Gizlilik & Güvenlik" />}
        {active === 'appearance' && <AppearanceSettings themeId={themeId} setTheme={setTheme} />}
      </div>
    </div>
  )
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

      <PhoneSettings me={me} updateMe={updateMe} />
      <AuthenticatorSettings me={me} setMe={setMe} />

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

function PhoneSettings({ me, updateMe }) {
  const [phoneNumber, setPhoneNumber] = useState(me?.phoneNumber || '')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const savePhone = async event => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const response = await fetch('http://localhost:3001/users/@me/phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` },
        body: JSON.stringify({ phoneNumber }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Telefon numarası eklenemedi.')
      updateMe({ phoneNumber: result.user.phoneNumber })
      setMessage(result.message)
    } catch (requestError) {
      setError(requestError.message || 'Telefon numarası eklenemedi.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className={styles.securityCard}>
      <div className={styles.securityHeader}>
        <div><h3>Telefon Numarası</h3><p>Hesap oluşturduktan sonraki 2 ay içinde telefon numarası ekle.</p></div>
        {me?.phoneNumber && <span className={styles.verified}>Eklendi</span>}
      </div>
      {!me?.phoneNumber && <form className={styles.inlineForm} onSubmit={savePhone}>
        <input type="tel" autoComplete="tel" placeholder="+90 5xx xxx xx xx" value={phoneNumber} onChange={event => setPhoneNumber(event.target.value)} required />
        <button className={styles.fieldBtn} disabled={saving}>{saving ? 'Ekleniyor…' : 'Numara Ekle'}</button>
      </form>}
      {error && <p className={styles.errorText} role="alert">{error}</p>}
      {message && <p className={styles.successText} role="status">{message}</p>}
    </section>
  )
}

function AuthenticatorSettings({ me, setMe }) {
  const [setup, setSetup] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const send = async (url, body = {}) => {
    const response = await fetch(`http://localhost:3001${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` },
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
      const result = await send(me?.mfaEnabled ? '/auth/mfa/disable' : '/auth/mfa/enable', { code })
      setMe(result.user)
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
      {me?.mfaEnabled && <p className={styles.securityHint}>Yeni bir cihazda giriş yaparken authenticator kodun sorulur.</p>}
      {(setup || me?.mfaEnabled) && <form className={styles.inlineForm} onSubmit={verify}>
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" placeholder="6 haneli doğrulama kodu" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required />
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
  const [saving, setSaving] = useState(false)
  const fileRef = useRef(null)

  const COLORS = ['#5865f2','#3ba55c','#faa61a','#ed4245','#9b59b6','#1abc9c','#e91e63','#ff5722','#607d8b','#000000']

  const save = () => {
    setSaving(true)
    updateMe({ displayName, bio, customStatus })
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

          {/* Avatar */}
          <div className={styles.formGroup}>
            <label>AVATAR</label>
            <div className={styles.avatarActions}>
              <button onClick={() => fileRef.current.click()}>Avatar Değiştir</button>
              <input type="file" ref={fileRef} hidden accept="image/*" onChange={e => {
                const f = e.target.files[0]
                if (f) {
                  const reader = new FileReader()
                  reader.onload = () => updateMe({ avatar: reader.result })
                  reader.readAsDataURL(f)
                }
              }} />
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
          <div className={styles.previewCard}>
            <div className={styles.previewBanner} style={{ background: me?.bannerColor || '#111113' }} />
            <div className={styles.previewAvatarWrap}>
              <div className={styles.previewAvatar} style={{ background: me?.avatarColor }}>
                {me?.avatar ? <img src={me.avatar} alt="" /> : me?.displayName?.[0]?.toUpperCase()}
              </div>
            </div>
            <div className={styles.previewBody}>
              <div className={styles.previewName}>{displayName || me?.displayName}</div>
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
function VoiceVideo() {
  const [micVol, setMicVol] = useState(100)
  const [spkVol, setSpkVol] = useState(100)
  const [testing, setTesting] = useState(false)
  const [devices, setDevices] = useState([])
  const [microphoneId, setMicrophoneId] = useState('')
  const [speakerId, setSpeakerId] = useState('')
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
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: microphoneId ? { deviceId: { exact: microphoneId } } : true,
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

      <div className={styles.voiceSection}>
        <h3>Ses</h3>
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

function Simple({ title }) {
  return (
    <div className={styles.section}>
      <h2>{title}</h2>
      <p style={{ color: '#949ba4', marginTop: 16 }}>Bu bölüm yakında eklenecek.</p>
    </div>
  )
}

function AppearanceSettings({ themeId, setTheme }) {
  return (
    <div className={styles.section}>
      <h2>Görünüm</h2>
      <section className={styles.themeSection}>
        <div className={styles.themeHeading}>
          <div>
            <h3>Temalar</h3>
            <p>Bir renk geçişi seç; seçim tüm arayüze anında uygulanır.</p>
          </div>
          <span>Ücretsiz</span>
        </div>
        <div className={styles.themeGrid}>
          {THEMES.map(theme => (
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
              <span className={styles.themeName}>{theme.label}</span>
              {themeId === theme.id && <span className={styles.themeCheck} aria-label="Seçili">✓</span>}
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
