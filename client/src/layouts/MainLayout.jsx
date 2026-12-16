import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import ServerBar from '../components/ServerBar/ServerBar'
import ServerContextMenu from '../components/ServerBar/ServerContextMenu'
import Sidebar from '../components/Sidebar/Sidebar'
import useStore from '../store/useStore'
import CreateServerModal from '../components/Modals/CreateServerModal'
import ProfileModal from '../components/Profile/ProfileModal'
import ProfileEditorModal from '../components/Profile/ProfileEditorModal'
import ServerSettingsModal from '../components/Modals/ServerSettingsModal'
import DirectCallListener from '../components/Voice/DirectCallListener'
import WelcomeOnboarding, { isWelcomePending } from '../components/Onboarding/WelcomeOnboarding'
import styles from './MainLayout.module.css'
import E2eeCenter from '../components/E2ee/E2eeCenter'
import QuickSwitcher from '../components/QuickSwitcher'
import TaskbarBadge from '../components/TaskbarBadge'
import AppTabs from '../components/AppTabs'
import { recordChannelVisit } from '../utils/channelVisits'
import { playUiSound } from '../utils/uiSounds'
import { isHomeShellRoute } from '../utils/isHomeShellRoute'
import { setVisibleInterval } from '../utils/visibleInterval'
import { resumeVoiceAfterRecovery } from '../utils/voiceResume'

export default function MainLayout() {
  const location = useLocation()
  const isHomeRoute = isHomeShellRoute(location.pathname)
  const modal = useStore(s => s.modal)
  const me = useStore(s => s.me)
  const loadJoinedServers = useStore(s => s.loadJoinedServers)
  const syncSocialReset = useStore(s => s.syncSocialReset)
  const refreshJoinedServers = useStore(s => s.refreshJoinedServers)
  const profileModal = useStore(s => s.profileModal)
  const profileEditorOpen = useStore(s => s.profileEditorOpen)
  const serverSettingsServerId = useStore(s => s.serverSettingsServerId)
  const servers = useStore(s => s.servers)
  const closeServerSettings = useStore(s => s.closeServerSettings)
  const setVoiceViewOpen = useStore(s => s.setVoiceViewOpen)
  const updateMe = useStore(s => s.updateMe)
  const loadRelationships = useStore(s => s.loadRelationships)
  const [welcomeOpen, setWelcomeOpen] = useState(false)
  useEffect(() => {
    // Yeni kayıt olan hesap karşılama ve film/müzik seçimini görür.
    if (me?.id && isWelcomePending(me.id) && !me.onboardingChoices) setWelcomeOpen(true)
  }, [me?.id])
  const serverSettingsServer = servers.find(server => server.id === serverSettingsServerId)
  const settingsMember = serverSettingsServer?.members?.find(member => member.id === me?.id)
  const settingsPermissions = (settingsMember?.roleIds || []).flatMap(id => serverSettingsServer?.roles?.find(role => role.id === id)?.permissions || [])
  const canOpenServerSettings = Boolean(serverSettingsServer && !serverSettingsServer.isOfficial && (me?.id === serverSettingsServer.ownerId || settingsPermissions.some(permission => ['manageServer', 'administrator'].includes(permission))))

  useEffect(() => {
    // Ses görünümü yalnızca sesin bulunduğu sunucunun sayfasında açık kalır
    const voiceServerId = useStore.getState().inVoiceChannel?.serverId
    const voicePath = voiceServerId && voiceServerId !== 'dm' ? `/servers/${encodeURIComponent(voiceServerId)}` : ''
    if (voicePath && (location.pathname === voicePath || location.pathname.startsWith(`${voicePath}/`))) return
    setVoiceViewOpen(false)
  }, [location.pathname, setVoiceViewOpen])

  useEffect(() => {
    const match = location.pathname.match(/^\/servers\/([^/]+)\/channels\/([^/]+)/)
    if (match) recordChannelVisit(me?.id, decodeURIComponent(match[1]), decodeURIComponent(match[2]))
  }, [location.pathname, me?.id])

  useEffect(() => {
    let active = true
    const sync = async () => {
      await Promise.all([syncSocialReset(), loadJoinedServers(), loadRelationships()])
      // Uygulama yeniden açıldığında önceki ses kanalına otomatik girilmez; kullanıcı kendisi seçer.
      // İstisna: çökme/yenileme sonrası kurtarmada son kanala geri girilir (utils/voiceResume.js).
      if (active) await resumeVoiceAfterRecovery()
    }
    sync()
    const stopProfileSync = setVisibleInterval(syncSocialReset, 60000)
    return () => { active = false; stopProfileSync() }
  }, [me?.id, loadJoinedServers, loadRelationships, syncSocialReset])

  useEffect(() => {
    if (!me?.id) return
    // Server changes arrive over Socket.IO; this is only a recovery refresh
    // for missed events, not the primary live-update mechanism.
    return setVisibleInterval(refreshJoinedServers, 60000)
  }, [me?.id, refreshJoinedServers])

  useEffect(() => {
    const onKeyDown = event => {
      const target = event.target
      const editable = target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName))
      if (!editable || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.key.length === 1 || event.key === 'Backspace') playUiSound('typing')
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  return (
    <div data-stable-layout className={`${styles.layout} ${styles.ui3Layout} ${isHomeRoute ? styles.homeLayout : ''}`}>
      <ServerBar />
      <ServerContextMenu />
      <Sidebar />
      <main className={styles.main}>
        <AppTabs />
        <div className={styles.routeStage} key={`${location.pathname}${location.search}`}>
          <Outlet />
        </div>
      </main>
      <DirectCallListener />
      <E2eeCenter me={me} />
      <QuickSwitcher />
      <TaskbarBadge />
      {modal === 'add-server' && <CreateServerModal />}
      {profileModal && <ProfileModal />}
      {profileEditorOpen && <ProfileEditorModal />}
      {canOpenServerSettings && <ServerSettingsModal server={serverSettingsServer} onClose={closeServerSettings} />}
      {welcomeOpen && <WelcomeOnboarding onClose={() => setWelcomeOpen(false)} />}
    </div>
  )
}
