import { appAlert, appConfirm, appPrompt } from '../utils/appDialog'
import { useEffect, useState } from 'react'
import { badgeImageUrl } from '../utils/badgeImage'
import styles from './BadgeManagement.module.css'
import { apiUrl } from '../utils/api'

const API = apiUrl('')

export default function BadgeManagement({ token, users, onSaved }) {
  const [catalog, setCatalog] = useState([])
  const [selectedUser, setSelectedUser] = useState('')
  const [badges, setBadges] = useState([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [badgeName, setBadgeName] = useState('')
  const [badgeFile, setBadgeFile] = useState(null)
  const user = users.find(item => item.id === selectedUser)

  useEffect(() => {
    let active = true
    fetch(`${API}/api/badges`, { cache: 'no-store' }).then(response => response.ok ? response.json() : Promise.reject())
      .then(data => { if (active) setCatalog(Array.isArray(data.badges) ? data.badges : []) })
      .catch(() => { if (active) setMessage('Rozet kataloğu yüklenemedi.') })
    return () => { active = false }
  }, [])

  useEffect(() => setBadges(user?.badges || []), [selectedUser, user?.badges])

  const toggle = id => setBadges(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])
  const save = async () => {
    if (!user) return
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch(`${API}/api/admin/users/${encodeURIComponent(user.id)}/badges`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ badges }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'Rozetler kaydedilemedi.')
      setBadges(result.user?.badges || [])
      setMessage('Rozetler kaydedildi.')
      onSaved?.(user.id, result.user?.badges || [])
    } catch (error) {
      setMessage(error.message || 'Rozetler kaydedilemedi.')
    } finally {
      setBusy(false)
    }
  }

  const uploadBadge = async event => {
    event.preventDefault()
    if (!badgeName.trim() || !badgeFile) return
    const form = event.currentTarget
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`${API}/api/admin/badges`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': badgeFile.type, 'X-Badge-Name': encodeURIComponent(badgeName.trim()) },
        body: badgeFile,
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'Rozet eklenemedi.')
      setCatalog(Array.isArray(result.badges) ? result.badges : current => [...current, result.badge])
      setBadgeName(''); setBadgeFile(null)
      form.reset()
      setMessage('Rozet kataloğa eklendi. Artık üyelere atanabilir.')
    } catch (error) { setMessage(error.message || 'Rozet eklenemedi.') }
    finally { setBusy(false) }
  }

  const deleteBadge = async badge => {
    if (!await appConfirm(`“${badge.name}” rozeti katalogdan kaldırılsın mı?`)) return
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`${API}/api/admin/badges/${encodeURIComponent(badge.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'Rozet kaldırılamadı.')
      setCatalog(Array.isArray(result.badges) ? result.badges : current => current.filter(item => item.id !== badge.id))
      setMessage('Rozet katalogdan kaldırıldı.')
    } catch (error) { setMessage(error.message || 'Rozet kaldırılamadı.') }
    finally { setBusy(false) }
  }

  return <section className={styles.panel}>
    <header><div><span>ROZET KOLEKSİYONU</span><h2>Üyelere rozet ata</h2><p>Rozetler herkese açık profillerde ve Duckie’de görünür. Atama işlemini yalnızca yöneticiler yapabilir.</p></div>
      <label>Üye<select value={selectedUser} onChange={event => setSelectedUser(event.target.value)}><option value="">Üye seç</option>{users.map(item => <option key={item.id} value={item.id}>{item.displayName || item.username} · @{item.username}</option>)}</select></label>
    </header>
    <section className={styles.catalogAdmin}>
      <div><h3>Rozet kataloğu</h3><p>Rozet görsellerini ekle, katalogdan kaldır ve üyelere ata.</p></div>
      <form className={styles.upload} onSubmit={uploadBadge}>
        <label>Rozet adı<input value={badgeName} onChange={event => setBadgeName(event.target.value)} maxLength={80} placeholder="Örn. Topluluk Destekçisi" required /></label>
        <label>PNG veya WebP görseli<input type="file" accept="image/png,image/webp" onChange={event => setBadgeFile(event.target.files?.[0] || null)} required /></label>
        <button className={styles.save} type="submit" disabled={busy || !badgeFile}>Rozet ekle</button>
      </form>
      <div className={styles.catalog}>{catalog.map(badge => <article className={styles.catalogBadge} key={badge.id}>
        <img src={badgeImageUrl(badge.image, badge.id)} alt="" /><span>{badge.name}</span>
        {!['duckie-admin','early-supporter','duckie-official','creator','verified-bot-developer'].includes(badge.id) && <button type="button" disabled={busy} onClick={() => deleteBadge(badge)}>Kaldır</button>}
      </article>)}</div>
    </section>
    {user && <>
      <div className={styles.user}><strong>{user.displayName || user.username}</strong><span>@{user.username} · {user.email || 'E-posta yok'}</span></div>
      <div className={styles.catalog}>{catalog.map(badge => <label className={styles.badge} key={badge.id}>
        <input type="checkbox" checked={badges.includes(badge.id)} onChange={() => toggle(badge.id)} />
        <img src={badgeImageUrl(badge.image, badge.id)} alt="" /><span>{badge.name}</span>
      </label>)}</div>
      <button className={styles.save} type="button" disabled={busy} onClick={save}>{busy ? 'Kaydediliyor…' : 'Rozetleri kaydet'}</button>
    </>}
    {!user && <p className={styles.empty}>Düzenlemek için listeden bir üye seç.</p>}
    {message && <p className={styles.message} role="status">{message}</p>}
  </section>
}
