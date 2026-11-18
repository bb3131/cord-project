// Bot mesajlarındaki zengin içerik: embed'ler ve etkileşimli bileşenler (düğme, seçim menüsü).
// İstemciden gelen her alan sınırlarına göre temizlenir; geçersiz yapı açıklayıcı hata verir.
// Sınırlar Discord ile aynıdır.

const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max) : ''
const url = value => typeof value === 'string' && /^https:\/\/[^\s"'<>]{4,2000}$/.test(value) ? value : null
const color = value => {
  if (Number.isInteger(value) && value >= 0 && value <= 0xffffff) return `#${value.toString(16).padStart(6, '0')}`
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null
}
const fail = message => { throw new Error(message) }

export const EMBED_LIMITS = { embeds: 10, title: 256, description: 4096, fields: 25, fieldName: 256, fieldValue: 1024, footer: 2048, author: 256, total: 6000 }

export function cleanEmbeds(input) {
  if (input === undefined || input === null) return []
  if (!Array.isArray(input)) fail('embeds bir dizi olmalı.')
  if (input.length > EMBED_LIMITS.embeds) fail(`Bir mesajda en çok ${EMBED_LIMITS.embeds} embed olabilir.`)
  let total = 0
  const embeds = input.map((raw, index) => {
    if (!raw || typeof raw !== 'object') fail(`embeds[${index}] bir nesne olmalı.`)
    const fields = Array.isArray(raw.fields) ? raw.fields : []
    if (fields.length > EMBED_LIMITS.fields) fail(`Bir embed'de en çok ${EMBED_LIMITS.fields} alan olabilir.`)
    const embed = {
      title: text(raw.title, EMBED_LIMITS.title) || undefined,
      description: text(raw.description, EMBED_LIMITS.description) || undefined,
      url: url(raw.url) || undefined,
      color: color(raw.color) || undefined,
      timestamp: raw.timestamp && !Number.isNaN(Date.parse(raw.timestamp)) ? new Date(raw.timestamp).toISOString() : undefined,
      author: raw.author?.name ? { name: text(raw.author.name, EMBED_LIMITS.author), url: url(raw.author.url) || undefined, iconUrl: url(raw.author.iconUrl || raw.author.icon_url) || undefined } : undefined,
      thumbnail: url(raw.thumbnail?.url) ? { url: raw.thumbnail.url } : undefined,
      image: url(raw.image?.url) ? { url: raw.image.url } : undefined,
      footer: raw.footer?.text ? { text: text(raw.footer.text, EMBED_LIMITS.footer), iconUrl: url(raw.footer.iconUrl || raw.footer.icon_url) || undefined } : undefined,
      fields: fields.map((field, fieldIndex) => {
        const name = text(field?.name, EMBED_LIMITS.fieldName), value = text(field?.value, EMBED_LIMITS.fieldValue)
        if (!name || !value) fail(`embeds[${index}].fields[${fieldIndex}] için name ve value zorunlu.`)
        return { name, value, inline: Boolean(field.inline) }
      }),
    }
    total += (embed.title || '').length + (embed.description || '').length + (embed.footer?.text || '').length + (embed.author?.name || '').length + embed.fields.reduce((sum, field) => sum + field.name.length + field.value.length, 0)
    if (!embed.title && !embed.description && !embed.fields.length && !embed.image && !embed.thumbnail && !embed.author) fail(`embeds[${index}] boş olamaz.`)
    if (!embed.fields.length) delete embed.fields
    return Object.fromEntries(Object.entries(embed).filter(([, value]) => value !== undefined))
  })
  if (total > EMBED_LIMITS.total) fail(`Embed'lerin toplam metni ${EMBED_LIMITS.total} karakteri geçemez.`)
  return embeds
}

export const BUTTON_STYLES = ['primary', 'secondary', 'success', 'danger', 'link', 'premium']
export const SELECT_TYPES = ['select', 'user_select', 'role_select', 'channel_select', 'mentionable_select']
const CHANNEL_TYPE_NAMES = ['text', 'voice', 'announcements', 'forum', 'stage', 'thread']
const customId = (value, where) => {
  const id = text(value, 100)
  if (!id) fail(`${where}.customId zorunlu (en çok 100 karakter).`)
  return id
}
const compact = object => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined))
// Bileşenlerdeki medya: https adresi ya da aynı mesajın eki ("attachment://dosya.png")
const mediaUrl = value => typeof value === 'string' && (/^attachment:\/\/[\w.-]{1,120}$/.test(value) || url(value)) ? value : null

