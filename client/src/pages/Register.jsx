import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import useStore from '../store/useStore'
import styles from './Auth.module.css'

export default function Register() {
  const [form, setForm] = useState({ username: '', displayName: '', email: '', password: '' })
  const [code, setCode] = useState('')
  const [step, setStep] = useState('details')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const setMe = useStore(state => state.setMe)

  const setField = field => event => setForm(current => ({ ...current, [field]: event.target.value }))

  const submitDetails = async event => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const response = await fetch('http://localhost:3001/auth/register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Kayıt oluşturulamadı.')
      setStep('verify')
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
      const response = await fetch('http://localhost:3001/auth/verify-email', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email, code }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Kod doğrulanamadı.')
      localStorage.setItem('token', result.token)
      setMe(result.user)
      navigate('/friends', { replace: true })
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
        <div className={styles.brandMark}>C</div>
        <p className={styles.eyebrow}>CORD HESABI</p>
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
        <button className={styles.submit} disabled={busy}>{busy ? 'İşleniyor…' : step === 'details' ? 'Kod gönder' : 'E-postayı doğrula'}</button>
        {step === 'details' ? <p className={styles.switch}>Zaten hesabın var mı? <Link to="/login">Giriş yap</Link></p> : <button type="button" className={styles.back} onClick={() => setStep('details')}>Bilgileri düzenle</button>}
      </form>
    </main>
  )
}