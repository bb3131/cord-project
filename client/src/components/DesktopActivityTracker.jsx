import { useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import { isDesktopRuntime } from '../utils/isDesktopRuntime'
import { apiUrl } from '../utils/api'
import { getAuthToken } from '../utils/authSession'
import { setGameRunning } from '../utils/performanceMode'

const SCAN_INTERVAL = 15000
const ACTIVITY_REFRESH_INTERVAL = 5 * 60 * 1000
const ACTIVITY_TTL = 10 * 60 * 1000

export default function DesktopActivityTracker() {
  const me = useStore(state => state.me)
  const updateMe = useStore(state => state.updateMe)
  const lastActivity = useRef('')
  const gameMetadata = useRef(new Map())
  const startedAt = useRef(0)
  const lastPublishedAt = useRef(0)

  useEffect(() => {
    if (!isDesktopRuntime() || !me?.id) return undefined

    if (!me.activitySharingEnabled) {
      if (me.activity?.source === 'duckie-desktop') updateMe({ activity: null })
      lastActivity.current = ''
      gameMetadata.current.clear()
      startedAt.current = 0
      lastPublishedAt.current = 0
      // Etkinlik paylaşımı kapalıyken de oyun algılanır, ama yalnızca yerel performans modu için; sunucuya bir şey gönderilmez
      let active = true
      const detectOnly = () => import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('detect_game_activity'))
        .then(detected => { if (active) setGameRunning(typeof detected?.name === 'string' && Boolean(detected.name)) })
        .catch(() => {})
      detectOnly()
      const timer = window.setInterval(detectOnly, SCAN_INTERVAL)
      return () => { active = false; window.clearInterval(timer) }
    }

    if (!lastActivity.current && me.activity?.source === 'duckie-desktop' && me.activity.name) {
      lastActivity.current = `game:${me.activity.name}`
      startedAt.current = Number(me.activity.startedAt) || 0
    }

    let active = true
    let scanning = false
    const clearActivityOnExit = () => {
      if (!lastActivity.current.startsWith('game:')) return
      const token = getAuthToken()
      if (!token || token === 'local-token') return
      fetch(apiUrl('/users/@me'), {
        method: 'PATCH',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ activity: null }),
      }).catch(() => {})
    }
    const scan = async () => {
      if (!active || scanning) return
      scanning = true
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        const detected = await invoke('detect_game_activity')
        if (!active) return
        const name = typeof detected?.name === 'string' ? detected.name : ''
        // Oyun açıkken otomatik performans modu devreye girer
        setGameRunning(Boolean(name))
        const signature = name ? `game:${name}` : ''
        const changed = signature !== lastActivity.current
        if (changed) {
          lastActivity.current = signature
          startedAt.current = signature ? Date.now() : 0
        } else if (!signature || Date.now() - lastPublishedAt.current < ACTIVITY_REFRESH_INTERVAL) {
          return
        }
        lastPublishedAt.current = Date.now()
        const activity = signature ? {
          type: 'game',
          name,
          source: 'duckie-desktop',
          ...(gameMetadata.current.get(signature) || {}),
          gameStore: detected?.source || null,
          steamAppId: gameMetadata.current.get(signature)?.steamAppId || detected?.steamAppId || undefined,
          // Sunucunun çözdüğü güncel resmi görsel önce gelir; yerel mağaza görseli yalnızca o gelene kadar yer tutucudur
          logoUrl: gameMetadata.current.get(signature)?.logoUrl || (gameMetadata.current.get(signature)?.coverUrl ? null : detected?.logoUrl) || null,
          startedAt: startedAt.current,
          expiresAt: lastPublishedAt.current + ACTIVITY_TTL,
        } : null
        updateMe({ activity })
        // Local Steam/Epic cache art can be years old, so it is only a placeholder:
        // always resolve the current official art on the server (never blocks the UI).
        if (signature && !gameMetadata.current.has(signature)) {
          const token = getAuthToken()
          if (token && token !== 'local-token') {
            gameMetadata.current.set(signature, null)
            const query = new URLSearchParams({ name })
            if (detected?.steamAppId) query.set('steam', String(detected.steamAppId))
            fetch(apiUrl(`/api/game-art?${query}`), {
              headers: { Authorization: `Bearer ${token}` },
              signal: AbortSignal.timeout(15_000),
            }).then(response => response.ok ? response.json() : null).then(result => {
              const game = result?.game
              if (!active || !game || lastActivity.current !== signature) return
              const metadata = {
                gameId: game.id,
                steamAppId: game.steamAppId || detected?.steamAppId || undefined,
                artVersion: game.artVersion || null,
                name: game.name || name,
                logoUrl: game.logoUrl || null,
                coverUrl: game.coverUrl || null,
                summary: game.summary || null,
                genres: game.genres || [],
                platforms: game.platforms || [],
                releaseYear: game.releaseYear || null,
                catalog: game.catalog || 'igdb',
              }
              gameMetadata.current.set(signature, metadata)
              updateMe({ activity: {
                type: 'game',
                source: 'duckie-desktop',
                gameStore: detected?.source || null,
                startedAt: startedAt.current,
                expiresAt: Date.now() + ACTIVITY_TTL,
                ...metadata,
              } })
            }).catch(() => { if (lastActivity.current === signature) gameMetadata.current.delete(signature) })
          }
        }
      } catch (error) {
        console.warn('Duckie local game detection is unavailable:', error?.message || error)
      } finally {
        scanning = false
      }
    }

    scan()
    const timer = window.setInterval(scan, SCAN_INTERVAL)
    window.addEventListener('pagehide', clearActivityOnExit)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('pagehide', clearActivityOnExit)
    }
  }, [me?.id, me?.activitySharingEnabled, updateMe])

  return null
}
