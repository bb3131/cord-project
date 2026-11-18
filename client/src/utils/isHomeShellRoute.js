export function isHomeShellRoute(pathname = '') {
  return pathname === '/'
    || pathname === '/friends'
    || pathname.startsWith('/friends/')
    || pathname.startsWith('/dm/')
    || pathname === '/settings'
    || pathname === '/shop'
    || pathname === '/nitro'
    || pathname === '/quests'
    || pathname === '/discover'
}