function cleanButton(item, where, ids) {
  const style = BUTTON_STYLES.includes(item.style) ? item.style : 'secondary'
  const label = text(item.label, 80)
  const emoji = text(item.emoji, 32)
  if (style === 'premium') {
    // Premium düğme: uygulamanın mağaza ürününü (SKU) satın alma penceresini açar; etiketi istemci yazar
    const skuId = text(item.skuId ?? item.sku_id, 40)
    if (!skuId) fail(`${where}: premium düğme skuId ister.`)
    return { type: 'button', style, skuId, disabled: Boolean(item.disabled) }
  }
  if (!label && !emoji) fail(`${where}: düğmede label veya emoji olmalı.`)
  const button = { type: 'button', style, label: label || undefined, emoji: emoji || undefined, disabled: Boolean(item.disabled) }
  if (style === 'link') {
    if (!url(item.url)) fail(`${where}: link düğmesi geçerli bir https url ister.`)
    button.url = item.url
  } else {
    button.customId = customId(item.customId ?? item.custom_id, where)
    if (ids.has(button.customId)) fail(`${where}: customId mesaj içinde benzersiz olmalı.`)
    ids.add(button.customId)
  }
  return compact(button)
}

function cleanSelect(item, where, ids, { modal = false } = {}) {
  const select = {
    type: item.type,
    customId: customId(item.customId ?? item.custom_id, where),
    placeholder: text(item.placeholder, 150) || undefined,
    minValues: Math.max(0, Math.min(25, Number.isInteger(item.minValues) ? item.minValues : 1)),
    maxValues: Math.max(1, Math.min(25, Number.isInteger(item.maxValues) ? item.maxValues : 1)),
    disabled: modal ? undefined : Boolean(item.disabled),
  }
  if (ids.has(select.customId)) fail(`${where}: customId benzersiz olmalı.`)
  ids.add(select.customId)
  if (item.type === 'select') {
    const options = Array.isArray(item.options) ? item.options : []
    if (!options.length || options.length > 25) fail(`${where}: seçim menüsünde 1–25 seçenek olmalı.`)
    select.options = options.map((option, optionIndex) => {
      const label = text(option?.label, 100), value = text(option?.value, 100)
      if (!label || !value) fail(`${where}.options[${optionIndex}] için label ve value zorunlu.`)
      return compact({ label, value, description: text(option.description, 100) || undefined, emoji: text(option.emoji, 32) || undefined, default: Boolean(option.default) })
    })
    select.maxValues = Math.min(select.maxValues, select.options.length)
  }
  if (item.type === 'channel_select' && Array.isArray(item.channelTypes)) {
    const types = item.channelTypes.filter(type => CHANNEL_TYPE_NAMES.includes(type))
    if (types.length) select.channelTypes = [...new Set(types)]
  }
  // Önceden seçili değerler (kullanıcı, rol ve kanal menülerinde)
  if (item.type !== 'select' && Array.isArray(item.defaultValues)) {
    select.defaultValues = item.defaultValues.slice(0, 25).map(value => ({ id: text(String(value?.id ?? ''), 128), type: ['user', 'role', 'channel'].includes(value?.type) ? value.type : 'user' })).filter(value => value.id)
  }
  if (select.minValues > select.maxValues) fail(`${where}: minValues, maxValues'tan büyük olamaz.`)
  if (modal) select.required = item.required !== false
  return compact(select)
}

