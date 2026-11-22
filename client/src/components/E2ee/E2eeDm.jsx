// DM ekranı için uçtan uca şifreleme parçaları: kilit simgesi, başlık notu, güvenlik kodu,
// anahtar değişikliği uyarısı ve mesaj durumu. Mantık: utils/e2ee/
import { useEffect, useState } from 'react'
import { acceptKeyChange, fetchPublicBundle, getIdentity, getStatus, markVerified, onKeysChange, safetyNumber, unlockWithPassword } from '../../utils/e2ee'
import { E2EE_STATE_TEXT } from '../../utils/e2ee/dm'
import styles from './E2ee.module.css'

export function LockIcon({ size = 13, title = 'Uçtan uca şifreli' }) {
  return <svg className={styles.lock} viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={title}><title>{title}</title><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 1 1 6 0v3H9Zm3 4a2 2 0 0 1 1 3.73V19h-2v-1.27A2 2 0 0 1 12 14Z" /></svg>
}

function WarningIcon() {
  return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2 1 21h22L12 2Zm1 15h-2v-2h2v2Zm0-4h-2V9h2v4Z" /></svg>
}

// mode: 'loading' | 'e2ee' | 'e2ee-pending' (karşı tarafın anahtarı yok; mesajlar bana şifrelenir, o anahtar
// oluşturunca ona da mühürlenir) | 'locked' (sohbet şifreli, bu cihazda anahtar kilitli/yok) | 'bot' | 'plain'
// (iki tarafın da hiç anahtarı yok). encrypting: gönderim şifreli olacak mı
export function useDmE2ee(peer) {
  const [state, setState] = useState({ mode: 'loading', bundle: null })
  useEffect(() => {
    let active = true
    const refresh = async () => {
      if (!peer?.id) return
      if (peer.isBot) { if (active) setState({ mode: 'bot', bundle: null }); return }
      const [identity, bundle] = await Promise.all([getIdentity(), fetchPublicBundle(peer.id).catch(() => null)])
      const ownStatus = identity ? 'unlocked' : await getStatus().catch(() => 'unknown')
      if (!active) return
      const mode = identity ? (bundle ? 'e2ee' : 'e2ee-pending') : (bundle || ownStatus !== 'none' ? 'locked' : 'plain')
      setState({ mode, bundle, ownStatus })
    }
    refresh()
    const stop = onKeysChange(refresh)
    return () => { active = false; stop() }
  }, [peer?.id, peer?.isBot])
  return state
}

export const isEncryptingMode = mode => mode === 'e2ee' || mode === 'e2ee-pending'

export function DmE2eeHeader({ e2ee, onOpenSafety }) {
  if (e2ee.mode === 'e2ee' || e2ee.mode === 'locked') return <>
    <span className={styles.headerNote} title="Mesajlar yalnızca bu sohbetteki iki hesap tarafından okunabilir."><LockIcon /> Uçtan uca şifreli{e2ee.bundle?.verified ? ' · doğrulandı' : ''}</span>
    {e2ee.mode === 'e2ee' && <button type="button" className={styles.safetyButton} onClick={onOpenSafety}>Güvenlik kodu</button>}
  </>
  if (e2ee.mode === 'e2ee-pending') return <span className={styles.headerNote} title="Karşı taraf şifreli mesaj anahtarlarını henüz oluşturmadı. Mesajların şifreli saklanır; anahtarını oluşturduğunda ona da açılır."><LockIcon /> Uçtan uca şifreli · karşı taraf bekleniyor</span>
  if (e2ee.mode === 'bot') return <span className={`${styles.headerNote} ${styles.plain}`} title="Botlar şifreli mesajları okuyamaz; bot sohbetleri şifrelenmez.">Şifrelenmemiş · bot sohbeti</span>
  return null
}

