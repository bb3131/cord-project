import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `vite build --mode store`: Microsoft Store (MSIX) derlemesi, uygulama içi güncelleyici gizlenir
export default defineConfig(({ mode }) => ({
  define: {
    __APP_BUILD_ID__: JSON.stringify(new Date().toISOString()),
    __STORE_BUILD__: JSON.stringify(mode === 'store'),
  },
  plugins: [react()],
  // overlay.html: oyun içi katman penceresi (React'siz, ayrı küçük paket)
  build: { rollupOptions: { input: { main: 'index.html', overlay: 'overlay.html' } } },
  server: {
    port: 5173,
    host: '0.0.0.0',
    proxy: {
      '/api': 'http://localhost:3001',
      '/users': 'http://localhost:3001',
      '/auth': 'http://localhost:3001',
      '/oauth/authorize': 'http://localhost:3001',
      '/oauth/token': 'http://localhost:3001',
      '/oauth/revoke': 'http://localhost:3001',
      '/v1': 'http://localhost:3001',
      '/.well-known': 'http://localhost:3001',
      '/socket.io': { target: 'http://localhost:3001', ws: true },
    },
  },
}))