function cleanRow(row, where, ids) {
  const items = Array.isArray(row?.components) ? row.components : []
  if (!items.length) fail(`${where} boş bir satır.`)
  const hasSelect = items.some(item => SELECT_TYPES.includes(item?.type))
  if (hasSelect && items.length !== 1) fail(`${where}: seçim menüsü satırda tek başına olmalı.`)
  if (items.length > 5) fail(`${where}: bir satırda en çok 5 düğme olabilir.`)
  return {
    type: 'row',
    components: items.map((item, index) => {
      const at = `${where}.components[${index}]`
      if (item?.type === 'button') return cleanButton(item, at, ids)
      if (SELECT_TYPES.includes(item?.type)) return cleanSelect(item, at, ids)
      return fail(`${at}: type "button" veya bir seçim menüsü türü (${SELECT_TYPES.join(', ')}) olmalı.`)
    }),
  }
}

// Bileşenler satırlar (row) halinde gelir: en çok 5 satır; bir satırda en çok 5 düğme veya 1 seçim menüsü.
export function cleanComponents(input) {
  if (input === undefined || input === null) return []
  if (!Array.isArray(input)) fail('components bir dizi olmalı.')
  if (input.length > 5) fail('Bir mesajda en çok 5 bileşen satırı olabilir.')
  const ids = new Set()
  return input.map((row, rowIndex) => cleanRow(row, `components[${rowIndex}]`, ids))
}

// Bileşen V2: mesajın tüm düzeni bileşenlerden oluşur (flags: ["componentsV2"]).
// Kapsayıcı (container), bölüm (section), metin (text_display), küçük görsel (thumbnail),
// medya galerisi (media_gallery), dosya (file), ayırıcı (separator) ve satır (row).
// Bu bayrakla gönderilen mesajda content ve embeds kullanılamaz; metin text_display ile yazılır.
export const V2_LIMITS = { components: 40, text: 4000, gallery: 10 }
export function cleanComponentsV2(input) {
  if (!Array.isArray(input) || !input.length) fail('componentsV2 mesajında en az bir bileşen olmalı.')
  const ids = new Set()
  let count = 0, textTotal = 0
  const media = (value, where) => {
    const link = mediaUrl(value?.url ?? value)
    if (!link) fail(`${where}: media.url bir https adresi veya attachment://dosya-adi olmalı.`)
    return { url: link }
  }
  const visit = (item, where, depth) => {
    count += 1
    if (count > V2_LIMITS.components) fail(`Bir mesajda en çok ${V2_LIMITS.components} bileşen olabilir.`)
    const type = item?.type
    if (type === 'text_display') {
      const content = text(item.content, V2_LIMITS.text)
      if (!content.trim()) fail(`${where}: text_display.content boş olamaz.`)
      textTotal += content.length
      return { type, content }
    }
    if (type === 'thumbnail') return compact({ type, media: media(item.media, where), description: text(item.description, 1024) || undefined, spoiler: Boolean(item.spoiler) || undefined })
    if (type === 'media_gallery') {
      const items = Array.isArray(item.items) ? item.items : []
      if (!items.length || items.length > V2_LIMITS.gallery) fail(`${where}: galeride 1–${V2_LIMITS.gallery} öğe olmalı.`)
      return { type, items: items.map((entry, index) => compact({ media: media(entry?.media, `${where}.items[${index}]`), description: text(entry?.description, 1024) || undefined, spoiler: Boolean(entry?.spoiler) || undefined })) }
    }
    if (type === 'file') return compact({ type, file: media(item.file, where), name: text(item.name, 120) || undefined, spoiler: Boolean(item.spoiler) || undefined })
    if (type === 'separator') return { type, divider: item.divider !== false, spacing: item.spacing === 'large' ? 'large' : 'small' }
    if (type === 'row') return cleanRow(item, where, ids)
    if (type === 'section') {
      const parts = Array.isArray(item.components) ? item.components : []
      if (!parts.length || parts.length > 3 || parts.some(part => part?.type !== 'text_display')) fail(`${where}: section 1–3 text_display içermeli.`)
      const accessory = item.accessory
      if (!accessory || !['button', 'thumbnail'].includes(accessory.type)) fail(`${where}: section.accessory bir button veya thumbnail olmalı.`)
      const cleanParts = parts.map((part, index) => visit(part, `${where}.components[${index}]`, depth + 1))
      count += 1
      return { type, components: cleanParts, accessory: accessory.type === 'button' ? cleanButton(accessory, `${where}.accessory`, ids) : compact({ type: 'thumbnail', media: media(accessory.media, `${where}.accessory`), description: text(accessory.description, 1024) || undefined, spoiler: Boolean(accessory.spoiler) || undefined }) }
    }
    if (type === 'container') {
      if (depth > 0) fail(`${where}: container iç içe kullanılamaz.`)
      const parts = Array.isArray(item.components) ? item.components : []
      if (!parts.length) fail(`${where}: container boş olamaz.`)
      return compact({ type, accentColor: color(item.accentColor) || undefined, spoiler: Boolean(item.spoiler) || undefined, components: parts.map((part, index) => visit(part, `${where}.components[${index}]`, depth + 1)) })
    }
    return fail(`${where}: bilinmeyen bileşen türü "${type}". Kullanılabilenler: container, section, text_display, thumbnail, media_gallery, file, separator, row.`)
  }
  const result = input.map((item, index) => visit(item, `components[${index}]`, 0))
  if (textTotal > V2_LIMITS.text) fail(`text_display bileşenlerinin toplamı ${V2_LIMITS.text} karakteri geçemez.`)
  return result
}

