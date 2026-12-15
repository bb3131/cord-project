import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import useStore from '../store/useStore'
import styles from './Auth.module.css'
import { setAuthSession } from '../utils/authSession'
import { deactivateWallpaper } from '../utils/wallpaper'
import { apiUrl } from '../utils/api'
import { unlockWithPassword } from '../utils/e2ee'
import { getPasskey, passkeyErrorMessage, passkeysSupported } from '../utils/passkeys'

export default function Login() {
  useEffect(() => { deactivateWallpaper() }, [])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState('credentials')
  const [challengeToken, setChallengeToken] = useState('')
  // İki adımlı girişte authenticator yerine tek kullanımlık kurtarma kodu
  const [useRecovery, setUseRecovery] = useState(false)
  const [error, setError] = useState(() => loginReasonMessage(new URLSearchParams(window.location.search).get('reason') || readLoginReason()))
  // Oturum güvenlik nedeniyle kapandıysa sebebini göster (yönlendirme hangi yoldan gelirse gelsin)
  useEffect(() => {
    const show = event => setError(loginReasonMessage(event.detail))
    window.addEventListener('duckie:login-reason', show)
    return () => window.removeEventListener('duckie:login-reason', show)
  }, [])
  const [busy, setBusy] = useState(false)
  const [accountDisabled, setAccountDisabled] = useState(false)
  const [appealSubject, setAppealSubject] = useState('')
  const [appealMessage, setAppealMessage] = useState('')
  const [appealNotice, setAppealNotice] = useState('')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const setMe = useStore(state => state.setMe)

  const completeSession = async result => {
    setAuthSession(result.token, result.user)
    // Şifreli mesaj anahtarları az önce yazılan şifreyle bu cihazda açılır (yoksa oluşturulur).
    // Başarısız olursa uygulama içindeki bant kullanıcıdan şifre veya kurtarma anahtarı ister.
    // Beklenir: yönlendirmeden önce yenilenen bir sayfa yarım kalan açma işlemini kaybederdi.
    if (password) await unlockWithPassword(password, String(result.user?.id || '')).catch(() => {})
    setMe(result.user)
    const returnTo = searchParams.get('returnTo')
    navigate(returnTo?.startsWith('/') ? returnTo : '/', { replace: true })
  }

  const submit = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setAppealNotice('')
    try {
      if (step === 'appeal') {
        const response = await fetch(apiUrl('/api/support/appeal'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, subject: appealSubject, message: appealMessage }),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.message || 'İtiraz gönderilemedi.')
        setAppealNotice('İtirazın Duckie ekibine iletildi. Ekip inceledikten sonra hesabın yeniden açılırsa buradan giriş yapabilirsin.')
        setAppealSubject(''); setAppealMessage('')
        return
      }
      if (step === 'credentials') {
        const response = await fetch(apiUrl('/auth/login'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        })
        const result = await response.json()
        setAccountDisabled(Boolean(result.accountDisabled))
        // Kayıt yarıda kaldıysa doğrulama adımına geç; sunucu yeni kodu gönderdi
        if (result.emailNotVerified) { navigate('/register', { state: { verifyEmail: result.email || email } }); return }
        if (!response.ok) throw new Error(result.message || 'Giriş yapılamadı.')
        if (result.requiresTotp) {
          setChallengeToken(result.challengeToken)
          setStep('totp')
        } else if (result.requiresEmailCode) {
          setChallengeToken(result.challengeToken)
          setStep('email')
        } else await completeSession(result)
      } else {
        const response = await fetch(apiUrl('/auth/complete-login'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(step === 'totp' && useRecovery ? { challengeToken, recoveryCode: code } : { challengeToken, code }),
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.message || 'Doğrulama tamamlanamadı.')
        await completeSession(result)
      }
    } catch (requestError) {
      setError(requestError.message || 'Sunucuya bağlanılamadı.')
    } finally {
      setBusy(false)
    }
  }

  // Passkey ile şifresiz giriş: cihaz kilidi (PIN/biyometri) ikinci etken sayılır
  const loginWithPasskey = async () => {
    setBusy(true); setError('')
    try {
      const optionsResponse = await fetch(apiUrl('/auth/passkeys/login/options'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) })
      const options = await optionsResponse.json()
      if (!optionsResponse.ok) throw new Error(options.message || 'Passkey girişi başlatılamadı.')
      const credential = await getPasskey(options.publicKey)
      const response = await fetch(apiUrl('/auth/passkeys/login'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challengeToken: options.challengeToken, credential }) })
      const result = await response.json()
      setAccountDisabled(Boolean(result.accountDisabled))
      if (!response.ok) throw new Error(result.message || 'Passkey ile giriş yapılamadı.')
      await completeSession(result)
    } catch (requestError) { setError(passkeyErrorMessage(requestError)) }
    finally { setBusy(false) }
  }

  const title = step === 'email' ? 'Girişi onayla' : step === 'totp' ? (useRecovery ? 'Kurtarma kodunu gir' : 'Authenticator kodunu gir') : step === 'appeal' ? 'Hesap kapatmaya itiraz et' : 'Tekrar hoş geldin'

  return (
    <main className={styles.page}>
      <div className={styles.orbit} aria-hidden="true" />
      <form className={styles.card} onSubmit={submit}>
        <div className={styles.brandMark}><img src="/assets/duckie-logo.png" alt="" /></div>
        <p className={styles.eyebrow}>DUCKIE HESABI</p>
        <h1>{title}</h1>
        <p className={styles.subtitle}>
          {step === 'email' ? 'Bu giriş alışılmadık görünüyor. E-posta adresine gönderilen 6 haneli kodu yaz.' : step === 'totp' ? (useRecovery ? 'İki adımlı doğrulamayı açarken kaydettiğin kodlardan birini yaz. Her kod bir kez kullanılır.' : 'Authenticator uygulamandaki güncel 6 haneli kodu yaz.') : step === 'appeal' ? 'Hesabının yanlışlıkla kapatıldığını düşünüyorsan Duckie ekibine yaz.' : 'Sohbetlerine kaldığın yerden devam et.'}
        </p>

        {step === 'credentials' ? <>
          <label htmlFor="login-email">E-posta</label>
          <input id="login-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required />
          <label htmlFor="login-password">Şifre</label>
          <input id="login-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required />
        </> : step === 'totp' && useRecovery ? <>
          <label htmlFor="login-recovery">Kurtarma kodu</label>
          <input id="login-recovery" autoComplete="one-time-code" maxLength={9} placeholder="ABCD-EFGH" value={code} onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 9))} required autoFocus />
        </> : step === 'totp' || step === 'email' ? <>
          <label htmlFor="login-totp">6 haneli kod</label>
          <input id="login-totp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required autoFocus />
        </> : step === 'appeal' ? <>
          <label htmlFor="appeal-email">Kapatılan hesabın e-postası</label>
          <input id="appeal-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required />
          <label htmlFor="appeal-subject">Konu</label>
          <input id="appeal-subject" value={appealSubject} onChange={event => setAppealSubject(event.target.value)} minLength={4} maxLength={100} required />
          <label htmlFor="appeal-message">Açıklama</label>
          <textarea id="appeal-message" className={styles.appealText} value={appealMessage} onChange={event => setAppealMessage(event.target.value)} minLength={10} maxLength={4000} rows={5} required />
        </> : null}

        {error && <div className={styles.error} role="alert">{error}</div>}
        {appealNotice && <div className={styles.appealNotice} role="status">{appealNotice}</div>}
        {step === 'credentials' && accountDisabled && error && <button type="button" className={styles.back} onClick={() => { setStep('appeal'); setError('') }}>Bu karara itiraz et</button>}
        <button className={styles.submit} disabled={busy}>{busy ? 'Kontrol ediliyor…' : step === 'credentials' ? 'Giriş yap' : step === 'appeal' ? 'İtirazı gönder' : 'Devam et'}</button>
        {step === 'totp' && <button type="button" className={styles.back} onClick={() => { setUseRecovery(value => !value); setCode(''); setError('') }}>{useRecovery ? 'Authenticator kodu kullan' : 'Kurtarma kodu kullan'}</button>}
        {step === 'credentials' && passkeysSupported() && <button type="button" className={styles.passkey} disabled={busy} onClick={loginWithPasskey}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-6 9a6 6 0 0 1 9.5-4.9M17.5 12a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Zm0 5v4m0-2h2" /></svg>Passkey ile giriş yap</button>}
        {step === 'credentials' && <p className={styles.switch}>Hesabın yok mu? <Link to="/register">Hesap oluştur</Link></p>}
        {step !== 'credentials' && <button type="button" className={styles.back} onClick={() => { setStep('credentials'); setCode(''); setUseRecovery(false); setError(''); setAppealNotice('') }}>Girişe geri dön</button>}
      </form>
    </main>
  )
}

function readLoginReason() {
  try { const reason = sessionStorage.getItem('duckie-login-reason'); sessionStorage.removeItem('duckie-login-reason'); return reason } catch { return null }
}
function loginReasonMessage(reason) {
  if (reason === 'upgrade') return 'Hesap güvenliği güncellendi. Oturumun bu cihaza bağlanması için yeniden giriş yap.'
  if (reason === 'device') return 'Oturumun bu cihazda doğrulanamadı. Güvenliğin için yeniden giriş yap.'
  return ''
}
