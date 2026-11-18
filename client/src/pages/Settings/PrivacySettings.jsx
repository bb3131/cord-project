import { useCallback, useEffect, useState } from 'react'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import { appConfirm } from '../../utils/appDialog'
import styles from './PrivacySettings.module.css'

// Gizlilik ve güvenlik: mesaj / arkadaşlık izinleri, medya filtresi, iki adımlı doğrulama,
// etkin cihazlar ve veri indirme. Sunucu tarafı: server/src/auth.js (privacy, sessions, data-export)
const call = async (path, options = {}) => {
  const response = await fetch(apiUrl(path), { ...options, headers: { Authorization: `Bearer ${getAuthToken()}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) }, cache: 'no-store' })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'İşlem tamamlanamadı.')
  return result
}

function Choice({ name, value, options, onChange, disabled }) {
  return <div className={styles.choices} role="radiogroup">
    {options.map(([id, label, hint]) => <label key={id} className={`${styles.choice} ${value === id ? styles.choiceOn : ''}`}>
      <input type="radio" name={name} checked={value === id} disabled={disabled} onChange={() => onChange(id)} />
      <span><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
    </label>)}
  </div>
}

function Switch({ checked, onChange, title, hint, disabled }) {
  return <label className={styles.switchRow}>
    <span><strong>{title}</strong>{hint && <small>{hint}</small>}</span>
    <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
  </label>
}

const ago = time => {
  if (!time) return 'bilinmiyor'
  const minutes = Math.round((Date.now() - time) / 60000)
  if (minutes < 2) return 'şimdi etkin'
  if (minutes < 60) return `${minutes} dakika önce`
  const hours = Math.round(minutes / 60)
  return hours < 24 ? `${hours} saat önce` : new Date(time).toLocaleDateString('tr-TR')
}

export default function PrivacySettings({ onOpenSecurity }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const load = useCallback(() => call('/users/@me/privacy').then(setData).catch(error => setNotice({ error: true, text: error.message })), [])
  useEffect(() => { void load() }, [load])

  const update = async patch => {
    setBusy(true); setNotice(null)
    setData(current => ({ ...current, privacy: { ...current.privacy, ...patch } }))
    try { const result = await call('/users/@me/privacy', { method: 'PATCH', body: JSON.stringify(patch) }); setData(current => ({ ...current, privacy: result.privacy })); setNotice({ text: 'Kaydedildi.' }) }
    catch (error) { setNotice({ error: true, text: error.message }); load() } finally { setBusy(false) }
  }
  const revoke = async (session, all = false) => {
    if (!await appConfirm(all ? 'Bu cihaz dışındaki tüm cihazlarda oturumun kapatılacak.' : `${session.device} oturumu kapatılacak.`, { title: 'Oturum kapatılsın mı?', confirmLabel: 'Oturumu kapat', danger: true })) return
    setBusy(true)
    try { const result = await call(`/users/@me/sessions/${all ? 'others' : session.id}`, { method: 'DELETE' }); setNotice({ text: `${result.revoked} oturum kapatıldı.` }); load() }
    catch (error) { setNotice({ error: true, text: error.message }) } finally { setBusy(false) }
  }
  const download = async () => {
    setBusy(true)
    try {
      const response = await fetch(apiUrl('/users/@me/data-export'), { headers: { Authorization: `Bearer ${getAuthToken()}` } })
      if (!response.ok) throw new Error('Veriler hazırlanamadı.')
      const url = URL.createObjectURL(await response.blob())
      const link = Object.assign(document.createElement('a'), { href: url, download: `duckie-verilerim-${new Date().toISOString().slice(0, 10)}.json` })
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (error) { setNotice({ error: true, text: error.message }) } finally { setBusy(false) }
  }

  if (!data) return <div className={styles.page}><h2>Gizlilik ve Güvenlik</h2>{notice ? <p className={styles.error}>{notice.text}</p> : <p className={styles.muted}>Yükleniyor…</p>}</div>
  const { privacy, sessions, mfaEnabled } = data
  const others = sessions.filter(session => !session.current)

  return <div className={styles.page}>
    <h2>Gizlilik ve Güvenlik</h2>
    {notice && <p className={notice.error ? styles.error : styles.success} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}

    <section className={styles.card}>
      <h3>Hesap güvenliği</h3>
      <div className={styles.securityRow}>
        <span className={mfaEnabled ? styles.badgeOn : styles.badgeOff}>{mfaEnabled ? 'Açık' : 'Kapalı'}</span>
        <div><strong>İki adımlı doğrulama</strong><small>{mfaEnabled ? 'Girişte kimlik doğrulayıcı uygulamadaki kod da istenir.' : 'Hesabını yalnızca parolayla korunmaktan kurtar: girişte telefonundaki kod da istensin.'}</small></div>
        <button type="button" className={styles.secondary} onClick={onOpenSecurity}>{mfaEnabled ? 'Yönet' : 'Aç'}</button>
      </div>
      <p className={styles.muted}>Oturumların bu cihaza bağlıdır: oturum anahtarın kopyalansa bile başka bir cihazda çalışmaz.</p>
    </section>

    <section className={styles.card}>
      <h3>Kimler sana mesaj gönderebilir?</h3>
      <Choice name="dm" value={privacy.dmPolicy} disabled={busy} onChange={value => update({ dmPolicy: value })} options={[
        ['everyone', 'Herkes', 'Arkadaşın olmayanlar mesaj isteği gönderebilir; kabul edersen sohbet açılır.'],
        ['friends', 'Yalnızca arkadaşlarım', 'Arkadaşın olmayanlar mesaj isteği gönderemez.'],
        ['none', 'Hiç kimse', 'Yeni mesaj isteği alınmaz. Arkadaşlarınla mevcut sohbetlerin sürer.'],
      ]} />
    </section>

    <section className={styles.card}>
      <h3>Kimler sana arkadaşlık isteği gönderebilir?</h3>
      <Choice name="friends" value={privacy.friendRequestPolicy} disabled={busy} onChange={value => update({ friendRequestPolicy: value })} options={[
        ['everyone', 'Herkes'],
        ['friends-of-friends', 'Arkadaşlarımın arkadaşları', 'En az bir ortak arkadaşınız olmalı.'],
        ['server-members', 'Ortak sunucudaki üyeler', 'En az bir ortak sunucunuz olmalı.'],
        ['none', 'Hiç kimse'],
      ]} />
    </section>

    <section className={styles.card}>
      <h3>Hassas medya filtresi</h3>
      <Choice name="media" value={privacy.filterDmMedia} disabled={busy} onChange={value => update({ filterDmMedia: value })} options={[
        ['all', 'Tüm DM\'lerde bulanıklaştır', 'Gelen görseller sen tıklayana kadar bulanık görünür.'],
        ['non-friends', 'Arkadaş olmayanlardan gelenleri bulanıklaştır'],
        ['off', 'Filtreleme'],
      ]} />
    </section>

    <section className={styles.card}>
      <h3>Görünürlük</h3>
      <Switch title="Görüldü bilgisi" hint="Açıkken mesajlarını okuduğunda karşı taraf mavi tik görür. Kapatırsan sen de başkalarının görüldü bilgisini göremezsin." checked={privacy.readReceipts !== false} disabled={busy} onChange={value => update({ readReceipts: value })} />
      <Switch title="Oynadığım oyunu göster" hint="Kapalıyken arkadaşların ve sunucu üyeleri oynadığın oyunu görmez." checked={privacy.showCurrentGame} disabled={busy} onChange={value => update({ showCurrentGame: value })} />
    </section>

    <section className={styles.card}>
      <div className={styles.cardHead}><h3>Etkin cihazlar</h3>{others.length > 0 && <button type="button" className={styles.danger} disabled={busy} onClick={() => revoke(null, true)}>Diğer tüm cihazlardan çıkış yap</button>}</div>
      <ul className={styles.sessions}>
        {sessions.map(session => <li key={session.id}>
          <span className={styles.deviceIcon} aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d={/Android|iOS/.test(session.device) ? 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm0 3v13h8V5H8Zm4 15.2a.8.8 0 1 0 0-1.6.8.8 0 0 0 0 1.6Z' : 'M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7v2h3v2H7v-2h3v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm1 2v9h16V6H4Z'} /></svg></span>
          <div><strong>{session.device}{session.os ? ` · ${session.os}` : ''}</strong><small>{session.current ? 'Bu cihaz' : ago(session.lastUsedAt)}{session.createdAt ? ` · İlk giriş ${new Date(session.createdAt).toLocaleDateString('tr-TR')}` : ''}</small></div>
          {!session.current && <button type="button" className={styles.secondary} disabled={busy} onClick={() => revoke(session)}>Çıkış yap</button>}
        </li>)}
      </ul>
    </section>

    <AuthorizedApps />

    <section className={styles.card}>
      <h3>Verilerin</h3>
      <div className={styles.securityRow}>
        <div><strong>Verilerimi indir</strong><small>Hesap bilgilerin, arkadaşların, sunucuların, cihazların ve uygulamaların JSON dosyası olarak iner. Parolan ve gizli anahtarların dosyada yer almaz.</small></div>
        <button type="button" className={styles.secondary} disabled={busy} onClick={download}>İndir</button>
      </div>
    </section>
  </div>
}

// Hesabına erişim izni verdiğin uygulamalar (Duckie ile giriş yap)
function AuthorizedApps() {
  const [apps, setApps] = useState(null)
  const load = () => call('/users/@me/authorized-apps').then(result => setApps(result.apps || [])).catch(() => setApps([]))
  useEffect(() => { load() }, [])
  const revoke = async app => {
    if (!await appConfirm(`${app.name} uygulamasının hesabına erişimi kaldırılacak.`, { title: 'İzin geri alınsın mı?', confirmLabel: 'İzni kaldır', danger: true })) return
    await call(`/users/@me/authorized-apps/${encodeURIComponent(app.id)}`, { method: 'DELETE' }).catch(() => {})
    load()
  }
  const scopeText = { identify: 'Kimlik', email: 'E-posta', guilds: 'Sunucular', connections: 'Bağlantılar' }
  return <section className={styles.card}>
    <h3>Yetki verdiğin uygulamalar</h3>
    {apps === null ? <p className={styles.muted}>Yükleniyor…</p> : !apps.length ? <p className={styles.muted}>Hesabına erişen bir uygulama yok.</p> : <ul className={styles.sessions}>{apps.map(app => <li key={app.id}>
      <span className={styles.deviceIcon} style={{ background: app.avatarColor, color: '#fff', overflow: 'hidden' }} aria-hidden="true">{app.avatar ? <img src={app.avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : app.name.slice(0, 1)}</span>
      <div><strong>{app.name}</strong><small>{app.scopes.map(scope => scopeText[scope] || scope).join(', ')} · {new Date(app.createdAt).toLocaleDateString('tr-TR')}</small></div>
      <button type="button" className={styles.secondary} onClick={() => revoke(app)}>İzni kaldır</button>
    </li>)}</ul>}
  </section>
}
