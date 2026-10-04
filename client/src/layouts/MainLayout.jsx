import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import ServerBar from '../components/ServerBar/ServerBar'
import Sidebar from '../components/Sidebar/Sidebar'
import useStore from '../store/useStore'
import CreateServerModal from '../components/Modals/CreateServerModal'
import ProfileModal from '../components/Profile/ProfileModal'
import ProfileEditorModal from '../components/Profile/ProfileEditorModal'
import ServerSettingsModal from '../components/Modals/ServerSettingsModal'
import DirectCallListener from '../components/Voice/DirectCallListener'
import styles from './MainLayout.module.css'

export default function MainLayout() {
  const modal = useStore(s => s.modal)
  const me = useStore(s => s.me)
  const loadJoinedServers = useStore(s => s.loadJoinedServers)
  const refreshJoinedServers = useStore(s => s.refreshJoinedServers)
  const profileModal = useStore(s => s.profileModal)
  const profileEditorOpen = useStore(s => s.profileEditorOpen)
  const serverSettingsServerId = useStore(s => s.serverSettingsServerId)
  const servers = useStore(s => s.servers)
  const closeServerSettings = useStore(s => s.closeServerSettings)
  const serverSettingsServer = servers.find(server => server.id === serverSettingsServerId)

  useEffect(() => { loadJoinedServers() }, [me?.id, loadJoinedServers])
  useEffect(() => {
    if (!me?.id) return
    const interval = window.setInterval(refreshJoinedServers, 8000)
    return () => window.clearInterval(interval)
  }, [me?.id, refreshJoinedServers])

  return (
    <div className={styles.layout}>
      <ServerBar />
      <Sidebar />
      <main className={styles.main}>
        <Outlet />
      </main>
      <DirectCallListener />
      {modal === 'add-server' && <CreateServerModal />}
      {profileModal && <ProfileModal />}
      {profileEditorOpen && <ProfileEditorModal />}
      {serverSettingsServer && <ServerSettingsModal server={serverSettingsServer} onClose={closeServerSettings} />}
    </div>
  )
}
