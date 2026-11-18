import test from 'node:test'
import assert from 'node:assert/strict'
import { HTML_MESSAGE_MAX_LENGTH, MESSAGE_MAX_LENGTH, isHtmlMessage, messageLengthError } from '../src/messageLimits.js'

test('normal mesaj 4000, HTML içeren mesaj 50.000 karaktere kadar gönderilebilir', () => {
  assert.equal(messageLengthError('a'.repeat(MESSAGE_MAX_LENGTH)), null)
  assert.ok(messageLengthError('a'.repeat(MESSAGE_MAX_LENGTH + 1)))
  const html = `<div style="color:red">${'x'.repeat(45_000)}</div>`
  assert.equal(isHtmlMessage(html), true)
  assert.equal(messageLengthError(html), null)
  const fenced = '```html\n' + '<p>a</p>'.repeat(5_000) + '\n```'
  assert.equal(messageLengthError(fenced), null)
  assert.ok(messageLengthError(`<div>${'x'.repeat(HTML_MESSAGE_MAX_LENGTH)}</div>`))
  assert.equal(isHtmlMessage('2 < 3 ve 5 > 4'), false)
})
