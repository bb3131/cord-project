import { useMemo, useRef, useState } from 'react'
import Avatar from './Avatar/Avatar'
import styles from './MentionInput.module.css'

export default function MentionInput({ value, onChange, users = [], className, inputRef, placeholder, onKeyDown, onPasteFiles, ...props }) {
  const [query, setQuery] = useState(null)
  const pasteSeen = useRef(0)
  const insertText = (text, input) => {
    const start = input?.selectionStart ?? value.length
    const end = input?.selectionEnd ?? value.length
    const nextValue = `${value.slice(0, start)}${text}${value.slice(end)}`
    onChange(nextValue)
    requestAnimationFrame(() => { const caret = start + text.length; input?.setSelectionRange?.(caret, caret) })
  }
  // Panodaki görseller ek olarak alınır, metin imlecin olduğu yere eklenir.
  const handlePaste = event => {
    pasteSeen.current = Date.now()
    const items = [...(event.clipboardData?.items || [])]
    const files = items.filter(item => item.kind === 'file').map(item => item.getAsFile()).filter(Boolean)
    if (files.length && onPasteFiles) { event.preventDefault(); onPasteFiles(files); return }
    const text = event.clipboardData?.getData('text/plain')
    if (text) { event.preventDefault(); insertText(text, event.currentTarget) }
  }
  // Masaüstü uygulamasında paste olayı gelmezse panoyu doğrudan okur.
  const pasteFallback = input => {
    const startedAt = Date.now()
    window.setTimeout(async () => {
      if (pasteSeen.current >= startedAt) return
      try {
        if (onPasteFiles && navigator.clipboard?.read) {
          const entries = await navigator.clipboard.read()
          const files = []
          for (const entry of entries) {
            const type = entry.types.find(item => item.startsWith('image/'))
            if (type) { const blob = await entry.getType(type); files.push(new File([blob], `yapistirilan-${Date.now()}.${type.split('/')[1] || 'png'}`, { type })) }
          }
          if (files.length) { onPasteFiles(files); return }
        }
        const text = await navigator.clipboard?.readText?.()
        if (text) insertText(text, input)
      } catch {}
    }, 60)
  }
  const [activeIndex, setActiveIndex] = useState(0)
  const candidates = useMemo(() => {
    if (!query) return []
    const needle = query.value.toLocaleLowerCase()
    return [...new Map(users.filter(user => user?.id && user?.username && `${user.displayName || ''} ${user.username}`.toLocaleLowerCase().includes(needle)).map(user => [user.id, user])).values()].slice(0, 7)
  }, [query, users])
  const syncQuery = (nextValue, caret) => {
    const match = nextValue.slice(0, caret).match(/@([^\s@]*)$/u)
    setQuery(match ? { value: match[1], start: caret - match[0].length, end: caret } : null)
  }
  const select = user => {
    const nextValue = `${value.slice(0, query.start)}@${user.username} ${value.slice(query.end)}`
    onChange(nextValue)
    setQuery(null)
    setActiveIndex(0)
    requestAnimationFrame(() => {
      const input = inputRef?.current
      if (!input) return
      const caret = query.start + user.username.length + 2
      input.focus()
      input.setSelectionRange(caret, caret)
    })
  }
  const handleKeyDown = event => {
    if (candidates.length && event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex(index => (index + 1) % candidates.length)
      return
    }
    if (candidates.length && event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex(index => (index - 1 + candidates.length) % candidates.length)
      return
    }
    if (candidates.length && (event.key === 'Enter' || event.key === 'Tab')) {
      event.preventDefault()
      select(candidates[activeIndex] || candidates[0])
      return
    }
    if (event.key === 'Escape') { setQuery(null); setActiveIndex(0) }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key.toLowerCase() === 'v' || event.code === 'KeyV')) pasteFallback(event.currentTarget)
    onKeyDown?.(event)
  }
  return <div className={styles.wrap}>
    <input {...props} ref={inputRef} className={className} value={value} placeholder={placeholder} onChange={event => { onChange(event.target.value); setActiveIndex(0); syncQuery(event.target.value, event.target.selectionStart) }} onKeyDown={handleKeyDown} onPaste={handlePaste} aria-autocomplete="list" aria-expanded={candidates.length > 0} />
    {candidates.length > 0 && <div className={styles.suggestions} role="listbox" aria-label="Etiketlenecek kişiler">
      <div className={styles.suggestionHeading}><span>ETİKETLE</span><small>{candidates.length} kişi</small></div>
      {candidates.map((user, index) => <button key={user.id} type="button" role="option" aria-selected={index === activeIndex} className={`${styles.option} ${index === activeIndex ? styles.optionActive : ''}`} onMouseEnter={() => setActiveIndex(index)} onMouseDown={event => event.preventDefault()} onClick={() => select(user)}><Avatar user={user} size={34} showStatus /><span className={styles.optionInfo}><strong>{user.displayName || user.username}</strong><small>@{user.username}</small></span><kbd>@</kbd></button>)}
      <div className={styles.suggestionHint}><span>↑ ↓ seç</span><span>Enter onayla</span></div>
    </div>}
  </div>
}
