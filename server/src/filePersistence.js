import { copyFile, mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
const retryableWindowsErrors = new Set(['EPERM', 'EACCES', 'EBUSY'])

export async function replaceFileAtomically(filePath, contents, options = {}) {
  await mkdir(path.dirname(filePath), { recursive: true })
  const temporaryFile = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  const backupFile = `${temporaryFile}.bak`
  await writeFile(temporaryFile, contents, options)

  try {
    for (const wait of [0, 40, 100, 250, 500, 900]) {
      if (wait) await delay(wait)
      try {
        await rename(temporaryFile, filePath)
        return
      } catch (error) {
        if (process.platform !== 'win32' || !retryableWindowsErrors.has(error?.code)) throw error
      }
    }

    // Windows can briefly deny replacing a file held by a scanner or editor.
    // Preserve the previous file before trying the remove-and-rename fallback.
    await copyFile(filePath, backupFile)
    await unlink(filePath)
    try {
      await rename(temporaryFile, filePath)
      await unlink(backupFile).catch(() => {})
    } catch (error) {
      try { await rename(backupFile, filePath) } catch (restoreError) {
        error.restoreError = restoreError
        error.backupFile = backupFile
      }
      throw error
    }
  } catch (error) {
    await unlink(temporaryFile).catch(() => {})
    if (!error.backupFile) await unlink(backupFile).catch(() => {})
    if (error?.code === 'EPERM' || error?.code === 'EACCES' || error?.code === 'EBUSY') {
      error.message = `Could not replace ${filePath}; the file may be held open by another process. ${error.message}`
    }
    throw error
  }
}
