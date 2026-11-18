import { useLayoutEffect, useRef } from 'react'

// Sohbet açılınca animasyonsuz olarak doğrudan en son mesajlar görünür (yukarı kaydırarak eskilere
// bakılır). Yeni mesaj gelince yalnızca kullanıcı zaten en alttaysa yumuşakça aşağı kaydırılır;
// eski mesajları okuyan kişi aşağı çekilmez.
export default function useStickToBottom(bottomRef, conversationKey, count) {
  const last = useRef({ key: null, count: 0 })
  useLayoutEffect(() => {
    const anchor = bottomRef.current
    if (!anchor) return undefined
    const scroller = findScroller(anchor)
    const opened = last.current.key !== conversationKey || last.current.count === 0
    const previousCount = last.current.count
    last.current = { key: conversationKey, count }
    if (opened) {
      const jump = () => { if (scroller) scroller.scrollTop = scroller.scrollHeight; else anchor.scrollIntoView({ block: 'end' }) }
      jump()
      // Görseller ve GIF'ler yüklendikçe yükseklik artar; ilk saniyede altta kalmaya devam et
      const timers = [60, 250, 700].map(delay => setTimeout(jump, delay))
      return () => timers.forEach(clearTimeout)
    }
    if (count > previousCount && scroller) {
      const distance = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
      if (distance < 260) anchor.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
    return undefined
  }, [bottomRef, conversationKey, count])
}

function findScroller(element) {
  let node = element.parentElement
  while (node && node !== document.body) {
    const style = getComputedStyle(node)
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node
    node = node.parentElement
  }
  return null
}
