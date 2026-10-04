import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import useStore from '../../store/useStore'
import ServerTagIcon from '../ServerTagIcon'
import { createGuildInvite } from '../../utils/guildInvites'
import ChannelModal from '../Modals/ChannelModal'
import styles from './ServerSidebar.module.css'

export default function ServerSidebar({ server }) {
  const navigate = useNavigate()
  const { channelId } = useParams()
  const me = useStore(s => s.me)
  const inVoiceChannel = useStore(s => s.inVoiceChannel)
  const joinVoice = useStore(s => s.joinVoice)
  const setVoiceViewOpen = useStore(s => s.setVoiceViewOpen)
  const addChannel = useStore(s => s.addChannel)
  const updateChannel = useStore(s => s.updateChannel)
  const removeChannel = useStore(s => s.removeChannel)
  const openServerSettings = useStore(s => s.openServerSettings)
  const claimServerTag = useStore(s => s.claimServerTag)
  const updateServer = useStore(s => s.updateServer)
  const [collapsed, setCollapsed] = useState({})
  const [channelDialog, setChannelDialog] = useState(null)
  const [inviteStatus, setInviteStatus] = useState('')
  const [serverMenuOpen, setServerMenuOpen] = useState(false)

  if (!server) return null

  const textChannels = server.channels.filter(c => c.type === 'text')
  const voiceChannels = server.channels.filter(c => c.type === 'voice')

  const handleVoiceClick = (ch) => {
    if (inVoiceChannel?.channelId === ch.id) {
      setVoiceViewOpen(true)
    } else {
      joinVoice(ch.id, ch.name, server.id)
    }
  }

  const renderChannel = (channel) => (
    <div className={`${styles.channelRow} ${channel.type === 'voice' ? styles.voiceRow : ''}`} key={channel.id}>
      <button
        type="button"
        className={`${styles.channel} ${channel.type === 'voice' ? styles.voice : ''} ${channelId === channel.id ? styles.active : ''} ${inVoiceChannel?.channelId === channel.id ? styles.activeVoice : ''}`}
        onClick={() => {
          if (channel.type === 'voice') handleVoiceClick(channel)
          else {
            setVoiceViewOpen(false)
            navigate(`/servers/${server.id}/channels/${channel.id}`)
          }
        }}
      >
        <span className={styles.channelIcon}>{channel.type === 'voice' ? '◖' : '#'}</span>
        <span className={styles.channelText}>{channel.name}</span>
        {inVoiceChannel?.channelId === channel.id && <span className={styles.connected}>●</span>}
      </button>
      <button className={styles.channelSettings} onClick={() => setChannelDialog({ mode: 'settings', channel })} title="Kanalı Düzenle" aria-label={`${channel.name} kanal ayarları`}>
        ⚙
      </button>
    </div>
  )

  const createChannel = (details) => {
    const channel = addChannel(server.id, details)
    setChannelDialog(null)
    if (channel?.type === 'text') navigate(`/servers/${server.id}/channels/${channel.id}`)
  }

  const deleteChannel = (channel) => {
    const fallback = server.channels.find(item => item.id !== channel.id)
    removeChannel(server.id, channel.id)
    setChannelDialog(null)
    if (channelId === channel.id && fallback) navigate(`/servers/${server.id}/channels/${fallback.id}`)
    else if (channelId === channel.id) navigate('/friends')
  }

  const copyInvite = async () => {
    const code = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    const invite = { code, createdAt: Date.now(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, maxUses: null, uses: 0, createdBy: me?.username }
    const nextServer = { ...server, invites: [...(server.invites || []), invite] }
    const registered = await createGuildInvite(nextServer, code)
    if (!registered.ok) { setInviteStatus(registered.error); return }
    updateServer(server.id, { invites: nextServer.invites }, 'Davet bağlantısı oluşturuldu')
    try {
      await navigator.clipboard.writeText(registered.url)
      setInviteStatus('Davet bağlantısı kopyalandı')
    } catch {
      window.prompt('Sunucu davet bağlantısı', registered.url)
    }
    window.setTimeout(() => setInviteStatus(''), 2200)
  }

  return (
    <div className={styles.sidebar}>
      <div className={styles.header}>
        <button className={styles.serverMenuButton} onClick={() => setServerMenuOpen(value => !value)} aria-expanded={serverMenuOpen}>
          <span>{server.name}</span>
          <span className={styles.chevron}>∨</span>
        </button>
        <button className={styles.inviteButton} onClick={copyInvite} title="Sunucu davet bağlantısını kopyala" aria-label="Sunucu davet bağlantısını kopyala">
          <InviteIcon />
        </button>
      </div>
      {serverMenuOpen && <div className={styles.serverMenu}>
        <button onClick={() => { openServerSettings(server.id); setServerMenuOpen(false) }}>⚙ <span>Sunucu Ayarları</span></button>
        {server.tag?.enabled && <button onClick={() => { const claimed = Boolean(server.memberTags?.[me?.id]); claimServerTag(server.id, !claimed); setServerMenuOpen(false) }}>{server.memberTags?.[me?.id] ? '✓ Etiketi Bırak' : <><ServerTagIcon icon={server.tag.icon} size={16} /> {server.tag.text || 'Sunucu Etiketini Al'}</>}</button>}
        <button onClick={() => { copyInvite(); setServerMenuOpen(false) }}>↗ <span>Davet Et</span></button>
      </div>}
      {inviteStatus && <div className={styles.inviteStatus} role="status">{inviteStatus}</div>}

      <div className={styles.channels}>
        <div className={styles.section}>
          <div className={styles.sectionHead}>
            <button className={styles.sectionToggle} onClick={() => setCollapsed(state => ({ ...state, text: !state.text }))}>
              <span className={`${styles.chevron} ${collapsed.text ? styles.folded : ''}`}>⌄</span> METİN KANALLARI
            </button>
            <button className={styles.addChannel} title="Metin kanalı oluştur" onClick={() => setChannelDialog({ mode: 'create', type: 'text' })}>+</button>
          </div>
          <div className={`${styles.sectionContent} ${collapsed.text ? styles.sectionCollapsed : ''}`}>
            <div className={styles.sectionInner}>{textChannels.map(renderChannel)}</div>
          </div>
        </div>

        <div className={styles.section}>
          <div className={styles.sectionHead}>
            <button className={styles.sectionToggle} onClick={() => setCollapsed(state => ({ ...state, voice: !state.voice }))}>
              <span className={`${styles.chevron} ${collapsed.voice ? styles.folded : ''}`}>⌄</span> SES KANALLARI
            </button>
            <button className={styles.addChannel} title="Ses kanalı oluştur" onClick={() => setChannelDialog({ mode: 'create', type: 'voice' })}>+</button>
          </div>
          <div className={`${styles.sectionContent} ${collapsed.voice ? styles.sectionCollapsed : ''}`}>
            <div className={styles.sectionInner}>{voiceChannels.map(renderChannel)}</div>
          </div>
        </div>
      </div>

      {channelDialog && (
        <ChannelModal
          mode={channelDialog.mode}
          initialChannel={channelDialog.channel}
          initialType={channelDialog.type}
          onClose={() => setChannelDialog(null)}
          onCreate={createChannel}
          onSave={updates => {
            updateChannel(server.id, channelDialog.channel.id, updates)
            setChannelDialog(null)
          }}
          onDelete={() => deleteChannel(channelDialog.channel)}
        />
      )}
    </div>
  )
}

const InviteIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M15 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm0-6a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm-8 7v-3H5v3H2v2h3v3h2v-3h3v-2zm12-1.5v2a4.5 4.5 0 0 1 4.5 4.5h-2a2.5 2.5 0 0 0-2.5-2.5h-2v-2h2z"/></svg>
