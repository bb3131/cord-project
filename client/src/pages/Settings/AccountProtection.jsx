import { useEffect, useState } from 'react'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import { appConfirm, appPrompt } from '../../utils/appDialog'
import { createPasskey, passkeyErrorMessage, passkeysSupported } from '../../utils/passkeys'
import styles from './Settings.module.css'
import local from './AccountProtection.module.css'

// Gelişmiş hesap koruması: passkey'ler, kurtarma kodları, giriş bildirimleri, son girişler,
// tüm cihazlardan çıkış. Sunucu tarafı: server/src/auth.js ("Gelişmiş hesap koruması")
async function call(url, method = 'GET', body) {
  const response = await fetch(apiUrl(url), { method, headers: { Authorization: `Bearer ${getAuthToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'İşlem tamamlanamadı.')
  return result
}
const when = value => value ? new Date(value).toLocaleString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Hiç'

// Kodlar yalnızca bir kez gösterilir; kopyala veya indir
export function RecoveryCodesBox({ codes, onDone }) {
  const text = `Duckie kurtarma kodları (${new Date().toLocaleDateString('tr-TR')})\nHer kod bir kez kullanılabilir.\n\n${codes.join('\n')}\n`
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url; link.download = 'duckie-kurtarma-kodlari.txt'; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  return <div className={local.codesBox} role="region" aria-label="Kurtarma kodları">
    <p><b>Kurtarma kodlarını şimdi kaydet.</b> Authenticator uygulamana erişemezsen bu kodlarla giriş yapabilirsin. Bu kodları bir daha göremezsin.</p>
    <ol className={local.codes}>{codes.map(code => <li key={code}><code>{code}</code></li>)}</ol>
    <div className={local.row}>
      <button type="button" className={styles.fieldBtn} onClick={() => navigator.clipboard?.writeText(text).catch(() => {})}>Kopyala</button>
      <button type="button" className={styles.fieldBtn} onClick={download}>İndir (.txt)</button>
      {onDone && <button type="button" className={styles.fieldBtn} onClick={onDone}>Kaydettim</button>}
    </div>
  </div>
}

export default function AccountProtection({ me, logout }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [codes, setCodes] = useState(null)
  const [totpCode, setTotpCode] = useState('')

  const load = () => call('/users/@me/security').then(setData).catch(reason => setError(reason.message))
  useEffect(() => { load() }, [me?.id, me?.mfaEnabled])
  const run = async (task, success) => {
    setBusy(true); setError(''); setNotice('')
    try { await task(); if (success) setNotice(success); await load() } catch (reason) { setError(passkeyErrorMessage(reason)) } finally { setBusy(false) }
  }

  const addPasskey = () => run(async () => {
    const name = await appPrompt('Bu passkey için bir ad (ör. "Dizüstü" veya "Telefon")', 'Passkey')
    if (name === null) throw Object.assign(new Error('Passkey ekleme iptal edildi.'), { name: 'Cancelled' })
    const { publicKey } = await call('/auth/passkeys/register/options', 'POST', {})
    await call('/auth/passkeys/register', 'POST', { name, credential: await createPasskey(publicKey) })
  }, 'Passkey eklendi. Artık şifresiz giriş yapabilirsin.')
  const removePasskey = passkey => run(async () => {
    const password = await appPrompt(`"${passkey.name}" kaldırılacak. Onaylamak için şifreni gir.`, '', { type: 'password' })
    if (!password) throw new Error('Passkey kaldırılmadı.')
    await call(`/auth/passkeys/${encodeURIComponent(passkey.id)}`, 'DELETE', { password })
  }, 'Passkey kaldırıldı.')
  const regenerate = event => {
    event.preventDefault()
    run(async () => { const result = await call('/auth/mfa/recovery-codes', 'POST', { code: totpCode }); setCodes(result.recoveryCodes); setTotpCode('') }, 'Yeni kurtarma kodları oluşturuldu; eski kodlar artık çalışmaz.')
  }
  const toggleAlerts = () => run(() => call('/users/@me/security', 'PATCH', { loginAlerts: !data.loginAlerts }))
  const signOutEverywhere = async () => {
    if (!await appConfirm('Bu cihaz dahil tüm cihazlarda oturumun kapatılacak. Yeniden giriş yapman gerekecek.', { title: 'Tüm cihazlardan çıkış yapılsın mı?', confirmLabel: 'Hepsinden çıkış yap', danger: true })) return
    run(async () => { await call('/users/@me/sessions/all', 'DELETE'); await logout?.() })
  }

  if (!data) return <section className={styles.securityCard}>{error ? <p className={styles.errorText} role="alert">{error}</p> : <p className={styles.securityHint}>Hesap koruması yükleniyor…</p>}</section>

  return <section className={styles.securityCard} aria-label="Hesap koruması">
    <div className={styles.securityHeader}>
      <div><h3>Hesap Koruması</h3><p>Passkey, kurtarma kodları ve giriş bildirimleri.</p></div>
    </div>

    <h4 className={local.title}>Passkey'ler</h4>
    <p className={styles.securityHint}>Şifre yerine cihazının kilidini (parmak izi, yüz tanıma veya PIN) kullanarak giriş yap. Passkey'ler oltalama sitelerinde çalışmaz.</p>
    <ul className={local.list}>{data.passkeys.map(passkey => <li key={passkey.id}>
      <div><strong>{passkey.name}</strong><small>Eklendi {when(passkey.createdAt)} · Son kullanım {when(passkey.lastUsedAt)}</small></div>
      <button type="button" className={styles.fieldBtn} disabled={busy} onClick={() => removePasskey(passkey)}>Kaldır</button>
    </li>)}</ul>
    {passkeysSupported() ? <button type="button" className={styles.fieldBtn} disabled={busy} onClick={addPasskey}>Passkey ekle</button> : <p className={styles.securityHint}>Bu tarayıcı passkey desteklemiyor.</p>}

    <h4 className={local.title}>Kurtarma kodları</h4>
    {data.mfaEnabled ? <>
      <p className={styles.securityHint}>{data.recoveryCodesTotal ? `${data.recoveryCodesRemaining} / ${data.recoveryCodesTotal} kod kullanılabilir.` : 'Henüz kurtarma kodun yok.'} {data.recoveryCodesRemaining <= 3 && 'Kodların azaldı; yenilerini oluştur.'}</p>
      <form className={styles.inlineForm} onSubmit={regenerate}>
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" placeholder="Authenticator kodu" aria-label="Authenticator kodu" value={totpCode} onChange={event => setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required />
        <button className={styles.fieldBtn} disabled={busy}>Yeni kodlar oluştur</button>
      </form>
    </> : <p className={styles.securityHint}>Kurtarma kodları çok aşamalı doğrulamayı açınca oluşturulur.</p>}
    {codes && <RecoveryCodesBox codes={codes} onDone={() => setCodes(null)} />}

    <h4 className={local.title}>Giriş bildirimleri</h4>
    <label className={local.toggle}>
      <input type="checkbox" checked={data.loginAlerts} disabled={busy} onChange={toggleAlerts} />
      <span>Yeni bir cihazdan giriş yapılınca e-posta gönder</span>
    </label>
    <p className={styles.securityHint}>Şüpheli girişler (yeni cihaz ve tanınmayan ağ ya da art arda hatalı şifre) her zaman bildirilir; iki adımlı doğrulaman yoksa e-postana onay kodu da gönderilir.</p>

    {data.loginHistory.length > 0 && <>
      <h4 className={local.title}>Son girişler</h4>
      <ul className={local.list}>{data.loginHistory.slice(0, 8).map(entry => <li key={entry.at} className={entry.suspicious ? local.suspicious : ''}>
        <div><strong>{entry.device}{entry.suspicious ? ' · Şüpheli' : entry.newDevice ? ' · Yeni cihaz' : ''}</strong><small>{when(entry.at)} · {entry.ip || 'IP bilinmiyor'} · {{ passkey: 'Passkey', totp: 'Şifre + authenticator', 'recovery-code': 'Kurtarma kodu', 'password+email': 'Şifre + e-posta kodu' }[entry.method] || 'Şifre'}</small>{entry.suspicious && entry.reasons?.length > 0 && <small>Neden: {entry.reasons.join(', ')}</small>}</div>
      </li>)}</ul>
    </>}

    <h4 className={local.title}>Tüm cihazlardan çıkış</h4>
    <p className={styles.securityHint}>Hesabının başka birinin elinde olduğundan şüpheleniyorsan tüm oturumları tek tuşla kapat, sonra şifreni değiştir. Şifreni değiştirdiğinde diğer cihazlardaki oturumlar da otomatik kapanır.</p>
    <button type="button" className={`${styles.fieldBtn} ${local.danger}`} disabled={busy} onClick={signOutEverywhere}>Tüm cihazlardan çıkış yap</button>

    {error && <p className={styles.errorText} role="alert">{error}</p>}
    {notice && <p className={styles.successText} role="status">{notice}</p>}
  </section>
}
