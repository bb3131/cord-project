import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import styles from './CodeBlock.module.css'

// Mesajdaki kod blokları: ```dil ... ``` veya doğrudan yapıştırılmış HTML.
// HTML bloklarında "Kod" ve "Önizle" (göz) düğmeleri olur; önizleme, sayfaya
// erişemeyen korumalı bir çerçevede (sandbox) çizilir.
const FENCE = /```([\w+-]*)[ \t]*\n?([\s\S]*?)```/g
const looksLikeHtml = text => {
  const trimmed = text.trim()
  if (!trimmed.startsWith('<')) return false
  return /^<!doctype html/i.test(trimmed) || /<(html|head|body|div|span|style|script|p|h[1-6]|button|section|main|canvas|svg|table|ul|img|a|form|input)\b[^>]*>/i.test(trimmed) && /<\/[a-z][\w-]*>|\/>/i.test(trimmed)
}

export function splitMessageContent(content) {
  const text = String(content || '')
  const parts = []
  let cursor = 0
  let match
  FENCE.lastIndex = 0
  while ((match = FENCE.exec(text))) {
    if (match.index > cursor) parts.push({ type: 'text', value: text.slice(cursor, match.index) })
    parts.push({ type: 'code', lang: (match[1] || '').toLowerCase(), code: match[2].replace(/\n$/, '') })
    cursor = match.index + match[0].length
  }
  if (cursor < text.length) parts.push({ type: 'text', value: text.slice(cursor) })
  // Kod çiti olmadan doğrudan HTML yapıştırılmışsa tüm mesajı HTML bloğu say.
  if (parts.length === 1 && parts[0].type === 'text' && looksLikeHtml(parts[0].value)) return [{ type: 'code', lang: 'html', code: parts[0].value.trim() }]
  return parts.filter(part => part.type === 'code' || part.value.trim())
}

export const hasCodeBlocks = content => splitMessageContent(content).some(part => part.type === 'code')

const CodeIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></svg>
const EyeIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
const ExpandIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
const CloseIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
const ReloadIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" /></svg>

// Büyütülmüş HTML önizlemesi: ekranın tamamında, Esc ile kapanır
function PreviewModal({ code, onClose }) {
  const [reload, setReload] = useState(0)
  const [view, setView] = useState('preview')
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = previous }
  }, [onClose])
  return createPortal(<div className={styles.modalBackdrop} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className={styles.modal} role="dialog" aria-modal="true" aria-label="HTML önizlemesi">
      <header className={styles.modalHead}>
        <strong>HTML önizlemesi</strong>
        <div className={styles.actions}>
          <button type="button" className={view === 'code' ? styles.active : ''} onClick={() => setView('code')} aria-pressed={view === 'code'}><CodeIcon /><span>Kod</span></button>
          <button type="button" className={view === 'preview' ? styles.active : ''} onClick={() => setView('preview')} aria-pressed={view === 'preview'}><EyeIcon /><span>Önizle</span></button>
          <button type="button" onClick={() => { setView('preview'); setReload(value => value + 1) }} title="Yeniden yükle"><ReloadIcon /><span>Yenile</span></button>
          <button type="button" onClick={onClose} title="Kapat (Esc)" aria-label="Kapat"><CloseIcon /></button>
        </div>
      </header>
      {view === 'preview'
        ? <iframe key={reload} className={styles.modalFrame} title="Büyük HTML önizlemesi" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={code} />
        : <pre className={`${styles.code} ${styles.modalCode}`}><code>{code}</code></pre>}
    </section>
  </div>, document.body)
}

const CopyIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>

export function CodeBlock({ code, lang }) {
  const isHtml = lang === 'html' || lang === 'htm' || (!lang && looksLikeHtml(code))
  const [view, setView] = useState('code')
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const copy = () => {
    navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400) }).catch(() => {})
  }
  return <div className={styles.block}>
    <header className={styles.head}>
      <span className={styles.lang}>{isHtml ? 'HTML' : (lang || 'kod').toUpperCase()}</span>
      <div className={styles.actions}>
        {isHtml && <>
          <button type="button" className={view === 'code' ? styles.active : ''} onClick={() => setView('code')} title="Kodu göster" aria-pressed={view === 'code'}><CodeIcon /><span>Kod</span></button>
          <button type="button" className={view === 'preview' ? styles.active : ''} onClick={() => setView('preview')} title="Nasıl göründüğünü önizle" aria-pressed={view === 'preview'}><EyeIcon /><span>Önizle</span></button>
        </>}
        <button type="button" onClick={copy} title="Kopyala"><CopyIcon /><span>{copied ? 'Kopyalandı' : 'Kopyala'}</span></button>
        {isHtml && <button type="button" onClick={() => setExpanded(true)} title="Önizlemeyi büyüt"><ExpandIcon /><span>Büyüt</span></button>}
      </div>
    </header>
    {view === 'preview' && isHtml
      ? <iframe className={styles.preview} title="HTML önizlemesi" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={code} />
      : <pre className={styles.code}><code>{code}</code></pre>}
    {expanded && <PreviewModal code={code} onClose={() => setExpanded(false)} />}
  </div>
}

// Metin parçalarını verilen çizici ile, kod bloklarını CodeBlock ile gösterir.
export function RichMessage({ content, renderText }) {
  return splitMessageContent(content).map((part, index) => part.type === 'code'
    ? <CodeBlock key={`code-${index}`} code={part.code} lang={part.lang} />
    : renderText(part.value, `text-${index}`))
}
