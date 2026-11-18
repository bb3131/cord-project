export function createRateLimiter({ now = Date.now } = {}) {
  const buckets = new WeakMap()

  return function allow(socket, key, { max, windowMs }) {
    if (!socket) return false
    const current = now()
    let byKey = buckets.get(socket)
    if (!byKey) {
      byKey = new Map()
      buckets.set(socket, byKey)
    }
    const recent = (byKey.get(key) || []).filter(stamp => current - stamp < windowMs)
    if (recent.length >= max) {
      byKey.set(key, recent)
      return false
    }
    recent.push(current)
    byKey.set(key, recent)
    return true
  }
}