// Mesajdaki tüm etkileşimli bileşenleri (düğme ve menüler) düz liste olarak verir; V1 ve V2 için çalışır
export function flattenComponents(components = []) {
  const out = []
  const walk = item => {
    if (!item) return
    if (['row', 'container', 'section'].includes(item.type)) (item.components || []).forEach(walk)
    if (item.accessory) walk(item.accessory)
    if (item.type === 'button' || SELECT_TYPES.includes(item.type)) out.push(item)
  }
  components.forEach(walk)
  return out
}

// Modal (form penceresi): en çok 5 giriş alanı. Alan türleri: text_input (varsayılan), seçim menüleri
// (select, user_select, role_select, channel_select, mentionable_select) ve bilgi metni (text_display).
export function cleanModal(input) {
  if (!input || typeof input !== 'object') fail('Modal bir nesne olmalı.')
  const title = text(input.title, 45)
  if (!title) fail('Modal başlığı (title) zorunlu, en çok 45 karakter.')
  // Discord biçimindeki satırlar (row içinde tek alan) da kabul edilir
  const fields = Array.isArray(input.components) ? input.components.map(field => field?.type === 'row' && Array.isArray(field.components) && field.components.length === 1 ? field.components[0] : field) : []
  const interactive = fields.filter(field => field?.type !== 'text_display')
  if (!interactive.length || interactive.length > 5 || fields.length > 10) fail('Modalda 1–5 giriş alanı olmalı (bilgi metinleriyle birlikte en çok 10 bileşen).')
  const ids = new Set()
  return {
    customId: customId(input.customId ?? input.custom_id, 'modal'),
    title,
    components: fields.map((field, index) => {
      const where = `modal.components[${index}]`
      if (field?.type === 'text_display') {
        const content = text(field.content, 4000)
        if (!content.trim()) fail(`${where}: text_display.content boş olamaz.`)
        return { type: 'text_display', content }
      }
      const label = text(field?.label, 45) || fail(`${where}: label zorunlu.`)
      const description = text(field?.description, 100) || undefined
      if (SELECT_TYPES.includes(field?.type)) return compact({ ...cleanSelect(field, where, ids, { modal: true }), label, description })
      if (field?.type && field.type !== 'text_input') fail(`${where}: type "text_input", "text_display" veya bir seçim menüsü türü olmalı.`)
      const id = customId(field?.customId ?? field?.custom_id, where)
      if (ids.has(id)) fail(`${where}: customId benzersiz olmalı.`)
      ids.add(id)
      const minLength = Math.max(0, Math.min(4000, Number(field.minLength) || 0))
      const maxLength = Math.max(1, Math.min(4000, Number(field.maxLength) || 4000))
      return compact({ type: 'text_input', customId: id, label, description, style: field.style === 'paragraph' ? 'paragraph' : 'short', placeholder: text(field.placeholder, 100) || undefined, required: field.required !== false, minLength, maxLength, value: text(field.value, maxLength) || undefined })
    }),
  }
}

