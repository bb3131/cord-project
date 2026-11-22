// DM mesajlarının şifrelenmesi/çözülmesi. Sunucudaki mesajda yalnızca `e2ee` zarfı bulunur;
// metin, GIF, alıntı, bahsetmeler ve ek anahtarları zarfın içindeki JSON'dadır:
//   { t: metin, g?: gif, a?: [{ id, name, type, size, key, iv }], r?: { id, author, content }, m?: [kullanıcı kimlikleri] }
import { apiUrl } from '../api'
import { getAuthToken } from '../authSession'
import { decryptBlob, encryptBlob, E2eeError, fromUtf8, utf8 } from './core.js'
import { addRecipients, fetchPublicBundle, getIdentity, getStatus, isKnownBot, open, sealFor } from './index.js'

export const OPAQUE_MEDIA_TYPE = 'application/x-duckie-e2ee'
export const MAX_E2EE_ATTACHMENT_BYTES = 15 * 1024 * 1024

// Açılamayan mesajın satırda gösterilen metni (E2eeDm.jsx: EncryptedMessageState)
export const E2EE_STATE_TEXT = {
  locked: 'Şifreli mesaj · görmek için kilidi aç',
  pending: 'Bu şifreli mesaj, gönderen tekrar çevrimiçi olduğunda açılacak',
  'old-key': 'Şifreli mesaj · eski anahtar',
  unverified: 'Şifreli mesaj · doğrulanamadı',
  error: 'Şifreli mesaj · açılamadı',
}

const cache = new Map()
export function clearDecryptCache() { cache.clear() }

function stateOf(error, message, myId) {
  if (error?.code === 'LOCKED') return 'locked'
  // Gönderen bize henüz mühürlemedi (anahtarımız mesajdan sonra oluştu)
  if (error?.code === 'NOT_RECIPIENT' && myId && (message.pendingRecipients || []).map(String).includes(myId)) return 'pending'
  if (error?.code === 'OLD_KEY' || error?.code === 'NOT_RECIPIENT') return 'old-key'
  if (error?.code === 'BAD_SIGNATURE') return 'unverified'
  return 'error'
}

async function decryptOne(message) {
  try {
    const { plaintext } = await open(message.e2ee)
    const payload = JSON.parse(fromUtf8(plaintext))
    const serverAttachments = new Set((message.attachments || []).map(item => String(item.id)))
    return {
      content: String(payload.t || ''),
      ...(payload.g ? { gif: payload.g } : {}),
      // Yalnızca sunucunun bu mesaja bağladığı ekler gösterilir
      attachments: (Array.isArray(payload.a) ? payload.a : []).filter(item => serverAttachments.has(String(item?.id))).map(item => ({ id: item.id, name: item.name, type: item.type, size: item.size, e2ee: { key: item.key, iv: item.iv } })),
      replyTo: payload.r && message.replyTo?.id === payload.r.id ? payload.r : message.replyTo || null,
      mentionIds: Array.isArray(payload.m) ? payload.m.map(String) : [],
      e2eeState: 'ok',
    }
  } catch (error) {
    const e2eeState = stateOf(error, message, (await getIdentity().catch(() => null))?.userId)
    return { content: E2EE_STATE_TEXT[e2eeState], attachments: [], mentionIds: [], e2eeState }
  }
}

// Zarflı mesajı çözülmüş alanlarla döndürür; düz mesajlar olduğu gibi geçer.
// Kilitli sonuç önbelleğe alınmaz, anahtarlar açılınca yeniden denenir.
export async function decryptDirectMessage(message) {
  if (!message?.e2ee) return message
  const key = `${message.id}:${message.e2ee.sig}`
  let pending = cache.get(key)
  if (!pending) {
    pending = decryptOne(message)
    cache.set(key, pending)
    pending.then(result => { if (result.e2eeState === 'locked') cache.delete(key) })
    if (cache.size > 5000) cache.delete(cache.keys().next().value)
  }
  return { ...message, ...await pending }
}

export const decryptDirectMessages = messages => Promise.all((messages || []).map(decryptDirectMessage))

// Gönderim: anahtarlarım açık ve karşı tarafın anahtarı varsa zarf üretilir, aksi halde null (düz metin)
export async function sealDirectMessage(peerId, { text = '', gif = null, attachments = [], replyTo = null, mentionIds = [] }) {
  const payload = {
    t: text,
    ...(gif ? { g: gif } : {}),
    ...(attachments.length ? { a: attachments.map(item => ({ id: item.id, name: item.name, type: item.type, size: item.size, key: item.e2ee.key, iv: item.e2ee.iv })) } : {}),
    ...(replyTo ? { r: { id: replyTo.id, author: replyTo.author ? { id: replyTo.author.id, username: replyTo.author.username, displayName: replyTo.author.displayName } : null, content: String(replyTo.content || '').slice(0, 240) } } : {}),
    ...(mentionIds.length ? { m: mentionIds } : {}),
  }
  // Karşı tarafın anahtarı yoksa zarf yalnızca bana şifrelenir; o anahtar oluşturunca resealPendingDirectMessages
  return sealFor([peerId], utf8(JSON.stringify(payload)), { allowPending: true })
}

