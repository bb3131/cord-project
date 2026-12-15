import './loadEnv.js'
import { copyFile, lstat, mkdir, readdir } from 'node:fs/promises'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const serverDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const legacyDataDirectory = path.join(serverDirectory, 'data')
// node --test altında (NODE_TEST_CONTEXT) veri klasörü verilmemişse gerçek veriye değil geçici klasöre yaz
if (!String(process.env.DUCKIE_DATA_DIR || '').trim() && process.env.NODE_TEST_CONTEXT) process.env.DUCKIE_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'duckie-test-data-'))
const configuredDirectory = String(process.env.DUCKIE_DATA_DIR || '').trim()
export const dataDirectory = path.resolve(configuredDirectory || (
  process.platform === 'win32'
    ? path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Duckie', 'data')
    : path.join(serverDirectory, 'data')
))

async function copyMissing(source, destination) {
  let entries
  try { entries = await readdir(source, { withFileTypes: true }) } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  await mkdir(destination, { recursive: true })
  for (const entry of entries) {
    const from = path.join(source, entry.name)
    const to = path.join(destination, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      await copyMissing(from, to)
      continue
    }
    if (!entry.isFile()) continue
    try {
      await lstat(to)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      await copyFile(from, to, 1).catch(copyError => {
        if (copyError.code !== 'EEXIST') throw copyError
      })
    }
  }
}

if (dataDirectory !== path.resolve(legacyDataDirectory)) {
  // A slow FUSE mount must not block every route during ESM evaluation.
  // The configured store is populated opportunistically after imports finish.
  void mkdir(dataDirectory, { recursive: true })
    .then(() => copyMissing(legacyDataDirectory, dataDirectory))
    .catch(error => console.error('[Duckie] data migration failed:', error?.message || error))
}

console.info(`[Duckie] Persistent data directory: ${dataDirectory}`)

export const dataFile = name => path.join(dataDirectory, name)
