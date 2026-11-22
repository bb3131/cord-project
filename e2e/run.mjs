// Duckie uçtan uca yayın/ses doğrulama koşucusu.
// Kullanım: cd e2e && npm test            (tam koşu, ~25 dk)
//           node run.mjs --quick          (kısa koşu, geliştirme için)
//           node run.mjs --label baseline (rapor dosya adı öneki)
//           node run.mjs --headed         (pencereleri göster)
//           node run.mjs --rnnoise        (mikrofonda RNNoise açık kalsın)
//           node run.mjs --leak-sim       (tam koşuya sızıntı benzetimi ekle: restrictOwnAudio false / true-ama-sızan)
//           node run.mjs --leak           (yalnızca sızıntı bekçisi senaryosu; --leak-viewer: 900 ms gecikmeli, izleyici bekçisi)
//           node run.mjs --dm-e2ee       (yalnızca DM uçtan uca şifreleme senaryosu, yerel sunucu)
//           node run.mjs --media-e2ee    (ses/yayın uçtan uca şifreleme: imzalı DTLS + kare şifreleme, ses matrisi,
//               1080p30 kalite/donma, anahtarsız izleyici, ortadaki adam benzetimi; yerel sunucu)
//               --frame-e2ee off: imzalı DTLS açık, kare şifreleme kapalı (işlemci karşılaştırması)
//               --e2ee-transform legacy: RTCRtpScriptTransform yerine createEncodedStreams (eski Chromium/WebView2 yolu)
//           node run.mjs --throttle       (eski CDP 2 Mbps denemesi; WebRTC'yi etkilemediği için varsayılan kapalı)
//           node run.mjs --target https://duckie.com.tr   (ya da E2E_TARGET): yayındaki siteye karşı koş.
//               Hesaplar e2e/.env.live'dan (S_EMAIL, S_PASSWORD, A_EMAIL, ...). İlk koşuda S, "Duckie E2E Test"
//               adlı davetle girilen özel bir sunucu ve "E2E Ses" kanalı açar; A ve B katılır. Sonraki koşular yeniden kullanır.
//           node run.mjs --target ... --delete-test-server   (test sunucusunu siler ve çıkar)
import { chromium } from '@playwright/test'
import { spawn, execFile, execFileSync } from 'node:child_process'
import { randomBytes, scryptSync } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const workTree = path.resolve(here, '..')
const args = process.argv.slice(2)
const flag = name => args.includes(`--${name}`)
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback }
const TARGET = (option('target', process.env.E2E_TARGET || '') || '').replace(/\/+$/, '')
const LIVE = Boolean(TARGET)
const TEST_SERVER_NAME = 'Duckie E2E Test'
const VOICE_CHANNEL = 'E2E Ses'

// --ref <git ref>: uygulamayı çalışma ağacından değil, o committen (git archive) çalıştır.
// Böylece başkaları kodu değiştirirken de taban ölçüm sabit bir sürüme karşı alınır.
function prepareApp() {
  if (LIVE) return { root: workTree, source: `canlı site ${TARGET}` }
  const ref = option('ref', null)
  if (!ref) return { root: workTree, source: 'çalışma ağacı (commit edilmemiş değişiklikler dahil)' }
  const sha = execFileSync('git', ['-C', workTree, 'rev-parse', '--short', ref]).toString().trim()
  const dir = path.join(os.tmpdir(), `duckie-e2e-src-${sha}`)
  if (!existsSync(path.join(dir, 'client', 'package.json'))) {
    mkdirSync(dir, { recursive: true })
    const tar = path.join(dir, 'src.tar')
    execFileSync('git', ['-C', workTree, 'archive', '-o', tar, sha, 'client', 'server', 'package.json'])
    // Windows'un bsdtar'ı: PATH'teki GNU tar (Git Bash) "C:" yolunu uzak sunucu sanıyor
    execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', tar, '-C', dir])
    // bağımlılıklar çalışma ağacından paylaşılır (junction); yalnızca kaynak kod committen gelir
    for (const sub of ['', 'client', 'server']) {
      const from = path.join(workTree, sub, 'node_modules'), to = path.join(dir, sub, 'node_modules')
      if (existsSync(from) && !existsSync(to)) execFileSync('cmd', ['/c', 'mklink', '/J', to, from])
    }
  }
  return { root: dir, source: `git ${ref} (${sha})` }
}
const app = prepareApp()
const repo = app.root
const QUICK = flag('quick')
// --leak: yalnızca sızıntı benzetimi (L). S'nin sahte sistem sesi alınan konuşmaları da karıştırır, ama
// restrictOwnAudio:true bildirir (Windows 10 Chrome davranışı). Sızıntı bekçisi yayın sesini kesmeli.
// --leak-viewer: S'nin sızan sesi 900 ms gecikmeli (bekçisiz eski istemci gibi); izleyici bekçileri susturmalı.
// --leak-sim: tam koşunun içinde aynı benzetimin iki değişkeni (restrictOwnAudio false / true-ama-sızan), ses matrisi + çapraz ilintiyle.
const LEAK_VIEWER = flag('leak-viewer')
const LEAK = flag('leak') || LEAK_VIEWER
const LEAK_SIM = flag('leak-sim')
const DM_E2EE = flag('dm-e2ee')
const MEDIA_E2EE = flag('media-e2ee')
const FRAME_E2EE_OFF = option('frame-e2ee', 'on') === 'off'
const E2EE_TRANSFORM = option('e2ee-transform', 'script')
const LABEL = option('label', DM_E2EE ? 'dm-e2ee' : MEDIA_E2EE ? `media-e2ee${FRAME_E2EE_OFF ? '-kare-kapali' : ''}${E2EE_TRANSFORM === 'legacy' ? '-legacy' : ''}` : LEAK ? 'leak' : QUICK ? 'quick' : 'run')
const T = {
  qualitySample: QUICK ? 15 : 60,
  liveSample: QUICK ? 6 : 10,
  freeze: QUICK ? 30 : 180,
  throttled: QUICK ? 20 : 90,
  churnCycles: QUICK ? 4 : 10,
  ttffClicks: QUICK ? 6 : 12,
  envelopeMs: 8000,
  mediaSample: QUICK ? 20 : 60,
}
const QUALITIES = [{ resolution: 720, fps: 30 }, { resolution: 1080, fps: 30 }, { resolution: 1080, fps: 60 }]
const PASSWORD = 'E2e-Duckie-sifre-1'
const USERS = {
  S: { id: 'user-s', name: 'yayinci', tone: 300, email: 'yayinci@example.com', password: PASSWORD },
  A: { id: 'user-a', name: 'izleyicia', tone: 600, email: 'izleyicia@example.com', password: PASSWORD },
  B: { id: 'user-b', name: 'izleyicib', tone: 900, email: 'izleyicib@example.com', password: PASSWORD },
}
const keyOf = id => Object.keys(USERS).find(key => USERS[key].id === id)
const wait = ms => new Promise(r => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const round = (v, d = 1) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d)
const median = arr => { const s = arr.filter(v => v != null && Number.isFinite(v)).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null }
const mean = arr => { const s = arr.filter(v => v != null && Number.isFinite(v)); return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null }
const quantile = (arr, p) => { const s = arr.filter(v => v != null && Number.isFinite(v)).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : null }

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

