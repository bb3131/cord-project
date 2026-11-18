// Uygulama içi onay/uyarı penceresi. Tarayıcının window.confirm/alert pencereleri
// masaüstü uygulamasında "tauri.localhost" başlığıyla göründüğü için kullanılmaz.
let styleInjected = false

function injectStyle() {
  if (styleInjected) return
  styleInjected = true
  const style = document.createElement('style')
  style.textContent = `
.duckie-dialog-backdrop{position:fixed;inset:0;z-index:100000;display:grid;place-items:center;padding:16px;background:rgba(5,6,10,.62);backdrop-filter:blur(4px);animation:duckie-dialog-fade .14s ease-out}
.duckie-dialog{width:min(420px,100%);padding:20px;border:1px solid var(--border-strong,#3a3448);border-radius:14px;background:var(--panel-raised,#1e1b26);color:var(--text-primary,#f2f3f5);box-shadow:0 24px 60px rgba(0,0,0,.5);font:inherit;animation:duckie-dialog-pop .16s ease-out}
.duckie-dialog h2{margin:0 0 8px;font-size:17px}
.duckie-dialog p{margin:0;color:var(--text-secondary,#c4c6cc);font-size:14px;line-height:1.5;overflow-wrap:anywhere;white-space:pre-line}
.duckie-dialog footer{display:flex;justify-content:flex-end;gap:8px;margin-top:20px}
.duckie-dialog button{min-height:36px;padding:0 16px;border:1px solid var(--border-subtle,#3a3448);border-radius:9px;background:var(--panel-hover,#2a2633);color:var(--text-primary,#f2f3f5);font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.duckie-dialog button:hover{filter:brightness(1.12)}
.duckie-dialog button[data-primary]{border-color:var(--accent,#9b8cff);background:var(--accent,#9b8cff);color:#10131b}
.duckie-dialog button[data-danger]{border-color:#ed4245;background:#ed4245;color:#fff}
@keyframes duckie-dialog-fade{from{opacity:0}}
@keyframes duckie-dialog-pop{from{opacity:0;transform:translateY(6px) scale(.98)}}`
  document.head.appendChild(style)
}

function openDialog({ title, message, confirmLabel, cancelLabel, danger, input }) {
  injectStyle()
  return new Promise(resolve => {
    const previousFocus = document.activeElement
    const backdrop = document.createElement('div')
    backdrop.className = 'duckie-dialog-backdrop'
    const dialog = document.createElement('section')
    dialog.className = 'duckie-dialog'
    dialog.setAttribute('role', cancelLabel ? 'alertdialog' : 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    if (title) { const heading = document.createElement('h2'); heading.textContent = title; dialog.appendChild(heading) }
    const text = document.createElement('p'); text.textContent = message; dialog.appendChild(text)
    let field = null
    if (input) {
      field = document.createElement('input')
      field.value = input.defaultValue || ''
      field.maxLength = input.maxLength || 500
      field.style.cssText = 'width:100%;box-sizing:border-box;margin-top:12px;padding:9px 11px;border:1px solid var(--border-subtle,#3a3448);border-radius:9px;background:var(--field-bg,#14121a);color:inherit;font:inherit;font-size:14px'
      dialog.appendChild(field)
    }
    const footer = document.createElement('footer')
    const finish = value => {
      document.removeEventListener('keydown', onKey, true)
      backdrop.remove()
      previousFocus?.focus?.()
      resolve(input ? (value ? field.value : null) : value)
    }
    if (cancelLabel) {
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = cancelLabel
      cancel.addEventListener('click', () => finish(false)); footer.appendChild(cancel)
    }
    const confirm = document.createElement('button'); confirm.type = 'button'; confirm.textContent = confirmLabel
    confirm.setAttribute(danger ? 'data-danger' : 'data-primary', '')
    confirm.addEventListener('click', () => finish(true)); footer.appendChild(confirm)
    dialog.appendChild(footer)
    backdrop.appendChild(dialog)
    backdrop.addEventListener('mousedown', event => { if (event.target === backdrop) finish(!cancelLabel) })
    const onKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(!cancelLabel) }
      // Vazgeç düğmesindeyken Enter kendi tıklamasını yapsın; yanlışlıkla onaylamasın
      if (event.key === 'Enter' && (event.target === confirm || event.target === field)) { event.preventDefault(); event.stopPropagation(); finish(true) }
    }
    document.addEventListener('keydown', onKey, true)
    document.body.appendChild(backdrop)
    if (field) { field.focus(); field.select() } else confirm.focus()
  })
}

export function appConfirm(message, { title = 'Emin misin?', confirmLabel = 'Onayla', cancelLabel = 'Vazgeç', danger = false } = {}) {
  return openDialog({ title, message, confirmLabel, cancelLabel, danger })
}

export function appAlert(message, { title = 'Bilgi', confirmLabel = 'Tamam' } = {}) {
  return openDialog({ title, message, confirmLabel, cancelLabel: '', danger: false }).then(() => undefined)
}

export function appPrompt(message, defaultValue = '', { title = 'Bilgi gir', confirmLabel = 'Devam', cancelLabel = 'Vazgeç', maxLength = 500 } = {}) {
  return openDialog({ title, message, confirmLabel, cancelLabel, danger: false, input: { defaultValue, maxLength } })
}
