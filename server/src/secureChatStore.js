import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { gunzipSync, gzip as gzipCallback } from 'node:zlib'
import { promisify } from 'node:util'

const MAGIC = Buffer.from('CORDMSG1')
const gzip = promisify(gzipCallback)

function keyFromEnvironment() {
  const key = Buffer.from(process.env.MESSAGE_MEDIA_ENCRYPTION_KEY || '', 'hex')
  return key.length === 32 ? key : null
}

export function hasMessageEncryptionKey() {
  return Boolean(keyFromEnvironment())
}

export function decodeChatSnapshot(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.subarray(0, MAGIC.length).compare(MAGIC) !== 0) {
    return { data: JSON.parse(buffer.toString('utf8')), encrypted: false }
  }
  const key = keyFromEnvironment()
  if (!key) throw new Error('MESSAGE_MEDIA_ENCRYPTION_KEY is required to open encrypted chat history.')
  const iv = buffer.subarray(8, 20)
  const tag = buffer.subarray(20, 36)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const compressed = Buffer.concat([decipher.update(buffer.subarray(36)), decipher.final()])
  return { data: JSON.parse(gunzipSync(compressed).toString('utf8')), encrypted: true }
}

export async function encodeChatSnapshot(data) {
  const key = keyFromEnvironment()
  if (!key) throw new Error('MESSAGE_MEDIA_ENCRYPTION_KEY must be set before saving messages.')
  const compressed = await gzip(Buffer.from(JSON.stringify(data)))
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()])
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext])
}
