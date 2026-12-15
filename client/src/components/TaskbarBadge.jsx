import { useEffect, useState } from 'react'
import useStore from '../store/useStore'
import { isDesktopRuntime } from '../utils/isDesktopRuntime'
import { unreadDirectMessageCount, unreadMentionCount } from '../utils/mentions'
import { getChannelNotificationLevel, subscribeChannelNotifications } from '../utils/channelNotifications'

const isDesktopApp = isDesktopRuntime()
const isWindows = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)

export const badgeLabel = count => count > 9 ? '9+' : String(count)

// Görev çubuğu simgesindeki okunmamış rozeti. Windows'ta simgenin üstüne çizilen küçük bir
// kaplama (overlay) görseli, diğer sistemlerde yerel rozet sayısı kullanılır.
async function drawOverlay(label) {
  const size = 32
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  context.fillStyle = '#f23f43'
  context.beginPath()
  context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = '#ffffff'
  context.font = `bold ${label.length > 1 ? 17 : 21}px "Segoe UI", sans-serif`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(label, size / 2, size / 2 + 1)
  const { data } = context.getImageData(0, 0, size, size)
  const { Image } = await import('@tauri-apps/api/image')
  return Image.new(new Uint8Array(data.buffer), size, size)
}

async function applyBadge(count) {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const windowHandle = getCurrentWindow()
  if (isWindows) await windowHandle.setOverlayIcon(count > 0 ? await drawOverlay(badgeLabel(count)) : undefined)
  else await windowHandle.setBadgeCount(count > 0 ? count : undefined)
}

export default function TaskbarBadge() {
  const me = useStore(s => s.me)
  const servers = useStore(s => s.servers)
  const messages = useStore(s => s.messages)
  const directMessages = useStore(s => s.directMessages)
  const mentionReads = useStore(s => s.mentionReads)
  const [levelsVersion, setLevelsVersion] = useState(0)
  useEffect(() => subscribeChannelNotifications(() => setLevelsVersion(value => value + 1)), [])

  // Rahatsız Etmeyin açıkken rozet gösterilmez (bildirimler de susturulur)
  const dnd = me?.status === 'dnd'
  const dmUnread = Object.entries(directMessages || {}).reduce((total, [id, conversation]) => total + unreadDirectMessageCount(conversation?.messages, me?.id, mentionReads?.[`dm:${id}`]), 0)
  const mentionUnread = (servers || []).reduce((total, server) => total + (server.channels || []).reduce((sum, channel) => getChannelNotificationLevel(channel.id) === 'none' ? sum : sum + unreadMentionCount(messages?.[channel.id], me?.id, mentionReads?.[`channel:${channel.id}`]), 0), 0)
  const count = dnd ? 0 : dmUnread + mentionUnread

  useEffect(() => {
    if (!isDesktopApp) return
    applyBadge(count).catch(() => {})
  }, [count, levelsVersion])
  useEffect(() => () => { if (isDesktopApp) applyBadge(0).catch(() => {}) }, [])
  return null
}
