import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import useStore from '../store/useStore'
import styles from './Auth.module.css'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [phoneNumber, setPhoneNumber] = useState('')
  const [step, setStep] = useState('credentials')
  const [challengeToken, setChallengeToken] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const setMe = useStore(state => state.setMe)

  const completeSession = result => {
    localStorage.setItem('token', result.token)
    setMe(result.user)
    const returnTo = searchParams.get('returnTo')
    navigate(returnTo?.startsWith('/') ? returnTo : '/friends', { replace: true })
  }

  const submit = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (step === 'credentials') {
        const response = await fetch('http://localhost:3001/auth/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.message || 'Giriş yapılamadı.')
        if (result.requiresTotp || result.requiresPhone) {
          setChallengeToken(result.challengeToken)
          setStep(result.requiresTotp ? 'totp' : 'phone')
        } else completeSession(result)
      } else {
        const response = await fetch('http://localhost:3001/auth/complete-login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ challengeToken, code: step === 'totp' ? code : undefined, phoneNumber: step === 'phone' ? phoneNumber : undefined }),
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.message || 'Doğrulama tamamlanamadı.')
        if (result.requiresPhone) {
          setChallengeToken(result.challengeToken)
          setStep('phone')
        } else completeSession(result)
      }
    } catch (requestError) {
      setError(requestError.message || 'Sunucuya bağlanılamadı.')
    } finally {
      setBusy(false)
    }
  }

  const title = step === 'totp' ? 'Authenticator kodunu gir' : step === 'phone' ? 'Telefon numaranı ekle' : 'Tekrar hoş geldin'

  return (
    <main className={styles.page}>
      <div className={styles.orbit} aria-hidden="true" />
      <form className={styles.card} onSubmit={submit}>
        <div className={styles.brandMark}>C</div>
        <p className={styles.eyebrow}>CORD HESABI</p>
        <h1>{title}</h1>
        <p className={styles.subtitle}>
          {step === 'totp' ? 'Authenticator uygulamandaki güncel 6 haneli kodu yaz.' : step === 'phone' ? 'Hesabının güvenliği için telefon numarası eklemeden devam edemezsin.' : 'Sohbetlerine kaldığın yerden devam et.'}
        </p>

        {step === 'credentials' ? <>
          <label htmlFor="login-email">E-posta</label>
          <input id="login-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required />
          <label htmlFor="login-password">Şifre</label>
          <input id="login-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required />
        </> : step === 'totp' ? <>
          <label htmlFor="login-totp">6 haneli kod</label>
          <input id="login-totp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required autoFocus />
        </> : <>
          <label htmlFor="login-phone">Telefon numarası</label>
          <input id="login-phone" type="tel" autoComplete="tel" placeholder="+90 5xx xxx xx xx" value={phoneNumber} onChange={event => setPhoneNumber(event.target.value)} required autoFocus />
        </>}

        {error && <div className={styles.error} role="alert">{error}</div>}
        <button className={styles.submit} disabled={busy}>{busy ? 'Kontrol ediliyor…' : step === 'credentials' ? 'Giriş yap' : 'Devam et'}</button>
        {step === 'credentials' && <p className={styles.switch}>Hesabın yok mu? <Link to="/register">Hesap oluştur</Link></p>}
        {step !== 'credentials' && <button type="button" className={styles.back} onClick={() => { setStep('credentials'); setCode(''); setError('') }}>Girişe geri dön</button>}
      </form>
    </main>
  )
}