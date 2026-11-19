import test from 'node:test'
import assert from 'node:assert/strict'
import { createShield } from '../src/shield.js'

// Ses sinyalleşmesi kendi geniş kotasını kullanır: aynı IP'den (CGNAT/ev ağı) çok kişinin kanala girmesi
// genel yazma kotasını tüketip kullanıcıları yasaklamamalı; normal yazma istekleri sınırlı kalmalı.
test('kalkan: ses sinyali ayrı kotada, genel yazma kotası korunuyor', () => {
  process.env.SHIELD_ENFORCE_IN_TEST = '1'
  const shield = createShield()
  const send = path => {
    let status = 200
    const handlers = []
    const res = { setHeader() {}, on(event, handler) { if (event === 'finish') handlers.push(handler) }, status(code) { status = code; return this }, json() { return this } }
    shield.http({ ip: '198.51.100.7', method: 'POST', path, originalUrl: path }, res, () => {})
    handlers.forEach(handler => handler())
    return status
  }
  const signals = Array.from({ length: 200 }, () => send('/api/voice/servers/1/channels/2/signal'))
  assert.equal(signals.filter(code => code !== 200).length, 0)
  assert.equal(send('/api/dm-calls/abc/signal'), 200)
  const writes = Array.from({ length: 100 }, () => send('/api/servers/1/channels/2/messages'))
  assert.ok(writes.filter(code => code === 429).length > 0)
  shield.close?.()
})
