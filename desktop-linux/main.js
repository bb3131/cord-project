// Duckie Linux masaüstü uygulaması.
// Linux dağıtımlarının WebKitGTK motorunda WebRTC kapalı derlendiği için (Ubuntu, Debian, Fedora) Tauri ile
// sesli görüşme yapılamıyor. Bu kabuk Chromium (Electron) ile canlı duckie.com.tr sitesini açar: sohbet, sesli
// kanal, DM araması ve uçtan uca şifreleme tarayıcıdaki gibi çalışır. Site güncellemeleri kendiliğinden gelir;
// kabuğun kendisi electron-updater ile https://duckie.com.tr/updates/linux/ adresinden güncellenir.
const { app, BrowserWindow, Menu, Notification, desktopCapturer, session, shell } = require('electron')
const { autoUpdater } = require('electron-updater')

const SITE = 'https://duckie.com.tr'
const START_URL = `${SITE}/`
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000

// Wayland'de ekran paylaşımı PipeWire üzerinden sistem seçicisiyle yapılır
app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer')

const isDuckie = url => {
  try { const { origin } = new URL(url); return origin === SITE || origin === 'https://www.duckie.com.tr' } catch { return false }
}

let mainWindow = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 600,
    title: 'Duckie',
    backgroundColor: '#0b0d14',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Arka plandayken sesli görüşme ve bildirimler yavaşlamasın
      backgroundThrottling: false,
      spellcheck: true,
    },
  })
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('closed', () => { mainWindow = null })

  // Duckie dışındaki bağlantılar varsayılan tarayıcıda açılır
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isDuckie(url)) return { action: 'allow' }
    if (/^https?:|^mailto:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isDuckie(url)) return
    event.preventDefault()
    if (/^https?:|^mailto:/.test(url)) shell.openExternal(url)
  })
  mainWindow.webContents.on('did-fail-load', (_event, code, _description, url, isMainFrame) => {
    // Bağlantı yoksa birkaç saniye sonra yeniden dene (-3: iptal edilen yükleme, hata değil)
    if (isMainFrame && code !== -3) setTimeout(() => mainWindow?.loadURL(url || START_URL), 4000)
  })
  mainWindow.loadURL(START_URL)
  if (process.env.DUCKIE_SMOKE) runSmokeTest()
}

// CI denetimi: site açılıyor mu, WebRTC ve şifreli ses için gereken API'ler var mı (DUCKIE_SMOKE=1)
function runSmokeTest() {
  const finish = (line, ok) => { console.log(line); app.exit(ok ? 0 : 1) }
  setTimeout(() => finish('SMOKE timeout', false), 60000)
  mainWindow.webContents.once('did-finish-load', async () => {
    try {
      const result = await mainWindow.webContents.executeJavaScript('(async () => { const pc = new RTCPeerConnection(); pc.addTransceiver("audio"); const offer = await pc.createOffer(); pc.close(); return [location.origin, typeof RTCPeerConnection, typeof RTCRtpSender.prototype.createEncodedStreams, typeof RTCRtpScriptTransform, offer.sdp.includes("opus") ? "opus" : "no-opus"].join(",") })()')
      finish('SMOKE ' + result, result.includes('opus') && !result.includes('no-opus'))
    } catch (error) { finish('SMOKE error ' + error.message, false) }
  })
}

function configureSession() {
  const ses = session.defaultSession
  const allowed = new Set(['media', 'display-capture', 'notifications', 'clipboard-sanitized-write', 'fullscreen', 'speaker-selection'])
  // Mikrofon, kamera, ekran paylaşımı ve bildirim izni yalnızca Duckie sitesine verilir
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(allowed.has(permission) && isDuckie(details.requestingUrl || webContents.getURL()))
  })
  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => allowed.has(permission) && isDuckie(requestingOrigin))
  // Ekran paylaşımı: Wayland'de sistem seçicisi açılır; X11'de tüm ekran paylaşılır
  ses.setDisplayMediaRequestHandler((request, callback) => {
    if (!isDuckie(request.securityOrigin || request.frame?.url || '')) return callback({})
    desktopCapturer.getSources({ types: ['screen', 'window'] })
      .then(sources => callback(sources.length ? { video: sources.find(source => source.id.startsWith('screen:')) || sources[0] } : {}))
      .catch(() => callback({}))
  })
}

function configureUpdates() {
  // AppImage ve deb kurulumları güncellenir; geliştirme sırasında (paketlenmemiş) denetim yapılmaz
  if (!app.isPackaged) return
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-downloaded', info => {
    if (Notification.isSupported()) {
      new Notification({ title: 'Duckie güncellemesi hazır', body: `Sürüm ${info.version} uygulamayı kapatıp açtığında kurulur.` }).show()
    }
  })
  autoUpdater.on('error', error => console.warn('[updater]', error?.message || error))
  const check = () => autoUpdater.checkForUpdates().catch(error => console.warn('[updater]', error?.message || error))
  check()
  setInterval(check, UPDATE_INTERVAL_MS)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    configureSession()
    createWindow()
    configureUpdates()
  })
  app.on('window-all-closed', () => app.quit())
}
