// Oturum var ama bu cihazda şifreli mesaj anahtarı açık değilse (veya hesapta henüz anahtar yoksa) bir kez
// ortada bir pencere gösterir; ilk oluşturmada kurtarma anahtarını bir kez gösterir. Anahtarlar açıkken
// bekleyen alıcılara yeniden mühürleme (resealPendingDirectMessages) burada tetiklenir. Mantık: utils/e2ee/
import { useCallback, useEffect, useState } from 'react'
import { acknowledgeRecoveryKey, getStatus, onKeysChange, refreshPeer, resetIdentity, restoreWithRecoveryKey, takePendingRecoveryKey, unlockWithPassword } from '../../utils/e2ee'
import { resealPendingDirectMessages } from '../../utils/e2ee/dm'
import { getRealtimeSocket } from '../Voice/DirectCallListener'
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
  // "Şimdi değil": bu oturum boyunca tekrar sorulmaz; DM ekranında satır içi kilit açma kartı kalır
  const [dismissed, setDismissed] = useState(false)

  const refresh = useCallback(() => {
    getStatus().then(next => {
      setStatus(next)
      if (next === 'unlocked') void resealPendingDirectMessages()
    }).catch(() => setStatus('unknown'))
    setRecoveryKey(takePendingRecoveryKey())
  }, [])
  useEffect(() => {
    if (!me?.id || me.isBot) return undefined
    refresh()
    return onKeysChange(detail => { if (detail?.type !== 'peer-keys') refresh() })
  }, [me?.id, me?.isBot, refresh])

  // Bir DM ortağı anahtarını ilk kez oluşturdu: ona bekleyen mesajlarımı mühürle
  useEffect(() => {
    if (!me?.id || me.isBot) return undefined
    const socket = getRealtimeSocket()
    const onReady = payload => {
      if (!payload?.userId) return
      refreshPeer(payload.userId)
      void resealPendingDirectMessages()
    }
    socket.on('e2ee:keys-ready', onReady)
    return () => socket.off('e2ee:keys-ready', onReady)
  }, [me?.id, me?.isBot])

  const run = async action => {
    setBusy(true); setError('')
    try { await action(); setPassword(''); setRecoveryInput(''); setStep('password') } catch (failure) {
      if (failure?.code === 'WRAP_MISMATCH') { setError('Bu şifre anahtarlarını açmadı. Şifren yakın zamanda sıfırlandıysa kurtarma anahtarını kullan.'); setStep('recover') } else if (failure?.code === 'E2EE_PASSWORD') setError('Hesap şifresi hatalı.')
      else setError(failure?.message || 'İşlem tamamlanamadı.')
    } finally { setBusy(false) }
  }

  const showModal = !dismissed && !recoveryKey && (status === 'locked' || status === 'none')
  return <>
    {recoveryKey && <RecoveryKeyModal recoveryKey={recoveryKey} onDone={() => { acknowledgeRecoveryKey(); setRecoveryKey(null) }} />}
    {showModal && <div className={styles.backdrop}>
      <form className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="e2ee-unlock-title" onSubmit={event => {
        event.preventDefault()
        if (step === 'recover') run(() => restoreWithRecoveryKey(recoveryInput, password))
        else if (step === 'reset') run(() => resetIdentity(password))
        else run(() => unlockWithPassword(password))
      }}>
        <h2 id="e2ee-unlock-title"><LockIcon size={16} /> {step === 'reset' ? 'Yeni şifreleme anahtarı oluştur' : step === 'recover' ? 'Kurtarma anahtarı ile aç' : 'Şifreli mesajlar'}</h2>
        {step === 'password' && <p>Şifreli mesajlarını bu cihazda açmak için hesap şifreni bir kez gir.</p>}
        {step === 'password' && status === 'none' && <p>Direkt mesajların uçtan uca şifrelenir; anahtarın şifrenle korunur ve Duckie sunucusu mesajlarını okuyamaz.</p>}
        {step === 'recover' && <p>Şifreni unutup sıfırladıysan, eski anahtarlarını kurtarma anahtarıyla açıp mevcut hesap şifrenle yeniden koruyabilirsin.</p>}
        {step === 'reset' && <p className={styles.error}>Dikkat: Kurtarma anahtarın yoksa yeni anahtar oluşturulur. Eski şifreli mesajların bir daha açılamaz ve "eski anahtar" olarak görünür. Kişilerin anahtar değişikliği uyarısı görür.</p>}
        <input type="password" autoComplete="current-password" placeholder="Hesap şifren" aria-label="Hesap şifren" value={password} onChange={event => setPassword(event.target.value)} required autoFocus />
        {step === 'recover' && <input placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" aria-label="Kurtarma anahtarı" value={recoveryInput} onChange={event => setRecoveryInput(event.target.value)} autoComplete="off" spellCheck="false" required />}
        {error && <span className={styles.error} role="alert">{error}</span>}
        <button type="submit" disabled={busy || !password}>{busy ? 'Açılıyor…' : step === 'reset' ? 'Yeni anahtar oluştur' : step === 'recover' ? 'Geri yükle' : 'Aç'}</button>
        <div className={styles.modalActions}>
          {status === 'locked' && step === 'password' && <button type="button" className={styles.linkButton} onClick={() => { setStep('recover'); setError('') }}>Kurtarma anahtarı ile aç</button>}
          {status === 'locked' && step === 'recover' && <button type="button" className={styles.linkButton} onClick={() => { setStep('reset'); setError('') }}>Kurtarma anahtarım yok</button>}
          {step !== 'password' && <button type="button" className={styles.linkButton} onClick={() => { setStep('password'); setError('') }}>Geri</button>}
          <button type="button" className={styles.linkButton} onClick={() => setDismissed(true)}>Şimdi değil</button>
        </div>
      </form>
    </div>}
  </>
}
