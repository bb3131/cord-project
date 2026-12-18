import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import MainLayout from './layouts/MainLayout'
import FriendsPage from './pages/FriendsPage'
import GamingHubPage from './pages/GamingHubPage'
import ServerPage from './pages/ServerPage'
import NitroPage from './pages/NitroPage'
import ShopPage from './pages/ShopPage'
import QuestsPage from './pages/QuestsPage'
import Login from './pages/Login'
import Register from './pages/Register'
import Settings from './pages/Settings/Settings'
import JoinServerPage from './pages/JoinServerPage'
import DirectMessagePage from './pages/DirectMessagePage'
import AdminPanelPage from './pages/AdminPanelPage'
import OAuthConsentPage from './pages/OAuthConsentPage'
import LandingPage from './pages/LandingPage'
import PublicInfoPage from './pages/PublicInfoPage'
import SecurityPage from './pages/SecurityPage'
import DiscoverPage from './pages/DiscoverPage'
import DeveloperPage from './pages/DeveloperPage'
import BotInvitePage from './pages/BotInvitePage'
import DevelopersDocsPage from './pages/DevelopersDocsPage'
import DesktopUpdater from './components/DesktopUpdater'
import DesktopActivityTracker from './components/DesktopActivityTracker'
import DesktopTitlebar from './components/DesktopTitlebar'
import { I18nProvider } from './utils/i18n'
import { getAuthToken, getAuthUser } from './utils/authSession'
import { isDesktopRuntime } from './utils/isDesktopRuntime'
import './index.css'

const isDesktopApp = isDesktopRuntime()
if (isDesktopApp && typeof document !== 'undefined') document.documentElement.dataset.duckieDesktop = 'true'

function RequireAuth({ children }) {
  const location = useLocation()
  const token = getAuthToken()
  if (!token) return <Navigate to={`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return children
}

function RootRoute() {
  const location = useLocation()
  if (!getAuthToken()) {
    if (location.pathname === '/' && !isDesktopApp) return <LandingPage />
    return <Navigate to={`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`} replace />
  }
  return <RequireAuth><MainLayout /></RequireAuth>
}

export default function App() {
  useEffect(() => {
    document.getElementById('duckie-boot')?.remove()
    const blockDevToolsShortcuts = event => {
      const key = event.key.toLowerCase()
      const code = event.code
      const modifier = event.ctrlKey || event.metaKey
      const blocked = event.key === 'F12'
        || (modifier && event.shiftKey && (['i', 'j', 'c', 'k'].includes(key) || ['KeyI', 'KeyJ', 'KeyC', 'KeyK'].includes(code)))
        || (modifier && event.altKey && (['i', 'j', 'c'].includes(key) || ['KeyI', 'KeyJ', 'KeyC'].includes(code)))
      if (!blocked) return
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation?.()
    }
    window.addEventListener('keydown', blockDevToolsShortcuts, true)
    return () => window.removeEventListener('keydown', blockDevToolsShortcuts, true)
  }, [])

  useEffect(() => {
    const preventBrowserContextMenu = event => event.preventDefault()
    document.addEventListener('contextmenu', preventBrowserContextMenu, true)
    return () => document.removeEventListener('contextmenu', preventBrowserContextMenu, true)
  }, [])

  return (
    <I18nProvider>
      {/* Store (MSIX) sürümü yalnızca Microsoft Store üzerinden güncellenir */}
      {!__STORE_BUILD__ && <DesktopUpdater />}
      <DesktopActivityTracker />
      <DesktopTitlebar />
      <div className={isDesktopApp ? 'duckie-app-viewport duckie-desktop-viewport' : 'duckie-app-viewport'}>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/topluluk-kurallari" element={<PublicInfoPage page="rules" />} />
            <Route path="/hakkimizda" element={<PublicInfoPage page="about" />} />
            <Route path="/kullanim-sartlari" element={<PublicInfoPage page="terms" />} />
            <Route path="/guvenlik" element={<SecurityPage />} />
            <Route path="/gizlilik" element={<SecurityPage focus="gizlilik" />} />
            <Route path="/destek" element={<PublicInfoPage page="support" />} />
            <Route path="/admin-panel" element={<AdminPanelPage />} />
            <Route path="/oauth/consent" element={<RequireAuth><OAuthConsentPage /></RequireAuth>} />
            <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
            <Route path="/developers" element={<DevelopersDocsPage />} />
            <Route path="/developer" element={<RequireAuth><DeveloperPage /></RequireAuth>} />
            <Route path="/oauth2/authorize" element={<RequireAuth><BotInvitePage /></RequireAuth>} />
            <Route path="/join" element={<RequireAuth><JoinServerPage /></RequireAuth>} />
            <Route path="/join/:code" element={<RequireAuth><JoinServerPage /></RequireAuth>} />
            <Route path="/:code" element={<RequireAuth><JoinServerPage /></RequireAuth>} />
            <Route path="/" element={<RootRoute />}>
              <Route index element={<GamingHubPage />} />
              <Route path="friends" element={<GamingHubPage />} />
              <Route path="friends/manage" element={<FriendsPage />} />
              <Route path="dm/:friendId" element={<DirectMessagePage />} />
              <Route path="nitro" element={<NitroPage />} />
              <Route path="shop" element={<ShopPage />} />
              <Route path="quests" element={<QuestsPage />} />
              <Route path="discover" element={<DiscoverPage />} />
              <Route path="servers/:serverId/channels/:channelId" element={<ServerPage />} />
              <Route path="servers/:serverId" element={<ServerPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </BrowserRouter>
      </div>
    </I18nProvider>
  )
}
