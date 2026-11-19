import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// nginx /servers/ önekini API'ye yönlendirir; /servers/<id> sayfası yenilenince arayüz yüklenmeli, API JSON'u bozulmamalı.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientIndex = path.resolve(serverRoot, '../client/dist/index.html')

test('/servers/<id> sayfa isteği arayüzü, JSON isteği eski yanıtı alır', { skip: !existsSync(clientIndex) && 'client/dist yok (önce istemciyi derle)' }, async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-spa-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  writeFileSync(accountFile, JSON.stringify({ users: [], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await new Promise(resolve => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) }) })
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: 'ignore' })
  t.after(() => child.kill())
  const origin = `http://127.0.0.1:${port}`
  for (let attempt = 0; attempt < 120; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  const page = await fetch(`${origin}/servers/123/channels/9`, { headers: { Accept: 'text/html,application/xhtml+xml' } })
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<div id="root">/)
  const api = await fetch(`${origin}/servers/123`, { headers: { Accept: 'application/json' } })
  assert.equal(api.status, 404)
})
