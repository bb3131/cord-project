// Uygulama içi onay/uyarı penceresi. Tarayıcının window.confirm/alert pencereleri
// masaüstü uygulamasında "tauri.localhost" başlığıyla göründüğü için kullanılmaz.
// Stiller ayrı CSS dosyasında: masaüstü uygulamasının CSP'si index.html'deki satır içi stilin özetini
// style-src'ye eklediği için 'unsafe-inline' geçersiz kalıyor ve çalışma anında eklenen <style> engelleniyordu.
// Stilsiz pencere sayfanın en altına düşüyor, odaklanınca sayfa kayıyor ve sunucu çubuğu yukarı zıplıyordu.
import './appDialog.css'

function openDialog({ title, message, confirmLabel, cancelLabel, danger, input }) {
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
      if (input.type) field.type = input.type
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
    if (field) { field.focus({ preventScroll: true }); field.select() } else confirm.focus({ preventScroll: true })
  })
}

export function appConfirm(message, { title = 'Emin misin?', confirmLabel = 'Onayla', cancelLabel = 'Vazgeç', danger = false } = {}) {
  return openDialog({ title, message, confirmLabel, cancelLabel, danger })
}

export function appAlert(message, { title = 'Bilgi', confirmLabel = 'Tamam' } = {}) {
  return openDialog({ title, message, confirmLabel, cancelLabel: '', danger: false }).then(() => undefined)
}

export function appPrompt(message, defaultValue = '', { title = 'Bilgi gir', confirmLabel = 'Devam', cancelLabel = 'Vazgeç', maxLength = 500, type = '' } = {}) {
  return openDialog({ title, message, confirmLabel, cancelLabel, danger: false, input: { defaultValue, maxLength, type } })
}
