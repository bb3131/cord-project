import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import useStore from '../store/useStore'
import styles from './Auth.module.css'
import { setAuthSession } from '../utils/authSession'
import { unlockWithPassword } from '../utils/e2ee'
import { markWelcomePending } from '../components/Onboarding/WelcomeOnboarding'
import { deactivateWallpaper } from '../utils/wallpaper'
import { apiUrl } from '../utils/api'

export default function Register() {
  useEffect(() => { deactivateWallpaper() }, [])
  // Girişte "e-posta doğrulanmadı" denirse doğrudan kod adımına gelinir
  const verifyEmailFromLogin = useLocation().state?.verifyEmail || ''
  const [form, setForm] = useState({ username: '', displayName: '', email: verifyEmailFromLogin, password: '' })
  const [code, setCode] = useState('')
  const [step, setStep] = useState(verifyEmailFromLogin ? 'verify' : 'details')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [cooldown, setCooldown] = useState(verifyEmailFromLogin ? 45 : 0)
  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown(value => value - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])
  const resendCode = async () => {
    setError(''); setNotice('')
    try {
      const response = await fetch(apiUrl('/auth/resend-code'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.email }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) { if (result.retryAfter) setCooldown(result.retryAfter); throw new Error(result.message || 'Kod gönderilemedi.') }
      setNotice('Yeni kod gönderildi. Gelen kutunu ve spam klasörünü kontrol et.')
      setCode('')
      setCooldown(45)
    } catch (requestError) { setError(requestError.message || 'Sunucuya bağlanılamadı.') }
  }
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const setMe = useStore(state => state.setMe)

  const setField = field => event => setForm(current => ({ ...current, [field]: event.target.value }))

  const submitDetails = async event => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const response = await fetch(apiUrl('/auth/register'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Kayıt oluşturulamadı.')
      setStep('verify')
      setNotice(result.message || '')
      setCooldown(45)
    } catch (requestError) {
      setError(requestError.message || 'Sunucuya bağlanılamadı.')
    } finally {
      setBusy(false)
    }
  }

  const verifyEmail = async event => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const response = await fetch(apiUrl('/auth/verify-email'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email, code }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Kod doğrulanamadı.')
      setAuthSession(result.token, result.user)
      // Yeni hesabın şifreli mesaj anahtarları oluşturulur; kurtarma anahtarı uygulamada bir kez gösterilir
      if (form.password) await unlockWithPassword(form.password, String(result.user?.id || '')).catch(() => {})
      markWelcomePending(result.user?.id)
      setMe(result.user)
      navigate('/', { replace: true })
    } catch (requestError) {
      setError(requestError.message || 'Doğrulama tamamlanamadı.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.orbit} aria-hidden="true" />
      <form className={styles.card} onSubmit={step === 'details' ? submitDetails : verifyEmail}>
        <div className={styles.brandMark}><img src="/assets/duckie-logo.png" alt="" /></div>
        <p className={styles.eyebrow}>DUCKIE HESABI</p>
        <h1>{step === 'details' ? 'Hesap oluştur' : 'E-postanı doğrula'}</h1>
        <p className={styles.subtitle}>{step === 'details' ? 'Sohbetlerine başlamak için bilgilerini gir.' : `${form.email} adresine gönderilen 6 haneli kodu yaz.`}</p>

        {step === 'details' ? <>
          <label htmlFor="register-username">Kullanıcı adı</label>
          <input id="register-username" value={form.username} onChange={setField('username')} minLength={2} maxLength={32} autoComplete="username" required />
          <label htmlFor="register-display-name">Görünen isim</label>
          <input id="register-display-name" value={form.displayName} onChange={setField('displayName')} minLength={2} maxLength={32} autoComplete="name" required />
          <label htmlFor="register-email">E-posta</label>
          <input id="register-email" type="email" value={form.email} onChange={setField('email')} autoComplete="email" required />
          <label htmlFor="register-password">Şifre</label>
          <input id="register-password" type="password" value={form.password} onChange={setField('password')} minLength={8} autoComplete="new-password" required />
        </> : <>
          <label htmlFor="register-code">Doğrulama kodu</label>
          <input id="register-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required autoFocus />
        </>}

        {error && <div className={styles.error} role="alert">{error}</div>}
        {notice && !error && <p className={styles.subtitle} role="status">{notice}</p>}
        <button className={styles.submit} disabled={busy}>{busy ? 'İşleniyor…' : step === 'details' ? 'Kod gönder' : 'E-postayı doğrula'}</button>
        {step === 'details' ? <p className={styles.switch}>Zaten hesabın var mı? <Link to="/login">Giriş yap</Link></p> : <>
          <button type="button" className={styles.back} disabled={cooldown > 0} onClick={resendCode}>{cooldown > 0 ? `Kodu tekrar gönder (${cooldown} sn)` : 'Kodu tekrar gönder'}</button>
          <button type="button" className={styles.back} onClick={() => { setStep('details'); setError(''); setNotice('') }}>Bilgileri düzenle</button>
        </>}
      </form>
    </main>
  )
}