// ---------------- Ortam: geçici veri, sunucu, Vite ----------------
function seed() {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'duckie-e2e-'))
  const account = u => {
    const salt = randomBytes(16).toString('hex')
    return { id: u.id, username: u.name, displayName: u.name, email: u.email, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(PASSWORD, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online', avatarColor: '#5865f2' }
  }
  const now = Date.now()
  writeFileSync(path.join(dataDir, 'accounts.json'), JSON.stringify({ users: Object.values(USERS).map(account), sessions: [], challenges: [], friendRequests: [], friendships: DM_E2EE ? [{ leftId: USERS.A.id, rightId: USERS.B.id, createdAt: now }, { leftId: USERS.S.id, rightId: USERS.B.id, createdAt: now }] : [], blockedUsers: [] }))
  const server = {
    id: 'srv1', ownerId: USERS.S.id, name: 'E2E Sunucu',
    channels: [{ id: 'txt', name: 'genel', type: 'text' }, { id: 'vc', name: VOICE_CHANNEL, type: 'voice' }],
    roles: [{ id: 'srv1-everyone', name: '@everyone', permissions: ['viewChannels', 'sendMessages', 'connect', 'speak'] }],
    members: Object.values(USERS).map(u => ({ id: u.id, username: u.name, roleIds: ['srv1-everyone'] })),
    invites: [], categories: [],
  }
  writeFileSync(path.join(dataDir, 'invites.json'), JSON.stringify({ 'srv-srv1': { code: 'srv-srv1', serverId: 'srv1', server, updatedAt: now, storageOnly: true } }))
  writeFileSync(path.join(dataDir, 'deleted-servers.json'), '[]')
  return dataDir
}

async function startServer(dataDir) {
  const port = await freePort()
  const child = spawn(process.execPath, ['src/index.js'], { cwd: path.join(repo, 'server'), env: { ...process.env, ...(DM_E2EE || MEDIA_E2EE ? { MESSAGE_MEDIA_ENCRYPTION_KEY: process.env.MESSAGE_MEDIA_ENCRYPTION_KEY } : {}), PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: path.join(dataDir, 'accounts.json'), NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', c => { output += c }); child.stderr.on('data', c => { output += c })
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return { port, child, output: () => output } } catch {}
    await wait(150)
  }
  child.kill()
  throw new Error(`Sunucu açılmadı:\n${output}`)
}

async function startVite(apiPort) {
  const clientDir = path.join(repo, 'client')
  const require = createRequire(path.join(clientDir, 'package.json'))
  const vite = await import(pathToFileURL(require.resolve('vite')).href)
  const port = await freePort()
  const target = `http://127.0.0.1:${apiPort}`
  const proxy = Object.fromEntries(['/api', '/users', '/auth', '/oauth/authorize', '/oauth/token', '/oauth/revoke', '/v1', '/.well-known'].map(p => [p, target]))
  proxy['/socket.io'] = { target, ws: true }
  // Geliştirme modunda istemci soketi doğrudan :3001'e bağlar; Vite vekiline yönlendir.
  process.env.VITE_SERVER_URL = `http://127.0.0.1:${port}`
  const server = await vite.createServer({ configFile: path.join(clientDir, 'vite.config.js'), root: clientDir, logLevel: 'warn', cacheDir: path.join(os.tmpdir(), `duckie-e2e-vite-${path.basename(repo)}`), server: { port, strictPort: true, host: '127.0.0.1', proxy } })
  await server.listen()
  return { server, url: `http://127.0.0.1:${port}` }
}

// ---------------- Canlı hedef: hesaplar ve test sunucusu (REST, cihaz kanıtıyla) ----------------
function loadLiveAccounts() {
  const file = path.join(here, '.env.live')
  if (!existsSync(file)) throw new Error('e2e/.env.live yok (S_EMAIL, S_PASSWORD, A_EMAIL, A_PASSWORD, B_EMAIL, B_PASSWORD)')
  const env = Object.fromEntries(readFileSync(file, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#') && l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]))
  for (const key of Object.keys(USERS)) {
    if (!env[`${key}_EMAIL`] || !env[`${key}_PASSWORD`]) throw new Error(`e2e/.env.live içinde ${key}_EMAIL / ${key}_PASSWORD eksik`)
    USERS[key].email = env[`${key}_EMAIL`]; USERS[key].password = env[`${key}_PASSWORD`]
  }
}
async function apiSession(key, origin) {
  const { createTestDevice } = await import(pathToFileURL(path.join(workTree, 'server', 'test', 'helpers', 'deviceProof.mjs')).href)
  const device = createTestDevice()
  const res = await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: USERS[key].email, password: USERS[key].password, deviceKey: device.publicJwk }) })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.token) throw new Error(`${key} API girişi başarısız (${res.status}${body.requiresTotp ? ', TOTP açık' : ''})`)
  const call = async (method, route, data) => {
    const r = await fetch(origin + route, { method, headers: { ...device.headers(method, route, body.token), ...(data ? { 'Content-Type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined })
    const json = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(`${key} ${method} ${route}: ${r.status} ${json.message || ''}`)
    return json
  }
  return { user: body.user, call, logout: () => call('POST', '/auth/logout').catch(() => {}) }
}
// Yalnızca S'nin sahibi olduğu, adı TEST_SERVER_NAME olan sunucuya dokunur.
async function findTestServer(s) {
  const { servers = [] } = await s.call('GET', '/users/@me/servers')
  return servers.find(item => item.name === TEST_SERVER_NAME && String(item.ownerId) === String(s.user.id)) || null
}
async function setupLive(origin) {
  const sessions = {}
  for (const key of Object.keys(USERS)) { sessions[key] = await apiSession(key, origin); USERS[key].id = String(sessions[key].user.id); USERS[key].name = sessions[key].user.username; USERS[key].displayName = sessions[key].user.displayName || sessions[key].user.username }
  try {
    const s = sessions.S
    let server = await findTestServer(s)
    if (!server) { server = (await s.call('POST', '/api/servers', { name: TEST_SERVER_NAME })).server; log('test sunucusu oluşturuldu', server.id) }
    else log('test sunucusu yeniden kullanılıyor', server.id)
    if (!server.channels?.some(c => c.type === 'voice' && c.name === VOICE_CHANNEL)) server = (await s.call('POST', `/api/servers/${server.id}/channels`, { name: VOICE_CHANNEL, type: 'voice' })).server
    const missing = ['A', 'B'].filter(key => !server.members?.some(m => String(m.id) === USERS[key].id))
    if (missing.length) {
      // Tek kullanımlık rastgele özel davet: katılımdan hemen sonra kaldırılır
      const code = `e2e-${randomBytes(8).toString('hex')}`
      await s.call('PATCH', `/api/servers/${server.id}`, { customInviteCode: code })
      try { for (const key of missing) { await sessions[key].call('POST', `/api/invites/${code}/join`); log(key, 'test sunucusuna katıldı') } }
      finally { await s.call('PATCH', `/api/servers/${server.id}`, { customInviteCode: '' }).catch(er => log('davet kaldırılamadı:', er.message)) }
    }
    return { serverId: String(server.id) }
  } finally { for (const x of Object.values(sessions)) await x.logout() }
}
async function deleteLiveServer(origin) {
  const s = await apiSession('S', origin)
  try {
    const server = await findTestServer(s)
    if (!server) return log('silinecek test sunucusu yok')
    await s.call('DELETE', `/api/servers/${server.id}`)
    log('test sunucusu silindi', server.id)
  } finally { await s.logout() }
}

// ---------------- Kaynak ölçümü (Windows: süreç ağacı) ----------------
function processSnapshot() {
  return new Promise(resolve => {
    const ps = "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' or Name='chrome-headless-shell.exe'\" | Select-Object ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime,CommandLine | ConvertTo-Json -Compress"
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { maxBuffer: 1 << 24 }, (err, stdout) => {
      if (err) return resolve([])
      try { const v = JSON.parse(stdout || '[]'); resolve(Array.isArray(v) ? v : [v]) } catch { resolve([]) }
    })
  })
}
function treeOf(rows, rootPid) {
  const ids = new Set([rootPid])
  let grew = true
  while (grew) { grew = false; for (const r of rows) if (!ids.has(r.ProcessId) && ids.has(r.ParentProcessId)) { ids.add(r.ProcessId); grew = true } }
  return rows.filter(r => ids.has(r.ProcessId))
}
class ResourceSampler {
  constructor(roots) { this.roots = roots; this.samples = []; this.phase = 'init'; this.prev = null; this.timer = null }
  async tick() {
    const rows = await processSnapshot()
    const at = Date.now()
    const now = {}
    for (const [key, pid] of Object.entries(this.roots)) {
      const tree = treeOf(rows, pid)
      now[key] = { cpu: tree.reduce((a, r) => a + Number(r.KernelModeTime) + Number(r.UserModeTime), 0), mem: tree.reduce((a, r) => a + Number(r.WorkingSetSize), 0), procs: tree.length }
    }
    if (this.prev) {
      const wall = (at - this.prev.at) / 1000
      const sample = { at, phase: this.phase }
      for (const key of Object.keys(now)) {
        const cpuSec = (now[key].cpu - this.prev.now[key].cpu) / 1e7
        sample[key] = { cpuCorePct: round(cpuSec / wall * 100), cpuTotalPct: round(cpuSec / wall * 100 / os.cpus().length), memMB: round(now[key].mem / 1048576, 0), procs: now[key].procs }
      }
      this.samples.push(sample)
    }
    this.prev = { at, now }
  }
  start() { const loop = async () => { await this.tick().catch(() => {}); if (this.running) this.timer = setTimeout(loop, 3000) }; this.running = true; loop() }
  stop() { this.running = false; clearTimeout(this.timer) }
  summary() {
    const phases = [...new Set(this.samples.map(s => s.phase))]
    return phases.map(phase => {
      const list = this.samples.filter(s => s.phase === phase)
      const row = { phase, samples: list.length }
      for (const key of Object.keys(this.roots)) {
        row[key] = { cpuCorePctAvg: round(mean(list.map(s => s[key]?.cpuCorePct))), cpuCorePctMax: round(Math.max(...list.map(s => s[key]?.cpuCorePct ?? 0))), cpuTotalPctAvg: round(mean(list.map(s => s[key]?.cpuTotalPct))), memMBAvg: round(mean(list.map(s => s[key]?.memMB)), 0), memMBMax: Math.max(...list.map(s => s[key]?.memMB ?? 0)) }
      }
      return row
    })
  }
}

// ---------------- Tarayıcı / kullanıcı ----------------
const injectSource = readFileSync(path.join(here, 'inject.js'), 'utf8')
async function launchUser(key) {
  const u = USERS[key]
  const browser = await chromium.launch({
    // shortcut: tam chrome.exe bu makinede SxS hatasıyla açılmıyor; headless-shell kullanılıyor. Düzelirse --full-chrome.
    ...(flag('full-chrome') ? { channel: 'chromium' } : {}),
    headless: !flag('headed'),
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', `--e2e-user=${key}`],
  })
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, permissions: ['microphone', 'camera'] })
  await context.addInitScript(cfg => { window.__E2E_CFG = cfg }, { tone: u.tone, rnnoise: flag('rnnoise'), userId: u.id, streamerId: USERS.S.id, quality: key === 'S' ? QUALITIES[0] : null, leak: LEAK, leakSim: LEAK_SIM, leakDelayMs: key === 'S' && LEAK_VIEWER ? 900 : 0, mediaE2ee: MEDIA_E2EE, frameOff: FRAME_E2EE_OFF, legacyTransform: E2EE_TRANSFORM === 'legacy' })
  await context.addInitScript({ content: injectSource })
  const page = await context.newPage()
  page.on('pageerror', er => log(`[${key}] pageerror`, er.message))
  page.on('console', msg => { if (msg.type() === 'error' && !/favicon|404/.test(msg.text())) log(`[${key}] console.error`, msg.text().slice(0, 200)) })
  // Sızıntı bekçisinin her değerlendirmesi (duckie:debug-audio)
  const audioDebug = []
  page.on('console', msg => { const text = msg.text(); if (text.startsWith('[duckie:debug-audio]')) audioDebug.push(text.slice(22)) })
  const rows = await processSnapshot()
  const pid = rows.find(r => (r.CommandLine || '').includes(`--e2e-user=${key}`) && !/--type=/.test(r.CommandLine || ''))?.ProcessId
  return { key, ...u, browser, context, page, pid, audioDebug }
}

async function login(user, baseUrl) {
  const { page } = user
  await page.goto(`${baseUrl}/login`)
  await page.fill('#login-email', USERS[user.key].email)
  await page.fill('#login-password', USERS[user.key].password)
  await page.press('#login-password', 'Enter')
  await page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 20000 })
}

let SERVER_PATH = '/servers/srv1'
async function joinVoice(user, baseUrl) {
  if (baseUrl) await user.page.goto(`${baseUrl}${SERVER_PATH}`)
  await user.page.getByText(VOICE_CHANNEL, { exact: true }).first().click({ timeout: 20000 })
}
async function leaveVoice(user, timeout = 10000) {
  await user.page.locator('button[title="Ses kanalından ayrıl"], button[title="Kanaldan Ayrıl"]').first().click({ timeout })
}
const ev = (user, fn, arg) => user.page.evaluate(fn, arg)
async function waitFor(desc, fn, timeout = 30000, interval = 250) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) { last = await fn().catch(er => { last = er; return false }); if (last) return last; await wait(interval) }
  throw new Error(`Zaman aşımı: ${desc}`)
}
async function clickButton(user, selector, timeout = 10000) { await user.page.locator(selector).first().click({ timeout }) }
const STOP_SEL = 'button[title="Yayını durdur"], button[title="Yayını Durdur"]'
async function startStream(S) {
  const before = await ev(S, () => window.__e2e.captureCount)
  await clickButton(S, 'button[title="Ekran paylaş"], button[title="Yayın Başlat"]')
  await waitFor('yayın başladı', () => ev(S, ([n, sel]) => window.__e2e.captureCount > n && document.querySelector(sel) !== null, [before, STOP_SEL]), 15000)
}
async function stopStream(S) {
  await clickButton(S, STOP_SEL)
  await waitFor('yayın durdu', () => ev(S, sel => !document.querySelector(sel), STOP_SEL), 10000)
}
async function clickWatch(user, timeout = 20000) {
  const button = user.page.getByRole('button', { name: /Yayını İzle/ }).first()
  await button.waitFor({ state: 'visible', timeout })
  const t = Date.now()
  await button.click()
  return t
}
async function stopWatching(user) {
  const b = user.page.getByRole('button', { name: 'Yayından Çık' }).first()
  if (await b.isVisible().catch(() => false)) { await b.click(); return true }
  return false
}
// Son 1 sn içinde çözülen kare sayısı arttı mı (kapanmış eski izin istatistiği yanıltmasın)
const decodedTotal = async user => (await ev(user, () => window.__e2e.stats())).flatMap(p => p.rows).filter(r => r.type === 'inbound-rtp').reduce((a, r) => a + (r.framesDecoded || 0), 0)
async function receivingVideo(user) { const a = await decodedTotal(user); await wait(1000); return (await decodedTotal(user)) > a }
const watchVisible = user => user.page.getByRole('button', { name: /Yayını İzle/ }).first().isVisible().catch(() => false)
async function ensureWatching(user) {
  if (await watchVisible(user)) await clickWatch(user, 5000).catch(() => {})
  try { await waitFor(`${user.key} görüntü alıyor`, async () => !!activeInbound(await ev(user, () => window.__e2e.stats())), 20000, 300); return true } catch { log(`${user.key}: görüntü gelmedi`); return false }
}
// İzle tıklaması → yeni ilk kare (rVFC) süresi; tıklama yoksa null
async function timedWatch(user, timeout = 15000) {
  const count = await ev(user, () => window.__e2e.firstFrames.length)
  let clicked
  try { clicked = await clickWatch(user, timeout) } catch { return { ok: false, reason: 'Yayını İzle düğmesi yok' } }
  try {
    const f = await waitFor('ilk kare', () => ev(user, n => { const list = window.__e2e.firstFrames; return list.length > n ? list[list.length - 1] : null }, count), timeout, 50)
    return { ok: true, clickToFirstFrameMs: f.lastClick != null ? Math.round(f.firstFrameAt - f.lastClick) : null, wallMs: Date.now() - clicked, width: f.width, height: f.height }
  } catch { return { ok: false, reason: `${timeout} ms içinde ilk kare yok` } }
}
// Yayın kendiliğinden bittiyse (test durdurmadı) kanıtı kaydet, yeniden başlat ve koşuya devam et
const streamDrops = []
async function ensureStreaming(S, where) {
  if (await S.page.locator(STOP_SEL).first().isVisible().catch(() => false)) return
  const stops = await ev(S, () => window.__e2e.trackStops || [])
  streamDrops.push({ where, at: new Date().toISOString(), lastStops: stops.slice(-3) })
  log(`UYARI: yayın kendiliğinden bitmiş (${where}); yeniden başlatılıyor. Son durdurma: ${JSON.stringify(stops.slice(-1))}`)
  await startStream(S)
  await wait(2000)
  await Promise.all([ensureWatching(users.A), ensureWatching(users.B)])
}
async function setQuality(S, q) {
  await ensureStreaming(S, `kalite ${q.resolution}p${q.fps} öncesi`)
  await clickButton(S, 'button[aria-label="Yayın ayarları"]')
  await S.page.getByLabel('Çözünürlük').first().selectOption(String(q.resolution))
  await S.page.getByLabel('Kare hızı').first().selectOption(String(q.fps))
  await clickButton(S, 'button[aria-label="Yayın ayarları"]')
}

