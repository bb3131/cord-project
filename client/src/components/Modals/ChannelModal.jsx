import { useState } from 'react'
import styles from './ChannelModal.module.css'

export default function ChannelModal({ mode, initialChannel, initialType = 'text', onClose, onCreate, onSave, onDelete }) {
  const [name, setName] = useState(initialChannel?.name || '')
  const [type, setType] = useState(initialChannel?.type || initialType)
  const [topic, setTopic] = useState(initialChannel?.topic || '')
  const [slowMode, setSlowMode] = useState(initialChannel?.slowMode || 'off')
  const [visibility, setVisibility] = useState(initialChannel?.visibility || 'default')
  const isSettings = mode === 'settings'

  const submit = event => {
    event.preventDefault()
    if (!name.trim()) return
    if (isSettings) onSave({ name: name.trim(), topic, slowMode, visibility })
    else onCreate({ name: name.trim(), type })
  }

  return (
    <div className={styles.overlay} onMouseDown={onClose}>
      <form className={`${styles.dialog} ${isSettings ? styles.settingsDialog : ''}`} onSubmit={submit} onMouseDown={event => event.stopPropagation()}>
        {isSettings && (
          <aside className={styles.nav}>
            <strong># {initialChannel.name}</strong>
            <span className={styles.navActive}>Genel Bakış</span>
            <span>İzinler</span>
            <span>Davetler</span>
            <span>Entegrasyonlar</span>
            <button type="button" onClick={onDelete}>Kanalı Sil</button>
          </aside>
        )}
        <div className={styles.content}>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Kapat">×</button>
          <h2>{isSettings ? 'Genel Bakış' : 'Kanal Oluştur'}</h2>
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
          <div className={styles.footer}>
            <button type="button" className={styles.cancel} onClick={onClose}>İptal</button>
            <button type="submit" className={styles.submit} disabled={!name.trim()}>{isSettings ? 'Değişiklikleri Kaydet' : 'Oluştur'}</button>
          </div>
        </div>
      </form>
    </div>
  )
}