import { useState } from 'react'
import styles from './ChannelModal.module.css'

export default function ChannelModal({ mode, initialChannel, initialType = 'text', initialCategories = [], initialCategoryId = '', server, onClose, onCreate, onSave, onDelete }) {
  const [name, setName] = useState(initialChannel?.name || '')
  const [type, setType] = useState(initialChannel?.type || initialType)
  const [topic, setTopic] = useState(initialChannel?.topic || '')
  const [slowMode, setSlowMode] = useState(initialChannel?.slowMode || 'off')
  const [visibility, setVisibility] = useState(initialChannel?.visibility || 'default')
  const [categoryId, setCategoryId] = useState(initialChannel?.categoryId || initialCategoryId || '')
  const [tab, setTab] = useState('overview')
  const isSettings = mode === 'settings'

  const submit = event => {
    event.preventDefault()
    if (!name.trim()) return
    if (isSettings) onSave({ name: name.trim(), topic, slowMode, visibility, categoryId })
    else onCreate({ name: name.trim(), type, categoryId })
  }

  return (
    <div className={styles.overlay} onMouseDown={onClose}>
      <form className={`${styles.dialog} ${isSettings ? styles.settingsDialog : ''}`} onSubmit={submit} onMouseDown={event => event.stopPropagation()}>
        {isSettings && (
          <aside className={styles.nav}>
            <strong># {initialChannel.name}</strong>
            {[['overview','Genel Bakış'],['permissions','İzinler'],['invites','Davetler'],['integrations','Entegrasyonlar']].map(([id,label]) => <button type="button" key={id} className={tab === id ? styles.navActive : ''} onClick={() => setTab(id)}>{label}</button>)}
            <button type="button" onClick={onDelete}>Kanalı Sil</button>
          </aside>
        )}
        <div className={styles.content}>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Kapat">×</button>
          <h2>{isSettings ? ({ overview: 'Genel Bakış', permissions: 'Kanal İzinleri', invites: 'Kanal Davetleri', integrations: 'Kanal Entegrasyonları' }[tab]) : 'Kanal Oluştur'}</h2>
          {isSettings && tab === 'permissions' && <section className={styles.infoPage}><p>Kanal erişimi sunucu rollerindeki izinlere göre belirlenir.</p>{(server?.roles || []).map(role => <article className={styles.infoRow} key={role.id}><span className={styles.roleDot} style={{ background: role.color || 'var(--accent)' }} /><strong>{role.name}</strong><small>{(role.permissions || []).length ? role.permissions.join(' · ') : 'Özel kanal izni yok'}</small></article>)}</section>}
          {isSettings && tab === 'invites' && <section className={styles.infoPage}><p>Bu kanala ait davetler</p>{(initialChannel.invites || []).length ? initialChannel.invites.map(invite => <article className={styles.infoRow} key={invite.code}><strong>{invite.code}</strong><small>{invite.expiresAt ? `Bitiş: ${new Date(invite.expiresAt).toLocaleString('tr-TR')}` : 'Süresiz'}</small></article>) : <div className={styles.emptyPage}>Henüz bu kanala özel davet yok. Sunucu davet bağlantıları sunucu menüsünden yönetilir.</div>}</section>}
          {isSettings && tab === 'integrations' && <section className={styles.infoPage}><p>Bu kanala bağlı uygulamalar ve webhook’lar</p>{(initialChannel.integrations || []).length ? initialChannel.integrations.map(item => <article className={styles.infoRow} key={item.id || item.name}><strong>{item.name}</strong><small>{item.type || 'Kanal bağlantısı'}</small></article>) : <div className={styles.emptyPage}>Bu kanala bağlı entegrasyon bulunmuyor. Sunucu webhook’ları sunucu ayarları içindeki Entegrasyonlar bölümünde yönetilir.</div>}</section>}
          {(!isSettings || tab === 'overview') && <>
          <label className={styles.label} htmlFor="channel-name">Kanal Adı</label>
          <input id="channel-name" className={styles.input} value={name} onChange={event => setName(event.target.value)} maxLength={50} autoFocus />
          {!isSettings && (
            <>
              <label className={styles.label} htmlFor="channel-type">Kanal Türü</label>
              <select id="channel-type" className={styles.input} value={type} onChange={event => setType(event.target.value)}>
                <option value="text"># Metin Kanalı</option>
                <option value="voice">◖ Ses Kanalı</option>
              </select>
            </>
          )}
          {initialCategories.length > 0 && <>
            <label className={styles.label} htmlFor="channel-category">Kategori</label>
            <select id="channel-category" className={styles.input} value={categoryId} onChange={event => setCategoryId(event.target.value)}>
              <option value="">Kategorisiz</option>
              {initialCategories.map(category => <option value={category.id} key={category.id}>{category.name}</option>)}
            </select>
          </>}
          {isSettings && (
            <>
              <label className={styles.label} htmlFor="channel-topic">Kanal Başlığı</label>
              <textarea id="channel-topic" className={styles.textarea} value={topic} onChange={event => setTopic(event.target.value)} maxLength={1024} placeholder="Bu kanalın nasıl kullanılacağını anlat." />
              <label className={styles.label} htmlFor="slow-mode">Yavaş Mod</label>
              <select id="slow-mode" className={styles.input} value={slowMode} onChange={event => setSlowMode(event.target.value)}>
                <option value="off">Kapalı</option>
                <option value="5">5 saniye</option>
                <option value="10">10 saniye</option>
                <option value="30">30 saniye</option>
                <option value="60">1 dakika</option>
              </select>
              <fieldset className={styles.visibility}>
                <legend>İçerik Görünürlüğü</legend>
                <label><input type="radio" name="visibility" value="default" checked={visibility === 'default'} onChange={() => setVisibility('default')} /> Varsayılan</label>
                <label><input type="radio" name="visibility" value="spoiler" checked={visibility === 'spoiler'} onChange={() => setVisibility('spoiler')} /> Spoiler Kanalı</label>
                <label><input type="radio" name="visibility" value="age" checked={visibility === 'age'} onChange={() => setVisibility('age')} /> Yaş Sınırlı Kanal</label>
              </fieldset>
            </>
          )}
          </>}
          <div className={styles.footer}>
            <button type="button" className={styles.cancel} onClick={onClose}>İptal</button>
            {(!isSettings || tab === 'overview') && <button type="submit" className={styles.submit} disabled={!name.trim()}>{isSettings ? 'Değişiklikleri Kaydet' : 'Oluştur'}</button>}
          </div>
        </div>
      </form>
    </div>
  )
}