// Anket: soru, 2–10 seçenek, tekli/çoklu seçim, 1 saat – 7 gün süre
export function cleanPoll(input) {
  if (input === undefined || input === null) return null
  if (typeof input !== 'object') fail('poll bir nesne olmalı.')
  const question = text(input.question, 300)
  if (!question) fail('Anket sorusu (question) zorunlu, en çok 300 karakter.')
  const answers = (Array.isArray(input.answers) ? input.answers : []).map(answer => text(typeof answer === 'string' ? answer : answer?.text, 55)).filter(Boolean)
  if (answers.length < 2 || answers.length > 10) fail('Ankette 2–10 seçenek olmalı (her biri en çok 55 karakter).')
  const hours = Math.max(1, Math.min(168, Number(input.durationHours) || 24))
  return { question, answers: answers.map((value, index) => ({ id: index + 1, text: value, voterIds: [] })), allowMultiselect: Boolean(input.allowMultiselect), expiresAt: new Date(Date.now() + hours * 3600_000).toISOString(), closed: false }
}

// Mesaj bayrakları
//  componentsV2          mesaj düzeni tamamen bileşenlerden oluşur (content ve embeds yok)
//  suppressEmbeds        bağlantı önizlemeleri ve embed'ler gösterilmez
//  suppressNotifications sessiz mesaj: bahsedilenlere bildirim gitmez
//  ephemeral             (yalnızca etkileşim yanıtlarında) mesajı yalnızca kullanan kişi görür
export const MESSAGE_FLAGS = ['componentsV2', 'suppressEmbeds', 'suppressNotifications', 'ephemeral']
export function cleanFlags(input) {
  if (input === undefined || input === null) return []
  if (!Array.isArray(input)) fail('flags bir dizi olmalı, örn. ["componentsV2"].')
  const unknown = input.filter(flag => !MESSAGE_FLAGS.includes(flag))
  if (unknown.length) fail(`Bilinmeyen bayrak: ${unknown.join(', ')}. Kullanılabilenler: ${MESSAGE_FLAGS.join(', ')}.`)
  return [...new Set(input)]
}

// Bot mesajının zengin parçaları: içerik, embed'ler, bileşenler (V1 veya V2), bayraklar ve sesli okuma (tts)
export function cleanMessageParts(body, { allowEmpty = false } = {}) {
  const flags = cleanFlags(body?.flags)
  const v2 = flags.includes('componentsV2')
  const content = String(body?.content ?? '').trim()
  if (v2 && (content || (Array.isArray(body?.embeds) && body.embeds.length))) fail('componentsV2 bayrağı varken content ve embeds kullanılamaz; metni text_display bileşeniyle yaz.')
  const embeds = v2 ? [] : cleanEmbeds(body?.embeds)
  const components = v2 ? cleanComponentsV2(body?.components) : cleanComponents(body?.components)
  if (!allowEmpty && !content && !embeds.length && !components.length) fail('Mesaj boş olamaz (content, embeds veya components gerekli).')
  return { content, embeds, components, flags: flags.filter(flag => flag !== 'ephemeral'), ephemeral: flags.includes('ephemeral'), tts: body?.tts === true }
}

// Botun kimleri etiketleyebileceği (Discord allowed_mentions karşılığı)
//  { parse: ['users', 'roles', 'everyone'], users: [id], roles: [id], repliedUser: true }
// Verilmezse varsayılan davranış sürer. Verilirse yalnızca izin verilen bahsetmeler bildirim üretir.
export function cleanAllowedMentions(input) {
  if (input === undefined || input === null) return null
  if (typeof input !== 'object' || Array.isArray(input)) fail('allowedMentions bir nesne olmalı.')
  const parse = Array.isArray(input.parse) ? input.parse.filter(item => ['users', 'roles', 'everyone'].includes(item)) : []
  const users = Array.isArray(input.users) ? input.users.map(String).slice(0, 100) : []
  const roles = Array.isArray(input.roles) ? input.roles.map(String).slice(0, 100) : []
  if (parse.includes('users') && users.length) fail('allowedMentions: parse içinde "users" varken users listesi verilemez.')
  if (parse.includes('roles') && roles.length) fail('allowedMentions: parse içinde "roles" varken roles listesi verilemez.')
  return { parse, users, roles, repliedUser: input.repliedUser !== false }
}
