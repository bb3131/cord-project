// Oyun içi katman penceresi. React yüklenmez: durum yerel katmandan gelir (açılışta overlay_get_state,
// sonra "overlay:state" olayı) ve yalnızca değişince küçük bir liste yeniden çizilir.
// Ağ bağlantısı açmaz, zamanlayıcı veya animasyon döngüsü çalıştırmaz; geçişler CSS ile yapılır.
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

const SIZES = { sm: 26, md: 34, lg: 44 }
const list = document.getElementById('list')
const MIC_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19 11a7 7 0 0 1-1.2 3.9l-1.4-1.4c.4-.8.6-1.6.6-2.5h2Zm-4 .2L9 5.2V5a3 3 0 0 1 6 0v6.2ZM4.3 3 3 4.3l6 6V11a3 3 0 0 0 4.4 2.7l1.5 1.5A5 5 0 0 1 7 11H5a7 7 0 0 0 6 6.9V21h2v-3.1a7 7 0 0 0 3.4-1.4l3.3 3.3 1.3-1.3L4.3 3Z"/></svg>'
const HEADPHONE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3a9 9 0 0 0-6.9 14.8L3.3 19.6l1.4 1.4 16-16-1.4-1.4-1.9 1.9A9 9 0 0 0 12 3Zm0 2a7 7 0 0 1 4 1.3L6.3 16A7 7 0 0 1 12 5Zm9 7c0-1-.2-2-.5-2.9l-1.6 1.6c.1.4.1.9.1 1.3v1h-3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2a3 3 0 0 0 3-3v-6Z"/></svg>'

const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
// blob: adresleri ana pencereye aittir, bu pencerede açılmaz; yalnızca ağ ve gömülü görseller
const safeImage = value => typeof value === 'string' && /^(https:|http:\/\/(localhost|127\.0\.0\.1|tauri\.localhost|asset\.localhost)|data:image\/)/.test(value) ? value : ''
const initialOf = name => String(name || '?').trim().charAt(0).toLocaleUpperCase('tr-TR') || '?'

let lastPayload = ''

function render(state) {
  const payload = JSON.stringify(state ?? null)
  if (payload === lastPayload) return
  lastPayload = payload
  const prefs = state?.prefs || {}
  const [vertical, horizontal] = String(prefs.position || 'top-left').split('-')
  document.body.dataset.v = ['top', 'middle', 'bottom'].includes(vertical) ? vertical : 'top'
  document.body.dataset.h = horizontal === 'right' ? 'right' : 'left'
  document.body.dataset.icons = prefs.showIcons === false ? 'off' : 'on'
  document.body.style.setProperty('--size', `${SIZES[prefs.size] || SIZES.md}px`)
  list.style.opacity = String(Math.min(1, Math.max(0.2, Number(prefs.opacity) || 0.9)))
  const members = (Array.isArray(state?.members) ? state.members : []).slice(0, 12)
  // Satırlar kimliğe göre korunur: konuşma halkası ve solma geçişleri her güncellemede baştan başlamasın
  const existing = new Map([...list.children].map(row => [row.dataset.id, row]))
  const fragment = document.createDocumentFragment()
  for (const member of members) {
    const id = String(member.id)
    let row = existing.get(id)
    const signature = JSON.stringify([member.name, member.avatar, member.color, member.muted, member.deafened])
    if (!row || row.dataset.signature !== signature) {
      const wasQuiet = row?.classList.contains('quiet')
      row = document.createElement('div')
      row.className = wasQuiet ? 'row quiet' : 'row'
      row.dataset.id = id
      row.dataset.signature = signature
      const image = safeImage(member.avatar)
      const color = /^#[0-9a-f]{3,8}$/i.test(member.color || '') ? member.color : '#5865f2'
      row.innerHTML = `<div class="avatar" style="background:${color}">${image ? `<img src="${escapeText(image)}" alt="">` : escapeText(initialOf(member.name))}</div>`
        + `<span class="name">${escapeText(member.name)}</span>`
        + `<span class="icons">${member.deafened ? HEADPHONE_OFF : member.muted ? MIC_OFF : ''}</span>`
      // Görsel açılmazsa (silinmiş, video avatar) baş harfe dön
      row.querySelector('img')?.addEventListener('error', event => { event.currentTarget.replaceWith(document.createTextNode(initialOf(member.name))) }, { once: true })
    }
    row.classList.toggle('speaking', Boolean(member.speaking))
    row.classList.toggle('quiet', Boolean(prefs.speakersOnly) && !member.speaking)
    fragment.appendChild(row)
  }
  list.replaceChildren(fragment)
}

// Önce dinleyici kurulur, sonra tam durum çekilir: aradaki güncelleme kaybolmaz
listen('overlay:state', event => render(event.payload))
  .then(() => invoke('overlay_get_state'))
  .then(render)
  .catch(error => console.warn('[overlay]', error))
