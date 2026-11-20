// Oturum var ama bu cihazda şifreli mesaj anahtarı yoksa engellemeyen bir bant gösterir;
// ilk oluşturmada kurtarma anahtarını bir kez gösterir. Mantık: utils/e2ee/
import { useCallback, useEffect, useState } from 'react'
import { acknowledgeRecoveryKey, getStatus, onKeysChange, resetIdentity, restoreWithRecoveryKey, takePendingRecoveryKey, unlockWithPassword } from '../../utils/e2ee'
import { LockIcon } from './E2eeDm'
import styles from './E2ee.module.css'

export function RecoveryKeyModal({ recoveryKey, onDone, title = 'Kurtarma anahtarın' }) {
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard?.writeText(recoveryKey).then(() => setCopied(true)).catch(() => {})
  return <div className={styles.backdrop}>
    <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="recovery-title">
      <h2 id="recovery-title"><LockIcon size={16} /> {title}</h2>
      <p>Şifreli mesajların hesabına bağlı. Şifreni unutursan geçmiş mesajlarını yalnızca bu anahtarla geri açabilirsin. Güvenli bir yere yaz veya bir parola yöneticisine kaydet. Duckie bu anahtarı göremez ve senin yerine kurtaramaz.</p>
      <div className={styles.code} aria-label="Kurtarma anahtarı">{recoveryKey.split('-').map((group, index) => <span key={index}>{group}</span>)}</div>
      <div className={styles.row}>
        <button type="button" className={styles.secondary} onClick={copy}>{copied ? 'Kopyalandı' : 'Kopyala'}</button>
      </div>
      <label className={styles.check}><input type="checkbox" checked={saved} onChange={event => setSaved(event.target.checked)} style={{ width: 'auto', height: 'auto' }} /> Bu anahtarı güvenli bir yere kaydettim</label>
      <button type="button" disabled={!saved} onClick={onDone} style={{ opacity: saved ? 1 : 0.5 }}>Kaydettim</button>
    </div>
  </div>
}

export default function E2eeCenter({ me }) {
  const [status, setStatus] = useState('unknown')
  const [recoveryKey, setRecoveryKey] = useState(() => takePendingRecoveryKey())
  const [password, setPassword] = useState('')
  const [recoveryInput, setRecoveryInput] = useState('')
  const [step, setStep] = useState('password')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dismissed, setDismissed] = useState(false)

  const refresh = useCallback(() => {
    getStatus().then(setStatus).catch(() => setStatus('unknown'))
    setRecoveryKey(takePendingRecoveryKey())
  }, [])
  useEffect(() => {
    if (!me?.id || me.isBot) return undefined
    refresh()
    return onKeysChange(refresh)
  }, [me?.id, me?.isBot, refresh])

  const run = async action => {
    setBusy(true); setError('')
    try { await action(); setPassword(''); setRecoveryInput(''); setStep('password') } catch (failure) {
      if (failure?.code === 'WRAP_MISMATCH') { setError('Bu şifre anahtarlarını açmadı. Şifren yakın zamanda sıfırlandıysa kurtarma anahtarını kullan.'); setStep('recover') } else setError(failure?.message || 'İşlem tamamlanamadı.')
    } finally { setBusy(false) }
  }

  const showBanner = !dismissed && (status === 'locked' || status === 'none')
  return <>
    {recoveryKey && <RecoveryKeyModal recoveryKey={recoveryKey} onDone={() => { acknowledgeRecoveryKey(); setRecoveryKey(null) }} />}
    {showBanner && <form className={styles.banner} role="region" aria-label="Şifreli mesajlar" onSubmit={event => {
      event.preventDefault()
      if (step === 'recover') run(() => restoreWithRecoveryKey(recoveryInput, password))
      else if (step === 'reset') run(() => resetIdentity(password))
      else run(() => unlockWithPassword(password))
    }}>
      <button type="button" className={styles.close} onClick={() => setDismissed(true)} aria-label="Şimdilik kapat">×</button>
      <strong><LockIcon /> {step === 'reset' ? 'Yeni şifreleme anahtarı oluştur' : step === 'recover' ? 'Kurtarma anahtarı ile geri yükle' : 'Şifreli mesajlarını açmak için hesap şifreni gir'}</strong>
      {step === 'password' && <p>Direkt mesajların uçtan uca şifreli. Bu cihazda okuyabilmen için anahtarların hesap şifrenle açılır; şifren bu işlem için tekrar sorulur.</p>}
      {step === 'recover' && <p>Şifreni unutup sıfırladıysan, eski anahtarlarını kurtarma anahtarıyla açıp yeni şifrenle yeniden koruyabilirsin.</p>}
      {step === 'reset' && <p className={styles.error}>Dikkat: Kurtarma anahtarın yoksa yeni anahtar oluşturulur. Eski şifreli mesajların bir daha açılamaz ve "Bu mesaj eski bir anahtarla şifrelenmiş ve açılamıyor" olarak görünür. Kişilerin anahtar değişikliği uyarısı görür.</p>}
      <input type="password" autoComplete="current-password" placeholder="Hesap şifren" aria-label="Hesap şifren" value={password} onChange={event => setPassword(event.target.value)} required />
      {step === 'recover' && <input placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" aria-label="Kurtarma anahtarı" value={recoveryInput} onChange={event => setRecoveryInput(event.target.value)} autoComplete="off" spellCheck="false" required />}
      {error && <span className={styles.error} role="alert">{error}</span>}
      <div className={styles.row}>
        <button type="submit" disabled={busy}>{busy ? 'Açılıyor…' : step === 'reset' ? 'Yeni anahtar oluştur' : step === 'recover' ? 'Geri yükle' : 'Aç'}</button>
        {status === 'locked' && step !== 'recover' && <button type="button" className={styles.secondary} onClick={() => { setStep('recover'); setError('') }}>Kurtarma anahtarı ile geri yükle</button>}
        {status === 'locked' && step === 'recover' && <button type="button" className={styles.secondary} onClick={() => { setStep('reset'); setError('') }}>Kurtarma anahtarım yok</button>}
        {step !== 'password' && <button type="button" className={styles.secondary} onClick={() => { setStep('password'); setError('') }}>Geri</button>}
      </div>
    </form>}
  </>
}
