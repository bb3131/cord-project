import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import MainLayout from './layouts/MainLayout'
import FriendsPage from './pages/FriendsPage'
import ServerPage from './pages/ServerPage'
import NitroPage from './pages/NitroPage'
import ShopPage from './pages/ShopPage'
import QuestsPage from './pages/QuestsPage'
import Login from './pages/Login'
import Register from './pages/Register'
import Settings from './pages/Settings/Settings'
import JoinServerPage from './pages/JoinServerPage'
import DirectMessagePage from './pages/DirectMessagePage'
import './index.css'

function RequireAuth({ children }) {
  const location = useLocation()
  const token = localStorage.getItem('token')
  if (!token) return <Navigate to={`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`} replace />
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null')
    const phoneExpired = user?.createdAt && !user.phoneNumber && Date.now() - user.createdAt >= 60 * 24 * 60 * 60 * 1000
    if (phoneExpired) return <Navigate to={`/login?phoneRequired=1&returnTo=${encodeURIComponent(location.pathname + location.search)}`} replace />
  } catch {}
  return children
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
        <Route path="/join" element={<RequireAuth><JoinServerPage /></RequireAuth>} />
        <Route path="/join/:code" element={<RequireAuth><JoinServerPage /></RequireAuth>} />
        <Route path="/" element={<RequireAuth><MainLayout /></RequireAuth>}>
          <Route index element={<Navigate to="/friends" replace />} />
          <Route path="friends" element={<FriendsPage />} />
          <Route path="dm/:friendId" element={<DirectMessagePage />} />
          <Route path="nitro" element={<NitroPage />} />
          <Route path="shop" element={<ShopPage />} />
          <Route path="quests" element={<QuestsPage />} />
          <Route path="servers/:serverId/channels/:channelId" element={<ServerPage />} />
          <Route path="servers/:serverId" element={<ServerPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
