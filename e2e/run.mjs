// Duckie uçtan uca yayın/ses doğrulama koşucusu.
// Kullanım: cd e2e && npm test            (tam koşu, ~12 dk)
//           node run.mjs --quick          (kısa koşu, geliştirme için)
//           node run.mjs --label baseline (rapor dosya adı öneki)
//           node run.mjs --headed         (pencereleri göster)
//           node run.mjs --rnnoise        (mikrofonda RNNoise açık kalsın)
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

// --ref <git ref>: uygulamayı çalışma ağacından değil, o committen (git archive) çalıştır.
// Böylece başkaları kodu değiştirirken de taban ölçüm sabit bir sürüme karşı alınır.
function prepareApp() {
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
const LEAK_VIEWER = flag('leak-viewer')
const LEAK = flag('leak') || LEAK_VIEWER
const LABEL = option('label', LEAK ? 'leak' : QUICK ? 'quick' : 'run')
const T = {
  qualitySample: QUICK ? 15 : 60,
  liveSample: QUICK ? 6 : 10,
  freeze: QUICK ? 30 : 150,
  throttled: QUICK ? 20 : 90,
}
const QUALITIES = [{ resolution: 720, fps: 30 }, { resolution: 1080, fps: 30 }, { resolution: 1080, fps: 60 }]
const USERS = {
  S: { id: 'user-s', name: 'yayinci', tone: 300 },
  A: { id: 'user-a', name: 'izleyicia', tone: 600 },
  B: { id: 'user-b', name: 'izleyicib', tone: 900 },
}
const byId = Object.fromEntries(Object.entries(USERS).map(([key, u]) => [u.id, key]))
const PASSWORD = 'E2e-Duckie-sifre-1'
const wait = ms => new Promise(r => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const round = (v, d = 1) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d)
const median = arr => { const s = arr.filter(v => v != null && Number.isFinite(v)).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null }
const mean = arr => { const s = arr.filter(v => v != null && Number.isFinite(v)); return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null }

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
    return { id: u.id, username: u.name, displayName: u.name, email: `${u.name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(PASSWORD, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online', avatarColor: '#5865f2' }
  }
  const now = Date.now()
  writeFileSync(path.join(dataDir, 'accounts.json'), JSON.stringify({ users: Object.values(USERS).map(account), sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const server = {
    id: 'srv1', ownerId: USERS.S.id, name: 'E2E Sunucu',
    channels: [{ id: 'txt', name: 'genel', type: 'text' }, { id: 'vc', name: 'E2E Ses', type: 'voice' }],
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
  const child = spawn(process.execPath, ['src/index.js'], { cwd: path.join(repo, 'server'), env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: path.join(dataDir, 'accounts.json'), NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'pipe'] })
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
async function launchUser(key, baseUrl) {
  const u = USERS[key]
  const browser = await chromium.launch({
    // shortcut: tam chrome.exe bu makinede SxS hatasıyla açılmıyor; headless-shell kullanılıyor. Düzelirse --full-chrome.
    ...(flag('full-chrome') ? { channel: 'chromium' } : {}),
    headless: !flag('headed'),
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', `--e2e-user=${key}`],
  })
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, permissions: ['microphone', 'camera'] })
  await context.addInitScript(cfg => { window.__E2E_CFG = cfg }, { tone: u.tone, rnnoise: flag('rnnoise'), userId: u.id, quality: key === 'S' ? QUALITIES[0] : null, leak: LEAK, leakDelayMs: key === 'S' && LEAK_VIEWER ? 900 : 0 })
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
  await page.fill('#login-email', `${user.name}@example.com`)
  await page.fill('#login-password', PASSWORD)
  await page.press('#login-password', 'Enter')
  await page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 20000 })
}

async function joinVoice(user, baseUrl) {
  const { page } = user
  await page.goto(`${baseUrl}/servers/srv1`)
  await page.getByText('E2E Ses', { exact: true }).first().click({ timeout: 20000 })
}
const ev = (user, fn, arg) => user.page.evaluate(fn, arg)
async function waitFor(desc, fn, timeout = 30000, interval = 250) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) { last = await fn().catch(er => { last = er; return false }); if (last) return last; await wait(interval) }
  throw new Error(`Zaman aşımı: ${desc}`)
}
async function clickButton(user, selector, timeout = 10000) { await user.page.locator(selector).first().click({ timeout }) }
async function startStream(S) {
  await clickButton(S, 'button[title="Ekran paylaş"], button[title="Yayın Başlat"]')
  await waitFor('yayın başladı', () => ev(S, () => !!window.__e2e.shareAudioTrack && document.querySelector('button[title="Yayını durdur"], button[title="Yayını Durdur"]') !== null), 15000)
}
async function stopStream(S) {
  await clickButton(S, 'button[title="Yayını durdur"], button[title="Yayını Durdur"]')
  await waitFor('yayın durdu', () => ev(S, () => !document.querySelector('button[title="Yayını durdur"], button[title="Yayını Durdur"]')), 10000)
}
async function clickWatch(user, timeout = 20000) {
  const button = user.page.getByRole('button', { name: /Yayını İzle/ }).first()
  await button.waitFor({ state: 'visible', timeout })
  const t = Date.now()
  await button.click()
  return t
}

// ---------------- İstatistik yardımcıları ----------------
function pickRows(stats, type, peerId) {
  const all = stats.flatMap(p => p.rows.filter(r => r.type === type).map(r => ({ ...r, peer: p.peer, pc: p.pc })))
  const withPeer = peerId ? all.filter(r => r.peer === peerId) : all
  return withPeer.length ? withPeer : all
}
function activeInbound(stats) { return stats.flatMap(p => p.rows.filter(r => r.type === 'inbound-rtp' && (r.framesDecoded || 0) > 0).map(r => ({ ...r, peer: p.peer }))).sort((a, b) => (b.bytesReceived || 0) - (a.bytesReceived || 0))[0] || null }
function codecOf(stats, codecId) { for (const p of stats) for (const r of p.rows) if (r.type === 'codec' && r.id === codecId) return r.mimeType; return null }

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
function evaluateAudio(received, outgoing) {
  const checks = []
  const rows = []
  const tones = { 300: 'S', 600: 'A', 900: 'B', 1200: 'S-yayın' }
  const heard = r => Object.keys(tones).filter(f => present(r, f)).map(Number)
  for (const viewer of ['A', 'B']) {
    for (const r of received[viewer]) {
      const from = byId[r.peer] || (r.pcHasVideo ? 'S?' : '?')
      const h = heard(r)
      rows.push({ listener: viewer, from, role: r.role, mid: r.mid, heard: h.map(f => `${f}Hz(${tones[f]})`).join(', ') || '-', db: r.tones, floor: r.floor, muted: r.muted })
    }
    const fromS = received[viewer].filter(r => r.peer === USERS.S.id)
    const share = fromS.filter(r => r.role === 'share')
    const other = viewer === 'A' ? 'B' : 'A'
    const own = USERS[viewer].tone, otherTone = USERS[other].tone
    checks.push({ name: `${viewer}: S yayın sesi izi var`, ok: share.length > 0, detail: `${share.length} iz` })
    for (const r of share) {
      checks.push({ name: `${viewer}: yayın sesinde 1200 Hz var`, ok: present(r, 1200), detail: `${r.tones[1200]} dB (taban ${r.floor})` })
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
  for (const r of received.S) rows.push({ listener: 'S', from: byId[r.peer] || '?', role: r.role, mid: r.mid, heard: heard(r).map(f => `${f}Hz(${tones[f]})`).join(', ') || '-', db: r.tones, floor: r.floor, muted: r.muted })
  for (const who of ['A', 'B']) {
    const mic = received.S.find(r => r.peer === USERS[who].id && r.role === 'mic')
    checks.push({ name: `S: ${who} mikrofonunu (${USERS[who].tone} Hz) duyuyor`, ok: !!mic && present(mic, USERS[who].tone), detail: mic ? `${mic.tones[USERS[who].tone]} dB` : 'iz yok' })
  }
  const outShare = outgoing.filter(r => r.role === 'share')
  checks.push({ name: 'S: giden yayın sesi izi var', ok: outShare.length > 0, detail: `${outShare.length} gönderici` })
  for (const r of outShare) {
    const h = heard(r)
    checks.push({ name: `S → ${byId[r.peer] || '?'}: giden yayın sesi yalnızca 1200 Hz`, ok: h.length === 1 && h[0] === 1200, detail: h.join(',') || '-' })
  }
  for (const r of outgoing.filter(r => r.role === 'mic')) {
    const h = heard(r)
    checks.push({ name: `S → ${byId[r.peer] || '?'}: giden mikrofon yalnızca 300 Hz`, ok: h.length === 1 && h[0] === 300, detail: h.join(',') || '-' })
  }
  for (const r of outgoing) rows.push({ listener: `S (giden → ${byId[r.peer] || '?'})`, from: 'S', role: r.role, mid: r.mid, heard: heard(r).map(f => `${f}Hz(${tones[f]})`).join(', ') || '-', db: r.tones, floor: r.floor })
  return { rows, checks }
}

// ---------------- L) Sızıntı benzetimi ----------------
async function leakScenario(S, A, B) {
  const checks = []
  const shareTones = rows => rows.filter(r => r.peer === USERS.S.id && r.role === 'share').map(r => ({ tones: r.tones, floor: r.floor, heard: [600, 900, 1200].filter(f => present(r, f)) }))
  const guardLog = user => ev(user, () => window.__duckieLeakGuard || null)
  await startStream(S)
  const startedAt = Date.now()
  log('L) S yayını başlattı (sızıntılı sistem sesi)')
  await wait(1500)
  await clickWatch(A); await clickWatch(B)
  // Bekçi ~6,5 sn pencere doldurur; o ana kadar izleyiciler sızıntıyı duyar (benzetimin çalıştığını gösterir)
  await wait(1500)
  const before = Object.fromEntries(await Promise.all([['A', A], ['B', B]].map(async ([k, u]) => [k, shareTones(await ev(u, () => window.__e2e.audioReport(1500)))])))
  if (LEAK_VIEWER) {
    // Yayıncı bekçisi gecikmeyi (900 ms) aralığı dışında görür; her izleyici yayın sesini kendinde susturmalı
    const viewerLeak = async user => { try { return await waitFor('izleyici bekçisi', async () => (await guardLog(user))?.leaks?.find(item => item.label === 'izleyici:user-s'), 30000, 250) } catch { return null } }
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
  const after = Object.fromEntries(await Promise.all([['A', A], ['B', B]].map(async ([k, u]) => [k, shareTones(await ev(u, () => window.__e2e.audioReport(2500)))])))
  const logs = { S: await guardLog(S), A: await guardLog(A), B: await guardLog(B), series: { S: S.audioDebug.slice(-15), A: A.audioDebug.slice(-15), B: B.audioDebug.slice(-15) } }
  checks.push({ name: 'Benzetim: bekçiden önce A yayın sesinde 600 veya 900 Hz var', ok: before.A.some(r => r.heard.includes(600) || r.heard.includes(900)), detail: JSON.stringify(before.A) })
  checks.push({ name: 'S: sızıntı bekçisi yayın sesini kesti', ok: !!leak, detail: leak ? `skor ${leak.score}, gecikme ${leak.lagMs} ms, yayın başından ${detectMs} ms` : `son: ${JSON.stringify(logs.S?.last || null)}` })
  checks.push({ name: 'S: giden yayın sesi göndericisi boş', ok: outShare.length === 0, detail: `${outShare.length} iz` })
  for (const k of ['A', 'B']) for (const f of [600, 900]) checks.push({ name: `${k}: kesildikten sonra yayın sesinde ${f} Hz YOK`, ok: after[k].every(r => !r.heard.includes(f)), detail: JSON.stringify(after[k].map(r => r.tones[f])) })
  log('L) sızıntı:', leak ? `kesildi (${detectMs} ms, skor ${leak.score})` : 'KESİLMEDİ', '| başarısız:', checks.filter(c => !c.ok).length)
  return { checks, detectMs, leak, before, after, logs }
}

// ---------------- Ana akış ----------------
const result = { label: LABEL, appSource: app.source, startedAt: new Date().toISOString(), quick: QUICK, durations: T, host: { platform: `${os.platform()} ${os.release()}`, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, memGB: round(os.totalmem() / 2 ** 30) }, scenarios: {}, errors: [] }
let server, vite, users = {}, sampler
try {
  const dataDir = seed()
  server = await startServer(dataDir)
  vite = await startVite(server.port)
  log('sunucu', server.port, 'istemci', vite.url)
  for (const key of ['S', 'A', 'B']) users[key] = await launchUser(key, vite.url)
  result.browser = users.S.browser.version()
  sampler = new ResourceSampler(Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.pid])))
  sampler.start()
  for (const key of ['S', 'A', 'B']) { await login(users[key], vite.url); log(key, 'giriş yaptı') }
  sampler.phase = 'ses-katılım'
  for (const key of ['S', 'A', 'B']) { await joinVoice(users[key], vite.url); await wait(1500) }
  await waitFor('herkes birbirine bağlı', async () => (await Promise.all(Object.values(users).map(u => ev(u, () => window.__e2e.connectedPeers().length)))).every(n => n >= 2), 45000)
  log('3 kişi ses kanalında, P2P bağlı')
  const { S, A, B } = users
  main: {
  if (LEAK) { result.scenarios.L = await leakScenario(S, A, B); break main }

  // ---- A) Ses matrisi + D) ilk kare ----
  sampler.phase = 'A-ses-matrisi'
  await startStream(S)
  log('S yayını başlattı (720p30)')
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
  const received = {}
  ;[received.S, received.A, received.B] = await Promise.all([ev(S, () => window.__e2e.audioReport(3000)), ev(A, () => window.__e2e.audioReport(3000)), ev(B, () => window.__e2e.audioReport(3000))])
  const outgoing = await ev(S, () => window.__e2e.outgoingAudioReport(2000))
  const displayRequests = await ev(S, () => window.__e2e.displayRequests)
  result.scenarios.A = { ...evaluateAudio(received, outgoing), displayAudioConstraints: displayRequests[0]?.audio, firstCaptureRequest: displayRequests[0], raw: { received, outgoing } }
  log('A) ses matrisi:', result.scenarios.A.checks.filter(c => !c.ok).length, 'başarısız kontrol')

  // ---- B) Kalite ----
  result.scenarios.B = { runs: [] }
  for (const q of QUALITIES) {
    const name = `${q.resolution}p${q.fps}`
    sampler.phase = `B-${name}`
    // 1) Canlı değişim (yayın sürerken menüden)
    await clickButton(S, 'button[aria-label="Yayın ayarları"]')
    await S.page.getByLabel('Çözünürlük').first().selectOption(String(q.resolution))
    await S.page.getByLabel('Kare hızı').first().selectOption(String(q.fps))
    await clickButton(S, 'button[aria-label="Yayın ayarları"]')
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
    const stopWatch = A.page.getByRole('button', { name: 'Yayından Çık' }).first()
    if (await stopWatch.isVisible().catch(() => false)) { await stopWatch.click(); await wait(2000) }
    let clickAt = null
    try { clickAt = await clickWatch(A, 5000) } catch { log('A için Yayını İzle düğmesi yok (izleme durumu takılı)') }
    const full = clickAt ? await toFull(A, clickAt, q.resolution) : null
    if (await B.page.getByRole('button', { name: /Yayını İzle/ }).first().isVisible().catch(() => false)) await clickWatch(B)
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

  // ---- C) Donma ----
  sampler.phase = 'C-donma'
  const lastQ = QUALITIES[QUALITIES.length - 1]
  let videoFound = true
  try { await waitFor('A video öğesi', () => ev(A, () => window.__e2e.startFrameLog()), 20000) } catch {
    videoFound = false
    result.scenarios.Cdiag = await ev(A, () => window.__e2e.videoDiag())
    result.scenarios.CdiagEngine = await ev(A, () => window.__e2e.engineDiag())
    videoFound = await ev(A, () => window.__e2e.startFrameLog(true))
    log(`C) A arayüzünde yayın görüntüsü yok; kare aralığı ${videoFound ? 'testin kendi video öğesiyle' : 'ölçülemedi'}`)
  }
  const freeze = await sampleQuality(S, A, T.freeze, `${lastQ.resolution}p${lastQ.fps} uzun yayın`)
  const freezeFrames = await ev(A, () => window.__e2e.stopFrameLog())
  sampler.phase = 'C-kısıtlı'
  const cdp = await S.context.newCDPSession(S.page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 50, downloadThroughput: -1, uploadThroughput: 2_000_000 / 8 })
  if (videoFound) await ev(A, () => window.__e2e.startFrameLog(true))
  const throttled = await sampleQuality(S, A, T.throttled, `${lastQ.resolution}p${lastQ.fps} CDP 2 Mbps/50 ms`)
  const throttledFrames = await ev(A, () => window.__e2e.stopFrameLog())
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  result.scenarios.C = {
    normal: { ...freeze, frameIntervals: freezeFrames },
    throttled: { ...throttled, frameIntervals: throttledFrames, cdpAffectedWebRTC: (throttled.sender.bitrateKbpsMedian ?? 0) < 0.8 * (freeze.sender.bitrateKbpsMedian ?? 0) },
  }
  log('C) donma:', JSON.stringify(freezeFrames))
  } // main
} catch (er) {
  result.errors.push(String(er?.stack || er))
  log('HATA', er?.message || er)
  for (const u of Object.values(users)) await u.page?.screenshot({ path: path.join(here, 'results', `hata-${u.key}.png` ) }).catch(() => {})
} finally {
  sampler?.stop()
  result.scenarios.E = { perPhase: sampler?.summary() || [] }
  result.finishedAt = new Date().toISOString()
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
