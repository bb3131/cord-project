import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import useStore from '../../store/useStore'
import styles from './DeleteServerModal.module.css'

// Sunucu silme onayı: iki adımlı doğrulama açıksa authenticator kodu, değilse sunucu adı birebir yazılır.
// Aynı kural sunucu tarafında da (DELETE /api/servers/:id) uygulanır.
export default function DeleteServerModal({ server, onClose, onDeleted }) {
  const deleteServer = useStore(state => state.deleteServer)
  const mfaEnabled = useStore(state => Boolean(state.me?.mfaEnabled))
  const [useCode, setUseCode] = useState(mfaEnabled)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = useCode ? /^\d{6}$/.test(value) : value === server.name

  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape' && !busy) { event.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busy, onClose])

  const submit = async event => {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true); setError('')
    const result = await deleteServer(server.id, useCode ? { code: value } : { name: value })
    setBusy(false)
    if (result?.ok) { onDeleted?.(); return }
    // Hesap durumu istemcide eskiyse sunucunun istediği onay biçimine geç
    if (result?.code === 'TOTP_REQUIRED' && !useCode) { setUseCode(true); setValue('') }
    setError(result?.message || 'Sunucu silinemedi.')
  }

  return createPortal(<div className={styles.backdrop} onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <form className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby="delete-server-title" aria-describedby="delete-server-text" onSubmit={submit}>
      <header>
        <span className={styles.icon} aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg></span>
        <div><h2 id="delete-server-title">Sunucuyu sil</h2><p id="delete-server-text"><strong>{server.name}</strong> kalıcı olarak silinecek. Kanallar, mesajlar, roller ve davetler geri getirilemez.</p></div>
      </header>
      <label className={styles.field}>
        {useCode ? 'Authenticator uygulamandaki 6 haneli kodu gir' : <>Onaylamak için sunucu adını yaz: <b>{server.name}</b></>}
        <input autoFocus value={value} disabled={busy} onChange={event => { setValue(useCode ? event.target.value.replace(/\D/g, '').slice(0, 6) : event.target.value); setError('') }}
          {...(useCode ? { inputMode: 'numeric', autoComplete: 'one-time-code', placeholder: '000000', maxLength: 6, className: styles.code } : { placeholder: server.name, autoComplete: 'off', spellCheck: false })} aria-invalid={Boolean(error)} />
      </label>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <footer>
        <button type="button" className={styles.cancel} onClick={onClose} disabled={busy}>Vazgeç</button>
        <button type="submit" className={styles.danger} disabled={!ready || busy}>{busy ? 'Siliniyor…' : 'Sunucuyu sil'}</button>
      </footer>
    </form>
  </div>, document.body)
}
