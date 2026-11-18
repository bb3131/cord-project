import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import useStore from '../store/useStore'
import { joinGuildInvite } from '../utils/guildInvites'

export default function JoinServerPage() {
  const [searchParams] = useSearchParams()
  const { code: pathCode } = useParams()
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const joinServer = useStore(state => state.joinServer)
  const invite = searchParams.get('invite')
  const inviteCode = searchParams.get('code') || pathCode

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        let server
        if (inviteCode) {
          server = await joinGuildInvite(inviteCode)
        } else if (invite) {
          try {
            const bytes = Uint8Array.from(atob(invite), character => character.charCodeAt(0))
            server = JSON.parse(new TextDecoder().decode(bytes))
          } catch { throw new Error('Davet bağlantısı bulunamadı veya geçersiz.') }
        }
        if (!server) throw new Error('Davet bağlantısı bulunamadı veya geçersiz.')
        const joined = joinServer(server)
        if (!joined) throw new Error('Sunucu daveti kullanılamadı.')
        const firstTextChannel = (joined.channels || []).find(channel => channel.type === 'text') || joined.channels?.[0]
        if (!firstTextChannel) throw new Error('Sunucuya katıldın ancak açılabilecek kanal bulunamadı.')
        if (!cancelled) navigate(`/servers/${joined.id}/channels/${firstTextChannel.id}`, { replace: true })
      } catch (error) {
        if (!cancelled) setError(error.message || 'Davet bağlantısı geçersiz.')
      }
    })()
    return () => { cancelled = true }
  }, [invite, inviteCode, joinServer, navigate])

  return <main style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#b5bac1' }}>{error || 'Sunucuya katılınıyor…'}</main>
}
