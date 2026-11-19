import { installDeviceProofFetch } from './utils/deviceProof'
installDeviceProofFetch()
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { startAutoPerformanceMode } from './utils/performanceMode'

startAutoPerformanceMode()

class StartupErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    console.error('Duckie failed to render:', error)
    document.getElementById('duckie-boot')?.remove()
  }

  render() {
    if (!this.state.error) return this.props.children
    return <main style={{ minHeight: '100vh', display: 'grid', placeContent: 'center', gap: 12, padding: 24, background: '#0c1115', color: '#f3fff9', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}>
      <strong style={{ fontSize: 20 }}>Duckie açılamadı</strong>
      <span style={{ color: '#aab8b4' }}>Uygulama başlatılırken bir hata oluştu. Sayfayı yenileyip tekrar dene.</span>
      <code style={{ maxWidth: 720, padding: 12, borderRadius: 8, background: '#171d22', color: '#ffb4a8', fontSize: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', textAlign: 'left' }}>{String(this.state.error?.message || this.state.error || 'Bilinmeyen başlatma hatası')}</code>
      <button onClick={() => window.location.reload()} style={{ justifySelf: 'center', marginTop: 8, padding: '10px 16px', border: 0, borderRadius: 8, background: '#68e0b8', color: '#08120f', fontWeight: 700, cursor: 'pointer' }}>Sayfayı yenile</button>
    </main>
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <StartupErrorBoundary><App /></StartupErrorBoundary>
  </React.StrictMode>,
)