// ---------------- İstatistik yardımcıları ----------------
function pickRows(stats, type, peerId) {
  const all = stats.flatMap(p => p.rows.filter(r => r.type === type).map(r => ({ ...r, peer: p.peer, pc: p.pc })))
  const withPeer = peerId ? all.filter(r => r.peer === peerId) : all
  return withPeer.length ? withPeer : all
}
function activeInbound(stats) { return stats.flatMap(p => p.rows.filter(r => r.type === 'inbound-rtp' && (r.framesDecoded || 0) > 0).map(r => ({ ...r, peer: p.peer }))).sort((a, b) => (b.bytesReceived || 0) - (a.bytesReceived || 0))[0] || null }
function codecOf(stats, codecId) { for (const p of stats) for (const r of p.rows) if (r.type === 'codec' && r.id === codecId) return r.mimeType; return null }
const outboundTo = (stats, peerId) => stats.filter(p => p.peer === peerId).flatMap(p => p.rows.filter(r => r.type === 'outbound-rtp')).sort((a, b) => (b.framesEncoded || 0) - (a.framesEncoded || 0))[0] || null

async function sampleQuality(S, A, seconds, label) {
  const samples = []
  for (let i = 0; i <= seconds; i++) {
    const t0 = Date.now()
    const [sStats, aStats] = await Promise.all([ev(S, () => window.__e2e.stats()), ev(A, () => window.__e2e.stats())])
    samples.push({ t: t0, sStats, aStats })
    await wait(Math.max(0, 1000 - (Date.now() - t0)))
  }
  // yayıncı → A gönderimi
  const sOut = samples.map(s => { const r = pickRows(s.sStats, 'outbound-rtp', USERS.A.id).find(x => x.bytesSent) || pickRows(s.sStats, 'outbound-rtp', USERS.A.id)[0]; return r ? { ...r, t: s.t, codec: codecOf(s.sStats, r.codecId), src: pickRows(s.sStats, 'media-source', USERS.A.id).find(m => m.id === r.mediaSourceId), pair: s.sStats.find(p => p.pc === r.pc)?.rows.find(x => x.type === 'candidate-pair') } : null }).filter(Boolean)
  const aIn = samples.map(s => { const r = activeInbound(s.aStats); return r ? { ...r, t: s.t, codec: codecOf(s.aStats, r.codecId) } : null }).filter(Boolean)
  const bitrates = []
  for (let i = 1; i < sOut.length; i++) if (sOut[i].bytesSent != null && sOut[i - 1].bytesSent != null && sOut[i].timestamp > sOut[i - 1].timestamp) bitrates.push((sOut[i].bytesSent - sOut[i - 1].bytesSent) * 8 / ((sOut[i].timestamp - sOut[i - 1].timestamp) / 1000) / 1000)
  const reasons = {}
  for (const r of sOut) reasons[r.qualityLimitationReason || 'n/a'] = (reasons[r.qualityLimitationReason || 'n/a'] || 0) + 1
  const first = aIn[0], last = aIn[aIn.length - 1]
  const lastOut = sOut[sOut.length - 1]
  return {
    label, seconds,
    sender: {
      frameWidthMedian: median(sOut.map(r => r.frameWidth)), frameHeightMedian: median(sOut.map(r => r.frameHeight)),
      frameHeightMin: Math.min(...sOut.map(r => r.frameHeight ?? Infinity)), fpsMedian: round(median(sOut.map(r => r.framesPerSecond))), fpsMean: round(mean(sOut.map(r => r.framesPerSecond))),
      captureFpsMedian: round(median(sOut.map(r => r.src?.framesPerSecond))), captureHeightMedian: median(sOut.map(r => r.src?.height)),
      bitrateKbpsMedian: round(median(bitrates), 0), bitrateKbpsMean: round(mean(bitrates), 0), availableOutgoingKbpsMedian: round(median(sOut.map(r => r.pair?.availableOutgoingBitrate)) / 1000, 0),
      qualityLimitationReasons: reasons, qualityLimitationDurations: lastOut?.qualityLimitationDurations, encoderImplementation: lastOut?.encoderImplementation, codec: lastOut?.codec, targetBitrateKbps: round((lastOut?.targetBitrate || 0) / 1000, 0),
    },
    receiver: last ? {
      frameWidthMedian: median(aIn.map(r => r.frameWidth)), frameHeightMedian: median(aIn.map(r => r.frameHeight)), fpsMedian: round(median(aIn.map(r => r.framesPerSecond))), fpsMean: round(mean(aIn.map(r => r.framesPerSecond))),
      framesDecoded: (last.framesDecoded || 0) - (first.framesDecoded || 0), framesDropped: (last.framesDropped || 0) - (first.framesDropped || 0),
      freezeCount: (last.freezeCount || 0) - (first.freezeCount || 0), totalFreezesDuration: round((last.totalFreezesDuration || 0) - (first.totalFreezesDuration || 0), 2),
      pauseCount: (last.pauseCount || 0) - (first.pauseCount || 0), jitterMsMedian: round(median(aIn.map(r => r.jitter * 1000))), packetsLost: (last.packetsLost || 0) - (first.packetsLost || 0), packetsReceived: (last.packetsReceived || 0) - (first.packetsReceived || 0),
      jitterBufferMsAvg: round(((last.jitterBufferDelay || 0) - (first.jitterBufferDelay || 0)) / Math.max(1, (last.jitterBufferEmittedCount || 0) - (first.jitterBufferEmittedCount || 0)) * 1000),
      decoderImplementation: last.decoderImplementation, codec: last.codec,
    } : null,
  }
}

// ---------------- Ses matrisi ----------------
function present(r, f) { const db = r.tones[f]; return db >= -60 && db - r.floor >= 20 }
// expectShareAudio=false: pencere paylaşımı (Windows Chrome ses vermez) ya da uygulamanın sızan sesi attığı durum;
// yayın sesi izi yoksa ya da sessizse geçer, ama hiçbir durumda sohbet sesi taşımamalı.
function evaluateAudio(received, outgoing, { expectShareAudio = true } = {}) {
  const checks = []
  const rows = []
  const tones = { 300: 'S', 600: 'A', 900: 'B', 1200: 'S-yayın' }
  const heard = r => Object.keys(tones).filter(f => present(r, f)).map(Number)
  for (const viewer of ['A', 'B']) {
    for (const r of received[viewer]) {
      const from = keyOf(r.peer) || (r.pcHasVideo ? 'S?' : '?')
      const h = heard(r)
      rows.push({ listener: viewer, from, role: r.role, mid: r.mid, heard: h.map(f => `${f}Hz(${tones[f]})`).join(', ') || '-', db: r.tones, floor: r.floor, muted: r.muted })
    }
    const fromS = received[viewer].filter(r => r.peer === USERS.S.id)
    const share = fromS.filter(r => r.role === 'share')
    const other = viewer === 'A' ? 'B' : 'A'
    const own = USERS[viewer].tone, otherTone = USERS[other].tone
    if (expectShareAudio) {
      checks.push({ name: `${viewer}: S yayın sesi izi var`, ok: share.length > 0, detail: `${share.length} iz` })
      for (const r of share) checks.push({ name: `${viewer}: yayın sesinde 1200 Hz var`, ok: present(r, 1200), detail: `${r.tones[1200]} dB (taban ${r.floor})` })
    } else {
      checks.push({ name: `${viewer}: yayın sesi yok ya da sessiz (bilgi: ${share.some(r => present(r, 1200)) ? '1200 Hz VAR' : 'sessiz/yok'})`, ok: true, detail: `${share.length} iz` })
    }
    for (const r of share) {
      checks.push({ name: `${viewer}: yayın sesinde kendi sesi (${own} Hz) YOK`, ok: !present(r, own), detail: `${r.tones[own]} dB` })
      checks.push({ name: `${viewer}: yayın sesinde S mikrofonu (300 Hz) YOK`, ok: !present(r, 300), detail: `${r.tones[300]} dB` })
      checks.push({ name: `${viewer}: yayın sesinde ${other} (${otherTone} Hz) YOK`, ok: !present(r, otherTone), detail: `${r.tones[otherTone]} dB` })
    }
    const micS = fromS.find(r => r.role === 'mic')
    checks.push({ name: `${viewer}: S mikrofonunu (300 Hz) duyuyor`, ok: !!micS && present(micS, 300), detail: micS ? `${micS.tones[300]} dB` : 'iz yok' })
    if (micS) checks.push({ name: `${viewer}: S mikrofon izinde 1200 Hz YOK`, ok: !present(micS, 1200), detail: `${micS.tones[1200]} dB` })
    const micOther = received[viewer].find(r => r.peer === USERS[other].id && r.role === 'mic')
    checks.push({ name: `${viewer}: ${other} mikrofonunu (${otherTone} Hz) duyuyor`, ok: !!micOther && present(micOther, otherTone), detail: micOther ? `${micOther.tones[otherTone]} dB` : 'iz yok' })
    if (micOther) checks.push({ name: `${viewer}: ${other} mikrofon izinde 1200 Hz YOK`, ok: !present(micOther, 1200), detail: `${micOther.tones[1200]} dB` })
  }
  for (const r of received.S) rows.push({ listener: 'S', from: keyOf(r.peer) || '?', role: r.role, mid: r.mid, heard: heard(r).map(f => `${f}Hz(${tones[f]})`).join(', ') || '-', db: r.tones, floor: r.floor, muted: r.muted })
  for (const who of ['A', 'B']) {
    const mic = received.S.find(r => r.peer === USERS[who].id && r.role === 'mic')
    checks.push({ name: `S: ${who} mikrofonunu (${USERS[who].tone} Hz) duyuyor`, ok: !!mic && present(mic, USERS[who].tone), detail: mic ? `${mic.tones[USERS[who].tone]} dB` : 'iz yok' })
  }
  const outShare = outgoing.filter(r => r.role === 'share')
  if (expectShareAudio) checks.push({ name: 'S: giden yayın sesi izi var', ok: outShare.length > 0, detail: `${outShare.length} gönderici` })
  for (const r of outShare) {
    const h = heard(r)
    checks.push({ name: `S → ${keyOf(r.peer) || '?'}: giden yayın sesi ${expectShareAudio ? 'yalnızca 1200 Hz' : 'sohbet sesi içermiyor'}`, ok: expectShareAudio ? h.length === 1 && h[0] === 1200 : !h.some(f => f !== 1200), detail: h.join(',') || '-' })
  }
  for (const r of outgoing.filter(r => r.role === 'mic')) {
    const h = heard(r)
    checks.push({ name: `S → ${keyOf(r.peer) || '?'}: giden mikrofon yalnızca 300 Hz`, ok: h.length === 1 && h[0] === 300, detail: h.join(',') || '-' })
  }
  for (const r of outgoing) rows.push({ listener: `S (giden → ${keyOf(r.peer) || '?'})`, from: 'S', role: r.role, mid: r.mid, heard: heard(r).map(f => `${f}Hz(${tones[f]})`).join(', ') || '-', db: r.tones, floor: r.floor })
  return { rows, checks }
}

