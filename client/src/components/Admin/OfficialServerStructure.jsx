import { useState } from 'react'

// Resmi Duckie sunucusunun kategori ve kanalları: her biri ayrı kartta, kendi ayarları ve
// kendi Kaydet/Kaldır düğmesiyle. Her işlem hemen sunucuya yazılır (onSave tüm yapıyı gönderir).
const SYSTEM_TYPES = { suggestions: 'Öneri kutusu', changelog: 'Yamalar', announcements: 'Duyurular' }

export default function OfficialServerStructure({ server, busy, onSave, styles }) {
  const [drafts, setDrafts] = useState({})
  const categories = server.categories || []
  const channels = server.channels || []
  const draftOf = item => ({ ...item, ...drafts[item.id] })
  const edit = (id, patch) => setDrafts(current => ({ ...current, [id]: { ...current[id], ...patch } }))
  const clearDraft = id => setDrafts(current => { const next = { ...current }; delete next[id]; return next })
  const save = async (next, id) => { if (await onSave(next) && id) clearDraft(id) }

  const saveCategory = category => save({ categories: categories.map(item => item.id === category.id ? draftOf(item) : item), channels }, category.id)
  const removeCategory = category => {
    if (!window.confirm(`"${category.name}" kategorisi kaldırılsın mı? İçindeki kanallar kategorisiz kalır.`)) return
    save({ categories: categories.filter(item => item.id !== category.id), channels: channels.map(channel => channel.categoryId === category.id ? { ...channel, categoryId: '' } : channel) }, category.id)
  }
  const saveChannel = channel => save({ categories, channels: channels.map(item => item.id === channel.id ? draftOf(item) : item) }, channel.id)
  const removeChannel = channel => {
    if (!window.confirm(`#${channel.name} kanalı kaldırılsın mı? Bu işlem geri alınamaz.`)) return
    save({ categories, channels: channels.filter(item => item.id !== channel.id) }, channel.id)
  }
  const addCategory = () => save({ categories: [...categories, { id: crypto.randomUUID(), name: 'Yeni kategori' }], channels })
  const addChannel = () => save({ categories, channels: [...channels, { id: crypto.randomUUID(), name: 'yeni-kanal', type: 'text', categoryId: '', everyoneCanView: true, everyoneCanSend: true, readOnly: false }] })

  const checkbox = (channel, field, label, invert = false) => {
    const value = draftOf(channel)[field]
    const checked = invert ? Boolean(value) : value !== false
    return <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}><input type="checkbox" checked={checked} onChange={event => edit(channel.id, { [field]: event.target.checked })} /> {label}</label>
  }
  const card = { display: 'grid', gap: 10, padding: 14, borderRadius: 12, border: '1px solid rgba(255,255,255,.08)', background: 'rgba(255,255,255,.03)' }
  const dirty = id => Boolean(drafts[id])

  const channelCard = channel => {
    const draft = draftOf(channel)
    const system = SYSTEM_TYPES[channel.type]
    return <article key={channel.id} style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
        <strong>#{channel.name}</strong>
        <small style={{ color: 'var(--text-muted)' }}>{system ? `Sistem kanalı · ${system}` : 'Metin kanalı'}{dirty(channel.id) ? ' · kaydedilmedi' : ''}</small>
      </div>
      <label>Kanal adı<input value={draft.name} maxLength={80} onChange={event => edit(channel.id, { name: event.target.value })} /></label>
      <label>Konu<input value={draft.topic || ''} maxLength={300} placeholder="Kanal başlığında görünen kısa açıklama" onChange={event => edit(channel.id, { topic: event.target.value })} /></label>
      <label>Kategori<select value={draft.categoryId || ''} onChange={event => edit(channel.id, { categoryId: event.target.value })}><option value="">Kategori yok</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
      {channel.type === 'text' ? <fieldset style={{ display: 'grid', gap: 6, border: 0, padding: 0, margin: 0 }}>
        <legend style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>İzinler</legend>
        {checkbox(channel, 'everyoneCanView', 'Herkes görüntüleyebilsin')}
        {checkbox(channel, 'everyoneCanSend', 'Herkes mesaj gönderebilsin')}
        {checkbox(channel, 'readOnly', 'Yalnızca yöneticiler yazabilsin', true)}
      </fieldset> : <small style={{ color: 'var(--text-muted)' }}>{channel.type === 'suggestions' ? 'Herkes öneri gönderir; öneriler yalnızca yönetime görünür.' : 'Herkes okur; içerik yönetim panelinden yayınlanır.'}</small>}
      <div className={styles.itemActions}>
        <button type="button" className={styles.primaryButton} disabled={busy || !dirty(channel.id) || !String(draft.name || '').trim()} onClick={() => saveChannel(channel)}>Kaydet</button>
        {dirty(channel.id) && <button type="button" className={styles.ghostButton} disabled={busy} onClick={() => clearDraft(channel.id)}>Vazgeç</button>}
        {!system && <button type="button" className={styles.dangerButton} disabled={busy} onClick={() => removeChannel(channel)}>Kanalı kaldır</button>}
      </div>
    </article>
  }

  const uncategorized = channels.filter(channel => !categories.some(category => category.id === channel.categoryId))
  return <div style={{ display: 'grid', gap: 18 }}>
    <div className={styles.itemActions}>
      <button type="button" className={styles.primaryButton} disabled={busy} onClick={addChannel}>Metin kanalı ekle</button>
      <button type="button" className={styles.ghostButton} disabled={busy} onClick={addCategory}>Kategori ekle</button>
    </div>
    <section style={{ display: 'grid', gap: 10 }}>
      <h3 style={{ margin: 0 }}>Kategoriler ({categories.length})</h3>
      {categories.length ? categories.map(category => {
        const draft = draftOf(category)
        return <article key={category.id} style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><strong>{category.name}</strong><small style={{ color: 'var(--text-muted)' }}>{channels.filter(channel => channel.categoryId === category.id).length} kanal{dirty(category.id) ? ' · kaydedilmedi' : ''}</small></div>
          <label>Kategori adı<input value={draft.name} maxLength={80} onChange={event => edit(category.id, { name: event.target.value })} /></label>
          <div className={styles.itemActions}>
            <button type="button" className={styles.primaryButton} disabled={busy || !dirty(category.id) || !String(draft.name || '').trim()} onClick={() => saveCategory(category)}>Kaydet</button>
            {dirty(category.id) && <button type="button" className={styles.ghostButton} disabled={busy} onClick={() => clearDraft(category.id)}>Vazgeç</button>}
            <button type="button" className={styles.dangerButton} disabled={busy} onClick={() => removeCategory(category)}>Kategoriyi kaldır</button>
          </div>
        </article>
      }) : <p style={{ color: 'var(--text-muted)', margin: 0 }}>Kategori yok.</p>}
    </section>
    <section style={{ display: 'grid', gap: 10 }}>
      <h3 style={{ margin: 0 }}>Kanallar ({channels.length})</h3>
      {categories.map(category => {
        const list = channels.filter(channel => channel.categoryId === category.id)
        return list.length ? <div key={category.id} style={{ display: 'grid', gap: 10 }}><small style={{ color: 'var(--text-muted)', letterSpacing: '.06em' }}>{category.name.toLocaleUpperCase('tr-TR')}</small>{list.map(channelCard)}</div> : null
      })}
      {uncategorized.length > 0 && <div style={{ display: 'grid', gap: 10 }}><small style={{ color: 'var(--text-muted)', letterSpacing: '.06em' }}>KATEGORİSİZ</small>{uncategorized.map(channelCard)}</div>}
    </section>
  </div>
}
