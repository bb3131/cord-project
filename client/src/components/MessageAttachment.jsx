import { useEffect, useState } from 'react'
import { getAuthToken } from '../utils/authSession'
import { apiUrl } from '../utils/api'
import { DuckieVideo, useMediaViewer } from './MediaViewer'
import { decryptAttachment } from '../utils/e2ee/dm'

export default function MessageAttachment({ attachment, imageClassName, videoClassName, fileClassName }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState(false)
  const [viewer, openViewer] = useMediaViewer()

  useEffect(() => {
    let active = true
    let objectUrl = ''
    const token = getAuthToken()
    if (!attachment?.id || !token) { setError(true); return undefined }
    fetch(apiUrl(`/api/message-media/${encodeURIComponent(attachment.id)}`), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      .then(response => {
        if (!response.ok) throw new Error('Dosya yüklenemedi.')
        // Uçtan uca şifreli ek: sunucudan gelen opak blob burada çözülür
        return attachment.e2ee ? response.arrayBuffer().then(bytes => decryptAttachment(new Uint8Array(bytes), attachment)) : response.blob()
      })
      .then(blob => {
        objectUrl = URL.createObjectURL(blob)
        if (active) setUrl(objectUrl)
        else URL.revokeObjectURL(objectUrl)
      })
      .catch(() => { if (active) setError(true) })
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [attachment?.id])

  if (error) return <span className={fileClassName}>Ek açılamadı</span>
  if (!url) return <span className={fileClassName}>Ek yükleniyor…</span>
  // Resme tıklayınca Duckie görüntüleyicisinde büyük açılır; videolar kendi oynatıcımızla oynar.
  if (attachment.type?.startsWith('image/')) return <>
    <img src={url} alt={attachment.name || 'Sohbet eki'} className={imageClassName} style={{ cursor: 'zoom-in' }} onClick={() => openViewer({ kind: 'image', src: url, name: attachment.name })} />
    {viewer}
  </>
  if (attachment.type?.startsWith('video/')) return <>
    <DuckieVideo src={url} className={videoClassName} onExpand={() => openViewer({ kind: 'video', src: url, name: attachment.name })} />
    {viewer}
  </>
  // Ses eki ve sesli mesaj
  if (attachment.type?.startsWith('audio/')) return <audio src={url} controls preload="metadata" style={{ maxWidth: 360, width: '100%' }} aria-label={attachment.name || 'Ses eki'} />
  return <a href={url} download={attachment.name || 'dosya'} className={fileClassName}>{attachment.name || 'Dosyayı indir'}</a>
}
