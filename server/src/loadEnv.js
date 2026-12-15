import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const serverDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// dotenv performs extra filesystem work during module evaluation. On the Windows/FUSE
// mount this can block the whole server import, so parse this small env format locally.
function loadEnvFile(filePath) {
  let source
  try { source = readFileSync(filePath, 'utf8') } catch { return }
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const separator = line.indexOf('=')
    if (separator <= 0) continue
    const key = line.slice(0, separator).trim()
    let value = line.slice(separator + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    // Testler .env içindeki gerçek SMTP ile e-posta göndermesin
    if (process.env.NODE_TEST_CONTEXT && key.startsWith('SMTP_')) continue
    if (!(key in process.env)) process.env[key] = value
  }
}

loadEnvFile(path.join(serverDirectory, '.env'))
loadEnvFile(path.resolve(serverDirectory, '..', '.env'))