// ---------------- Çapraz ilinti (zarf, 10 ms çerçeve) ----------------
const XCORR_NOISE_MAX = 0.3   // gürültü düzeyi üst sınırı (|r|)
const XCORR_CONTROL_MIN = 0.4 // pozitif kontrol alt sınırı (oturum başında jitter tamponu uyum sağlarken ~0.5 görüldü)
// rec[i] (zaman recStart+10i) ile ref[j] (refStart+10j), rec referanstan L çerçeve sonra: j = i + offset - L
function pearsonAtLag(ref, rec, offset, L) {
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0
  for (let i = 0; i < rec.length; i++) {
    const j = i + offset - L
    if (j < 0 || j >= ref.length) continue
    const x = ref[j], y = rec[i]
    n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y
  }
  if (n < 200) return null
  const vx = sxx - sx * sx / n, vy = syy - sy * sy / n
  if (vx <= 1e-15 || vy <= 1e-15) return 0
  return (sxy - sx * sy / n) / Math.sqrt(vx * vy)
}
function xcorr(refRec, recRec, recTrack, freq, maxLagMs = 2000) {
  const ref = refRec.tracks.find(t => t.role === 'ref')?.env[freq]
  const rec = recTrack.env[freq]
  if (!ref || !rec) return null
  const offset = Math.round((recRec.startEpochMs - refRec.startEpochMs) / 10)
  let best = { r: 0, lagMs: null }
  for (let L = 0; L <= maxLagMs / 10; L++) { const r = pearsonAtLag(ref, rec, offset, L); if (r != null && Math.abs(r) > Math.abs(best.r)) best = { r, lagMs: L * 10 } }
  return { maxAbsR: round(Math.abs(best.r), 3), r: round(best.r, 3), lagMs: best.lagMs }
}
function evaluateXcorr(env) {
  const rows = [], checks = []
  for (const viewer of ['A', 'B']) {
    const other = viewer === 'A' ? 'B' : 'A'
    const share = env[viewer].tracks.filter(t => t.peer === USERS.S.id && t.role === 'share')
    const micS = env[viewer].tracks.find(t => t.peer === USERS.S.id && t.role === 'mic')
    const micOther = env[viewer].tracks.find(t => t.peer === USERS[other].id && t.role === 'mic')
    // gürültü tabanı: kendi referansı ile kendisini içermeyen S mikrofon izi
    const noise = micS ? xcorr(env[viewer], env[viewer], micS, USERS[viewer].tone) : null
    if (noise) rows.push({ viewer, what: `kendi sesi ↔ S mikrofon izi (gürültü tabanı)`, ...noise })
    for (const t of share) {
      const own = xcorr(env[viewer], env[viewer], t, USERS[viewer].tone)
      const oth = xcorr(env[other], env[viewer], t, USERS[other].tone)
      rows.push({ viewer, what: `kendi sesi (${USERS[viewer].tone} Hz) ↔ alınan yayın sesi`, ...own })
      rows.push({ viewer, what: `${other} sesi (${USERS[other].tone} Hz) ↔ alınan yayın sesi`, ...oth })
      checks.push({ name: `${viewer}: yayın sesi ↔ kendi sesi ilintisi gürültü düzeyinde (|r| < ${XCORR_NOISE_MAX})`, ok: (own?.maxAbsR ?? 0) < XCORR_NOISE_MAX, detail: `|r|=${own?.maxAbsR} @${own?.lagMs} ms; taban ${noise?.maxAbsR ?? '—'}` })
      checks.push({ name: `${viewer}: yayın sesi ↔ ${other} sesi ilintisi gürültü düzeyinde (|r| < ${XCORR_NOISE_MAX})`, ok: (oth?.maxAbsR ?? 0) < XCORR_NOISE_MAX, detail: `|r|=${oth?.maxAbsR} @${oth?.lagMs} ms` })
    }
    // pozitif kontrol: diğer izleyicinin mikrofonu gerçekten ilintili çıkmalı (yöntem çalışıyor mu?)
    if (micOther) {
      const ctrl = xcorr(env[other], env[viewer], micOther, USERS[other].tone)
      rows.push({ viewer, what: `${other} sesi ↔ ${other} mikrofon izi (pozitif kontrol)`, ...ctrl })
      checks.push({ name: `${viewer}: pozitif kontrol, ${other} mikrofonu ↔ ${other} sesi |r| ≥ ${XCORR_CONTROL_MIN}`, ok: (ctrl?.maxAbsR ?? 0) >= XCORR_CONTROL_MIN, detail: `|r|=${ctrl?.maxAbsR} @${ctrl?.lagMs} ms` })
    }
  }
  return { rows, checks }
}
const envelopeSummary = env => Object.fromEntries(Object.entries(env).map(([k, v]) => [k, { startEpochMs: v.startEpochMs, tracks: v.tracks.map(t => ({ id: t.id, peer: t.peer, role: t.role, frames: t.env[300]?.length })) }]))

// Ses matrisi + çapraz ilinti tek ölçüm
async function measureAudio(users, opts) {
  const { S, A, B } = users
  const [rS, rA, rB, eS, eA, eB] = await Promise.all([
    ev(S, () => window.__e2e.audioReport(3000)), ev(A, () => window.__e2e.audioReport(3000)), ev(B, () => window.__e2e.audioReport(3000)),
    ev(S, ms => window.__e2e.envelopes(ms), T.envelopeMs), ev(A, ms => window.__e2e.envelopes(ms), T.envelopeMs), ev(B, ms => window.__e2e.envelopes(ms), T.envelopeMs),
  ])
  const received = { S: rS, A: rA, B: rB }
  const outgoing = await ev(S, () => window.__e2e.outgoingAudioReport(2000))
  const env = { S: eS, A: eA, B: eB }
  const matrix = evaluateAudio(received, outgoing, opts)
  const x = evaluateXcorr(env)
  return { ...matrix, xcorr: x.rows, checks: [...matrix.checks, ...x.checks], raw: { received, outgoing, envelopes: envelopeSummary(env) } }
}
async function restartStream(users, { surface = 'monitor', leak = null } = {}) {
  const { S, A, B } = users
  await ev(S, ([s, l]) => { window.__e2e.surface = s; window.__e2e.leak = l }, [surface, leak])
  await stopStream(S)
  await wait(1500)
  await startStream(S)
  await wait(2000)
  await Promise.all([ensureWatching(A), ensureWatching(B)])
  await wait(3000)
}

