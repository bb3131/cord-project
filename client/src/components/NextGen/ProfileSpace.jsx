import { useEffect, useState } from 'react'
import { Modal, platformCall } from '../Platform/PlatformParts'
import shared from '../Platform/PlatformParts.module.css'
import styles from './NextGen.module.css'

// Profil alanları: kullanıcının kendi düzenlediği bloklar (metin, bağlantılar, vitrin, şu an).
// Sunucu: nextGen.js (getProfileSpace, saveProfileSpace)
const BLOCK_LABELS = { text: 'Metin', links: 'Bağlantılar', showcase: 'Vitrin', now: 'Şu an' }

export function ProfileSpaceView({ userId, isMe }) {
  const [space, setSpace] = useState(null)
  const [editing, setEditing] = useState(false)
  useEffect(() => { platformCall(`/users/${encodeURIComponent(userId)}/space`).then(result => setSpace(result.space)).catch(() => setSpace(null)) }, [userId])
  if (!space) return null
  if (!space.blocks.length && !isMe) return null
  return <section className={styles.space} style={{ '--space-accent': space.accent }} aria-label="Profil alanı">
    <header><b>Profil alanı</b>{isMe && <button type="button" className={shared.ghost} onClick={() => setEditing(true)}>Düzenle</button>}</header>
    {!space.blocks.length ? <p className={shared.muted}>Profil alanın boş. Bloklar ekleyerek kendini anlat.</p> : <div className={space.layout === 'grid' ? styles.spaceGrid : styles.spaceStack}>{space.blocks.map(block => <article key={block.id} className={`${styles.spaceBlock} ${block.type === 'now' ? styles.spaceNow : ''}`}>
      {block.title && <h4>{block.title}</h4>}
      {block.body && <p>{block.body}</p>}
      {block.items.length > 0 && <ul>{block.items.map((item, index) => <li key={index}>{item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer">{item.label}</a> : item.label}</li>)}</ul>}
    </article>)}</div>}
    {editing && <ProfileSpaceEditor space={space} onClose={() => setEditing(false)} onSaved={next => { setSpace(next); setEditing(false) }} />}
  </section>
}

function ProfileSpaceEditor({ space, onClose, onSaved }) {
  const [draft, setDraft] = useState(() => ({ ...space, blocks: space.blocks.map(block => ({ ...block, itemsText: block.items.map(item => item.url ? `${item.label} | ${item.url}` : item.label).join('\n') })) }))
  const [error, setError] = useState('')
  const update = (index, patch) => setDraft(current => ({ ...current, blocks: current.blocks.map((block, position) => position === index ? { ...block, ...patch } : block) }))
  const move = (index, delta) => setDraft(current => { const blocks = [...current.blocks]; const [block] = blocks.splice(index, 1); blocks.splice(Math.max(0, Math.min(blocks.length, index + delta)), 0, block); return { ...current, blocks } })
  const save = async event => {
    event.preventDefault()
    try {
      const blocks = draft.blocks.map(({ itemsText, ...block }) => ({ ...block, items: String(itemsText || '').split('\n').map(line => line.trim()).filter(Boolean).map(line => { const [label, url] = line.split('|').map(part => part.trim()); return { label, url: url || '' } }) }))
      onSaved((await platformCall('/users/@me/space', 'PUT', { accent: draft.accent, layout: draft.layout, blocks })).space)
    } catch (reason) { setError(reason.message) }
  }
  return <Modal title="Profil alanını düzenle" onClose={onClose}>
    <form className={shared.form} onSubmit={save}>
      <div className={shared.inline}>
        <label>Vurgu rengi<input type="color" value={draft.accent} onChange={event => setDraft({ ...draft, accent: event.target.value })} /></label>
        <label>Düzen<select value={draft.layout} onChange={event => setDraft({ ...draft, layout: event.target.value })}><option value="stack">Alt alta</option><option value="grid">Izgara</option></select></label>
      </div>
      {draft.blocks.map((block, index) => <fieldset key={block.id || index} className={styles.blockEditor}>
        <legend>{index + 1}. blok</legend>
        <div className={shared.inline}>
          <label>Tür<select value={block.type} onChange={event => update(index, { type: event.target.value })}>{Object.entries(BLOCK_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Başlık<input value={block.title} maxLength={60} onChange={event => update(index, { title: event.target.value })} /></label>
        </div>
        <label>Metin<textarea rows={2} value={block.body} maxLength={1000} onChange={event => update(index, { body: event.target.value })} /></label>
        {(block.type === 'links' || block.type === 'showcase') && <label>Öğeler (her satıra "ad | https://adres")<textarea rows={3} value={block.itemsText || ''} onChange={event => update(index, { itemsText: event.target.value })} /></label>}
        <div className={shared.actionsLeft}><button type="button" className={shared.ghost} onClick={() => move(index, -1)} disabled={!index}>Yukarı</button><button type="button" className={shared.ghost} onClick={() => move(index, 1)} disabled={index === draft.blocks.length - 1}>Aşağı</button><button type="button" className={shared.ghost} onClick={() => setDraft({ ...draft, blocks: draft.blocks.filter((_, position) => position !== index) })}>Kaldır</button></div>
      </fieldset>)}
      {draft.blocks.length < 8 && <button type="button" className={shared.ghost} onClick={() => setDraft({ ...draft, blocks: [...draft.blocks, { id: `b${Date.now()}`, type: 'text', title: '', body: '', items: [], itemsText: '' }] })}>Blok ekle</button>}
      {error && <p className={shared.errorBox} role="alert">{error}</p>}
      <div className={shared.actions}><button type="button" className={shared.ghost} onClick={onClose}>Vazgeç</button><button type="submit" className={shared.primary}>Kaydet</button></div>
    </form>
  </Modal>
}
