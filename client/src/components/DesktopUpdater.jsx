import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import styles from './DesktopUpdater.module.css'
import { isDesktopRuntime } from '../utils/isDesktopRuntime'
import { getRealtimeSocket } from './Voice/DirectCallListener'
import useStore from '../store/useStore'

const DISMISSED_UPDATE_KEY = 'duckie-dismissed-update-version'
// Sunucu yeni sürümü socket ile anında bildirir; bu aralık yalnızca bildirim kaçarsa diye yedek kontroldür
const UPDATE_CHECK_INTERVAL = 5 * 60 * 1000

export default function DesktopUpdater() {
  const [notice, setNotice] = useState(null)
  const [retry, setRetry] = useState(0)
  const noticeRef = useRef(null)
  const checkInProgress = useRef(false)
  // Oturum değişince socket yeniden kurulur; anlık güncelleme bildirimine yeni socket'te abone olunur
  const accountId = useStore(state => state.me?.id)

  const replaceNotice = useCallback(nextNotice => {
    noticeRef.current = nextNotice
    setNotice(nextNotice)
  }, [])

  const checkForUpdate = useCallback(async () => {
    if (!isDesktopRuntime() || checkInProgress.current || !navigator.onLine) return
    checkInProgress.current = true
    try {
      const version = await invoke('check_delta_update')
      if (!version) {
        if (noticeRef.current?.type !== 'installing') replaceNotice(null)
        return
      }

      let dismissedVersion = ''
      try { dismissedVersion = localStorage.getItem(DISMISSED_UPDATE_KEY) || '' } catch {}
      if (dismissedVersion === version) {
        return
      }
      if (noticeRef.current?.update?.version === version) {
        return
      }

      if (noticeRef.current?.type === 'installing') {
        return
      }
      replaceNotice({
        type: 'available',
        update: { version },
      })
    } catch (error) {
      // Network or manifest errors should not create a permanent error toast.
      // We retry when the app regains focus/connection and on the next interval.
      console.warn('Duckie update check failed:', error)
    } finally {
      checkInProgress.current = false
    }
  }, [replaceNotice])

  useEffect(() => {
    if (!isDesktopRuntime()) return undefined
    const initialCheck = window.setTimeout(checkForUpdate, 2500)
    const interval = window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL)
    const onFocus = () => checkForUpdate()
    const onOnline = () => checkForUpdate()
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    // Herkes aynı anda istemesin diye 0-20 sn rastgele gecikme
    let pushTimer = 0
    const onPush = () => { window.clearTimeout(pushTimer); pushTimer = window.setTimeout(checkForUpdate, Math.random() * 20000) }
    const socket = accountId ? getRealtimeSocket() : null
    socket?.on('desktop:update-available', onPush)
    return () => {
      window.clearTimeout(initialCheck)
      window.clearInterval(interval)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
      window.clearTimeout(pushTimer)
      socket?.off('desktop:update-available', onPush)
    }
  }, [checkForUpdate, retry, accountId])

  if (!notice || !isDesktopRuntime()) return null

  const dismiss = () => {
    if (notice.type === 'installing') return
    if (notice.update) {
      try { localStorage.setItem(DISMISSED_UPDATE_KEY, notice.update.version) } catch {}
    }
    replaceNotice(null)
  }

  const installUpdate = async () => {
    if (!notice.update || notice.type === 'installing') return
    const currentNotice = notice
    replaceNotice({
      ...currentNotice,
      type: 'installing',
      phase: 'preparing',
    })
    try {
      // The native delta updater reconstructs and verifies the signed NSIS
      // package, then hands that package to Tauri's existing in-place installer.
      await invoke('install_delta_update')
    } catch (error) {
      console.error('Duckie update installation failed:', error)
      replaceNotice({ ...currentNotice, type: 'error', error: String(error?.message || error) })
    }
  }

  const checkingAgain = () => {
    replaceNotice(null)
    setRetry(value => value + 1)
  }

  return <aside className={styles.notice} role="status" aria-live="polite">
    <span className={styles.statusMark} aria-hidden="true">{notice.type === 'installing' ? '↓' : '↻'}</span>
    <div className={styles.copy}>
      <strong>{notice.type === 'installing'
        ? 'Duckie güncelleniyor'
        : notice.type === 'error'
          ? 'Güncelleme kurulamadı'
          : `Duckie ${notice.update.version} hazır`}</strong>
      <span>{notice.type === 'installing'
        ? notice.phase === 'installing'
          ? 'Güncelleme kuruluyor; Duckie yeniden açılacak…'
          : 'Güncelleme hazırlanıyor ve doğrulanıyor…'
        : notice.type === 'error'
          ? notice.error || 'Tekrar deneyebilir veya bildirimi kapatabilirsin.'
          : 'Yeni sürüm indirilmeye hazır.'}</span>
    </div>
    {notice.type === 'available' && <button type="button" onClick={installUpdate}>Güncelle</button>}
    {notice.type === 'installing' && (notice.transfer?.percent == null
      ? <span className={styles.progress} aria-label="Güncelleme hazırlanıyor" />
      : <span className={styles.progressPercent}>{notice.transfer.percent}%</span>)}
    {notice.type === 'error' && <button type="button" onClick={checkingAgain}>Tekrar dene</button>}
    <button
      className={styles.dismiss}
      type="button"
      aria-label="Güncelleme bildirimini kapat"
      title={notice.type === 'installing' ? 'Kurulum sırasında kapatılamaz' : 'Bildirimi kapat'}
      disabled={notice.type === 'installing'}
      onClick={dismiss}
    >×</button>
  </aside>
}