// ---------------- L) Sızıntı bekçisi senaryosu (--leak / --leak-viewer, tek başına) ----------------
const shareTonesOf = rows => rows.filter(r => r.peer === USERS.S.id && r.role === 'share').map(r => ({ tones: r.tones, floor: r.floor, heard: [600, 900, 1200].filter(f => present(r, f)) }))
const guardLog = user => ev(user, () => window.__duckieLeakGuard || null)
async function leakScenario(S, A, B) {
  const checks = []
  await startStream(S)
  const startedAt = Date.now()
  log('L) S yayını başlattı (sızıntılı sistem sesi)')
  await wait(1500)
  await clickWatch(A); await clickWatch(B)
  // Bekçi ~6,5 sn pencere doldurur; o ana kadar izleyiciler sızıntıyı duyar (benzetimin çalıştığını gösterir)
  await wait(1500)
  const before = Object.fromEntries(await Promise.all([['A', A], ['B', B]].map(async ([k, u]) => [k, shareTonesOf(await ev(u, () => window.__e2e.audioReport(1500)))])))
  if (LEAK_VIEWER) {
    // Yayıncı bekçisi gecikmeyi (900 ms) aralığı dışında görür; her izleyici yayın sesini kendinde susturmalı
    const viewerLeak = async user => { try { return await waitFor('izleyici bekçisi', async () => (await guardLog(user))?.leaks?.find(item => item.label === `izleyici:${USERS.S.id}`), 30000, 250) } catch { return null } }
    const [leakA, leakB] = await Promise.all([viewerLeak(A), viewerLeak(B)])
    const detectMs = Date.now() - startedAt
    await wait(500)
    const shareMuted = user => ev(user, () => [...document.querySelectorAll('audio[data-share-audio-track]')].map(audio => audio.muted))
    const muted = { A: await shareMuted(A), B: await shareMuted(B) }
    const logs = { S: await guardLog(S), A: await guardLog(A), B: await guardLog(B), series: { S: S.audioDebug.slice(-15), A: A.audioDebug.slice(-15), B: B.audioDebug.slice(-15) } }
    checks.push({ name: 'Benzetim: bekçiden önce A yayın sesinde 600 Hz var', ok: before.A.some(r => r.heard.includes(600)), detail: JSON.stringify(before.A) })
    for (const [k, leak] of [['A', leakA], ['B', leakB]]) {
      checks.push({ name: `${k}: izleyici bekçisi kendi sesini yayında buldu`, ok: !!leak, detail: leak ? `skor ${leak.score}, gecikme ${leak.lagMs} ms` : JSON.stringify(logs[k]?.last || null) })
      checks.push({ name: `${k}: yayın sesi öğesi susturuldu`, ok: muted[k].length > 0 && muted[k].every(Boolean), detail: JSON.stringify(muted[k]) })
    }
    checks.push({ name: 'S: yayıncı bekçisi 900 ms gecikmeli sızıntıyı kesmedi (aralık dışı, beklenen)', ok: !logs.S?.leaks?.length, detail: JSON.stringify(logs.S?.last || null) })
    log('L-izleyici:', `A ${leakA ? 'susturdu' : 'SUSTURMADI'}, B ${leakB ? 'susturdu' : 'SUSTURMADI'} (${detectMs} ms)`, '| başarısız:', checks.filter(c => !c.ok).length)
    return { mode: 'viewer', checks, detectMs, before, muted, logs }
  }
  let leak = null
  try { leak = await waitFor('yayıncı bekçisi', async () => (await guardLog(S))?.leaks?.find(item => item.label === 'yayinci'), 30000, 250) } catch {}
  const detectMs = leak ? Date.now() - startedAt : null
  await wait(1500)
  const outShare = (await ev(S, () => window.__e2e.outgoingAudioReport(500))).filter(r => r.role === 'share')
  const after = Object.fromEntries(await Promise.all([['A', A], ['B', B]].map(async ([k, u]) => [k, shareTonesOf(await ev(u, () => window.__e2e.audioReport(2500)))])))
  const logs = { S: await guardLog(S), A: await guardLog(A), B: await guardLog(B), series: { S: S.audioDebug.slice(-15), A: A.audioDebug.slice(-15), B: B.audioDebug.slice(-15) } }
  checks.push({ name: 'Benzetim: bekçiden önce A yayın sesinde 600 veya 900 Hz var', ok: before.A.some(r => r.heard.includes(600) || r.heard.includes(900)), detail: JSON.stringify(before.A) })
  checks.push({ name: 'S: sızıntı bekçisi yayın sesini kesti', ok: !!leak, detail: leak ? `skor ${leak.score}, gecikme ${leak.lagMs} ms, yayın başından ${detectMs} ms` : `son: ${JSON.stringify(logs.S?.last || null)}` })
  checks.push({ name: 'S: giden yayın sesi göndericisi boş', ok: outShare.length === 0, detail: `${outShare.length} iz` })
  for (const k of ['A', 'B']) for (const f of [600, 900]) checks.push({ name: `${k}: kesildikten sonra yayın sesinde ${f} Hz YOK`, ok: after[k].every(r => !r.heard.includes(f)), detail: JSON.stringify(after[k].map(r => r.tones[f])) })
  log('L) sızıntı:', leak ? `kesildi (${detectMs} ms, skor ${leak.score})` : 'KESİLMEDİ', '| başarısız:', checks.filter(c => !c.ok).length)
  return { checks, detectMs, leak, before, after, logs }
}

// ---------------- DM uçtan uca şifreleme senaryosu (--dm-e2ee) ----------------
// A-B ve S-B arkadaştır. A ve S girer (anahtarlar oluşur, kurtarma anahtarı "kaydettim" ile kapatılır).
// B eski bir istemci gibi anahtarsız girer (anahtar oluşturma isteği engellenir, cihaz anahtarları silinir).
// A ve S, B'ye yazar: sunucuda zarf (düz metin değil) ve bekleyen alıcı olmalı. S çevrimdışı olur; B açılış
// penceresinden anahtar oluşturur: A'nın çevrimiçi istemcisi (e2ee:keys-ready) hemen, S'nin istemcisi geri
// gelince yeniden mühürler ve B iki mesajı da okur. Sonra karşılıklı DM, yenileme ve çıkış/giriş denetlenir.
async function dismissRecoveryKey(user) {
  const dialog = user.page.getByRole('dialog', { name: /Kurtarma anahtarın/ })
  await dialog.waitFor({ state: 'visible', timeout: 30000 })
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button', { name: 'Kaydettim' }).click()
  await dialog.waitFor({ state: 'hidden', timeout: 5000 })
}
async function sendDm(user, baseUrl, peerId, text) {
  await user.page.goto(`${baseUrl}/dm/${peerId}`)
  await user.page.locator('header span:has-text("Uçtan uca şifreli")').first().waitFor({ timeout: 20000 })
  const input = user.page.getByRole('textbox', { name: 'Direkt mesaj' })
  await input.fill(text)
  await input.press('Enter')
}
async function seesDm(user, baseUrl, peerId, texts) {
  if (!user.page.url().includes(`/dm/${peerId}`)) await user.page.goto(`${baseUrl}/dm/${peerId}`)
  try { for (const text of texts) await user.page.getByText(text).first().waitFor({ timeout: 25000 }) } catch (error) {
    log(user.key, 'görünen mesajlar:', (await user.page.locator('main').last().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(-400))
    throw error
  }
  return true
}
async function dmE2eeScenario(baseUrl, dataDir) {
  const checks = []
  const check = (name, ok, detail = '') => { checks.push({ name, ok: Boolean(ok), detail }); log(`DM ${ok ? 'OK' : 'HATA'}: ${name}${detail ? ` (${detail})` : ''}`) }
  const { decodeChatSnapshot } = await import(pathToFileURL(path.join(repo, 'server', 'src', 'secureChatStore.js')).href)
  const storedDms = () => { try { return JSON.stringify(decodeChatSnapshot(readFileSync(path.join(dataDir, 'direct-messages.json'))).data) } catch { return '' } }
  const storedMessages = () => { try { return Object.values(decodeChatSnapshot(readFileSync(path.join(dataDir, 'direct-messages.json'))).data).flatMap(item => item.messages || []) } catch { return [] } }
  const A = await launchUser('A'), B = await launchUser('B'), S = await launchUser('S')
  for (const user of [A, B, S]) user.page.on('response', response => { if (response.status() >= 400) log(user.key, 'HTTP', response.status(), response.request().method(), new URL(response.url()).pathname) })
  try {
    const fromA = `merhaba-b-${randomBytes(4).toString('hex')}`
    const fromB = `selam-a-${randomBytes(4).toString('hex')}`
    const fromS = `cevrimdisi-${randomBytes(4).toString('hex')}`
    for (const user of [A, S]) { await login(user, baseUrl); await dismissRecoveryKey(user); log(user.key, 'giriş yaptı, anahtar oluştu') }

    // B: E2EE öncesi istemci gibi anahtarsız (girişteki anahtar oluşturma engellenir, cihaz anahtarları silinir)
    const blockKeySetup = route => route.request().method() === 'PUT' ? route.abort() : route.continue()
    await B.page.route('**/users/@me/e2ee', blockKeySetup)
    await login(B, baseUrl)
    await B.page.evaluate(() => new Promise(resolve => { const request = indexedDB.deleteDatabase('duckie-e2ee-identity'); request.onsuccess = request.onerror = request.onblocked = () => resolve(true) }))
    await B.page.unroute('**/users/@me/e2ee', blockKeySetup)
    await sendDm(A, baseUrl, USERS.B.id, fromA)
    check('A, anahtarsız B için "karşı taraf bekleniyor" görür', await A.page.getByText('Uçtan uca şifreli · karşı taraf bekleniyor').first().isVisible().catch(() => false))
    await A.page.getByText(fromA).first().waitFor({ timeout: 20000 })
    await sendDm(S, baseUrl, USERS.B.id, fromS)
    await S.page.getByText(fromS).first().waitFor({ timeout: 20000 })
    await waitFor('bekleyen zarflar yazıldı', async () => storedMessages().filter(item => item.pendingRecipients?.includes(USERS.B.id)).length >= 2, 15000).catch(() => {})
    const pendingStored = storedMessages().filter(item => item.author?.id === USERS.A.id || item.author?.id === USERS.S.id)
    check('anahtarsız B\'ye giden mesajlar zarf olarak saklandı, düz metin yok', pendingStored.length >= 2 && pendingStored.every(item => item.e2ee && !item.content) && !storedDms().includes(fromA) && !storedDms().includes(fromS), pendingStored.map(item => `${item.author?.id}:${item.e2ee ? 'zarf' : 'DUZ'}`).join(','))
    check('zarflarda B bekleyen alıcı', pendingStored.every(item => item.pendingRecipients?.includes(USERS.B.id) && item.e2ee.keys.length === 1))

    // S çevrimdışı olur: B anahtar oluşturduğunda S'nin istemcisi açık değil
    await S.page.goto('about:blank')
    await B.page.goto(`${baseUrl}/dm/${USERS.A.id}`)
    const unlockDialog = B.page.getByRole('dialog', { name: /Şifreli mesajlar/ })
    check('B açılışta tek kilit açma penceresi görür', await unlockDialog.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false))
    check('pencere metni', await unlockDialog.getByText('Şifreli mesajlarını bu cihazda açmak için hesap şifreni bir kez gir.').isVisible().catch(() => false))
    check('kilitli mesaj kilit simgeli satır olarak görünür', await B.page.getByText('Şifreli mesaj · görmek için kilidi aç').first().waitFor({ timeout: 20000 }).then(() => true).catch(() => false))
    const emptyBubbles = await B.page.locator('main article p').evaluateAll(nodes => nodes.filter(node => !node.textContent.trim()).length)
    check('boş mesaj balonu yok', emptyBubbles === 0, `${emptyBubbles} boş balon`)
    // "Şimdi değil" -> DM ekranında satır içi kart; kart üzerinden anahtar oluşturulur
    await unlockDialog.getByRole('button', { name: 'Şimdi değil' }).click()
    const card = B.page.getByRole('form', { name: 'Şifreli mesajların kilidini aç' })
    check('DM ekranında kırmızı hata yerine kilit açma kartı', await card.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false) && !(await B.page.getByText('Mesaj göndermek için şifreli mesaj anahtarlarını aç').count()))
    await card.getByLabel('Kilit açmak için hesap şifren').fill(USERS.B.password)
    await card.getByRole('button', { name: 'Kilidi aç' }).click()
    await dismissRecoveryKey(B)
    log('B anahtar oluşturdu')
    check('A çevrimiçiyken yeniden mühürledi, B A\'nın mesajını okur', await seesDm(B, baseUrl, USERS.A.id, [fromA]).catch(() => false))
    await B.page.goto(`${baseUrl}/dm/${USERS.S.id}`)
    check('S çevrimdışı: B bekleyen yer tutucuyu görür', await B.page.getByText('Bu şifreli mesaj, gönderen tekrar çevrimiçi olduğunda açılacak').first().waitFor({ timeout: 20000 }).then(() => true).catch(() => false))
    await S.page.goto(`${baseUrl}/dm/${USERS.B.id}`)
    check('S geri gelince yeniden mühürledi, B S\'nin mesajını okur', await seesDm(B, baseUrl, USERS.S.id, [fromS]).catch(() => false))
    await waitFor('bekleyenler temizlendi', async () => !storedMessages().some(item => item.pendingRecipients?.length), 15000).catch(() => {})
    check('sunucuda bekleyen alıcı kalmadı, zarflar iki alıcılı', storedMessages().filter(item => item.e2ee).every(item => !item.pendingRecipients?.length && item.e2ee.keys.length === 2))
    await S.browser.close().catch(() => {})

    await sendDm(B, baseUrl, USERS.A.id, fromB)
    check('A, B\'nin şifreli mesajını ve kendi mesajını okur', await seesDm(A, baseUrl, USERS.B.id, [fromA, fromB]).catch(() => false))
    check('mesajlarda kilit simgesi var', await A.page.getByRole('img', { name: 'Uçtan uca şifreli mesaj' }).count() >= 2)
    await waitFor('DM dosyası yazıldı', async () => storedDms().includes('"e2ee"'), 15000).catch(() => {})
    const stored = storedDms()
    check('sunucu verisinde zarf var', stored.includes('"e2ee"'))
    check('sunucu verisinde düz metin yok', stored && !stored.includes(fromA) && !stored.includes(fromB))
    for (const user of [A, B]) await user.page.reload()
    check('yenileme sonrası iki taraf da okur', (await seesDm(A, baseUrl, USERS.B.id, [fromA, fromB]).catch(() => false)) && (await seesDm(B, baseUrl, USERS.A.id, [fromA, fromB]).catch(() => false)))
    await A.page.goto(`${baseUrl}/settings`)
    await A.page.getByRole('button', { name: 'Çıkış Yap' }).click()
    await A.page.waitForURL(url => url.pathname.startsWith('/login'), { timeout: 15000 })
    check('çıkışta cihaz anahtarları silindi', await A.page.evaluate(() => new Promise(resolve => {
      const request = indexedDB.open('duckie-e2ee-identity')
      request.onsuccess = () => { const db = request.result; const read = db.transaction('identity').objectStore('identity').count(); read.onsuccess = () => resolve(read.result === 0); read.onerror = () => resolve(false) }
      request.onerror = () => resolve(false)
    })))
    await login(A, baseUrl)
    check('çıkış/giriş sonrası A geçmişi okur', await seesDm(A, baseUrl, USERS.B.id, [fromA, fromB]).catch(() => false))
    check('yeniden girişte yeni kurtarma anahtarı istenmedi', !(await A.page.getByRole('dialog', { name: /Kurtarma anahtarın/ }).isVisible().catch(() => false)))
  } catch (error) {
    for (const user of [A, B, S]) {
      await user.page.screenshot({ path: path.join(here, 'results', `dm-hata-${user.key}.png`) }).catch(() => {})
      log(user.key, 'sayfa:', user.page.url(), (await user.page.locator('header').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200))
    }
    throw error
  } finally {
    for (const user of [A, B, S]) await user.browser.close().catch(() => {})
  }
  return { checks }
}