// Bu DM şifreli mi gönderilmeli? Bot sohbetleri hariç, anahtarım açıksa her zaman evet.
// Anahtarım kilitliyken sohbet şifreli olmalıysa (benim veya karşının anahtarı var) düz metin
// sunucuya hiç gönderilmez: LOCKED fırlatılır ve arayüz kilit açma kartını gösterir.
// Yalnızca iki tarafın da hiç anahtarı yoksa (eski hesaplar) düz metin gider.
export async function shouldEncryptFor(peer, peerBundle) {
  if (!peer?.id || peer.isBot || isKnownBot(peer.id)) return false
  if (await getIdentity()) return true
  if (peerBundle || await getStatus() !== 'none') throw new E2eeError('LOCKED', 'Bu sohbet uçtan uca şifreli. Mesaj göndermek için şifreli mesajlarının kilidini aç.')
  return false
}

// Bekleyen alıcılara yeniden mühürleme. Kilit açılınca, uygulama açılışında (anahtarlar açıksa) ve
// e2ee:keys-ready olayında çalışır: gönderdiğim, bekleyen alıcısı olan mesajlar için anahtarı artık olan
// alıcıya içerik anahtarını mühürler ve sunucuya "alıcı ekle" gönderir.
// shortcut: gelen kutusu konuşma başına son 200 mesajı verir; daha eski bekleyenler için sayfalı uç gerekir.
let resealRun = null
let resealAgain = false
export function resealPendingDirectMessages() {
  if (resealRun) { resealAgain = true; return resealRun }
  resealRun = (async () => {
    let added = 0
    do {
      resealAgain = false
      added += await resealOnce().catch(() => 0)
    } while (resealAgain)
    return added
  })().finally(() => { resealRun = null })
  return resealRun
}
async function resealOnce() {
  const identity = await getIdentity()
  const token = getAuthToken()
  if (!identity || !token || token === 'local-token') return 0
  const headers = { Authorization: `Bearer ${token}` }
  const response = await fetch(apiUrl('/users/@me/dms'), { cache: 'no-store', headers })
  if (!response.ok) return 0
  const { conversations = [] } = await response.json()
  let added = 0
  for (const conversation of conversations) {
    for (const message of conversation.messages || []) {
      if (String(message.author?.id) !== identity.userId || !message.e2ee || !message.pendingRecipients?.length) continue
      if (message.e2ee.skv !== identity.keyVersion) continue
      // Anahtarı hâlâ olmayan alıcılar atlanır (sunucu yine bekleyen tutar)
      const ready = []
      for (const id of message.pendingRecipients) if (await fetchPublicBundle(id).catch(() => null)) ready.push(id)
      if (!ready.length) continue
      const e2ee = await addRecipients(message.e2ee, ready).catch(() => null)
      if (!e2ee) continue
      const result = await fetch(apiUrl(`/users/@me/dms/${encodeURIComponent(conversation.userId)}/messages/${encodeURIComponent(message.id)}/recipients`), {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ e2ee }),
      }).catch(() => null)
      if (result?.ok) added++
    }
  }
  return added
}

// Dosyayı istemcide şifreleyip opak blob olarak yükler. Sunucu dosyanın adını, türünü ve içeriğini görmez.
export async function uploadEncryptedAttachment(file, peerId) {
  if (file.size > MAX_E2EE_ATTACHMENT_BYTES) throw new Error('Şifreli DM eklerinde dosya en fazla 15 MB olabilir.')
  const sealed = await encryptBlob(new Uint8Array(await file.arrayBuffer()))
  const response = await fetch(apiUrl(`/users/@me/dms/${encodeURIComponent(peerId)}/attachments`), {
    method: 'POST',
    headers: { Authorization: `Bearer ${getAuthToken()}`, 'Content-Type': OPAQUE_MEDIA_TYPE },
    body: sealed.ciphertext,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'Şifreli ek yüklenemedi.')
  return { id: result.attachment.id, name: file.name, type: file.type, size: file.size, e2ee: { key: sealed.key, iv: sealed.iv } }
}

export async function decryptAttachment(bytes, attachment) {
  return new Blob([await decryptBlob(bytes, attachment.e2ee.key, attachment.e2ee.iv)], { type: attachment.type || 'application/octet-stream' })
}
