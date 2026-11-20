// Ayarlar > Şifreli Mesajlar: durum, kurtarma anahtarı (göster / yenile) ve şifre değiştirme
import { useEffect, useState } from 'react'
import { changePassword, getStatus, onKeysChange, regenerateRecoveryKey, revealRecoveryKey } from '../../utils/e2ee'
import { RecoveryKeyModal } from './E2eeCenter'
import { LockIcon } from './E2eeDm'
import styles from './E2ee.module.css'

export default function E2eeSettings() {
  const [status, setStatus] = useState('unknown')
  const [shownKey, setShownKey] = useState(null)
  const [regeneratePassword, setRegeneratePassword] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [repeatPassword, setRepeatPassword] = useState('')
  const [message, setMessage] = useState({ text: '', ok: false })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const refresh = () => getStatus().then(setStatus).catch(() => setStatus('unknown'))
    refresh()
    return onKeysChange(refresh)
  }, [])

  const run = async (action, success) => {
    setBusy(true); setMessage({ text: '', ok: false })
    try { await action(); if (success) setMessage({ text: success, ok: true }) } catch (error) {
      setMessage({ text: error?.code === 'WRAP_MISMATCH' ? 'Anahtarların bu şifreyle açılamadı.' : error?.message || 'İşlem tamamlanamadı.', ok: false })
    } finally { setBusy(false) }
  }

  return <div className={styles.section}>
    <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><LockIcon size={18} /> Şifreli Mesajlar</h2>
    <p>Direkt mesajların uçtan uca şifrelidir: metinleri ve ekleri yalnızca sohbetteki hesaplar okuyabilir, Duckie sunucusu okuyamaz. Anahtarların hesabına bağlıdır; çıkış yapıp yeniden girdiğinde veya yeni bir cihazda hesap şifrenle açılır. Sunucu kanalları ve bot sohbetleri şifrelenmez.</p>
    <p>Durum: <strong>{status === 'unlocked' ? 'Bu cihazda açık' : status === 'locked' ? 'Bu cihazda kilitli' : status === 'none' ? 'Henüz oluşturulmadı' : 'Bilinmiyor'}</strong></p>

    <h3>Kurtarma anahtarı</h3>
    <p>Şifreni unutursan geçmiş şifreli mesajlarını yalnızca kurtarma anahtarınla açabilirsin.</p>
    <button type="button" disabled={busy || status !== 'unlocked'} onClick={() => run(async () => setShownKey(await revealRecoveryKey()))}>Kurtarma anahtarını göster</button>
    <input type="password" placeholder="Hesap şifren" aria-label="Yeni kurtarma anahtarı için hesap şifren" value={regeneratePassword} onChange={event => setRegeneratePassword(event.target.value)} autoComplete="current-password" />
    <button type="button" disabled={busy || status !== 'unlocked' || !regeneratePassword} onClick={() => run(async () => { setShownKey(await regenerateRecoveryKey(regeneratePassword)); setRegeneratePassword('') })}>Yeni kurtarma anahtarı oluştur</button>
    <p>Yeni anahtar oluşturunca eskisi geçersiz olur.</p>

    <h3>Şifre değiştir</h3>
    <p>Şifreli mesaj anahtarların yeni şifrenle yeniden korunur; geçmiş mesajların okunabilir kalır.</p>
    <form className={styles.section} onSubmit={event => {
      event.preventDefault()
      if (newPassword !== repeatPassword) { setMessage({ text: 'Yeni şifreler eşleşmiyor.', ok: false }); return }
      run(async () => { await changePassword(currentPassword, newPassword); setCurrentPassword(''); setNewPassword(''); setRepeatPassword('') }, 'Şifren değiştirildi.')
    }}>
      <input type="password" placeholder="Mevcut şifre" aria-label="Mevcut şifre" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required />
      <input type="password" placeholder="Yeni şifre (en az 8 karakter)" aria-label="Yeni şifre" autoComplete="new-password" minLength={8} value={newPassword} onChange={event => setNewPassword(event.target.value)} required />
      <input type="password" placeholder="Yeni şifre (tekrar)" aria-label="Yeni şifre tekrar" autoComplete="new-password" minLength={8} value={repeatPassword} onChange={event => setRepeatPassword(event.target.value)} required />
      <button type="submit" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Şifreyi değiştir'}</button>
    </form>
    {message.text && <span className={message.ok ? styles.ok : styles.error} role="status">{message.text}</span>}
    {shownKey && <RecoveryKeyModal recoveryKey={shownKey} onDone={() => setShownKey(null)} />}
  </div>
}