// DM'de anahtarlar bu cihazda kilitliyken (veya hesapta henüz yokken) gönderim kutusunun üstündeki kart
export function DmUnlockCard({ e2ee }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (e2ee.mode !== 'locked') return null
  const creating = e2ee.ownStatus === 'none'
  const submit = async event => {
    event.preventDefault()
    setBusy(true); setError('')
    try { await unlockWithPassword(password); setPassword('') } catch (failure) {
      setError(failure?.code === 'WRAP_MISMATCH' ? 'Bu şifre anahtarlarını açmadı. Şifren yakın zamanda sıfırlandıysa kurtarma anahtarını kullan (Ayarlar > Şifreli Mesajlar).' : failure?.code === 'E2EE_PASSWORD' ? 'Hesap şifresi hatalı.' : failure?.message || 'Kilit açılamadı.')
    } finally { setBusy(false) }
  }
  return <form className={styles.unlockCard} onSubmit={submit} aria-label="Şifreli mesajların kilidini aç">
    <span className={styles.unlockIcon}><LockIcon size={18} title="Kilitli" /></span>
    <div className={styles.unlockText}>
      <strong>{creating ? 'Bu sohbet uçtan uca şifreli' : 'Şifreli mesajların bu cihazda kilitli'}</strong>
      <span>{creating ? 'Mesajları okuyup göndermek için hesap şifreni bir kez gir; şifreleme anahtarın oluşturulur.' : 'Mesajları okuyup göndermek için hesap şifreni bir kez gir.'}</span>
      {error && <span className={styles.error} role="alert">{error}</span>}
    </div>
    <input type="password" autoComplete="current-password" placeholder="Hesap şifren" aria-label="Kilit açmak için hesap şifren" value={password} onChange={event => setPassword(event.target.value)} required />
    <button type="submit" disabled={busy || !password}>{busy ? 'Açılıyor…' : 'Kilidi aç'}</button>
  </form>
}

// Açılamayan şifreli mesaj: boş balon yerine kilit simgeli bir satır
export function EncryptedMessageState({ message }) {
  const state = message.e2eeState || 'locked'
  const bad = state === 'unverified' || state === 'error'
  return <p className={`${styles.encryptedState} ${bad ? styles.bad : ''}`} data-e2ee-state={state}>
    <LockIcon size={13} title={bad ? 'Şifreli mesaj doğrulanamadı' : 'Şifreli mesaj'} />
    <span>{E2EE_STATE_TEXT[state] || E2EE_STATE_TEXT.locked}</span>
  </p>
}

export function KeyChangeWarning({ peer, e2ee }) {
  if (!e2ee.bundle?.changed) return null
  return <div className={styles.warning} role="alert">
    <WarningIcon />
    <span><strong>{peer.displayName || peer.username}</strong> kullanıcısının güvenlik anahtarı değişti. Yeni bir cihaz veya anahtar sıfırlaması olabilir; emin değilsen güvenlik kodunu başka bir yoldan karşılaştır. Onaylayana kadar yeni mesajları doğrulanamaz.</span>
    <button type="button" onClick={() => acceptKeyChange(peer.id)}>Anladım</button>
  </div>
}

export function SafetyNumberModal({ me, peer, e2ee, onClose }) {
  const [digits, setDigits] = useState('')
  const [verified, setVerified] = useState(Boolean(e2ee.bundle?.verified))
  useEffect(() => { safetyNumber(me.id, peer.id).then(value => setDigits(value || '')).catch(() => setDigits('')) }, [me.id, peer.id])
  const groups = digits.match(/\d{5}/g) || []
  const toggle = async event => {
    const next = event.target.checked
    if (await markVerified(peer.id, next)) setVerified(next)
  }
  return <div className={styles.backdrop} onClick={onClose}>
    <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="safety-title" onClick={event => event.stopPropagation()}>
      <button type="button" className={styles.close} onClick={onClose} aria-label="Kapat">×</button>
      <h2 id="safety-title"><LockIcon size={16} /> Güvenlik kodu</h2>
      <p>Bu 60 haneli kod senin ve {peer.displayName || peer.username} kullanıcısının açık anahtarlarından üretilir. İki tarafta da aynı görünmelidir. Yüz yüze veya güvendiğin başka bir kanalda karşılaştır.</p>
      {groups.length ? <div className={`${styles.code} ${styles.safety}`} aria-label="Güvenlik kodu">{groups.map((group, index) => <span key={index}>{group}</span>)}</div> : <p>Güvenlik kodu hesaplanamadı.</p>}
      {e2ee.bundle?.changed ? <p className={styles.error}>Anahtar değişikliğini onaylamadan doğrulama yapılamaz.</p> : <label className={styles.check}><input type="checkbox" checked={verified} onChange={toggle} style={{ width: 'auto', height: 'auto' }} /> Doğrulandı olarak işaretle</label>}
      {verified && !e2ee.bundle?.changed && <span className={styles.verified}>Bu kişinin anahtarını doğruladın.</span>}
    </div>
  </div>
}

// Mesaj satırındaki küçük kilit veya durum işareti
export function MessageE2eeMark({ message }) {
  if (!message?.e2ee) return null
  if (message.e2eeState === 'ok') return <span className={styles.messageMark}><LockIcon size={11} title="Uçtan uca şifreli mesaj" /></span>
  return null
}

// Şifreli ama bu cihazda açılmamış (henüz çözülmemiş dahil) mesaj
export const isUnreadableE2ee = message => Boolean(message?.e2ee) && message.e2eeState !== 'ok'