// ---------------- M) Ses ve yayın uçtan uca şifreleme (--media-e2ee) ----------------
// Herkes UI'dan giriş yapar, hesap anahtarları girişte açılır. Kontroller: (a) kare şifreleme açıkken ses matrisi,
// (b) 1080p30 yayın seçilen kalitede ve donmasız, (d) anahtarı kilitli izleyici bağlanır ama "doğrulanmadı",
// (c) sinyal aktarımında DTLS parmak izi değiştirilince karşı taraf bağlanmayı reddeder.
async function mediaE2eeScenario({ S, A, B }) {
  const checks = []
  const check = (name, ok, detail = '') => {
    const text = typeof detail === 'string' ? detail : JSON.stringify(detail)
    checks.push({ name, ok: Boolean(ok), detail: text })
    log(`M ${ok ? 'OK' : 'HATA'}: ${name}${text ? ` (${text.slice(0, 160)})` : ''}`)
  }
  const security = user => ev(user, () => window.__duckieMediaE2ee?.security() || null)
  const workerStats = user => ev(user, () => window.__duckieMediaE2ee?.stats() || null)
  const framesOn = !FRAME_E2EE_OFF
  const out = { frames: framesOn, transform: E2EE_TRANSFORM, checks }
  const others = user => ['S', 'A', 'B'].filter(key => key !== user.key)
  const signedAll = state => user => others(user).every(key => state?.[USERS[key].id]?.state === 'encrypted' && state[USERS[key].id].frames === framesOn)
  await waitFor('herkes imzalı bağlandı', async () => {
    for (const user of [S, A, B]) if (!signedAll(await security(user))(user)) return false
    return true
  }, 20000).catch(() => {})
  for (const user of [S, A, B]) {
    const state = await security(user)
    check(`${user.key}: diğer iki kişi imzalı DTLS (gri kilit)${framesOn ? ', kare şifreli' : ', kare şifreleme kapalı'}`, signedAll(state)(user), state)
  }
  check('S: kanal etiketi "Uçtan uca şifreli"', await S.page.getByText('Uçtan uca şifreli').first().isVisible().catch(() => false))

  // (a) Ses matrisi: mikrofon + yayın sesi kare şifreli
  sampler.phase = 'M-ses'
  await startStream(S)
  await wait(3000)
  await clickWatch(A); await clickWatch(B)
  await wait(6000)
  const audio = await measureAudio({ S, A, B })
  out.audio = { rows: audio.rows, xcorr: audio.xcorr }
  for (const item of audio.checks) check(`(a) ${item.name}`, item.ok, item.detail)

  // (b) 1080p30: seçilen kalite, donma yok; işlemci örneklemesi bu fazda
  await setQuality(S, { resolution: 1080, fps: 30 })
  await wait(8000)
  sampler.phase = 'M-1080p30'
  const before = await Promise.all([workerStats(S), workerStats(A)])
  const run = await sampleQuality(S, A, T.mediaSample, '1080p30 uçtan uca')
  const after = await Promise.all([workerStats(S), workerStats(A)])
  sampler.phase = 'M-sonrası'
  out.quality = run
  check('(b) gönderen 1080p', run.sender.frameHeightMedian === 1080, `${run.sender.frameHeightMedian}p@${run.sender.fpsMedian}, ${run.sender.codec}, ${run.sender.encoderImplementation}`)
  // Kare hızı headless yazılım kodlayıcıda işlemciyle sınırlı (iki izleyiciye ayrı 1080p kodlama); kare şifreleme kapalıyken de
  // aynı düşüş görülür. Burada şifrelemenin kare düşürmediği denetlenir: izleyen, gönderenin kodladığı hızı alır.
  check('(b) izleyen 1080p, gönderenin kare hızının en az %90\'ı', run.receiver?.frameHeightMedian === 1080 && run.receiver.fpsMedian >= 0.9 * (run.sender.fpsMedian || 0),
    `${run.receiver?.frameHeightMedian}p@${run.receiver?.fpsMedian}, gönderen ${run.sender.fpsMedian} fps, sınır ${JSON.stringify(run.sender.qualityLimitationReasons)}`)
  check('(b) donma yok', run.receiver?.freezeCount === 0, `${run.receiver?.freezeCount} donma, ${run.receiver?.totalFreezesDuration} sn, kayıp ${run.receiver?.packetsLost}`)
  if (framesOn) {
    const delta = (a, b, key) => (b?.[key] ?? 0) - (a?.[key] ?? 0)
    const seconds = T.mediaSample
    out.crypto = {
      seconds,
      S: { encrypted: delta(before[0], after[0], 'encrypted'), cryptoMs: Math.round(delta(before[0], after[0], 'cryptoMs')), passthrough: delta(before[0], after[0], 'passthrough'), byCodec: after[0]?.byCodec },
      A: { decrypted: delta(before[1], after[1], 'decrypted'), cryptoMs: Math.round(delta(before[1], after[1], 'cryptoMs')), authFailed: delta(before[1], after[1], 'authFailed'), missingKey: delta(before[1], after[1], 'missingKey'), byCodec: after[1]?.byCodec },
    }
    out.crypto.S.workerBusyPct = round(out.crypto.S.cryptoMs / (seconds * 10), 2)
    out.crypto.A.workerBusyPct = round(out.crypto.A.cryptoMs / (seconds * 10), 2)
    check('(b) S kareleri şifreliyor (ses + görüntü)', out.crypto.S.encrypted > 0 && out.crypto.S.passthrough === 0 && after[0]?.byCodec?.opus > 0 && (after[0]?.byCodec?.h264 > 0 || after[0]?.byCodec?.vp8 > 0), out.crypto.S)
    check('(b) A kareleri çözüyor, doğrulama hatası yok', out.crypto.A.decrypted > 0 && out.crypto.A.authFailed === 0, out.crypto.A)
  }

  // (d) Anahtarı kilitli izleyici (eski istemci gibi): bağlanır, "doğrulanmadı" görünür, kareler şifresiz akar
  await leaveVoice(B)
  await wait(1500)
  await ev(B, () => new Promise(resolve => {
    const request = indexedDB.open('duckie-e2ee-identity')
    request.onsuccess = () => { const tx = request.result.transaction('identity', 'readwrite'); tx.objectStore('identity').clear(); tx.oncomplete = tx.onerror = () => resolve(true) }
    request.onerror = () => resolve(false)
  }))
  await B.page.reload()
  await joinVoice(B, baseUrl)
  const bConnected = await waitFor('B iki kişiye bağlandı', () => ev(B, ids => ids.every(id => window.__e2e.connectedPeers().includes(id)), [USERS.S.id, USERS.A.id]), 30000).catch(() => false)
  check('(d) anahtarsız B, S ve A ile bağlandı', bConnected)
  await wait(2000)
  const [sSec, aSec, bSec] = await Promise.all([security(S), security(A), security(B)])
  check('(d) S ve A, B kişisini "doğrulanmadı" (açık kilit) görür', sSec?.[USERS.B.id]?.state === 'plain' && aSec?.[USERS.B.id]?.state === 'plain', { S: sSec?.[USERS.B.id], A: aSec?.[USERS.B.id] })
  check('(d) B, S imzasını doğrular, kare şifreleme yok', bSec?.[USERS.S.id]?.state === 'encrypted' && bSec[USERS.S.id].frames === false, bSec?.[USERS.S.id])
  check('(d) S arayüzünde "Doğrulanmadı" bilgisi', (await S.page.locator('[title*="Doğrulanmadı"]').count()) > 0)
  check('(d) B yayını alıyor', (await ensureWatching(B)) && (await receivingVideo(B)))
  const bAudio = await ev(B, () => window.__e2e.audioReport(3000))
  const bMic = bAudio.find(r => r.peer === USERS.S.id && r.role === 'mic')
  check('(d) B, S mikrofonunu duyuyor', bMic && present(bMic, 300), bMic ? `${bMic.tones[300]} dB` : 'iz yok')
  out.keyless = { S: sSec?.[USERS.B.id], A: aSec?.[USERS.B.id], B: bSec }

  // (c) Ortadaki adam: S'den A'ya giden SDP'nin parmak izi aktarımda değişir; A bağlanmayı reddeder
  await ev(S, id => { window.__e2e.tamperTo = id; window.__e2e.tampered = 0 }, USERS.A.id)
  await leaveVoice(A)
  await wait(1500)
  await joinVoice(A, baseUrl)
  const refused = await waitFor('A, S bağlantısını reddetti', async () => (await security(A))?.[USERS.S.id]?.state === 'mitm', 25000).catch(() => false)
  await wait(8000)
  const aState = (await security(A))?.[USERS.S.id]
  // A ile B'nin yeniden bağlanması (çakışmada başlatanın bekçisi 18 sn sonra yeniden kurar) için ek süre; geçen süre raporlanır
  const abStart = Date.now()
  await waitFor('A, B ile bağlandı', () => ev(A, id => window.__e2e.connectedPeers().includes(id), USERS.B.id), 40000).catch(() => false)
  const abExtraWaitMs = Date.now() - abStart
  const aPeers = await ev(A, () => window.__e2e.connectedPeers())
  const tampered = await ev(S, () => window.__e2e.tampered || 0)
  const aText = await A.page.locator('body').innerText().catch(() => '')
  check('(c) S açıklaması aktarımda değiştirildi', tampered > 0, `${tampered} açıklama`)
  check('(c) A, S için ortadaki adam tespit etti (kırmızı)', refused && aState?.reason === 'fingerprint-mismatch', aState)
  check('(c) A, S ile bağlantı kurmadı', !aPeers.includes(USERS.S.id), aPeers)
  check('(c) A, B ile bağlı kaldı', aPeers.includes(USERS.B.id), { aPeers, abExtraWaitMs, aSeesB: (await security(A))?.[USERS.B.id], bSeesA: (await security(B))?.[USERS.A.id], aPcs: await ev(A, () => window.__e2e.pcs.map(pc => [pc.__e2ePeer, pc.connectionState, pc.signalingState])) })
  check('(c) A uyarıyı kişinin adıyla gördü', aText.includes(`${USERS.S.displayName || USERS.S.name} ile ses bağlantısı kurulmadı`) && aText.includes('ortadaki adam'), aText.match(/[^\n]*ortadaki adam[^\n]*/)?.[0] || '')
  await ev(S, () => { window.__e2e.tamperTo = null })
  out.mitm = { tampered, state: aState, connectedPeers: aPeers }
  await stopStream(S).catch(() => {})
  return out
}

