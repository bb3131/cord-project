import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import useStore from '../../store/useStore'
import MessageAttachment from '../MessageAttachment'
import styles from './BotMessageParts.module.css'

// Bot mesajlarının zengin parçaları ve uygulama etkileşimleri (sunucu: server/src/botPlatform.js)
// Sunucu kanalında ve botla DM'de çalışır. Bileşen V2 (container, section, text_display, media_gallery,
// thumbnail, file, separator), tüm seçim menüleri, premium düğme ve modal içi menüler burada çizilir.

async function api(path, method = 'GET', body) {
  const response = await fetch(apiUrl(path), { method, headers: { Authorization: `Bearer ${getAuthToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'Uygulama isteği başarısız oldu.')
  return result
}
export const sendInteraction = body => api('/api/interactions', 'POST', body)

// Uygulamayla ilgili kısa hata bildirimi (sohbet ekranı gösterir)
const notify = message => window.dispatchEvent(new CustomEvent('duckie:interaction-failed', { detail: { message } }))

export function InteractionHeader({ message }) {
  if (!message.interaction?.name) return null
  return <div className={styles.interaction}><span>{message.interaction.user?.displayName}</span> <b>/{message.interaction.name}</b> kullandı</div>
}

export function EphemeralNote({ message }) {
  if (!message.ephemeral) return null
  return <div className={styles.ephemeral}>Bu mesajı yalnızca sen görebilirsin</div>
}

export function LoadingResponse({ message }) {
  if (!message.loading) return null
  return <div className={styles.loading} aria-live="polite"><span className={styles.dots}><i /><i /><i /></span>{message.author?.displayName || 'Uygulama'} düşünüyor…</div>
}

const safeUrl = value => typeof value === 'string' && /^https:\/\//.test(value) ? value : null

export function MessageEmbeds({ embeds, message }) {
  if (!embeds?.length || message?.flags?.includes('suppressEmbeds')) return null
  return <div className={styles.embeds}>{embeds.map((embed, index) => (
    <article key={index} className={styles.embed} style={{ '--embed-color': embed.color || 'var(--border-strong)' }}>
      <div className={styles.embedBody}>
        {embed.author?.name && <div className={styles.embedAuthor}>{safeUrl(embed.author.iconUrl) && <img src={embed.author.iconUrl} alt="" />}{safeUrl(embed.author.url) ? <a href={embed.author.url} target="_blank" rel="noreferrer">{embed.author.name}</a> : <span>{embed.author.name}</span>}</div>}
        {embed.title && (safeUrl(embed.url) ? <a className={styles.embedTitle} href={embed.url} target="_blank" rel="noreferrer">{embed.title}</a> : <strong className={styles.embedTitle}>{embed.title}</strong>)}
        {embed.description && <p className={styles.embedDescription}>{embed.description}</p>}
        {embed.fields?.length > 0 && <div className={styles.embedFields}>{embed.fields.map((field, fieldIndex) => <div key={fieldIndex} className={field.inline ? styles.inlineField : styles.field}><b>{field.name}</b><span>{field.value}</span></div>)}</div>}
        {safeUrl(embed.image?.url) && <img className={styles.embedImage} src={embed.image.url} alt="" loading="lazy" />}
        {(embed.footer?.text || embed.timestamp) && <footer className={styles.embedFooter}>{safeUrl(embed.footer?.iconUrl) && <img src={embed.footer.iconUrl} alt="" />}{embed.footer?.text}{embed.footer?.text && embed.timestamp ? ' • ' : ''}{embed.timestamp ? new Date(embed.timestamp).toLocaleString('tr-TR') : ''}</footer>}
      </div>
      {safeUrl(embed.thumbnail?.url) && <img className={styles.embedThumb} src={embed.thumbnail.url} alt="" loading="lazy" />}
    </article>
  ))}</div>
}

// Çıkartma, yönlendirilmiş mesaj, sesli mesaj etiketi ve sesli okuma (tts)
export function MessageExtras({ message }) {
  const spoken = useRef(false)
  useEffect(() => {
    // Sesli okuma yalnızca yeni gelen mesajda bir kez yapılır
    if (!message.tts || spoken.current || typeof window.speechSynthesis === 'undefined') return
    spoken.current = true
    if (Date.now() - Date.parse(message.timestamp || 0) > 15_000 || !message.content) return
    const utterance = new SpeechSynthesisUtterance(`${message.author?.displayName || ''}: ${message.content}`.slice(0, 400))
    utterance.lang = 'tr-TR'
    window.speechSynthesis.speak(utterance)
  }, [message])
  return <>
    {message.forwarded && <blockquote className={styles.forwarded}>
      <small><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M14 5l7 7-7 7v-4c-5 0-8.5 1.6-11 5 1-5 4-10 11-11V5Z" /></svg> İletildi · {message.forwarded.author?.displayName}</small>
      {message.forwarded.content && <p>{message.forwarded.content}</p>}
      <MessageEmbeds embeds={message.forwarded.embeds} />
      {(message.forwarded.attachments || []).map(attachment => <MessageAttachment key={attachment.id} attachment={attachment} />)}
    </blockquote>}
    {message.stickers?.length > 0 && <div className={styles.stickers}>{message.stickers.map(sticker => sticker.image ? <img key={sticker.id} src={sticker.image} alt={sticker.name} title={sticker.name} /> : <span key={sticker.id}>{sticker.name}</span>)}</div>}
    {message.voiceMessage && <div className={styles.voiceNote}>Sesli mesaj · {Math.round(message.voiceMessage.durationSecs || 0)} sn</div>}
    {message.tts && <span className={styles.ttsTag} title="Bu mesaj sesli okundu">sesli okuma</span>}
  </>
}

// Premium düğme: uygulamanın mağaza ürününü DuckCoin ile satın alma
function PremiumButton({ appId, skuId, disabled }) {
  const [store, setStore] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api(`/api/applications/${encodeURIComponent(appId)}/store`).then(setStore).catch(() => setStore({ skus: [], entitlements: [] })) }, [appId])
  const sku = store?.skus?.find(item => item.id === skuId)
  const owned = store?.entitlements?.some(item => item.skuId === skuId && item.active)
  const buy = async () => {
    if (!sku || !window.confirm(`${sku.name} ürününü ${sku.price} DuckCoin karşılığında satın almak istiyor musun?`)) return
    setBusy(true)
    try { await api(`/api/applications/${encodeURIComponent(appId)}/skus/${encodeURIComponent(skuId)}/purchase`, 'POST'); setStore(await api(`/api/applications/${encodeURIComponent(appId)}/store`)) }
    catch (error) { notify(error.message) } finally { setBusy(false) }
  }
  return <button type="button" className={`${styles.button} ${styles.premium}`} disabled={disabled || busy || !sku || owned} onClick={buy}>
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M12 2l3 6 6 .9-4.5 4.3 1 6.3L12 16.8 6.5 19.5l1-6.3L3 8.9 9 8l3-6Z" /></svg>
    {!store ? 'Yükleniyor…' : !sku ? 'Ürün yok' : owned ? `${sku.name} · sahipsin` : `${sku.name} · ${sku.price} DuckCoin`}
  </button>
}

// Seçim menüsü seçenekleri: sunucu kanalında üye/rol/kanal listesi, DM'de yalnızca sen ve bot
function selectOptions(component, server, dmPeople) {
  if (component.type === 'select') return component.options.map(option => [option.value, option.label, option.description])
  const people = dmPeople || (server?.members || []).map(member => [String(member.id), member.displayName || member.username])
  const roles = (server?.roles || []).filter(role => role.name !== '@everyone').map(role => [String(role.id), `@${role.name}`])
  if (component.type === 'user_select') return people
  if (component.type === 'role_select') return roles
  if (component.type === 'mentionable_select') return [...people, ...roles]
  return (server?.channels || []).filter(channel => !component.channelTypes?.length || component.channelTypes.includes(channel.type)).map(channel => [String(channel.id), `#${channel.name}`])
}

// Düğmeler, seçim menüleri ve Bileşen V2 düzeni. dmUserId verilirse etkileşim botla DM bağlamında gider.
export function MessageComponents({ message, server, channelId, dmUserId }) {
  const [busy, setBusy] = useState('')
  const me = useStore(state => state.me)
  if (!message.components?.length || message.ephemeral && message.loading) return null
  const appId = message.interaction?.applicationId || message.author?.id
  const dmPeople = dmUserId ? [[String(me?.id), me?.displayName || me?.username || 'Sen'], [String(dmUserId), message.author?.displayName || 'Uygulama']] : null
  const fire = async (customId, values) => {
    setBusy(customId)
    const target = dmUserId ? { context: 'bot_dm', dmUserId } : { serverId: server.id, channelId }
    try { await sendInteraction({ type: 'component', ...target, messageId: message.id, customId, ...(values ? { values } : {}) }) }
    catch (error) { notify(error.message) }
    finally { setTimeout(() => setBusy(''), 600) }
  }
  const renderButton = component => {
    const label = <>{component.emoji && <span aria-hidden="true">{component.emoji}</span>}{component.label}</>
    if (component.style === 'premium') return <PremiumButton key={`sku-${component.skuId}`} appId={appId} skuId={component.skuId} disabled={component.disabled} />
    if (component.style === 'link') return <a key={component.url} className={`${styles.button} ${styles.secondary}`} href={safeUrl(component.url) || undefined} target="_blank" rel="noreferrer" aria-disabled={component.disabled}>{label}<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M14 3h7v7h-2V6.4l-8.3 8.3-1.4-1.4L17.6 5H14V3ZM5 5h6v2H7v10h10v-4h2v6H5V5Z" /></svg></a>
    return <button key={component.customId} type="button" className={`${styles.button} ${styles[component.style] || styles.secondary}`} disabled={component.disabled || busy === component.customId || message.pending} onClick={() => fire(component.customId)}>{label}</button>
  }
  const renderRow = (row, key) => <div key={key} className={styles.row}>{row.components.map(component => component.type === 'button' ? renderButton(component) : <SelectMenu key={component.customId} component={component} options={selectOptions(component, server, dmPeople)} disabled={component.disabled || busy === component.customId} onSubmit={values => fire(component.customId, values)} />)}</div>
  if (message.flags?.includes('componentsV2')) return <div className={styles.components}>{message.components.map((item, index) => <V2Node key={index} item={item} renderRow={renderRow} renderButton={renderButton} />)}</div>
  return <div className={styles.components}>{message.components.map((row, rowIndex) => renderRow(row, rowIndex))}</div>
}

// Basit biçimlendirme: # başlık, **kalın**, satır sonları
function V2Text({ content }) {
  return <div className={styles.textDisplay}>{String(content).split('\n').map((line, index) => {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    const parts = (heading ? heading[2] : line).split(/(\*\*[^*]+\*\*)/g).map((part, partIndex) => /^\*\*[^*]+\*\*$/.test(part) ? <b key={partIndex}>{part.slice(2, -2)}</b> : part)
    if (heading) return <strong key={index} className={styles[`h${heading[1].length}`]}>{parts}</strong>
    return <span key={index}>{parts}{'\n'}</span>
  })}</div>
}
const mediaSrc = media => safeUrl(media?.url) || null
function V2Node({ item, renderRow, renderButton }) {
  if (item.type === 'text_display') return <V2Text content={item.content} />
  if (item.type === 'separator') return <hr className={item.divider ? styles.separator : styles.spacer} data-spacing={item.spacing} />
  if (item.type === 'row') return renderRow(item, 'row')
  if (item.type === 'thumbnail') return mediaSrc(item.media) ? <img className={`${styles.thumbnail} ${item.spoiler ? styles.spoiler : ''}`} src={mediaSrc(item.media)} alt={item.description || ''} loading="lazy" /> : null
  if (item.type === 'media_gallery') return <div className={styles.gallery} data-count={Math.min(item.items.length, 4)}>{item.items.map((entry, index) => mediaSrc(entry.media) && <img key={index} className={entry.spoiler ? styles.spoiler : ''} src={mediaSrc(entry.media)} alt={entry.description || ''} loading="lazy" />)}</div>
  if (item.type === 'file') return mediaSrc(item.file) ? <a className={styles.fileCard} href={mediaSrc(item.file)} target="_blank" rel="noreferrer">{item.name || 'Dosya'}</a> : null
  if (item.type === 'section') return <div className={styles.section}>
    <div>{item.components.map((part, index) => <V2Text key={index} content={part.content} />)}</div>
    {item.accessory?.type === 'button' ? renderButton(item.accessory) : item.accessory && <V2Node item={item.accessory} renderRow={renderRow} renderButton={renderButton} />}
  </div>
  if (item.type === 'container') return <div className={`${styles.container} ${item.spoiler ? styles.spoiler : ''}`} style={{ '--embed-color': item.accentColor || 'var(--border-strong)' }}>{item.components.map((child, index) => <V2Node key={index} item={child} renderRow={renderRow} renderButton={renderButton} />)}</div>
  return null
}

function SelectMenu({ component, options, disabled, onSubmit }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(() => component.type === 'select' ? (component.options || []).filter(option => option.default).map(option => option.value) : (component.defaultValues || []).map(value => String(value.id)))
  const multi = (component.maxValues || 1) > 1
  const toggle = value => {
    if (!multi) { setPicked([value]); setOpen(false); onSubmit([value]); return }
    setPicked(current => current.includes(value) ? current.filter(item => item !== value) : current.length >= component.maxValues ? current : [...current, value])
  }
  const labels = options.filter(([value]) => picked.includes(value)).map(([, label]) => label)
  return <div className={styles.select}>
    <button type="button" className={styles.selectTrigger} disabled={disabled} aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <span>{labels.length ? labels.join(', ') : component.placeholder || 'Bir seçenek seç'}</span>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M7 10l5 5 5-5H7Z" /></svg>
    </button>
    {open && <div className={styles.selectMenu} role="listbox" aria-multiselectable={multi}>
      {options.map(([value, label, description]) => <button key={value} type="button" role="option" aria-selected={picked.includes(value)} className={picked.includes(value) ? styles.optionPicked : ''} onClick={() => toggle(value)}><strong>{label}</strong>{description && <small>{description}</small>}</button>)}
      {multi && <div className={styles.selectActions}><span>{picked.length} / {component.maxValues}</span><button type="button" disabled={picked.length < (component.minValues ?? 1)} onClick={() => { setOpen(false); onSubmit(picked) }}>Gönder</button></div>}
    </div>}
  </div>
}

// Kanalda (veya botla DM'de) kullanılabilen uygulama komutları
export function useChannelCommands(serverId, channelId, dmUserId) {
  const [commands, setCommands] = useState([])
  const load = useCallback(() => {
    const path = dmUserId ? `/users/@me/dms/${encodeURIComponent(dmUserId)}/commands` : serverId && channelId ? `/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}/commands` : ''
    if (!path) return
    api(path).then(result => setCommands(result.commands || [])).catch(() => setCommands([]))
  }, [serverId, channelId, dmUserId])
  useEffect(() => { setCommands([]); load() }, [load])
  useEffect(() => {
    const onChange = event => { if (!event.detail?.serverId || String(event.detail.serverId) === String(serverId) || String(event.detail.applicationId) === String(dmUserId)) load() }
    window.addEventListener('duckie:commands-changed', onChange)
    return () => window.removeEventListener('duckie:commands-changed', onChange)
  }, [load, serverId, dmUserId])
  return commands
}

// Komutun yaprak seçenekleri ve (varsa) alt komut yolu
const subcommandsOf = command => (command.options || []).filter(option => option.type === 'subcommand' || option.type === 'subcommand_group')

// "/komut [grup] [altkomut] ad:değer ad2:çok kelimeli değer" biçimini seçeneklere çevirir
export function parseSlashInput(text, commands) {
  const match = /^\/(\S+)\s*([\s\S]*)$/.exec(text.trim())
  if (!match) return null
  const command = commands.find(item => item.type === 'chat' && item.name === match[1].toLocaleLowerCase('tr-TR'))
  if (!command) return { error: `"/${match[1]}" adında bir komut yok.` }
  let rest = match[2]
  let level = command.options || []
  let subcommandGroup, subcommand
  for (const kind of ['subcommand_group', 'subcommand']) {
    const choices = level.filter(option => option.type === kind)
    if (!choices.length) continue
    const word = /^(\S+)\s*/.exec(rest)
    const picked = word && choices.find(option => option.name === word[1].toLocaleLowerCase('tr-TR'))
    if (!picked) return { known: true, error: `/${command.name} için bir ${kind === 'subcommand_group' ? 'grup' : 'alt komut'} yaz: ${choices.map(option => option.name).join(', ')}` }
    if (kind === 'subcommand_group') subcommandGroup = picked.name; else subcommand = picked.name
    rest = rest.slice(word[0].length)
    level = picked.options || []
  }
  const names = level.map(option => option.name)
  const options = []
  if (names.length) {
    const pattern = new RegExp(`(?:^|\\s)(${names.map(name => name.replace(/[-]/g, '\\-')).join('|')}):`, 'g')
    const marks = [...rest.matchAll(pattern)]
    marks.forEach((mark, index) => {
      const start = mark.index + mark[0].length
      const end = index + 1 < marks.length ? marks[index + 1].index : rest.length
      const option = level.find(item => item.name === mark[1])
      let value = rest.slice(start, end).trim()
      if (['user', 'mentionable'].includes(option.type)) value = value.replace(/^<@!?|>$/g, '')
      if (option.type === 'channel') value = value.replace(/^<#|>$/g, '')
      if (option.type === 'role') value = value.replace(/^<@&|>$/g, '')
      if (option.choices?.length) value = (option.choices.find(choice => String(choice.name).toLocaleLowerCase('tr-TR') === value.toLocaleLowerCase('tr-TR')) || { value }).value
      options.push({ name: option.name, value })
    })
    // Tek seçenekli komutta "ad:" yazmadan da değer verilebilir
    if (!marks.length && level.length === 1 && level[0].type !== 'attachment' && rest.trim()) options.push({ name: level[0].name, value: rest.trim() })
  }
  // Ek seçeneği: yazma alanındaki ilk dosya kullanılır (çağıran yükler)
  const attachmentOption = level.find(option => option.type === 'attachment')
  return { command, options, subcommandGroup, subcommand, attachmentOption }
}

// Yazma alanının üstünde komut önerileri ve seçenek ipuçları
export function SlashSuggestions({ input, commands, onPick }) {
  const query = /^\/(\S*)$/.exec(input)?.[1]?.toLocaleLowerCase('tr-TR')
  const active = useMemo(() => {
    const name = /^\/(\S+)\s/.exec(input)?.[1]?.toLocaleLowerCase('tr-TR')
    return name ? commands.find(item => item.type === 'chat' && item.name === name) : null
  }, [input, commands])
  if (active) {
    // Alt komutlu komutta yazılan yola göre seçenekleri göster
    const words = input.trim().split(/\s+/).slice(1)
    let level = active.options || []
    for (const word of words) { const next = level.find(option => option.type.startsWith('subcommand') && option.name === word.toLocaleLowerCase('tr-TR')); if (!next) break; level = next.options || [] }
    const nested = subcommandsOf({ options: level })
    return <div className={styles.slash} role="note">
      <div className={styles.slashHead}><b>/{active.name}</b><span>{active.description}</span><small>{active.application.name}</small></div>
      {nested.length > 0 && <div className={styles.slashOptions}>{nested.map(option => <span key={option.name} title={option.description}>{option.name}</span>)}</div>}
      {!nested.length && level.length > 0 && <div className={styles.slashOptions}>{level.map(option => <span key={option.name} className={option.required ? styles.required : ''} title={option.description}>{option.name}:{option.choices?.length ? option.choices.map(choice => choice.name).join(' | ') : option.type === 'user' ? '@üye' : option.type === 'attachment' ? 'dosya ekle' : option.type}</span>)}</div>}
    </div>
  }
  if (query === undefined) return null
  const list = commands.filter(item => item.type === 'chat' && item.name.startsWith(query)).slice(0, 8)
  if (!list.length) return null
  return <div className={styles.slash} role="listbox" aria-label="Uygulama komutları">
    {list.map(command => <button key={command.id} type="button" role="option" className={styles.slashItem} onMouseDown={event => { event.preventDefault(); onPick(command) }}>
      <span className={styles.slashIcon} style={{ background: command.application.avatarColor }}>{command.application.avatar ? <img src={command.application.avatar} alt="" /> : command.application.name.slice(0, 1)}</span>
      <span><b>/{command.name}</b> {subcommandsOf(command).length ? subcommandsOf(command).map(option => <i key={option.name}>{option.name}</i>) : command.options?.map(option => <i key={option.name} className={option.required ? styles.required : ''}>{option.name}</i>)}<small>{command.description}</small></span>
      <em>{command.installation === 'user' ? `${command.application.name} · senin uygulaman` : command.application.name}</em>
    </button>)}
  </div>
}

// Botun açtığı form penceresi: metin alanları, seçim menüleri ve bilgi metinleri
export function InteractionModalHost() {
  const [modal, setModal] = useState(null)
  const [values, setValues] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const servers = useStore(state => state.servers)
  const me = useStore(state => state.me)
  useEffect(() => {
    const open = event => {
      setModal(event.detail)
      setValues(Object.fromEntries((event.detail?.modal?.components || []).filter(field => field.customId).map(field => [field.customId, field.type === 'text_input' || !field.type ? field.value || '' : (field.defaultValues || []).map(value => String(value.id))])))
      setError('')
    }
    window.addEventListener('duckie:interaction-modal', open)
    return () => window.removeEventListener('duckie:interaction-modal', open)
  }, [])
  if (!modal) return null
  const server = servers?.find(item => String(item.id) === String(modal.serverId))
  const dmPeople = modal.context === 'bot_dm' ? [[String(me?.id), me?.displayName || 'Sen'], [String(modal.dmUserId), 'Uygulama']] : null
  const submit = async event => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const target = modal.context === 'bot_dm' ? { context: 'bot_dm', dmUserId: modal.dmUserId } : { serverId: modal.serverId, channelId: modal.channelId }
      await sendInteraction({ type: 'modal_submit', ...target, interactionId: modal.interactionId, fields: Object.entries(values).map(([customId, value]) => Array.isArray(value) ? { customId, values: value } : { customId, value }) })
      setModal(null)
    } catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }
  const set = (id, value) => setValues(current => ({ ...current, [id]: value }))
  return createPortal(<div className={styles.backdrop} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null) }}>
    <form className={styles.modal} role="dialog" aria-modal="true" aria-label={modal.modal.title} onSubmit={submit}>
      <h2>{modal.modal.title}</h2>
      {modal.modal.components.map((field, index) => {
        if (field.type === 'text_display') return <p key={`text-${index}`} className={styles.modalText}>{field.content}</p>
        const head = <span>{field.label}{field.required !== false && <b aria-hidden="true" className={styles.requiredMark}> *</b>}</span>
        if (field.type && field.type !== 'text_input') {
          const options = selectOptions(field, server, dmPeople)
          const multi = (field.maxValues || 1) > 1
          return <label key={field.customId}>{head}{field.description && <small className={styles.fieldHint}>{field.description}</small>}
            <select multiple={multi} required={field.required !== false} value={multi ? values[field.customId] || [] : (values[field.customId] || [])[0] || ''} onChange={event => set(field.customId, multi ? [...event.target.selectedOptions].map(option => option.value).slice(0, field.maxValues) : event.target.value ? [event.target.value] : [])}>
              {!multi && <option value="">{field.placeholder || 'Bir seçenek seç'}</option>}
              {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        }
        return <label key={field.customId}>{head}{field.description && <small className={styles.fieldHint}>{field.description}</small>}
          {field.style === 'paragraph'
            ? <textarea rows={4} value={values[field.customId] || ''} placeholder={field.placeholder} minLength={field.minLength || undefined} maxLength={field.maxLength} required={field.required} onChange={event => set(field.customId, event.target.value)} />
            : <input value={values[field.customId] || ''} placeholder={field.placeholder} minLength={field.minLength || undefined} maxLength={field.maxLength} required={field.required} onChange={event => set(field.customId, event.target.value)} />}
        </label>
      })}
      {error && <p className={styles.modalError} role="alert">{error}</p>}
      <div className={styles.modalActions}><button type="button" onClick={() => setModal(null)}>İptal</button><button type="submit" className={styles.primary} disabled={busy}>Gönder</button></div>
    </form>
  </div>, document.body)
}
