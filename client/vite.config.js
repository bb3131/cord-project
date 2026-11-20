import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { rmSync } from 'node:fs'
import { join } from 'node:path'

// Masaüstü arayüzü (dist-desktop) uygulamanın exe'sine gömülür. public/downloads içindeki site kurulum
// dosyası oraya girerse her sürüm bir öncekini içinde taşır (exe 16 MB yerine 248 MB'a büyümüştü).
function skipDownloads(enabled) {
  let outDir = ''
  return {
    name: 'duckie-skip-downloads',
    apply: 'build',
    configResolved(config) { outDir = config.build.outDir },
    closeBundle() { if (enabled) rmSync(join(outDir, 'downloads'), { recursive: true, force: true }) },
  }
}

// `vite build --mode store`: Microsoft Store (MSIX) derlemesi, uygulama içi güncelleyici gizlenir
export default defineConfig(({ mode }) => ({
  define: {
    __APP_BUILD_ID__: JSON.stringify(new Date().toISOString()),
    __STORE_BUILD__: JSON.stringify(mode === 'store'),
  },
  plugins: [react(), skipDownloads(mode === 'desktop' || mode === 'store')],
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