// ---------------- Ana akış ----------------
if (LIVE && flag('delete-test-server')) { loadLiveAccounts(); await deleteLiveServer(TARGET); process.exit(0) }
const result = { label: LABEL, appSource: app.source, live: LIVE, target: TARGET || null, startedAt: new Date().toISOString(), quick: QUICK, leak: LEAK ? (LEAK_VIEWER ? 'viewer' : 'streamer') : null, leakSim: LEAK_SIM, durations: T, host: { platform: `${os.platform()} ${os.release()}`, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, memGB: round(os.totalmem() / 2 ** 30) }, scenarios: {}, errors: [] }
let server, vite, users = {}, sampler, baseUrl, dataDir
// DM senaryosu sunucunun diskteki sohbet dosyasını açabilmek için aynı saklama anahtarını kullanır
if ((DM_E2EE || MEDIA_E2EE) && !/^[0-9a-f]{64}$/i.test(process.env.MESSAGE_MEDIA_ENCRYPTION_KEY || '')) process.env.MESSAGE_MEDIA_ENCRYPTION_KEY = randomBytes(32).toString('hex')
try {
  if (LIVE) {
    loadLiveAccounts()
    if (!(await fetch(`${TARGET}/api/health`).catch(() => null))?.ok) throw new Error(`${TARGET}/api/health yanıt vermiyor`)
    const { serverId } = await setupLive(TARGET)
    SERVER_PATH = `/servers/${serverId}`
    baseUrl = TARGET
    log('canlı hedef', TARGET, 'sunucu', serverId)
  } else {
    dataDir = seed()
    server = await startServer(dataDir)
    vite = await startVite(server.port)
    baseUrl = vite.url
    log('sunucu', server.port, 'istemci', vite.url)
  }
  dmMode: {
  if (DM_E2EE) {
    if (LIVE) throw new Error('--dm-e2ee yalnızca yerel sunucuyla çalışır (sunucu verisi okunur).')
    result.scenarios.DM = await dmE2eeScenario(baseUrl, dataDir)
    break dmMode
  }
  for (const key of ['S', 'A', 'B']) users[key] = await launchUser(key)
  result.browser = users.S.browser.version()
  sampler = new ResourceSampler(Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.pid])))
  sampler.start()
  for (const key of ['S', 'A', 'B']) {
    await login(users[key], baseUrl); log(key, 'giriş yaptı')
    // Girişte hesap anahtarları oluşur; kurtarma anahtarı penceresi kanal tıklamasını kapatmasın
    if (MEDIA_E2EE) await dismissRecoveryKey(users[key]).catch(() => log(key, 'kurtarma anahtarı penceresi görünmedi'))
  }
  sampler.phase = 'ses-katılım'
  for (const key of ['S', 'A', 'B']) { await joinVoice(users[key], baseUrl); await wait(1500) }
  await waitFor('herkes birbirine bağlı', async () => (await Promise.all(Object.values(users).map(u => ev(u, () => window.__e2e.connectedPeers().length)))).every(n => n >= 2), 45000)
  log('3 kişi ses kanalında, P2P bağlı')
  const { S, A, B } = users
  main: {
  if (LEAK) { result.scenarios.L = await leakScenario(S, A, B); break main }
  if (MEDIA_E2EE) { result.scenarios.M = await mediaE2eeScenario(users); break main }

  // ---- A) Ses matrisi (tüm ekran) + çapraz ilinti + D) ilk kare ----
  sampler.phase = 'A-ses-matrisi'
  await startStream(S)
  log('S yayını başlattı (720p30, tüm ekran)')
  await wait(3000)
  const watchA = await clickWatch(A)
  const watchB = await clickWatch(B)
  // tam çözünürlüğe ulaşma süresi
  const toFull = async (user, clickedAt, targetH) => {
    try { await waitFor('tam çözünürlük', async () => { const st = await ev(user, () => window.__e2e.stats()); const r = activeInbound(st); return r && r.frameHeight >= targetH }, 20000, 100); return Date.now() - clickedAt } catch { return null }
  }
  const [fullA, fullB] = await Promise.all([toFull(A, watchA, QUALITIES[0].resolution), toFull(B, watchB, QUALITIES[0].resolution)])
  await wait(5000)
  const firstFrame = async user => ev(user, () => window.__e2e.firstFrames.map(f => ({ clickToFirstFrameMs: f.lastClick != null ? Math.round(f.firstFrameAt - f.lastClick) : null, attachToFirstFrameMs: Math.round(f.firstFrameAt - f.attachedAt), width: f.width, height: f.height })))
  result.scenarios.D = { runs: [{ viewer: 'A', quality: '720p30', frames: await firstFrame(A), clickToFullResMs: fullA }, { viewer: 'B', quality: '720p30', frames: await firstFrame(B), clickToFullResMs: fullB }] }
  const displayRequests = await ev(S, () => window.__e2e.displayRequests)
  result.scenarios.A = { surface: 'monitor', ...(await measureAudio(users)), displayAudioConstraints: displayRequests[0]?.audio, firstCaptureRequest: displayRequests[0] }
  log('A) ses matrisi (tüm ekran):', result.scenarios.A.checks.filter(c => !c.ok).length, 'başarısız kontrol')

  // ---- A2) Tek pencere paylaşımı (displaySurface 'window', Windows Chrome gibi sessiz) ----
  sampler.phase = 'A2-pencere'
  await restartStream(users, { surface: 'window' })
  const [videoA, videoB] = await Promise.all([receivingVideo(A), receivingVideo(B)])
  const win = await measureAudio(users, { expectShareAudio: false })
  win.checks.unshift({ name: 'A: pencere yayınının görüntüsü geliyor', ok: videoA, detail: '' }, { name: 'B: pencere yayınının görüntüsü geliyor', ok: videoB, detail: '' })
  result.scenarios.A2 = { surface: 'window', ...win }
  log('A2) ses matrisi (pencere):', win.checks.filter(c => !c.ok).length, 'başarısız kontrol')

  // ---- L) Sızıntı benzetimi (negatif kontrol) ----
  if (LEAK_SIM) {
    result.scenarios.L = { variants: [] }
    for (const leak of ['false', 'true']) {
      sampler.phase = `L-sızıntı-${leak}`
      const leaksBefore = (await guardLog(S))?.leaks?.length || 0
      const startedAt = Date.now()
      await restartStream(users, { surface: 'monitor', leak })
      // Benzetim çalışıyor mu: bekçi devreye girmeden hemen önceki yayın sesi (A tarafı)
      const early = shareTonesOf(await ev(A, () => window.__e2e.audioReport(1000)))
      // restrictOwnAudio:true bildirildiğinde ses korunur; sızıntı bekçisinin ~6,5 sn penceresi dolsun (en çok 30 sn)
      let guardHit = null
      try { guardHit = await waitFor('yayıncı bekçisi', async () => (await guardLog(S))?.leaks?.slice(leaksBefore).find(item => item.label === 'yayinci'), leak === 'true' ? 30000 : 1000, 250) } catch {}
      const detectMs = guardHit ? Date.now() - startedAt : null
      if (guardHit) await wait(1500)
      const m = await measureAudio(users, { expectShareAudio: false })
      const outShare = m.raw.outgoing.filter(r => r.role === 'share')
      const reported = await ev(S, () => window.__e2e.shareAudioTrack?.getSettings?.().restrictOwnAudio ?? null)
      const keptAudio = outShare.length > 0 && outShare.some(r => present(r, 1200))
      const leakChecks = m.checks.filter(c => /YOK|ilintisi|sohbet sesi/.test(c.name))
      leakChecks.unshift({ name: `Benzetim etkin: getSettings().restrictOwnAudio=${leak} bildirildi`, ok: String(reported) === leak || reported === null, detail: `bildirilen ${reported}${reported === null ? ' (ses izi uygulamaca atıldı)' : ''}` })
      if (leak === 'true') {
        leakChecks.push({ name: 'Benzetim: bekçiden önce A yayın sesinde 600 veya 900 Hz var', ok: early.some(r => r.heard.includes(600) || r.heard.includes(900)), detail: JSON.stringify(early) })
        leakChecks.push({ name: 'S: sızıntı bekçisi yayın sesini kesti', ok: !!guardHit, detail: guardHit ? `skor ${guardHit.score}, gecikme ${guardHit.lagMs} ms, yeniden başlatmadan ${detectMs} ms` : `son: ${JSON.stringify((await guardLog(S))?.last || null)}` })
      }
      leakChecks.push({ name: 'S: giden yayın sesi sohbet sesi taşımıyor (iz yok ya da yalnız 1200 Hz)', ok: outShare.every(r => ![600, 900].some(f => present(r, f))), detail: `${outShare.length} iz` })
      result.scenarios.L.variants.push({ leak, reportedRestrictOwnAudio: reported, appKeptSystemAudio: keptAudio, guard: guardHit, detectMs, early, outgoingShareHeard: outShare.map(r => ({ to: keyOf(r.peer), heard: Object.keys(r.tones).filter(f => present(r, f)) })), ...m, checks: leakChecks, pass: leakChecks.every(c => c.ok) })
      log(`L) sızıntı benzetimi restrictOwnAudio=${leak}:`, leakChecks.every(c => c.ok) ? 'GEÇTİ' : 'KALDI', `(sistem sesi ${keptAudio ? 'korundu' : 'atıldı'}${guardHit ? `, bekçi ${detectMs} ms` : ''})`)
    }
  }
  sampler.phase = 'A-geri-dönüş'
  await restartStream(users, { surface: 'monitor' })

  // ---- B) Kalite ----
  result.scenarios.B = { runs: [] }
  for (const q of QUALITIES) {
    const name = `${q.resolution}p${q.fps}`
    sampler.phase = `B-${name}`
    // 1) Canlı değişim (yayın sürerken menüden)
    await setQuality(S, q)
    const params = await ev(S, () => window.__e2e.senderParams())
    await wait(6000)
    const live = await sampleQuality(S, A, T.liveSample, `${name} canlı değişim`)
    // 2) Yeniden başlatma (tercih kayıtlı, yeni yakalama)
    await stopStream(S)
    await wait(1500)
    const restartAt = Date.now()
    await startStream(S)
    // İzlemeyi bırakmamış A: yayın yeniden başlayınca görüntü kendiliğinden geliyor mu?
    const showing = d => d.videoElements.some(v => v.tracks.some(t => t.remote && t.readyState === 'live') && v.h > 0)
    const diagEarly = await (async () => { await wait(3000); return ev(A, () => window.__e2e.videoDiag()) })()
    let resumeMs = null, diagLate = diagEarly
    for (let i = 0; i < 40 && resumeMs == null; i++) {
      diagLate = await ev(A, () => window.__e2e.videoDiag())
      if (showing(diagLate)) resumeMs = Date.now() - restartAt
      else await wait(500)
    }
    const restartRecord = { resumeMsForContinuingViewer: resumeMs, stuckOnLoading: resumeMs == null && diagLate.loadingText, diagAfter3s: diagEarly, diagFinal: diagLate, engineA: await ev(A, () => window.__e2e.engineDiag()), engineS: await ev(S, () => window.__e2e.engineDiag()) }
    if (resumeMs == null) log(`A: yeniden başlatmadan sonra ${Math.round((Date.now() - restartAt) / 1000)} sn içinde görüntü gelmedi (yükleniyor yazısı: ${diagLate.loadingText})`)
    // A yayından çıkıp yeniden izler: ilk kare süresi örneği
    if (await stopWatching(A)) await wait(2000)
    let clickAt = null
    try { clickAt = await clickWatch(A, 5000) } catch { log('A için Yayını İzle düğmesi yok (izleme durumu takılı)') }
    const full = clickAt ? await toFull(A, clickAt, q.resolution) : null
    if (await watchVisible(B)) await clickWatch(B)
    await wait(5000)
    const frames = await firstFrame(A)
    result.scenarios.D.runs.push({ viewer: 'A', quality: name, frames: clickAt ? frames.slice(-1) : [], clickToFullResMs: full, rewatchClicked: !!clickAt, ...restartRecord })
    const restartParams = await ev(S, () => window.__e2e.senderParams())
    const display = (await ev(S, () => window.__e2e.displayRequests)).slice(-1)[0]
    const steady = await sampleQuality(S, A, T.qualitySample, `${name} yeniden başlatma`)
    const match = r => ({ resolution: r.sender.frameHeightMedian === q.resolution && r.receiver?.frameHeightMedian === q.resolution, fps: (r.sender.fpsMedian ?? 0) >= q.fps * 0.9 && (r.receiver?.fpsMedian ?? 0) >= q.fps * 0.9 })
    result.scenarios.B.runs.push({ selected: q, name, liveChange: { ...live, senderParams: params, match: match(live) }, restart: { ...steady, captureRequest: display, senderParams: restartParams, match: match(steady) } })
    log(`B) ${name}: gönderen ${steady.sender.frameHeightMedian}p@${steady.sender.fpsMedian} alan ${steady.receiver?.frameHeightMedian}p@${steady.receiver?.fpsMedian} sınır=${JSON.stringify(steady.sender.qualityLimitationReasons)}`)
  }

  // ---- T) İlk kare p50/p95 (≥10 izle tıklaması, 720p30) ----
  sampler.phase = 'T-ilk-kare'
  await setQuality(S, QUALITIES[0])
  await wait(4000)
  const ttff = []
  for (let i = 0; i < T.ttffClicks; i++) {
    const user = i % 2 ? B : A
    if (await stopWatching(user)) await wait(1500)
    ttff.push({ viewer: user.key, ...(await timedWatch(user)) })
    await wait(1000)
  }
  const tt = ttff.filter(x => x.ok).map(x => x.clickToFirstFrameMs)
  result.scenarios.T = { quality: '720p30', clicks: ttff, p50: quantile(tt, 0.5), p95: quantile(tt, 0.95), max: tt.length ? Math.max(...tt) : null, okCount: tt.length }
  log(`T) ilk kare: ${tt.length}/${ttff.length} tıklama, p50 ${result.scenarios.T.p50} ms, p95 ${result.scenarios.T.p95} ms`)

  // ---- F) Katıl/ayrıl + izle aç/kapa döngüsü (yayın sürerken) ----
  sampler.phase = 'F-churn'
  await Promise.all([ensureWatching(A), ensureWatching(B)])
  const churn = { cycles: [], encoderSamples: [] }
  let churning = true
  const encLoop = (async () => {
    while (churning) {
      const st = await ev(S, () => window.__e2e.stats()).catch(() => [])
      churn.encoderSamples.push({ t: Date.now(), A: outboundTo(st, USERS.A.id)?.framesEncoded ?? null, B: outboundTo(st, USERS.B.id)?.framesEncoded ?? null })
      await wait(250)
    }
  })()
  for (let k = 0; k < T.churnCycles; k++) {
    const churner = k % 2 ? B : A, stayer = k % 2 ? A : B
    const t0 = Date.now()
    const before = activeInbound(await ev(stayer, () => window.__e2e.stats()))
    const step = {}
    try {
      await leaveVoice(churner)
      await wait(1500)
      await joinVoice(churner)
      await waitFor(`${churner.key} S'ye bağlandı`, () => ev(churner, id => window.__e2e.connectedPeers().includes(id), USERS.S.id), 20000)
      step.rejoinWatch = await timedWatch(churner)
      await wait(1000)
      if (await stopWatching(churner)) await wait(800)
      step.toggleWatch = await timedWatch(churner)
      await wait(1500)
    } catch (er) { step.error = er.message }
    const after = activeInbound(await ev(stayer, () => window.__e2e.stats()))
    const t1 = Date.now()
    const enc = churn.encoderSamples.filter(s => s.t >= t0 && s.t <= t1).map(s => ({ t: s.t, f: s[stayer.key] })).filter(s => s.f != null)
    let maxStallMs = 0, stallStart = null
    for (let i = 1; i < enc.length; i++) {
      if (enc[i].f <= enc[i - 1].f) { stallStart ??= enc[i - 1].t; maxStallMs = Math.max(maxStallMs, enc[i].t - stallStart) } else stallStart = null
    }
    const sameTrack = before && after && before.trackIdentifier === after.trackIdentifier
    churn.cycles.push({
      cycle: k + 1, churner: churner.key, stayer: stayer.key, seconds: round((t1 - t0) / 1000), ...step,
      stayerFreezeCount: sameTrack ? (after.freezeCount || 0) - (before.freezeCount || 0) : null,
      stayerFreezeSec: sameTrack ? round((after.totalFreezesDuration || 0) - (before.totalFreezesDuration || 0), 2) : null,
      stayerDecodedFps: sameTrack ? round(((after.framesDecoded || 0) - (before.framesDecoded || 0)) / ((t1 - t0) / 1000)) : null,
      stayerSameTrack: !!sameTrack,
      encoderToStayerFps: enc.length > 1 ? round((enc[enc.length - 1].f - enc[0].f) / ((enc[enc.length - 1].t - enc[0].t) / 1000)) : null,
      encoderToStayerMaxStallMs: maxStallMs,
    })
    log(`F) döngü ${k + 1}: ${churner.key} ayrıl/katıl/izle, ${stayer.key} donma ${churn.cycles.at(-1).stayerFreezeCount} (kodlayıcı ${churn.cycles.at(-1).encoderToStayerFps} fps, en uzun duraklama ${maxStallMs} ms)${step.error ? ' HATA ' + step.error : ''}`)
  }
  churning = false
  await encLoop
  delete churn.encoderSamples
  result.scenarios.F = churn

  // ---- C) Donma: 3 dk × 720p30 / 1080p30 / 1080p60 ----
  result.scenarios.C = { runs: [] }
  for (const q of QUALITIES) {
    const name = `${q.resolution}p${q.fps}`
    sampler.phase = `C-donma-${name}`
    await Promise.all([ensureWatching(A), ensureWatching(B)])
    await setQuality(S, q)
    await wait(6000)
    let own = false
    try { await waitFor('A video öğesi', () => ev(A, () => window.__e2e.startFrameLog()), 20000) } catch {
      own = await ev(A, () => window.__e2e.startFrameLog(true))
      log(`C) ${name}: A arayüzünde yayın görüntüsü yok; kare aralığı ${own ? 'testin kendi video öğesiyle' : 'ölçülemedi'}`)
      result.scenarios.Cdiag = await ev(A, () => window.__e2e.videoDiag())
    }
    const run = await sampleQuality(S, A, T.freeze, `${name} uzun yayın`)
    result.scenarios.C.runs.push({ name, selected: q, ...run, frameIntervals: await ev(A, () => window.__e2e.stopFrameLog()) })
    log(`C) ${name}: donma ${run.receiver?.freezeCount}, ${run.receiver?.totalFreezesDuration} sn`)
  }
  if (flag('throttle')) {
    sampler.phase = 'C-kısıtlı'
    const cdp = await S.context.newCDPSession(S.page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 50, downloadThroughput: -1, uploadThroughput: 2_000_000 / 8 })
    await ev(A, () => window.__e2e.startFrameLog(true))
    const throttled = await sampleQuality(S, A, T.throttled, 'CDP 2 Mbps/50 ms')
    result.scenarios.C.throttled = { ...throttled, frameIntervals: await ev(A, () => window.__e2e.stopFrameLog()) }
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  }
  await stopStream(S).catch(() => {})
  } // main
  } // dmMode
} catch (er) {
  result.errors.push(String(er?.stack || er))
  log('HATA', er?.message || er)
  for (const u of Object.values(users)) await u.page?.screenshot({ path: path.join(here, 'results', `hata-${u.key}.png`) }).catch(() => {})
} finally {
  sampler?.stop()
  result.scenarios.E = { perPhase: sampler?.summary() || [] }
  result.streamDrops = streamDrops
  result.finishedAt = new Date().toISOString()
  // Ses kanalından çık (canlıda kanal boş kalsın)
  for (const u of Object.values(users)) await leaveVoice(u, 3000).catch(() => {})
  await wait(1000)
  for (const u of Object.values(users)) await u.browser?.close().catch(() => {})
  await vite?.server.close().catch(() => {})
  server?.child.kill()
  const outDir = path.join(here, 'results')
  mkdirSync(outDir, { recursive: true })
  const stamp = result.startedAt.replace(/[:.]/g, '-').slice(0, 19)
  const base = path.join(outDir, `${LABEL}-${stamp}`)
  writeFileSync(`${base}.json`, JSON.stringify(result, null, 2))
  const { renderMarkdown, failedChecks } = await import('./report.mjs')
  writeFileSync(`${base}.md`, renderMarkdown(result))
  const failed = failedChecks(result)
  log('rapor:', `${base}.md`, `| başarısız kontrol: ${failed.length}`)
  process.exit(result.errors.length || failed.length ? 1 : 0)
}
