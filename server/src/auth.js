import { createHash, createHmac, randomBytes, randomInt, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { getSharedServerIdsForMember, syncMemberProfile } from './invites.js'
import { replaceFileAtomically } from './filePersistence.js'
import { dataDirectory, dataFile, legacyDataDirectory } from './dataStorage.js'
import { addCustomBadge, getBadgeCatalogEntries, removeCustomBadge } from './badgeCatalog.js'
import { normalizeActivity } from './gameCatalog.js'
import { withCurrentArt } from './gameArt.js'
import { WebAuthnError, relyingParty, verifyAssertion, verifyRegistration } from './webauthn.js'
import { DeviceProofError, deviceKeyThumbprint, forgetSessionKey, normalizeDeviceKey, proofFromRequest, verifyDeviceProof } from './deviceProof.js'

const scrypt = promisify(scryptCallback)
const configuredAuthFile = String(process.env.AUTH_DATA_FILE || '').trim()
const absoluteAuthFile = configuredAuthFile && path.isAbsolute(configuredAuthFile) ? path.resolve(configuredAuthFile) : ''
const authFileRelativeToLegacy = absoluteAuthFile ? path.relative(legacyDataDirectory, absoluteAuthFile) : ''
const isLegacyAuthFile = Boolean(authFileRelativeToLegacy && !authFileRelativeToLegacy.startsWith('..') && !path.isAbsolute(authFileRelativeToLegacy))
const storePath = configuredAuthFile
  ? absoluteAuthFile
    ? isLegacyAuthFile ? path.join(dataDirectory, authFileRelativeToLegacy) : absoluteAuthFile
    : path.join(dataDirectory, path.normalize(configuredAuthFile).replace(/^(?:\.\\|\.\/)?data[\\/]/i, ''))
  : dataFile('accounts.json')
const emailCodeLifetime = 10 * 60 * 1000
const challengeLifetime = 5 * 60 * 1000
const sessionLifetime = 30 * 24 * 60 * 60 * 1000
const totpPeriod = 30
const adminKeyAttempts = new Map()
// Tüm IP'lerden toplam hatalı deneme: çok IP'li (botnet) tahmin denemesini de yavaşlatır
const adminKeyGlobal = { count: 0, windowUntil: 0 }

let database = { users: [], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }
let BADGE_CATALOG = await getBadgeCatalogEntries()
const onlineAccountIds = new Set()
let databaseWriteQueue = Promise.resolve()
await loadDatabase()
const legacyMusicStatesField = 'spot' + 'ifyStates'
const legacyMusicFields = new Set(['spot' + 'ifyRefreshToken', 'spot' + 'ifyAccessToken', 'spot' + 'ifyTokenExpiresAt', 'spot' + 'ifyActivity', legacyMusicStatesField])
function clearLegacyMusicData(value) {
  let changed = false
  if (Array.isArray(value)) return value.reduce((result, item) => clearLegacyMusicData(item) || result, false)
  if (!value || typeof value !== 'object') return false
  for (const key of Object.keys(value)) {
    if (legacyMusicFields.has(key) || key.toLowerCase().includes('spot' + 'ify')) {
      delete value[key]
      changed = true
    } else changed = clearLegacyMusicData(value[key]) || changed
  }
  if (value.activity && typeof value.activity === 'object' && ['spot' + 'ify', 'music'].includes(value.activity.type)) {
    value.activity = null
    changed = true
  }
  return changed
}
let removedLegacyMusicData = clearLegacyMusicData(database)
// A stopped process may have left an atomic-write snapshot containing old tokens.
const storeFilePrefix = path.basename(storePath) + '.'
async function cleanupLegacySnapshots() {
  for (const filename of await readdir(path.dirname(storePath)).catch(() => [])) {
    if (!filename.startsWith(storeFilePrefix) || !filename.endsWith('.tmp') && !filename.endsWith('.tmp.bak')) continue
    const snapshotPath = path.join(path.dirname(storePath), filename)
    try {
      const snapshot = JSON.parse(await readFile(snapshotPath, 'utf8'))
      if (clearLegacyMusicData(snapshot)) {
        await writeFile(snapshotPath, JSON.stringify(snapshot, null, 2), 'utf8')
      }
    } catch { /* Ignore incomplete temporary snapshots. */ }
  }
}
void cleanupLegacySnapshots().catch(error => {
  console.error('[auth] legacy snapshot cleanup failed:', error?.message || error)
})
// Do not block module evaluation on a best-effort migration write. On a slow
// mounted filesystem this used to prevent Express/Socket.IO from opening the
// health endpoint at all. The in-memory data is already sanitized; persistence
// can safely drain through the normal serialized write queue after startup.
if (removedLegacyMusicData) {
  void persistDatabase().catch(error => console.error('[auth] legacy profile migration write failed:', error?.message || error))
}

async function loadDatabase() {
  try {
    database = { ...database, ...JSON.parse(await readFile(storePath, 'utf8')) }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

const UI_THEME_COLOR_KEYS = ['app', 'deep', 'sidebar', 'panel', 'raised', 'hover', 'field', 'border', 'accent', 'bright']

function normalizeUiThemeColors(value, includeUserThemeCatalog = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const normalized = {}
  for (const slot of ['custom-a', 'custom-b']) {
    const colors = value[slot]
    if (!colors || typeof colors !== 'object') continue
    const accent = String(colors.accent || '')
    const bright = String(colors.bright || '')
    if (/^#[\da-f]{6}$/i.test(accent) && /^#[\da-f]{6}$/i.test(bright)) normalized[slot] = { accent, bright }
  }
  if (Array.isArray(value.userThemes)) {
    const themes = value.userThemes.slice(-120).flatMap(theme => {
      if (!theme || typeof theme !== 'object' || Array.isArray(theme)) return []
      const id = String(theme.id || '')
      const label = String(theme.label || '').trim().slice(0, 32)
      if (!/^user-theme-[a-zA-Z0-9-]{1,56}$/.test(id) || !label || (!includeUserThemeCatalog && theme.isPublic !== true)) return []
      const colors = Object.fromEntries(UI_THEME_COLOR_KEYS.map(key => [key, String(theme[key] || '').toLowerCase()]))
      if (UI_THEME_COLOR_KEYS.some(key => !/^#[\da-f]{6}$/.test(colors[key]))) return []
      return [{
        id, label, ...colors,
        preview: `linear-gradient(135deg,${colors.accent},${colors.panel} 58%,${colors.deep})`,
        isPublic: theme.isPublic === true,
      }]
    })
    if (themes.length) normalized.userThemes = themes
  }
  return Object.keys(normalized).length ? normalized : null
}

const onboardingMovieIds = new Set(['invincible', 'iron-man', 'moon-knight', 'spider-man', 'uykucu', 'fight-club', 'smile'])
const onboardingMusicIds = new Set(['uzi', 'blok3', 'lvbl-c5', 'killoki', 'wegh', 'keskin', 'rihenna', 'madonna'])
function publicOnboardingChoices(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const validList = (list, allowed) => Array.isArray(list)
    && list.length <= 3
    && list.every(item => typeof item === 'string' && allowed.has(item))
    && new Set(list).size === list.length
    ? [...list]
    : null
  const movies = validList(value.movies, onboardingMovieIds)
  const music = validList(value.music, onboardingMusicIds)
  if (!movies || !music || (!movies.length && !music.length)) return null
  return { movies, music, selectedAt: Number(value.selectedAt) > 0 ? Number(value.selectedAt) : null }
}

function persistDatabase() {
  const snapshot = JSON.stringify(database, null, 2)
  const write = databaseWriteQueue.then(() => replaceFileAtomically(storePath, snapshot, 'utf8'))
  databaseWriteQueue = write.catch(() => {})
  return write
}

const digest = value => createHash('sha256').update(value).digest('hex')
const equalHash = (left, right) => {
  if (!left || !right || left.length !== right.length) return false
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'))
}

async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  const derived = await scrypt(password, salt, 64)
  return { salt, hash: Buffer.from(derived).toString('hex') }
}

async function passwordMatches(password, user) {
  if (user?.isBot) return false
  // Imported legacy users keep their original scrypt hash only until their first
  // successful Duckie login. the legacy platform used the raw 16-byte salt; Duckie stores the
  // salt as text, so verify the legacy representation exactly once and upgrade.
  if (user?.legacyPasswordSalt && user?.legacyPasswordHash) {
    const saltHex = String(user.legacyPasswordSalt)
    const expectedHex = String(user.legacyPasswordHash)
    if (!/^[a-f\d]{32}$/i.test(saltHex) || !/^[a-f\d]{128}$/i.test(expectedHex)) return false
    const actual = Buffer.from(await scrypt(password, Buffer.from(saltHex, 'hex'), 64)).toString('hex')
    if (!equalHash(actual, expectedHex)) return false
    const upgraded = await passwordHash(password)
    user.passwordSalt = upgraded.salt
    user.passwordHash = upgraded.hash
    delete user.legacyPasswordSalt
    delete user.legacyPasswordHash
    return true
  }
  const actual = await passwordHash(password, user.passwordSalt)
  return equalHash(actual.hash, user.passwordHash)
}

function publicUser(user, includeUserThemeCatalog = false) {
  const sharedActivity = user.activity?.source === 'duckie-desktop' && Number(user.activity.expiresAt) <= Date.now()
    ? null
    : withCurrentArt(user.activity) || null
  return {
    id: user.id,
    isBot: Boolean(user.isBot),
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    emailVerified: user.emailVerified,
    avatarColor: user.avatarColor || '#5865f2',
    avatar: user.avatar || null,
    avatarMediaKey: user.avatarMediaKey || null,
    avatarMediaType: user.avatarMediaType || '',
    avatarDecoration: user.avatarDecoration || '',
    banner: user.banner || null,
    bannerMediaKey: user.bannerMediaKey || null,
    bannerMediaType: user.bannerMediaType || '',
    bio: user.bio || '',
    pronouns: user.pronouns || '',
    bannerColor: user.bannerColor || '#111113',
    customStatus: user.customStatus || '',
    profileTheme: user.profileTheme || null,
    uiTheme: user.uiTheme || null,
    uiThemeColors: normalizeUiThemeColors(user.uiThemeColors, includeUserThemeCatalog),
    nameStyle: user.nameStyle || 'classic',
    nameEffect: user.nameEffect || 'static',
    nameColor: user.nameColor || '#f2f3f5',
    profileEffect: user.profileEffect || '',
    nameplate: user.nameplate || '',
    badges: Array.isArray(user.badges) ? [...new Set(user.badges.filter(id => BADGE_CATALOG.some(badge => badge.id === id)))] : [],
    activitySharingEnabled: Boolean(user.activitySharingEnabled),
    shareActivityWhenOnline: Boolean(user.shareActivityWhenOnline),
    activity: user.activitySharingEnabled ? sharedActivity : null,
    onboardingChoices: publicOnboardingChoices(user.onboardingChoices),
    ...(includeUserThemeCatalog ? { privacy: privacyOf(user), serverLayout: user.serverLayout || null, adminRole: adminRoleOf(user), adminScopes: adminScopesOf(user) } : {}),
    voice: user.voice || null,
    status: user.status || 'online',
    statusUntil: user.statusUntil || null,
    createdAt: user.createdAt,
    mfaEnabled: Boolean(user.totpSecret),
    isAdmin: Boolean(user.isAdmin),
    socialResetAt: Number(user.socialResetAt) || 0,
  }
}

// Başkalarına gösterilen durum: görünmez kullanıcı çevrimdışı görünür.
function visiblePresence(user, isOnline) {
  const status = effectivePresence(user, isOnline)
  return status === 'invisible' ? 'offline' : status
}

function effectivePresence(user, isOnline) {
  if (!isOnline) return 'offline'
  if (user.statusUntil && user.statusUntil <= Date.now()) return 'online'
  return ['online', 'idle', 'dnd', 'invisible'].includes(user.status) ? user.status : 'online'
}

export function setAccountOnline(userId, online) {
  if (!userId) return
  if (online) onlineAccountIds.add(String(userId))
  else onlineAccountIds.delete(String(userId))
}

export function isAccountOnline(userId) {
  return onlineAccountIds.has(String(userId || ''))
}

export function getFriendIds(userId) {
  return [...new Set(database.friendships.flatMap(pair => pair.leftId === userId ? [pair.rightId] : pair.rightId === userId ? [pair.leftId] : []))]
    .filter(id => !isBlocked(userId, id) && !isBlocked(id, userId))
}

function friendUser(user, isOnline = false) {
  const { email, emailVerified, mfaEnabled, isAdmin, ...profile } = publicUser(user)
  profile.status = visiblePresence(user, isOnline)
  if (profile.status === 'offline') profile.activity = null
  return profile
}

export function areFriends(leftId, rightId) {
  return database.friendships.some(pair => (pair.leftId === leftId && pair.rightId === rightId) || (pair.leftId === rightId && pair.rightId === leftId))
}

export function isBlocked(blockerId, blockedId) {
  return (database.blockedUsers || []).some(item => item.blockerId === blockerId && item.blockedId === blockedId)
}

export function searchUsers(req, res) {
  const username = String(req.query.username || '').trim().toLowerCase()
  if (username.length < 2) return res.status(400).json({ message: 'En az 2 karakterlik kullanıcı adı gir.' })
  const user = database.users.find(item => item.username.toLowerCase() === username)
  if (!user || user.id === req.authUser.id) return res.status(404).json({ message: 'Bu kullanıcı bulunamadı.' })
  res.json({ user: friendUser(user) })
}

export async function getRelationships(req, res) {
  const userId = req.authUser.id
  const blockedIds = (database.blockedUsers || []).filter(item => item.blockerId === userId).map(item => item.blockedId)
  const friendIds = database.friendships.flatMap(pair => pair.leftId === userId ? [pair.rightId] : pair.rightId === userId ? [pair.leftId] : []).filter(id => !blockedIds.includes(id))
  const pendingInIds = database.friendRequests.filter(request => request.toId === userId).map(request => request.fromId)
  const pendingOutIds = database.friendRequests.filter(request => request.fromId === userId).map(request => request.toId)
  const activeIds = req.activeUserIds || new Set()
  const byIds = ids => [...new Set(ids)].filter(id => id !== userId).map(id => database.users.find(user => user.id === id)).filter(Boolean).map(user => friendUser(user, activeIds.has(user.id)))
  res.json({ friends: byIds(friendIds), pendingIn: byIds(pendingInIds), pendingOut: byIds(pendingOutIds), blocked: byIds(blockedIds) })
}

export function getFederatedProfile(userId) {
  const user = database.users.find(item => item.id === userId && !item.disabledAt)
  if (!user) return null
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    badges: Array.isArray(user.badges) ? [...new Set(user.badges.filter(id => BADGE_CATALOG.some(badge => badge.id === id)))] : [],
    avatar: user.avatar || null,
    avatarColor: user.avatarColor || '#5865f2',
    avatarMediaKey: user.avatarMediaKey || null,
    avatarMediaType: user.avatarMediaType || '',
    avatarDecoration: user.avatarDecoration || '',
    banner: user.banner || null,
    bannerMediaKey: user.bannerMediaKey || null,
    bannerMediaType: user.bannerMediaType || '',
    bannerColor: user.bannerColor || '#111113',
    bio: user.bio || '',
    pronouns: user.pronouns || '',
    profileTheme: user.profileTheme || null,
    nameStyle: user.nameStyle || 'classic',
    nameEffect: user.nameEffect || 'static',
    nameColor: user.nameColor || '#f2f3f5',
    profileEffect: user.profileEffect || '',
    nameplate: user.nameplate || '',
    status: visiblePresence(user, isAccountOnline(user.id)),
    customStatus: user.customStatus || '',
    activitySharingEnabled: Boolean(user.activitySharingEnabled),
    shareActivityWhenOnline: Boolean(user.shareActivityWhenOnline),
    activity: user.activitySharingEnabled && visiblePresence(user, isAccountOnline(user.id)) !== 'offline'
      ? user.activity?.source === 'duckie-desktop' && Number(user.activity.expiresAt) <= Date.now() ? null : withCurrentArt(user.activity) || null
      : null,
    onboardingChoices: publicOnboardingChoices(user.onboardingChoices),
    voice: user.voice || null,
  }
}

export function getFederatedFriends(userId) {
  const friendIds = database.friendships.flatMap(pair => pair.leftId === userId ? [pair.rightId] : pair.rightId === userId ? [pair.leftId] : [])
    .filter(id => id !== userId && !isBlocked(userId, id) && !isBlocked(id, userId))
  return [...new Set(friendIds)].map(id => getFederatedProfile(id)).filter(Boolean)
}

export async function blockUser(req, res) {
  const blockedId = String(req.params.userId || '')
  if (!blockedId || blockedId === req.authUser.id || !database.users.some(user => user.id === blockedId)) return res.status(404).json({ message: 'Kullanıcı bulunamadı.' })
  database.blockedUsers ||= []
  if (!isBlocked(req.authUser.id, blockedId)) database.blockedUsers.push({ blockerId: req.authUser.id, blockedId, createdAt: Date.now() })
  database.friendRequests = database.friendRequests.filter(item => !((item.fromId === req.authUser.id && item.toId === blockedId) || (item.fromId === blockedId && item.toId === req.authUser.id)))
  await persistDatabase()
  res.json({ ok: true })
}

export async function unblockUser(req, res) {
  const blockedId = String(req.params.userId || '')
  database.blockedUsers = (database.blockedUsers || []).filter(item => !(item.blockerId === req.authUser.id && item.blockedId === blockedId))
  await persistDatabase()
  res.json({ ok: true })
}

export async function createFriendRequest(req, res) {
  const username = String(req.body?.username || '').trim().toLowerCase()
  const target = database.users.find(user => user.username.toLowerCase() === username)
  if (!target || target.id === req.authUser.id) return res.status(404).json({ message: target ? 'Kendine arkadaşlık isteği gönderemezsin.' : 'Bu kullanıcı bulunamadı.' })
  if (isBlocked(req.authUser.id, target.id) || isBlocked(target.id, req.authUser.id)) return res.status(403).json({ message: 'Bu kullanıcıyla arkadaşlık kurulamıyor.' })
  if (areFriends(req.authUser.id, target.id)) return res.status(409).json({ message: `${target.displayName || target.username} zaten arkadaşın.` })
  const reverse = database.friendRequests.find(item => item.fromId === target.id && item.toId === req.authUser.id)
  if (!reverse && !friendRequestAllowed(req.authUser.id, target)) return res.status(403).json({ message: `${target.displayName || target.username} şu anda arkadaşlık isteği kabul etmiyor.`, code: 'FRIEND_REQUESTS_CLOSED' })
  if (reverse) {
    database.friendRequests = database.friendRequests.filter(item => item !== reverse)
    database.friendships.push({ leftId: req.authUser.id, rightId: target.id, createdAt: Date.now() })
    await persistDatabase()
    req.notifyRelationships?.(target.id)
    req.notifyRelationships?.(req.authUser.id)
    return res.json({ status: 'accepted', user: friendUser(target), message: `${target.displayName || target.username} ile artık arkadaşsınız!` })
  }
  if (database.friendRequests.some(item => item.fromId === req.authUser.id && item.toId === target.id)) return res.status(409).json({ message: 'Bu kullanıcıya zaten istek gönderdin.' })
  database.friendRequests.push({ fromId: req.authUser.id, toId: target.id, createdAt: Date.now() })
  await persistDatabase()
  req.notifyRelationships?.(target.id)
  req.notifyRelationships?.(req.authUser.id)
  res.json({ status: 'pending', user: friendUser(target), message: `${target.displayName || target.username} adlı kullanıcıya istek gönderildi.` })
}

export async function acceptFriendRequest(req, res) {
  const request = database.friendRequests.find(item => item.fromId === req.params.userId && item.toId === req.authUser.id)
  if (!request) return res.status(404).json({ message: 'Gelen arkadaşlık isteği bulunamadı.' })
  if (isBlocked(req.authUser.id, request.fromId) || isBlocked(request.fromId, req.authUser.id)) return res.status(403).json({ message: 'Bu kullanıcıyla arkadaşlık kurulamıyor.' })
  database.friendRequests = database.friendRequests.filter(item => item !== request)
  if (!areFriends(req.authUser.id, request.fromId)) database.friendships.push({ leftId: req.authUser.id, rightId: request.fromId, createdAt: Date.now() })
  await persistDatabase()
  req.notifyRelationships?.(request.fromId)
  req.notifyRelationships?.(req.authUser.id)
  res.json({ ok: true, user: friendUser(database.users.find(user => user.id === request.fromId)) })
}

export async function declineFriendRequest(req, res) {
  const request = database.friendRequests.find(item => item.fromId === req.params.userId && item.toId === req.authUser.id)
  if (!request) return res.status(404).json({ message: 'Gelen arkadaşlık isteği bulunamadı.' })
  database.friendRequests = database.friendRequests.filter(item => item !== request)
  await persistDatabase()
  req.notifyRelationships?.(request.fromId)
  req.notifyRelationships?.(req.authUser.id)
  res.json({ ok: true })
}

export async function cancelFriendRequest(req, res) {
  const userId = String(req.params.userId || '')
  const request = database.friendRequests.find(item => item.fromId === req.authUser.id && item.toId === userId)
  if (!request) return res.json({ ok: true, alreadyCancelled: true })
  database.friendRequests = database.friendRequests.filter(item => item !== request)
  await persistDatabase()
  req.notifyRelationships?.(userId)
  req.notifyRelationships?.(req.authUser.id)
  res.json({ ok: true })
}

export async function removeFriend(req, res) {
  database.friendships = database.friendships.filter(pair => !((pair.leftId === req.authUser.id && pair.rightId === req.params.userId) || (pair.rightId === req.authUser.id && pair.leftId === req.params.userId)))
  database.friendRequests = database.friendRequests.filter(item => !((item.fromId === req.authUser.id && item.toId === req.params.userId) || (item.toId === req.authUser.id && item.fromId === req.params.userId)))
  await persistDatabase()
  res.json({ ok: true })
}

function findUserByEmail(email) {
  const normalized = String(email || '').trim().toLowerCase()
  if (!normalized) return null
  return database.users.find(user => user.email === normalized)
}

async function seedAdminAccount() {
  const username = String(process.env.ADMIN_USERNAME || '').trim()
  const password = process.env.ADMIN_PASSWORD || ''
  if (!username || !password) return
  if (password.length < 8) throw new Error('ADMIN_PASSWORD must contain at least 8 characters.')

  const existing = database.users.find(user => user.isAdmin && (user.adminSeeded || (!user.username && !user.email && user.displayName?.trim().toLocaleLowerCase('tr-TR') === username.toLocaleLowerCase('tr-TR'))))
  if (existing) {
    const hashed = await passwordHash(password)
    existing.isAdmin = true
    existing.adminSeeded = true
    existing.emailVerified = true
    existing.displayName = username
    existing.username = ''
    existing.email = ''
    existing.passwordSalt = hashed.salt
    existing.passwordHash = hashed.hash
    await persistDatabase()
    return
  }

  const hashed = await passwordHash(password)
  const id = randomBytes(16).toString('hex')
  database.users.push({
    id,
    username: '',
    displayName: username,
    email: '',
    emailVerified: true,
    passwordSalt: hashed.salt,
    passwordHash: hashed.hash,
    createdAt: Date.now(),
    avatarColor: '#a77cff',
    status: 'online',
    phoneNumber: null,
    totpSecret: null,
    isAdmin: true,
    adminSeeded: true,
  })
  await persistDatabase()
  console.log(`Seeded Duckie admin account: ${username}`)
}

// Admin seed can involve scrypt and an atomic file write. Do not delay the
// health endpoint or Socket.IO startup while that best-effort task completes.
void seedAdminAccount().catch(error => console.error('[auth] admin seed failed:', error?.message || error))

async function sendEmailCode(user, code) {
  const { default: nodemailer } = await import('nodemailer')
  const host = process.env.SMTP_HOST
  const smtpUser = process.env.SMTP_USER
  const smtpPass = process.env.SMTP_PASS
  if (!host || !smtpUser || !smtpPass) throw new Error('SMTP is not configured.')
  const transporter = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: smtpUser, pass: smtpPass },
  })
  const safeName = escapeHtml(user.displayName || user.username)
  const safeCode = escapeHtml(code)
  await transporter.sendMail({
    from: process.env.SMTP_FROM || smtpUser,
    to: user.email,
    subject: `${code} · Duckie e-posta doğrulama kodun`,
    text: `Merhaba ${user.displayName || user.username},\n\nDuckie hesabını doğrulamak için kodun: ${code}\nKod 10 dakika geçerlidir. Bu isteği sen yapmadıysan e-postayı yok sayabilirsin.`,
    html: `<div style="margin:0;background:#070b14;padding:40px 16px;font-family:Arial,sans-serif;color:#edf4ff"><div style="max-width:520px;margin:auto;border:1px solid #203758;border-radius:22px;overflow:hidden;background:linear-gradient(145deg,#111d31,#0b111d)"><div style="padding:25px 30px;border-bottom:1px solid #1b2b44"><span style="display:inline-block;padding:9px 12px;border-radius:12px;background:#2464c7;color:white;font-weight:800">C</span><span style="margin-left:10px;font-size:12px;letter-spacing:3px;font-weight:bold">DUCKIE <span style="color:#72aaff">SECURITY</span></span></div><div style="padding:32px 30px"><div style="color:#79aaff;font-size:11px;font-weight:bold;letter-spacing:2px">HESAP DOĞRULAMA</div><h1 style="margin:12px 0 8px;font-size:25px">Merhaba ${safeName}</h1><p style="color:#9eacc2;line-height:1.7;font-size:14px">Duckie hesabını güvenle etkinleştirmek için aşağıdaki doğrulama kodunu kullan.</p><div style="margin:24px 0;padding:19px;border:1px solid #294b7b;border-radius:14px;background:#0a1423;text-align:center;color:#8bb8ff;font-size:32px;font-weight:800;letter-spacing:12px">${safeCode}</div><p style="color:#a7b4c8;font-size:13px">Bu kod <b style="color:#e8f0ff">10 dakika</b> boyunca geçerlidir.</p><p style="color:#74849b;font-size:12px;line-height:1.7">Bu hesabı sen oluşturmadıysan hiçbir işlem yapmana gerek yok; bu mesajı yok sayabilirsin.</p></div><div style="padding:16px 30px;border-top:1px solid #1b2b44;color:#64758d;font-size:11px">Duckie hesabının güvenliği için doğrulama kodunu kimseyle paylaşma.</div></div></div>`,
  })
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character])
}

async function sendAccountClosedEmail(user, reason) {
  const { default: nodemailer } = await import('nodemailer')
  if (!user.email || !process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return false
  const smtpUser = process.env.SMTP_USER
  const transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === 'true', auth: { user: smtpUser, pass: process.env.SMTP_PASS } })
  const safeName = escapeHtml(user.displayName || user.username)
  const safeReason = escapeHtml(reason || 'Hesap, platform kuralları kapsamında yönetici tarafından geçici olarak kapatıldı.')
  await transporter.sendMail({
    from: process.env.SMTP_FROM || smtpUser,
    to: user.email,
    subject: 'Duckie hesabına erişim geçici olarak kapatıldı',
    text: `Merhaba ${user.displayName || user.username},\n\nDuckie hesabına erişim geçici olarak kapatıldı.\nAçıklama: ${reason || 'Hesap, platform kuralları kapsamında yönetici tarafından geçici olarak kapatıldı.'}\n\nBu işlem hesabını kalıcı olarak silmez. İnceleme veya itiraz için Duckie destek ekibiyle iletişime geç.`,
    html: `<div style="margin:0;background:#070b14;padding:40px 16px;font-family:Arial,sans-serif;color:#edf4ff"><div style="max-width:520px;margin:auto;border:1px solid #263958;border-radius:22px;overflow:hidden;background:linear-gradient(145deg,#111d31,#0b111d)"><div style="padding:25px 30px;border-bottom:1px solid #1b2b44"><span style="display:inline-block;padding:9px 12px;border-radius:12px;background:#2464c7;color:white;font-weight:800">C</span><span style="margin-left:10px;font-size:12px;letter-spacing:3px;font-weight:bold">DUCKIE <span style="color:#72aaff">ACCOUNT</span></span></div><div style="padding:32px 30px"><div style="color:#ff8794;font-size:11px;font-weight:bold;letter-spacing:2px">HESAP BİLGİLENDİRMESİ</div><h1 style="margin:12px 0 8px;font-size:25px">Merhaba ${safeName}</h1><p style="color:#aab7ca;line-height:1.7;font-size:14px">Duckie hesabına erişim geçici olarak kapatıldı. Karar hakkında bilmen gereken açıklama:</p><div style="margin:20px 0;padding:17px;border:1px solid #553341;border-radius:13px;background:#21131c;color:#f3c5cb;line-height:1.7;font-size:14px">${safeReason}</div><p style="color:#aab7ca;line-height:1.7;font-size:13px">Bu işlem hesabını kalıcı olarak silmez. Hesabının yeniden incelenmesini istiyorsan Duckie destek ekibine ulaş. Bu bildirime yanıt veremiyorsan platformda belirtilen destek kanalını kullan.</p></div><div style="padding:16px 30px;border-top:1px solid #1b2b44;color:#64758d;font-size:11px">Duckie Güven ve Hesap Ekibi</div></div></div>`,
  })
  return true
}

function randomCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

async function issueSession(user, deviceKeyInput, userAgent = '') {
  // Oturum yalnızca bu cihazın açık anahtarıyla birlikte açılır; anahtarsız oturum yoktur
  const deviceKey = normalizeDeviceKey(deviceKeyInput)
  const token = randomBytes(32).toString('base64url')
  database.sessions = database.sessions.filter(session => session.expiresAt > Date.now() && session.deviceKey)
  database.sessions.push({ tokenHash: digest(token), userId: user.id, expiresAt: Date.now() + sessionLifetime, deviceKey, deviceId: deviceKeyThumbprint(deviceKey), createdAt: Date.now(), ...(userAgent ? { userAgent, lastUsedAt: Date.now() } : {}) })
  await persistDatabase()
  return token
}

function newChallenge(userId, stage, deviceKey, extra = {}) {
  const token = randomBytes(32).toString('base64url')
  database.challenges = database.challenges.filter(challenge => challenge.expiresAt > Date.now())
  // İki adımlı girişte oturum, şifrenin girildiği cihaza bağlanır
  database.challenges.push({ tokenHash: digest(token), userId, stage, expiresAt: Date.now() + challengeLifetime, deviceId: deviceKey ? deviceKeyThumbprint(deviceKey) : null, ...extra })
  return token
}

function base32Encode(buffer) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of buffer) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31]
  return output
}

function base32Decode(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = value.toUpperCase().replace(/=+$/g, '')
  let bits = 0
  let buffer = 0
  const bytes = []
  for (const character of clean) {
    const index = alphabet.indexOf(character)
    if (index < 0) throw new Error('Invalid base32 secret')
    buffer = (buffer << 5) | index
    bits += 5
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

function createTotp(secret, timestamp = Date.now()) {
  const counter = BigInt(Math.floor(timestamp / 1000 / totpPeriod))
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(counter)
  const hmac = createHmac('sha1', base32Decode(secret)).update(message).digest()
  const offset = hmac[hmac.length - 1] & 15
  const binary = ((hmac[offset] & 127) << 24) | ((hmac[offset + 1] & 255) << 16) | ((hmac[offset + 2] & 255) << 8) | (hmac[offset + 3] & 255)
  return String(binary % 1_000_000).padStart(6, '0')
}

function verifyTotp(secret, code) {
  if (!secret || !/^\d{6}$/.test(String(code || ''))) return false
  for (const offset of [-1, 0, 1]) {
    if (createTotp(secret, Date.now() + offset * totpPeriod * 1000) === String(code)) return true
  }
  return false
}

// Hassas işlemlerin (ör. sunucu silme) authenticator kodunu doğrulaması için
export function verifyUserTotp(user, code) {
  return verifyTotp(user?.totpSecret, code)
}

function findChallenge(token) {
  const tokenHash = digest(token || '')
  const challenge = database.challenges.find(item => equalHash(item.tokenHash, tokenHash) && item.expiresAt > Date.now())
  return challenge
}

async function finishLogin(user, deviceKey, assessment = null, method = 'password') {
  const token = await issueSession(user, deviceKey, assessment?.userAgent)
  if (assessment) recordLogin(user, assessment, method)
  return { token, user: publicUser(user, true) }
}

export async function register(req, res) {
  const { username, displayName, email, password } = req.body || {}
  const normalizedEmail = String(email || '').trim().toLowerCase()
  const cleanUsername = String(username || '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return res.status(400).json({ message: 'Geçerli bir e-posta adresi gir.' })
  if (!/^[\p{L}\p{N}_.-]{2,32}$/u.test(cleanUsername)) return res.status(400).json({ message: 'Kullanıcı adı 2-32 karakter olmalı.' })
  if (String(displayName || '').trim().length < 2 || String(displayName || '').trim().length > 32) return res.status(400).json({ message: 'Görünen ad 2-32 karakter olmalı.' })
  if (String(password || '').length < 8) return res.status(400).json({ message: 'Şifre en az 8 karakter olmalı.' })
  // Doğrulanmamış bir kayıt (kod gelmedi, geç geldi, yarıda bırakıldı) aynı e-postayla yeniden
  // başlatılabilir: bilgiler güncellenir ve yeni kod gönderilir. Hesabı yalnızca e-postanın sahibi
  // doğrulayabildiği için bu, başkasının hesabını ele geçirmeye yol açmaz.
  const pending = database.users.find(user => user.email === normalizedEmail && !user.emailVerified && !user.isBot)
  if (!pending && database.users.some(user => user.email === normalizedEmail)) return res.status(409).json({ message: 'Bu e-posta zaten kayıtlı.' })
  if (database.users.some(user => user !== pending && user.username.toLowerCase() === cleanUsername.toLowerCase())) return res.status(409).json({ message: 'Bu kullanıcı adı kullanımda.' })

  const hashed = await passwordHash(password)
  const code = randomCode()
  const now = Date.now()
  if (pending) {
    if (now - (pending.verificationSentAt || 0) < resendCooldown) return res.status(429).json({ message: `Yeni kod istemeden önce ${Math.ceil((resendCooldown - (now - pending.verificationSentAt)) / 1000)} saniye bekle.` })
    Object.assign(pending, { username: cleanUsername, displayName: String(displayName).trim(), passwordSalt: hashed.salt, passwordHash: hashed.hash })
    try {
      const delivery = await issueVerificationCode(pending)
      return res.status(201).json({ message: 'Yeni doğrulama kodu e-posta adresine gönderildi.', ...delivery })
    } catch { return res.status(503).json({ message: 'Doğrulama e-postası gönderilemedi. Biraz sonra tekrar dene.' }) }
  }
  const user = {
    id: randomBytes(16).toString('hex'),
    username: cleanUsername,
    displayName: String(displayName).trim(),
    email: normalizedEmail,
    emailVerified: false,
    passwordSalt: hashed.salt,
    passwordHash: hashed.hash,
    verificationCodeHash: digest(code),
    verificationCodeExpiresAt: now + emailCodeLifetime,
    verificationAttempts: 0,
    verificationSentAt: now,
    createdAt: now,
    avatarColor: '#5865f2',
    status: 'online',
    phoneNumber: null,
    totpSecret: null,
    totpPendingSecret: null,
    loginAttempts: 0,
  }
  database.users.push(user)
  try {
    const delivery = await sendEmailCode(user, code)
    await persistDatabase()
    res.status(201).json({ message: 'Doğrulama kodu e-posta adresine gönderildi.', ...delivery })
  } catch {
    database.users = database.users.filter(item => item.id !== user.id)
    res.status(503).json({ message: 'Doğrulama e-postası gönderilemedi. SMTP ayarlarını kontrol et.' })
  }
}

const resendCooldown = 45_000
async function issueVerificationCode(user) {
  const code = randomCode()
  user.verificationCodeHash = digest(code)
  user.verificationCodeExpiresAt = Date.now() + emailCodeLifetime
  user.verificationAttempts = 0
  user.verificationSentAt = Date.now()
  const delivery = await sendEmailCode(user, code)
  await persistDatabase()
  return delivery
}

// Kodu yeniden gönder. Hesabın var olup olmadığı yanıttan anlaşılmasın diye hep aynı mesaj döner.
export async function resendVerificationCode(req, res) {
  const user = findUserByEmail(req.body?.email || '')
  const generic = { message: 'Bu e-postayla doğrulanmamış bir kayıt varsa yeni kod gönderildi.' }
  if (!user || user.emailVerified || user.isBot) return res.json(generic)
  const wait = resendCooldown - (Date.now() - (user.verificationSentAt || 0))
  if (wait > 0) return res.status(429).json({ message: `Yeni kod istemeden önce ${Math.ceil(wait / 1000)} saniye bekle.`, retryAfter: Math.ceil(wait / 1000) })
  try { await issueVerificationCode(user) } catch { return res.status(503).json({ message: 'Doğrulama e-postası gönderilemedi. Biraz sonra tekrar dene.' }) }
  res.json(generic)
}

export async function verifyEmail(req, res) {
  const user = findUserByEmail(req.body?.email || '')
  const code = String(req.body?.code || '')
  if (!user || user.emailVerified || user.verificationCodeExpiresAt < Date.now() || !equalHash(user.verificationCodeHash, digest(code))) {
    if (user) {
      user.verificationAttempts = (user.verificationAttempts || 0) + 1
      // Çok fazla hatalı denemede kod geçersiz olur; yeni kod istenerek devam edilebilir
      if (user.verificationAttempts >= 10) delete user.verificationCodeHash
      await persistDatabase()
    }
    return res.status(400).json({ message: user && !user.emailVerified && !user.verificationCodeHash ? 'Çok fazla hatalı deneme. Yeni kod iste.' : 'Kod hatalı veya süresi dolmuş. Yeni kod isteyebilirsin.' })
  }
  let deviceKey
  try { deviceKey = normalizeDeviceKey(req.body?.deviceKey) } catch (error) { return res.status(400).json({ message: error.message, code: error.code }) }
  user.emailVerified = true
  delete user.verificationCodeHash
  delete user.verificationCodeExpiresAt
  const token = await issueSession(user, deviceKey)
  res.json({ token, user: publicUser(user, true) })
}

export async function login(req, res) {
  let deviceKey
  try { deviceKey = normalizeDeviceKey(req.body?.deviceKey) } catch (error) { return res.status(400).json({ message: error.message, code: error.code }) }
  const user = findUserByEmail(req.body?.email || '')
  if (!user || !(await passwordMatches(String(req.body?.password || ''), user))) {
    // Hatalı denemeler şüpheli giriş algılamasında kullanılır
    if (user) { user.failedLogins = [...(user.failedLogins || []).filter(time => time > Date.now() - FAILED_LOGIN_WINDOW), Date.now()].slice(-50); void persistDatabase().catch(() => {}) }
    return res.status(401).json({ message: 'E-posta veya şifre hatalı.' })
  }
  if (user.disabledAt) return res.status(403).json({ message: 'Duckie hesabına erişim geçici olarak kapatıldı. Ayrıntılar için e-postanı kontrol et.', accountDisabled: true })
  if (!user.emailVerified) {
    // Parola doğru: doğrulamaya devam edebilsin diye yeni kod gönder (bekleme süresi içindeyse eskisi geçerli)
    if (Date.now() - (user.verificationSentAt || 0) >= resendCooldown) await issueVerificationCode(user).catch(() => {})
    return res.status(403).json({ message: 'E-posta adresin henüz doğrulanmadı. Adresine gönderilen kodu gir.', emailNotVerified: true, email: user.email })
  }
  user.loginAttempts = 0
  const assessment = assessLogin(user, deviceKey, req)
  if (user.totpSecret) {
    const challengeToken = newChallenge(user.id, 'totp', deviceKey)
    await persistDatabase()
    return res.json({ requiresTotp: true, challengeToken, recoveryCodesAvailable: recoveryRemaining(user) > 0, message: 'Authenticator kodunu gir.' })
  }
  // Şüpheli girişte (iki adımlı doğrulama yoksa) e-postaya gönderilen kod da istenir
  if (assessment.suspicious && smtpConfigured()) {
    const code = randomCode()
    const challengeToken = newChallenge(user.id, 'email', deviceKey, { codeHash: digest(code), attempts: 0 })
    await persistDatabase()
    try { await sendSecurityEmail(user, `${code} · Duckie giriş onay kodu`, 'Şüpheli bir giriş denemesi', [`Hesabına alışılmadık bir girişten erişilmeye çalışıldı (${assessment.reasons.join(', ')}).`, `Bu sendin, giriş onay kodun: ${code} (10 dakika geçerli).`, 'Sen değilsen şifreni hemen değiştir.'], assessment) } catch { return res.status(503).json({ message: 'Giriş onay kodu gönderilemedi. Biraz sonra tekrar dene.' }) }
    return res.json({ requiresEmailCode: true, challengeToken, message: 'Bu giriş alışılmadık görünüyor. E-posta adresine gönderilen kodu gir.' })
  }
  const result = await finishLogin(user, deviceKey, assessment, 'password')
  await persistDatabase()
  res.json(result)
}

export async function completeLogin(req, res) {
  const challenge = findChallenge(req.body?.challengeToken)
  const user = database.users.find(item => item.id === challenge?.userId)
  if (!challenge || !user) return res.status(401).json({ message: 'Giriş isteğinin süresi doldu. Yeniden giriş yap.' })
  if (user.disabledAt) return res.status(403).json({ message: 'Duckie hesabına erişim geçici olarak kapatıldı.', accountDisabled: true })

  let deviceKey
  try { deviceKey = normalizeDeviceKey(req.body?.deviceKey) } catch (error) { return res.status(400).json({ message: error.message, code: error.code }) }
  if (!challenge.deviceId || challenge.deviceId !== deviceKeyThumbprint(deviceKey)) return res.status(401).json({ message: 'Giriş başka bir cihazda başlatıldı. Yeniden giriş yap.' })

  let method = 'totp'
  if (challenge.stage === 'totp') {
    if (req.body?.recoveryCode) {
      // Kurtarma kodu tek kullanımlıktır; hatalı denemeler de sınırlanır
      challenge.attempts = (challenge.attempts || 0) + 1
      if (challenge.attempts > 5) { database.challenges = database.challenges.filter(item => item !== challenge); return res.status(429).json({ message: 'Çok fazla hatalı deneme. Yeniden giriş yap.' }) }
      if (!consumeRecoveryCode(user, req.body.recoveryCode)) { await persistDatabase(); return res.status(401).json({ message: 'Kurtarma kodu hatalı veya daha önce kullanılmış.' }) }
      method = 'recovery-code'
    } else if (!verifyTotp(user.totpSecret, req.body?.code)) return res.status(401).json({ message: 'Authenticator kodu hatalı.' })
    database.challenges = database.challenges.filter(item => item !== challenge)
  } else if (challenge.stage === 'email') {
    challenge.attempts = (challenge.attempts || 0) + 1
    if (challenge.attempts > 5) { database.challenges = database.challenges.filter(item => item !== challenge); return res.status(429).json({ message: 'Çok fazla hatalı deneme. Yeniden giriş yap.' }) }
    if (!equalHash(challenge.codeHash, digest(String(req.body?.code || '')))) return res.status(401).json({ message: 'E-posta kodu hatalı.' })
    database.challenges = database.challenges.filter(item => item !== challenge)
    method = 'password+email'
  } else {
    return res.status(400).json({ message: 'Giriş isteği geçersiz.' })
  }

  const assessment = assessLogin(user, deviceKey, req)
  const token = await issueSession(user, deviceKey, assessment.userAgent)
  recordLogin(user, assessment, method)
  if (method === 'recovery-code') void sendSecurityEmail(user, 'Duckie hesabında kurtarma kodu kullanıldı', 'Kurtarma kodu kullanıldı', [`Hesabına bir kurtarma koduyla giriş yapıldı. Kalan kurtarma kodu: ${recoveryRemaining(user)}.`, 'Bu sen değilsen şifreni değiştir ve tüm cihazlardan çıkış yap.'], assessment).catch(() => {})
  await persistDatabase()
  res.json({ token, user: publicUser(user, true), ...(method === 'recovery-code' ? { recoveryCodesRemaining: recoveryRemaining(user) } : {}) })
}

export function authenticate(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '')
  const session = database.sessions.find(item => equalHash(item.tokenHash, digest(token || '')) && item.expiresAt > Date.now())
  const user = database.users.find(item => item.id === session?.userId)
  if (!session || !user || user.disabledAt) return res.status(401).json({ message: user?.disabledAt ? 'Duckie hesabına erişim geçici olarak kapatıldı.' : 'Oturum geçersiz veya süresi dolmuş.', code: user?.disabledAt ? 'ACCOUNT_DISABLED' : 'SESSION_INVALID' })
  // Oturum anahtarı tek başına yetmez: istek, oturumun açıldığı cihazın gizli anahtarıyla imzalanmış olmalı
  try { verifyDeviceProof(session, proofFromRequest(req)) } catch (error) {
    if (error instanceof DeviceProofError) {
      if (error.code === 'SESSION_UPGRADE_REQUIRED') retireSession(session)
      return res.status(401).json({ message: error.message, code: error.code })
    }
    throw error
  }
  // Kullanılan oturum uzar: düzenli giren kullanıcı 30 gün dolunca hesabından atılmaz
  if (session.expiresAt - Date.now() < sessionLifetime - 24 * 60 * 60 * 1000) {
    session.expiresAt = Date.now() + sessionLifetime
    void persistDatabase().catch(error => console.error('[auth] session renewal write failed:', error?.message || error))
  }
  if (!session.lastUsedAt || Date.now() - session.lastUsedAt > 60_000) {
    session.lastUsedAt = Date.now()
    session.userAgent = String(req.headers['user-agent'] || '').slice(0, 200)
  }
  req.authUser = user
  req.authSession = session
  next()
}

export function authenticateSocketToken(token, proof = {}) {
  const session = database.sessions.find(item => equalHash(item.tokenHash, digest(token || '')) && item.expiresAt > Date.now())
  const user = database.users.find(item => item.id === session?.userId)
  if (!session || !user || user.disabledAt) return null
  // Gerçek zamanlı bağlantı da cihaz imzası ister
  try { verifyDeviceProof(session, { method: 'SOCKET', path: '/socket.io', time: proof.time, nonce: proof.nonce, signature: proof.signature }) } catch (error) {
    if (error instanceof DeviceProofError && error.code === 'SESSION_UPGRADE_REQUIRED') retireSession(session)
    return null
  }
  return publicUser(user)
}

// Cihaza bağlı olmayan eski oturumlar kullanılamaz; ilk denemede silinir
function retireSession(session) {
  database.sessions = database.sessions.filter(item => item !== session)
  forgetSessionKey(session.tokenHash)
  persistDatabase().catch(() => {})
}

// Yönetici paneli bölümleri. Her bölüm bir yetki kapsamıdır; '*' tüm bölümler demektir (kök yönetici).
export const ADMIN_SCOPES = [
  { id: 'genel', label: 'Genel bakış', description: 'İstatistikleri, canlı oturumları ve ses/bağlantı sağlığını görür.' },
  { id: 'uyeler', label: 'Üyeler', description: 'Üyeleri listeler, hesap kapatır veya açar, uyarı ve DuckCoin gönderir.' },
  { id: 'yoneticiler', label: 'Ekip (yöneticiler)', description: 'Yönetici hesabı oluşturur, siler ve yalnızca kendi sahip olduğu bölümlerin iznini verir.' },
  { id: 'botlar', label: 'Botlar', description: 'Botları listeler, devre dışı bırakır veya yeniden açar.' },
  { id: 'kalkan', label: 'Kalkan', description: 'Saldırı kalkanını izler, IP adreslerini yasaklar ve yasak kaldırır.' },
  { id: 'rozetler', label: 'Rozetler', description: 'Rozet ekler, siler ve üyelere rozet verir veya geri alır.' },
  { id: 'sunucular', label: 'Sunucular', description: 'Sunucuları listeler ve doğrulama rozeti verir veya kaldırır.' },
  { id: 'resmi_sunucu', label: 'Resmi sunucu', description: 'Duckie topluluk sunucusunun ayarlarını, kategori ve kanallarını, simgesini düzenler.' },
  { id: 'duyurular', label: 'Duyurular', description: 'Uygulama içi duyuru yayımlar ve siler.' },
  { id: 'eposta', label: 'E-posta gönderimi', description: 'Üyelere e-posta kampanyası gönderir ve geçmiş gönderimleri görür.' },
  { id: 'yamalar', label: 'Yamalar', description: 'Yama notu yayımlar ve listeler.' },
  { id: 'oneriler', label: 'Öneriler', description: 'Sunucu önerilerini okur, onaylar veya reddeder.' },
  { id: 'destek', label: 'Destek', description: 'Destek taleplerini okur, yanıtlar ve durumlarını değiştirir.' },
  { id: 'duckie_botu', label: 'Duckie botu', description: 'Duckie bot profilini ve otomatik mesaj şablonlarını düzenler.' },
  { id: 'kozmetik', label: 'Kozmetik ve isim plakaları', description: 'İsim plakası, avatar çerçevesi ve profil efekti ekler, düzenler, siler.' },
]
const ADMIN_SCOPE_IDS = new Set(ADMIN_SCOPES.map(scope => scope.id))

// Kapsamı kaydedilmemiş yöneticiler (seed edilen duckie-admin ve bu değişiklikten önceki hesaplar) tam yetkili kalır.
// Eski kısıtlı (kozmetik) yönetici hesapları yalnızca kozmetik bölümünü görür.
export function adminScopesOf(user) {
  if (user?.isBot) return []
  if (user?.isAdmin) return Array.isArray(user.adminScopes) ? user.adminScopes.filter(id => id === '*' || ADMIN_SCOPE_IDS.has(id)) : ['*']
  if (user?.isCosmeticAdmin) return ['kozmetik']
  return []
}
const hasAdminScope = (user, scope) => { const scopes = adminScopesOf(user); return scopes.includes('*') || (scope !== '*' && scopes.includes(scope)) }
// Hedef kapsamların hepsi verenin elinde mi? '*' yalnızca kök yöneticiden geçer.
const canGrantScopes = (actor, scopes) => { const own = adminScopesOf(actor); return own.includes('*') || scopes.every(scope => scope !== '*' && own.includes(scope)) }

// requireAdmin('rozetler') veya requireAdmin(['genel', 'uyeler']) (herhangi biri yeter). Kapsam verilmezse '*' gerekir.
export function requireAdmin(scope = '*', res, next) {
  // Eski kullanım (requireAdmin doğrudan ara katman olarak) kök yetki ister
  if (scope && typeof scope === 'object' && !Array.isArray(scope)) return requireAdmin('*')(scope, res, next)
  const needed = [scope].flat()
  return (req, res, next) => {
    if (!adminScopesOf(req.authUser).length) return res.status(403).json({ message: 'Bu alana yalnızca yönetici hesapları erişebilir.' })
    if (!needed.some(item => hasAdminScope(req.authUser, item))) return res.status(403).json({ message: 'Bu bölüm için yetkin yok.', code: 'ADMIN_SCOPE_REQUIRED' })
    next()
  }
}
const adminRoleOf = user => { const scopes = adminScopesOf(user); return scopes.includes('*') ? 'full' : scopes.length ? 'limited' : null }

export function getAdminMe(req, res) {
  if (!adminScopesOf(req.authUser).length) return res.status(403).json({ message: 'Bu alana yalnızca yönetici hesapları erişebilir.' })
  res.set('Cache-Control', 'no-store').json({ user: publicUser(req.authUser, true), scopes: adminScopesOf(req.authUser), catalog: ADMIN_SCOPES })
}

// İstekteki kapsam listesini doğrular
function readAdminScopes(value) {
  if (!Array.isArray(value) || !value.length) return { error: 'En az bir bölüm seç.' }
  const scopes = [...new Set(value.map(item => String(item)))]
  if (scopes.some(id => id !== '*' && !ADMIN_SCOPE_IDS.has(id))) return { error: 'Bilinmeyen yönetim bölümü.' }
  return { scopes: scopes.includes('*') ? ['*'] : scopes }
}
const isAdminAccount = user => !user.isBot && Boolean(user.isAdmin || user.isCosmeticAdmin)
const staffView = (actor, user) => ({ id: user.id, username: user.username, displayName: user.displayName, createdAt: user.createdAt, disabledAt: user.disabledAt || null, adminScopes: adminScopesOf(user), seeded: Boolean(user.adminSeeded), self: user.id === actor.id, editable: user.id !== actor.id && !user.adminSeeded && canGrantScopes(actor, adminScopesOf(user)) })
// Kendini, seed edilen kök hesabı ve kendinden geniş yetkili yöneticiyi değiştiremez
function findEditableStaff(req, res) {
  const staff = database.users.find(user => user.id === String(req.params.staffId || '') && isAdminAccount(user))
  if (!staff) { res.status(404).json({ message: 'Hesap bulunamadı.' }); return null }
  if (!staffView(req.authUser, staff).editable) { res.status(403).json({ message: 'Bu yöneticiyi değiştirme yetkin yok.' }); return null }
  return staff
}

// Ekip: yöneticiler bölümü olan yönetici, kendi yetkileri içinde yönetici hesabı oluşturur, listeler, düzenler ve siler
export function listStaffAccounts(req, res) {
  res.json({ staff: database.users.filter(isAdminAccount).map(user => staffView(req.authUser, user)), catalog: ADMIN_SCOPES })
}
export async function createStaffAccount(req, res) {
  const username = String(req.body?.username || '').trim()
  const displayName = String(req.body?.displayName || username).trim()
  const password = String(req.body?.password || '')
  if (!/^[\p{L}\p{N}_.-]{3,32}$/u.test(username)) return res.status(400).json({ message: 'Kullanıcı adı 3–32 harf, rakam, nokta, tire veya alt çizgi olmalı.' })
  if (displayName.length < 2 || displayName.length > 32) return res.status(400).json({ message: 'Görünen ad 2–32 karakter olmalı.' })
  if (password.length < 10 || password.length > 256) return res.status(400).json({ message: 'Parola en az 10 karakter olmalı.' })
  const { scopes, error } = readAdminScopes(req.body?.adminScopes)
  if (error) return res.status(400).json({ message: error })
  if (!canGrantScopes(req.authUser, scopes)) return res.status(403).json({ message: 'Sahip olmadığın bölümlerin yetkisini veremezsin.' })
  if (database.users.some(user => String(user.username || '').toLocaleLowerCase('tr-TR') === username.toLocaleLowerCase('tr-TR'))) return res.status(409).json({ message: 'Bu kullanıcı adı kullanımda.' })
  const hashed = await passwordHash(password)
  // E-postasız hesap: normal giriş sayfasından giremez, yalnızca yönetim panelinden girer
  const staff = { id: randomBytes(16).toString('hex'), username, displayName, email: '', emailVerified: true, passwordSalt: hashed.salt, passwordHash: hashed.hash, createdAt: Date.now(), avatarColor: '#9b8cff', status: 'online', totpSecret: null, isAdmin: true, adminScopes: scopes, createdBy: req.authUser.id }
  database.users.push(staff)
  await persistDatabase()
  res.status(201).json({ staff: staffView(req.authUser, staff) })
}
export async function updateStaffScopes(req, res) {
  const staff = findEditableStaff(req, res)
  if (!staff) return
  const { scopes, error } = readAdminScopes(req.body?.adminScopes)
  if (error) return res.status(400).json({ message: error })
  if (!canGrantScopes(req.authUser, scopes)) return res.status(403).json({ message: 'Sahip olmadığın bölümlerin yetkisini veremezsin.' })
  staff.isAdmin = true
  staff.adminScopes = scopes
  delete staff.isCosmeticAdmin
  await persistDatabase()
  res.json({ staff: staffView(req.authUser, staff) })
}
export async function deleteStaffAccount(req, res) {
  const staff = findEditableStaff(req, res)
  if (!staff) return
  database.users = database.users.filter(user => user !== staff)
  database.sessions = database.sessions.filter(session => session.userId !== staff.id)
  await persistDatabase()
  res.json({ ok: true })
}

export async function adminLogin(req, res) {
  let adminDeviceKey
  try { adminDeviceKey = normalizeDeviceKey(req.body?.deviceKey) } catch (error) { return res.status(400).json({ message: error.message, code: error.code }) }
  const username = String(req.body?.username || '').trim().toLocaleLowerCase('tr-TR')
  const password = String(req.body?.password || '')
  const candidates = database.users.filter(user => (user.isAdmin || user.isCosmeticAdmin) && [user.username, user.displayName, user.email].some(value => String(value || '').trim().toLocaleLowerCase('tr-TR') === username))
  let admin = null
  if (username && password) for (const candidate of candidates) if (await passwordMatches(password, candidate)) { admin = candidate; break }
  if (!username || !password || !admin) {
    return res.status(401).json({ message: 'Yönetici hesabı veya şifresi hatalı.' })
  }
  if (admin.disabledAt) return res.status(403).json({ message: 'Yönetici hesabı devre dışı.' })
  if (admin.totpSecret) {
    const challengeToken = newChallenge(admin.id, 'totp', adminDeviceKey)
    await persistDatabase()
    return res.json({ requiresTotp: true, challengeToken, message: 'Authenticator kodunu gir.' })
  }
  const token = await issueSession(admin, adminDeviceKey)
  await persistDatabase()
  return res.json({ token, user: publicUser(admin, true) })
}

export async function createAdminAccount(req, res) {
  const expectedKey = String(process.env.ADMIN_KEY || '').trim()
  const suppliedKey = String(req.body?.adminKey || '').trim()
  if (expectedKey.length < 6 || expectedKey.length > 128) return res.status(503).json({ message: 'Yönetici hesap oluşturma için server/.env veya proje kökündeki .env içinde 6–128 karakterlik ADMIN_KEY ayarlanmalı.' })
  const ip = req.ip || req.socket?.remoteAddress || 'unknown'
  const attempt = adminKeyAttempts.get(ip)
  if (attempt?.blockedUntil > Date.now()) return res.status(429).json({ message: 'Çok fazla hatalı anahtar denemesi. 15 dakika sonra tekrar dene.' })
  if (adminKeyGlobal.windowUntil < Date.now()) Object.assign(adminKeyGlobal, { count: 0, windowUntil: Date.now() + 15 * 60 * 1000 })
  if (adminKeyGlobal.count >= 30) return res.status(429).json({ message: 'Çok fazla hatalı anahtar denemesi. 15 dakika sonra tekrar dene.' })
  if (!equalHash(digest(suppliedKey), digest(expectedKey))) {
    adminKeyGlobal.count += 1
    const next = attempt?.windowUntil > Date.now() ? attempt : { count: 0, windowUntil: Date.now() + 15 * 60 * 1000, blockedUntil: 0 }
    next.count += 1
    if (next.count >= 5) next.blockedUntil = Date.now() + 15 * 60 * 1000
    adminKeyAttempts.set(ip, next)
    return res.status(403).json({ message: 'Admin anahtarı geçersiz.' })
  }
  adminKeyAttempts.delete(ip)
  const username = String(req.body?.username || '').trim()
  const displayName = String(req.body?.displayName || username).trim()
  const email = String(req.body?.email || '').trim().toLowerCase()
  const password = String(req.body?.password || '')
  if (!/^[\p{L}\p{N}_.-]{2,32}$/u.test(username)) return res.status(400).json({ message: 'Kullanıcı adı 2–32 harf, rakam, nokta, tire veya alt çizgi içerebilir.' })
  if (displayName.length < 2 || displayName.length > 32) return res.status(400).json({ message: 'Görünen ad 2–32 karakter olmalı.' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ message: 'Öneri bildirimleri için geçerli bir e-posta adresi gerekli.' })
  if (password.length < 10 || password.length > 256) return res.status(400).json({ message: 'Yönetici parolası 10–256 karakter olmalı.' })
  // ADMIN_KEY sahibi kök yetkilidir; bölüm seçilmezse yeni hesap tam yetkili olur
  const { scopes, error: scopeError } = req.body?.adminScopes === undefined ? { scopes: ['*'] } : readAdminScopes(req.body.adminScopes)
  if (scopeError) return res.status(400).json({ message: scopeError })
  if (database.users.some(user => user.username?.toLocaleLowerCase('tr-TR') === username.toLocaleLowerCase('tr-TR'))) return res.status(409).json({ message: 'Bu kullanıcı adı kullanımda.' })
  if (database.users.some(user => user.email?.toLowerCase() === email)) return res.status(409).json({ message: 'Bu e-posta başka bir hesapta kullanılıyor.' })
  const hashed = await passwordHash(password)
  const admin = {
    id: randomBytes(16).toString('hex'), username, displayName, email,
    emailVerified: true, passwordSalt: hashed.salt, passwordHash: hashed.hash,
    createdAt: Date.now(), avatarColor: '#e8a832', status: 'online',
    phoneNumber: null, totpSecret: null, isAdmin: true, adminScopes: scopes,
  }
  database.users.push(admin)
  await persistDatabase()
  res.status(201).json({ ok: true, user: publicUser(admin) })
}

export function getAdminOverview(req, res) {
  // E-posta adresleri yalnızca üye yönetimi veya e-posta yetkisi olan yöneticiye gider (rozet/bot yetkilisi görmez)
  const seeEmails = hasAdminScope(req.authUser, 'uyeler') || hasAdminScope(req.authUser, 'eposta')
  const activeIds = req.activeUserIds || new Set()
  // Botlar üye listesinde değil, ayrı Botlar sekmesinde gösterilir
  const users = database.users.filter(user => !user.isBot).map(user => ({ id: user.id, username: user.username, displayName: user.displayName, ...(seeEmails ? { email: user.email } : {}), emailVerified: Boolean(user.emailVerified), badges: publicUser(user).badges, status: user.status || 'online', createdAt: user.createdAt, isAdmin: Boolean(user.isAdmin), active: activeIds.has(user.id), disabledAt: user.disabledAt || null, disabledReason: user.disabledReason || '' }))
  const bots = database.users.filter(user => user.isBot).map(bot => {
    const owner = database.users.find(user => user.id === bot.botOwnerId)
    return { id: bot.id, name: bot.displayName, username: bot.username, description: bot.bio || '', avatar: bot.avatar || null, avatarColor: bot.avatarColor || '#5865f2', public: Boolean(bot.botPublic), createdAt: bot.createdAt, online: activeIds.has(bot.id), disabledAt: bot.disabledAt || null, serverCount: getSharedServerIdsForMember(bot.id).length, commandCount: (bot.botCommands || []).length, owner: owner ? { id: owner.id, username: owner.username, displayName: owner.displayName } : null }
  }).sort((a, b) => b.createdAt - a.createdAt)
  res.json({ bots, stats: { bots: bots.length, users: users.length, activeUsers: users.filter(user => user.active && !user.disabledAt).length, suspendedUsers: users.filter(user => user.disabledAt).length, verifiedUsers: users.filter(user => user.emailVerified).length, admins: users.filter(user => user.isAdmin).length, pendingFriendRequests: database.friendRequests.length }, users: users.sort((a, b) => b.createdAt - a.createdAt) })
}

export async function getBadgeCatalog(_req, res) {
  BADGE_CATALOG = await getBadgeCatalogEntries()
  res.set('Cache-Control', 'no-store').json({ badges: BADGE_CATALOG })
}

export async function createAdminBadge(req, res) {
  try {
    const name = decodeURIComponent(String(req.get('X-Badge-Name') || ''))
    const badge = await addCustomBadge({ name, bytes: req.body })
    BADGE_CATALOG = await getBadgeCatalogEntries()
    res.status(201).json({ ok: true, badge, badges: BADGE_CATALOG })
  } catch (error) {
    res.status(400).json({ message: error?.message || 'Rozet oluşturulamadı.' })
  }
}

export async function deleteAdminBadge(req, res) {
  const id = String(req.params.badgeId || '')
  const assigned = database.users.some(user => Array.isArray(user.badges) && user.badges.includes(id))
  if (assigned) return res.status(409).json({ message: 'Bu rozet üyelere atanmış. Önce atamaları kaldır.' })
  try {
    const removed = await removeCustomBadge(id)
    if (!removed) return res.status(404).json({ message: 'Rozet bulunamadı.' })
    BADGE_CATALOG = await getBadgeCatalogEntries()
    res.json({ ok: true, badges: BADGE_CATALOG })
  } catch (error) {
    res.status(400).json({ message: error?.message || 'Rozet silinemedi.' })
  }
}

export async function setAdminUserBadges(req, res) {
  BADGE_CATALOG = await getBadgeCatalogEntries()
  const user = database.users.find(item => item.id === req.params.userId)
  if (!user) return res.status(404).json({ message: 'Üye bulunamadı.' })
  if (!Array.isArray(req.body?.badges) || req.body.badges.length > BADGE_CATALOG.length) {
    return res.status(400).json({ message: 'Rozet listesi geçersiz.' })
  }
  const allowed = new Set(BADGE_CATALOG.map(badge => badge.id))
  const requested = req.body.badges.map(value => String(value))
  if (requested.some(id => !allowed.has(id))) return res.status(400).json({ message: 'Listede bilinmeyen bir rozet var.' })
  const previous = new Set(user.badges || [])
  user.badges = [...new Set(requested)]
  await persistDatabase()
  const next = new Set(user.badges)
  const byId = new Map(BADGE_CATALOG.map(badge => [badge.id, badge]))
  req.badgeChanges = {
    userId: user.id,
    granted: [...next].filter(id => !previous.has(id)).map(id => byId.get(id)).filter(Boolean),
    removed: [...previous].filter(id => !next.has(id)).map(id => byId.get(id)).filter(Boolean),
  }
  res.json({ ok: true, user: publicUser(user) })
}

export async function setAdminUserState(req, res) {
  const user = database.users.find(item => item.id === req.params.userId)
  const operation = req.body?.operation
  if (!user) return res.status(404).json({ message: 'Üye bulunamadı.' })
  if (!['disable', 'enable'].includes(operation)) return res.status(400).json({ message: 'Geçersiz hesap işlemi.' })
  if (user.isAdmin) return res.status(403).json({ message: 'Yönetici hesapları bu panelden kapatılamaz.' })
  if (operation === 'disable') {
    const reason = String(req.body?.reason || '').trim().slice(0, 500)
    user.disabledAt = Date.now()
    user.disabledBy = req.authUser.id
    user.disabledReason = reason || 'Duckie hesabına erişim yönetici tarafından geçici olarak kapatıldı.'
    database.sessions = database.sessions.filter(session => session.userId !== user.id)
    database.challenges = database.challenges.filter(challenge => challenge.userId !== user.id)
    await persistDatabase()
    req.disconnectUser?.(user.id)
    let emailSent = false
    try { emailSent = await sendAccountClosedEmail(user, user.disabledReason) } catch (error) { console.error('Could not send account closure email:', error.message) }
    return res.json({ ok: true, disabled: true, emailSent })
  }
  delete user.disabledAt
  delete user.disabledBy
  delete user.disabledReason
  await persistDatabase()
  res.json({ ok: true, disabled: false })
}

export async function getMe(req, res) {
  res.json(publicUser(req.authUser, true))
}

function canPersonalizeContact(userId, targetId) {
  return Boolean(targetId && targetId !== userId && areFriends(userId, targetId) &&
    !isBlocked(userId, targetId) && !isBlocked(targetId, userId))
}

export async function getContactSettings(req, res) {
  const user = req.authUser
  res.json({
    hiddenDmUserIds: [...new Set((user.hiddenDmUserIds || []).map(String))],
    personalizations: user.contactPersonalizations && typeof user.contactPersonalizations === 'object'
      ? user.contactPersonalizations : {},
  })
}

export async function updateContactSettings(req, res) {
  const user = req.authUser
  const targetId = String(req.params.userId || '')
  if (!canPersonalizeContact(user.id, targetId) || !database.users.some(item => item.id === targetId)) {
    return res.status(404).json({ message: 'Bu kişi için ayar yapılamıyor.' })
  }

  if (typeof req.body?.hidden === 'boolean') {
    const hidden = new Set((user.hiddenDmUserIds || []).map(String))
    if (req.body.hidden) hidden.add(targetId)
    else hidden.delete(targetId)
    user.hiddenDmUserIds = [...hidden]
  }

  if (req.body?.note !== undefined || req.body?.nickname !== undefined) {
    const current = user.contactPersonalizations?.[targetId] || {}
    const note = String(req.body?.note ?? current.note ?? '').trim().slice(0, 500)
    const nickname = String(req.body?.nickname ?? current.nickname ?? '').trim().slice(0, 32)
    user.contactPersonalizations ||= {}
    if (!note && !nickname) delete user.contactPersonalizations[targetId]
    else user.contactPersonalizations[targetId] = { note, nickname, updatedAt: Date.now() }
  }

  await persistDatabase()
  res.json({
    hiddenDmUserIds: [...new Set((user.hiddenDmUserIds || []).map(String))],
    personalization: user.contactPersonalizations?.[targetId] || { note: '', nickname: '' },
  })
}

export function isDirectMessageHidden(userId, targetId) {
  const user = database.users.find(item => item.id === String(userId || ''))
  return Boolean(user?.hiddenDmUserIds?.includes(String(targetId || '')))
}

export function getPublicUserById(userId) {
  const user = database.users.find(item => item.id === String(userId || ''))
  return user ? publicUser(user) : null
}

const activitySequence = new Map()

export async function updateMe(req, res) {
  const previousActivity = req.authUser.activity
  const allowedFields = ['displayName', 'avatarColor', 'avatar', 'avatarMediaKey', 'avatarMediaType', 'avatarDecoration', 'nameplate', 'banner', 'bannerMediaKey', 'bannerMediaType', 'bio', 'pronouns', 'bannerColor', 'customStatus', 'profileTheme', 'uiTheme', 'nameStyle', 'nameEffect', 'nameColor', 'profileEffect', 'status', 'statusUntil', 'activity', 'activitySharingEnabled', 'shareActivityWhenOnline', 'voice']
  for (const field of allowedFields) {
    if (req.body?.[field] !== undefined) req.authUser[field] = req.body[field]
  }
  if (req.body?.activity !== undefined) {
    // Ham etkinlik hiç yayına çıkmasın (normalize edilene kadar eskisi kalır) ve oyun görseli aranırken gelen
    // daha yeni bir güncelleme, eski isteğin sonucuyla ezilmesin: yalnızca en son istek yazar
    req.authUser.activity = previousActivity
    const sequence = (activitySequence.get(req.authUser.id) || 0) + 1
    activitySequence.set(req.authUser.id, sequence)
    const activity = await normalizeActivity(req.body.activity)
    if (activitySequence.get(req.authUser.id) === sequence) req.authUser.activity = activity
  }
  // Sunucu çubuğu düzeni (klasörler ve sıra) hesapta tutulur; tüm cihazlarda aynı görünür
  if (req.body?.serverLayout !== undefined) req.authUser.serverLayout = cleanServerLayout(req.body.serverLayout)
  if (req.body?.uiThemeColors !== undefined) req.authUser.uiThemeColors = normalizeUiThemeColors(req.body.uiThemeColors, true)
  await persistDatabase()
  await syncMemberProfile(req.authUser)
  req.notifyPresence?.(req.authUser.id)
  res.json(publicUser(req.authUser, true))
}

export async function logout(req, res) {
  database.sessions = database.sessions.filter(session => session !== req.authSession)
  forgetSessionKey(req.authSession?.tokenHash)
  await persistDatabase()
  res.json({ ok: true })
}

export async function startTotpSetup(req, res) {
  const secret = base32Encode(randomBytes(20))
  req.authUser.totpPendingSecret = secret
  await persistDatabase()
  const label = encodeURIComponent(`Duckie:${req.authUser.email}`)
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=Duckie&algorithm=SHA1&digits=6&period=${totpPeriod}`
  const { default: QRCode } = await import('qrcode')
  const qrCode = await QRCode.toDataURL(uri)
  res.json({ secret, qrCode, issuer: 'Duckie', account: req.authUser.email })
}

export async function enableTotp(req, res) {
  if (!req.authUser.totpPendingSecret || !verifyTotp(req.authUser.totpPendingSecret, req.body?.code)) {
    return res.status(400).json({ message: 'Kod doğrulanamadı. Authenticator kodunu tekrar kontrol et.' })
  }
  req.authUser.totpSecret = req.authUser.totpPendingSecret
  req.authUser.totpPendingSecret = null
  const recoveryCodes = generateRecoveryCodes(req.authUser)
  await persistDatabase()
  res.json({ user: publicUser(req.authUser, true), recoveryCodes, message: 'Çok aşamalı doğrulama açıldı. Kurtarma kodlarını güvenli bir yere kaydet.' })
}

export async function disableTotp(req, res) {
  if (!verifyTotp(req.authUser.totpSecret, req.body?.code) && !(req.body?.recoveryCode && consumeRecoveryCode(req.authUser, req.body.recoveryCode))) return res.status(400).json({ message: 'Authenticator veya kurtarma kodu hatalı.' })
  req.authUser.totpSecret = null
  req.authUser.totpPendingSecret = null
  delete req.authUser.recoveryCodes
  delete req.authUser.recoverySalt
  await persistDatabase()
  res.json({ user: publicUser(req.authUser, true), message: 'Çok aşamalı doğrulama kapatıldı.' })
}

// ---- Yönetici araçları: uyarı, kullanıcı bilgisi, e-posta alıcıları ----
export const SITE_WARN_CATEGORIES = ['Küfür veya hakaret', 'Taciz veya zorbalık', 'Spam veya istenmeyen reklam', 'Uygunsuz içerik paylaşımı', 'Dolandırıcılık veya yanıltma', 'Topluluk kurallarının genel ihlali']

export async function warnAdminUser(req, res) {
  const user = database.users.find(item => item.id === req.params.userId)
  if (!user) return res.status(404).json({ message: 'Üye bulunamadı.' })
  if (user.isAdmin) return res.status(403).json({ message: 'Yönetici hesaplarına uyarı verilemez.' })
  const category = String(req.body?.category || '')
  if (!SITE_WARN_CATEGORIES.includes(category)) return res.status(400).json({ message: 'Uyarı nedeni geçersiz.' })
  const note = String(req.body?.note || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500)
  const warning = { id: randomUUID(), category, note, by: req.authUser.username || req.authUser.id, at: Date.now() }
  user.warnings = [...(Array.isArray(user.warnings) ? user.warnings : []), warning].slice(-50)
  await persistDatabase()
  req.issuedWarning = { userId: user.id, warning, count: user.warnings.length }
  res.json({ ok: true, warning, count: user.warnings.length })
}

export function getAdminUserInfo(req, res) {
  const user = database.users.find(item => item.id === req.params.userId)
  if (!user) return res.status(404).json({ message: 'Üye bulunamadı.' })
  const friends = database.friendships.filter(item => item.leftId === user.id || item.rightId === user.id).length
  res.set('Cache-Control', 'no-store').json({ user: {
    id: user.id, username: user.username, displayName: user.displayName, email: user.email || '', emailVerified: Boolean(user.emailVerified),
    createdAt: user.createdAt || null, isAdmin: Boolean(user.isAdmin), disabledAt: user.disabledAt || null, disabledReason: user.disabledReason || '',
    badges: publicUser(user).badges, status: user.status || 'online', active: Boolean(req.activeUserIds?.has(user.id)),
    friends, blocked: database.blockedUsers.filter(item => item.blockerId === user.id).length,
    sessions: database.sessions.filter(session => session.userId === user.id).length,
    servers: req.serverIdsFor ? req.serverIdsFor(user.id).length : null,
    warnings: Array.isArray(user.warnings) ? user.warnings : [],
  } })
}

export function getEmailRecipients({ userId = '', email = '' } = {}) {
  const eligible = database.users.filter(user => user.email && !user.disabledAt && !user.isBot)
  if (userId) return eligible.filter(user => user.id === userId).map(user => ({ id: user.id, email: user.email, displayName: user.displayName || user.username }))
  if (email) return eligible.filter(user => user.email.toLowerCase() === String(email).trim().toLowerCase()).map(user => ({ id: user.id, email: user.email, displayName: user.displayName || user.username }))
  return eligible.filter(user => user.emailVerified && !user.isAdmin && user.marketingEmails !== false).map(user => ({ id: user.id, email: user.email, displayName: user.displayName || user.username }))
}

// Profil özeti: arkadaş sayısı, ortak arkadaşlar, katılma tarihi.
export function getProfileSummary(req, res) {
  const viewerId = String(req.authUser.id)
  const targetId = String(req.params.userId || '')
  const target = database.users.find(user => user.id === targetId && !user.disabledAt)
  if (!target) return res.status(404).json({ message: 'Kullanıcı bulunamadı.' })
  if (targetId !== viewerId && (isBlocked(viewerId, targetId) || isBlocked(targetId, viewerId))) return res.status(404).json({ message: 'Kullanıcı bulunamadı.' })
  const targetFriends = new Set(getFriendIds(targetId))
  const mutualIds = targetId === viewerId ? [] : getFriendIds(viewerId).filter(id => targetFriends.has(id))
  const mutualFriends = mutualIds.slice(0, 8).map(id => getFederatedProfile(id)).filter(Boolean).map(profile => ({
    id: profile.id, username: profile.username, displayName: profile.displayName, avatar: profile.avatar, avatarColor: profile.avatarColor,
    avatarMediaKey: profile.avatarMediaKey, avatarMediaType: profile.avatarMediaType, status: profile.status,
  }))
  const viewerServers = new Set((req.serverIdsFor?.(viewerId) || []).map(String))
  const mutualServers = targetId === viewerId ? [] : (req.serverIdsFor?.(targetId) || []).map(String).filter(id => viewerServers.has(id))
    .map(id => req.serverFor?.(id, viewerId)).filter(Boolean).slice(0, 12)
    .map(server => ({ id: String(server.id), name: server.name, icon: server.icon || null, letter: server.letter || String(server.name || 'S').slice(0, 1) }))
  res.set('Cache-Control', 'no-store').json({
    userId: targetId,
    createdAt: target.createdAt || null,
    friendCount: targetFriends.size,
    mutualFriendCount: mutualIds.length,
    mutualFriends,
    mutualServerCount: mutualServers.length,
    mutualServers,
  })
}

// Karşılama: film/dizi ve sanatçı seçimleri (bir kez kaydedilir).
export async function saveOnboardingChoices(req, res) {
  const user = req.authUser
  if (publicOnboardingChoices(user.onboardingChoices)) return res.status(409).json({ message: 'Seçimlerin zaten kaydedildi.', onboardingChoices: publicOnboardingChoices(user.onboardingChoices) })
  const clean = (list, allowed) => [...new Set((Array.isArray(list) ? list : []).map(String))].filter(item => allowed.has(item))
  const movies = clean(req.body?.movies, onboardingMovieIds)
  const music = clean(req.body?.music, onboardingMusicIds)
  if (movies.length > 3 || music.length > 3) return res.status(400).json({ message: 'Her bölümden en fazla 3 seçim yapabilirsin.' })
  if (!movies.length && !music.length) return res.status(400).json({ message: 'En az bir film, dizi veya sanatçı seçmelisin.' })
  user.onboardingChoices = { movies, music, selectedAt: Date.now() }
  await persistDatabase()
  res.json({ ok: true, onboardingChoices: publicOnboardingChoices(user.onboardingChoices) })
}

export function findUserForSupport(email) {
  const normalized = String(email || '').trim().toLowerCase()
  return normalized ? database.users.find(user => user.email?.toLowerCase() === normalized && !user.isAdmin) || null : null
}
export function getSupportProfile(userId) {
  const user = database.users.find(item => item.id === String(userId))
  return user ? { id: user.id, username: user.username, displayName: user.displayName || user.username, email: user.email || '' } : null
}

// ---- Botlar (Geliştirici Portalı) ----
// Bot, parolası olmayan bir hesap kaydıdır; yalnızca "Bot <anahtar>" ile API'ye bağlanır.
// Anahtarın yalnızca özeti saklanır; kaybolursa portaldan yenisi üretilir.
const MAX_BOTS_PER_USER = 10
const botToken = id => `${id}.${randomBytes(32).toString('base64url')}`
const publicBot = bot => ({ id: bot.id, name: bot.displayName, username: bot.username, description: bot.bio || '', tags: Array.isArray(bot.botTags) ? bot.botTags : [], banner: bot.banner || null, serverCount: getSharedServerIdsForMember(bot.id).length, avatarColor: bot.avatarColor || '#5865f2', avatar: bot.avatar || null, avatarMediaKey: bot.avatarMediaKey || null, avatarMediaType: bot.avatarMediaType || '', public: Boolean(bot.botPublic), createdAt: bot.createdAt })
const ownedBot = (req, res) => {
  const bot = database.users.find(user => user.isBot && user.id === String(req.params.botId || '') && user.botOwnerId === req.authUser.id)
  if (!bot) res.status(404).json({ message: 'Bot bulunamadı.' })
  return bot
}
const botName = value => String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim()

function findBotByToken(token) {
  const value = String(token || '')
  const id = value.split('.')[0]
  const bot = id ? database.users.find(user => user.isBot && user.id === id) : null
  return bot && bot.botTokenHash && !bot.disabledAt && equalHash(bot.botTokenHash, digest(value)) ? bot : null
}

export function authenticateBot(req, res, next) {
  const bot = findBotByToken(/^Bot\s+(.+)$/i.exec(req.headers.authorization || '')?.[1])
  if (!bot) return res.status(401).json({ message: 'Bot anahtarı geçersiz. İstek başlığı "Authorization: Bot <anahtar>" olmalı.', code: 'BOT_TOKEN_INVALID' })
  req.authUser = bot
  next()
}

export function authenticateBotSocketToken(token) {
  const bot = findBotByToken(token)
  return bot ? publicUser(bot) : null
}

export function getBotForInstall(botId, userId) {
  const bot = database.users.find(user => user.isBot && user.id === String(botId || '') && !user.disabledAt)
  if (!bot || (!bot.botPublic && bot.botOwnerId !== String(userId))) return null
  return bot
}

export function getBotSelf(req, res) {
  res.json({ bot: publicBot(req.authUser) })
}

export function getPublicBotInfo(req, res) {
  const bot = getBotForInstall(req.params.botId, req.authUser.id)
  if (!bot) return res.status(404).json({ message: 'Bot bulunamadı veya herkese açık değil.' })
  res.json({ bot: publicBot(bot) })
}

export function listDeveloperBots(req, res) {
  res.json({ bots: database.users.filter(user => user.isBot && user.botOwnerId === req.authUser.id).map(publicBot), limit: MAX_BOTS_PER_USER })
}

export async function createDeveloperBot(req, res) {
  const name = botName(req.body?.name)
  if (name.length < 2 || name.length > 32) return res.status(400).json({ message: 'Bot adı 2–32 karakter olmalı.' })
  if (database.users.filter(user => user.isBot && user.botOwnerId === req.authUser.id).length >= MAX_BOTS_PER_USER) return res.status(400).json({ message: `En fazla ${MAX_BOTS_PER_USER} bot oluşturabilirsin.` })
  const id = randomBytes(16).toString('hex')
  const base = name.toLowerCase().replace(/[^a-z0-9_.-]+/g, '').slice(0, 22) || 'bot'
  let username = `${base}-bot`
  while (database.users.some(user => String(user.username || '').toLowerCase() === username)) username = `${base}-bot${randomInt(1000, 9999)}`
  const token = botToken(id)
  const bot = {
    id, username, displayName: name, email: '', emailVerified: true, isBot: true, botOwnerId: req.authUser.id, botTokenHash: digest(token), botPublic: false,
    bio: botName(req.body?.description).slice(0, 400), createdAt: Date.now(), avatarColor: '#5865f2', status: 'online', activitySharingEnabled: false,
  }
  database.users.push(bot)
  await persistDatabase()
  // Anahtar yalnızca bir kez gösterilir
  res.status(201).json({ bot: publicBot(bot), token })
}

export async function updateDeveloperBot(req, res) {
  const bot = ownedBot(req, res)
  if (!bot) return
  if (req.body?.name !== undefined) {
    const name = botName(req.body.name)
    if (name.length < 2 || name.length > 32) return res.status(400).json({ message: 'Bot adı 2–32 karakter olmalı.' })
    bot.displayName = name
  }
  if (req.body?.description !== undefined) bot.bio = botName(req.body.description).slice(0, 400)
  if (req.body?.tags !== undefined) bot.botTags = [...new Set((Array.isArray(req.body.tags) ? req.body.tags : []).map(tag => botName(tag).slice(0, 20)).filter(Boolean))].slice(0, 5)
  // Simge ve afiş yalnızca bu bot için yüklenmiş görsel olabilir
  for (const kind of ['avatar', 'banner']) {
    const value = req.body?.[kind]
    if (value === null || value === '') { bot[kind] = null; if (kind === 'avatar') bot.avatarMediaType = '' }
    else if (typeof value === 'string' && value.includes(`/users/${bot.id}/media/${kind}/`) && value.length < 500) { bot[kind] = value; if (kind === 'avatar') bot.avatarMediaType = String(req.body?.avatarMediaType || '').slice(0, 40) }
  }
  if (req.body?.avatarColor !== undefined && /^#[0-9a-f]{6}$/i.test(String(req.body.avatarColor))) bot.avatarColor = String(req.body.avatarColor)
  if (req.body?.public !== undefined) bot.botPublic = Boolean(req.body.public)
  await persistDatabase()
  await syncMemberProfile(bot)
  res.json({ bot: publicBot(bot) })
}

export async function resetDeveloperBotToken(req, res) {
  const bot = ownedBot(req, res)
  if (!bot) return
  const token = botToken(bot.id)
  bot.botTokenHash = digest(token)
  await persistDatabase()
  req.disconnectUser?.(bot.id)
  res.json({ token })
}

export async function deleteDeveloperBot(req, res) {
  const bot = ownedBot(req, res)
  if (!bot) return
  await req.removeFromServers?.(bot.id)
  database.users = database.users.filter(user => user !== bot)
  await persistDatabase()
  req.disconnectUser?.(bot.id)
  res.json({ ok: true })
}

// Hesap kaydına modül dışından erişim (bağlantılar gibi yan özellikler için)
export function getAccountRecord(userId) {
  return database.users.find(user => user.id === String(userId || '') && !user.isBot) || null
}
export const saveAccounts = () => persistDatabase()

// Bot simgesi / afişi yüklemesi için sahiplik denetimi
export function requireOwnedBot(req, res, next) {
  if (!ownedBot(req, res)) return
  next()
}

// Bot kayıtlarına yan modüllerden erişim (komutlar, uygulama dizini)
export function getBotRecord(botId) {
  return database.users.find(user => user.isBot && user.id === String(botId || '') && !user.disabledAt) || null
}
export function listPublicBots() {
  return database.users.filter(user => user.isBot && user.botPublic && !user.disabledAt).map(publicBot)
}
export function botAuthor(user) {
  return { id: user.id, ...(user.isBot ? { isBot: true } : {}), username: user.username, displayName: user.displayName || user.username, avatar: user.avatar || null, avatarMediaKey: user.avatarMediaKey || null, avatarMediaType: user.avatarMediaType || '', avatarColor: user.avatarColor || '#5865f2' }
}

// ---- Gizlilik ve güvenlik
export const PRIVACY_DEFAULTS = { dmPolicy: 'everyone', friendRequestPolicy: 'everyone', filterDmMedia: 'non-friends', showCurrentGame: true, readReceipts: true }
const PRIVACY_CHOICES = { dmPolicy: ['everyone', 'friends', 'none'], friendRequestPolicy: ['everyone', 'friends-of-friends', 'server-members', 'none'], filterDmMedia: ['all', 'non-friends', 'off'] }
export function privacyOf(user) { return { ...PRIVACY_DEFAULTS, ...(user?.privacy || {}) } }

function friendRequestAllowed(fromId, target) {
  const policy = privacyOf(target).friendRequestPolicy
  if (policy === 'everyone') return true
  if (policy === 'none') return false
  if (policy === 'friends-of-friends') return getFriendIds(fromId).some(id => getFriendIds(target.id).includes(id))
  if (policy === 'server-members') return getSharedServerIdsForMember(fromId).some(id => getSharedServerIdsForMember(target.id).includes(id))
  return true
}

// Arkadaş olmayanlardan DM isteği alınıp alınmayacağı (dmRequests.js kullanır)
export function directMessageAllowed(fromId, toId) {
  const target = database.users.find(user => user.id === String(toId))
  const policy = privacyOf(target).dmPolicy
  if (policy === 'everyone') return true
  if (policy === 'friends') return areFriends(fromId, toId)
  return false
}

const sessionView = (session, current) => {
  const agent = String(session.userAgent || '')
  const device = /Tauri|Duckie/i.test(agent) ? 'Duckie masaüstü uygulaması' : /Android/i.test(agent) ? 'Android' : /iPhone|iPad/i.test(agent) ? 'iOS' : /Edg\//.test(agent) ? 'Microsoft Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Bilinmeyen cihaz'
  const os = /Windows/i.test(agent) ? 'Windows' : /Mac OS X/i.test(agent) ? 'macOS' : /Linux/i.test(agent) && !/Android/i.test(agent) ? 'Linux' : ''
  return { id: String(session.deviceId || session.tokenHash).slice(0, 16), device, os, createdAt: session.createdAt || null, lastUsedAt: session.lastUsedAt || session.createdAt || null, current }
}

export function getPrivacySettings(req, res) {
  const sessions = database.sessions.filter(session => session.userId === req.authUser.id && session.expiresAt > Date.now() && session.deviceKey)
  res.json({ privacy: privacyOf(req.authUser), mfaEnabled: Boolean(req.authUser.totpSecret), sessions: sessions.map(session => sessionView(session, session === req.authSession)).sort((a, b) => Number(b.current) - Number(a.current) || (b.lastUsedAt || 0) - (a.lastUsedAt || 0)) })
}

export async function updatePrivacySettings(req, res) {
  const next = privacyOf(req.authUser)
  for (const [key, choices] of Object.entries(PRIVACY_CHOICES)) if (req.body?.[key] !== undefined) {
    if (!choices.includes(req.body[key])) return res.status(400).json({ message: 'Geçersiz gizlilik seçeneği.' })
    next[key] = req.body[key]
  }
  for (const key of ['showCurrentGame', 'readReceipts']) if (req.body?.[key] !== undefined) next[key] = Boolean(req.body[key])
  req.authUser.privacy = next
  // Oynadığın oyunu gösterme kapatılırsa etkinlik paylaşımı da kapanır
  if (req.body?.showCurrentGame === false) { req.authUser.activitySharingEnabled = false; req.authUser.activity = null }
  if (req.body?.showCurrentGame === true) req.authUser.activitySharingEnabled = true
  await persistDatabase()
  req.notifyPresence?.(req.authUser.id)
  res.json({ privacy: next })
}

// Etkin oturumları kapat: tek cihaz ya da bu cihaz dışındakilerin hepsi
export async function revokeSessions(req, res) {
  const target = String(req.params.sessionId || '')
  const mine = database.sessions.filter(session => session.userId === req.authUser.id)
  // 'all': bu cihaz dahil her yerden çıkış (tek tuşla tüm cihazlar)
  const revoked = mine.filter(session => target === 'all' || (session !== req.authSession && (target === 'others' || String(session.deviceId || session.tokenHash).slice(0, 16) === target)))
  if (!revoked.length) return res.status(404).json({ message: 'Oturum bulunamadı.' })
  database.sessions = database.sessions.filter(session => !revoked.includes(session))
  for (const session of revoked) forgetSessionKey(session.tokenHash)
  await persistDatabase()
  req.disconnectSessions?.(req.authUser.id)
  res.json({ revoked: revoked.length })
}

// Verilerimi indir: hesabın kendisine ait verilerinin JSON kopyası (parola ve anahtarlar hariç)
export function exportMyData(req, res) {
  const user = req.authUser
  const { passwordHash, passwordSalt, totpSecret, totpPendingSecret, verificationCodeHash, botTokenHash, legacyPasswordHash, legacyPasswordSalt, recoveryCodes, recoverySalt, failedLogins, knownDevices, ...profile } = user
  const data = {
    exportedAt: new Date().toISOString(),
    account: { ...profile, passkeys: (profile.passkeys || []).map(passkeyView), mfaEnabled: Boolean(totpSecret), recoveryCodesRemaining: (recoveryCodes || []).filter(item => !item.usedAt).length },
    friends: getFriendIds(user.id).map(id => { const friend = database.users.find(item => item.id === id); return friend ? { id, username: friend.username, displayName: friend.displayName } : { id } }),
    blockedUserIds: (database.blockedUsers || []).filter(item => item.blockerId === user.id).map(item => item.blockedId),
    servers: getSharedServerIdsForMember(user.id),
    sessions: database.sessions.filter(session => session.userId === user.id).map(session => sessionView(session, session === req.authSession)),
    bots: database.users.filter(item => item.isBot && item.botOwnerId === user.id).map(item => ({ id: item.id, name: item.displayName, public: Boolean(item.botPublic) })),
  }
  res.setHeader('Content-Disposition', `attachment; filename="duckie-verilerim-${new Date().toISOString().slice(0, 10)}.json"`)
  res.json(data)
}

// Yönetici: botu askıya al / aç (askıdaki botun anahtarı çalışmaz, bağlantısı kesilir)
export async function setAdminBotDisabled(req, res) {
  const bot = database.users.find(user => user.isBot && user.id === String(req.params.botId || ''))
  if (!bot) return res.status(404).json({ message: 'Bot bulunamadı.' })
  bot.disabledAt = req.body?.disabled ? Date.now() : null
  await persistDatabase()
  if (bot.disabledAt) req.disconnectUser?.(bot.id)
  res.json({ ok: true, disabledAt: bot.disabledAt })
}

export const listAccountRecords = () => database.users.filter(user => !user.isBot)

function cleanServerLayout(input) {
  if (!input || typeof input !== 'object') return null
  const id = value => String(value ?? '').slice(0, 120)
  const items = (Array.isArray(input.items) ? input.items : []).map(id).filter(Boolean).slice(0, 500)
  const folders = (Array.isArray(input.folders) ? input.folders : []).slice(0, 50).map(folder => ({
    id: id(folder?.id), name: String(folder?.name ?? 'Sunucular').slice(0, 40),
    ...(typeof folder?.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(folder.color) ? { color: folder.color } : {}),
    serverIds: (Array.isArray(folder?.serverIds) ? folder.serverIds : []).map(id).filter(Boolean).slice(0, 200),
  })).filter(folder => folder.id)
  return { items, folders, updatedAt: Date.now() }
}

// Bot API ek modülü (botExtensions.js) için: kullanıcı adı çakışması, herkese açık bot görünümü, tüm hesaplar
export function isUsernameTaken(username, exceptId = '') {
  const wanted = String(username || '').toLowerCase()
  return database.users.some(user => user.id !== String(exceptId) && String(user.username || '').toLowerCase() === wanted)
}
export const publicBotView = bot => publicBot(bot)
export const persistAccounts = () => persistDatabase()
// Uçtan uca şifreleme (e2ee.js) ve şifre değiştirme için: düz şifre yalnızca burada doğrulanır/özetlenir
export const verifyAccountPassword = (user, password) => passwordMatches(String(password || ''), user)
export async function setAccountPassword(user, password) {
  const hashed = await passwordHash(String(password))
  user.passwordSalt = hashed.salt
  user.passwordHash = hashed.hash
  delete user.legacyPasswordSalt
  delete user.legacyPasswordHash
}

export const listBotRecords = () => database.users.filter(user => user.isBot && !user.disabledAt)

// ================================================================ Gelişmiş hesap koruması
// Passkey (WebAuthn), kurtarma kodları (hash'li), yeni cihaz e-postası, şüpheli giriş algılama,
// tüm cihazlardan çıkış ve şifre değişince diğer oturumların kapatılması.
const FAILED_LOGIN_WINDOW = 15 * 60 * 1000
const RECOVERY_CODE_COUNT = 10
const passkeyRegistrations = new Map()
const smtpConfigured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
const cleanText = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)

// ---- Kurtarma kodları: düz metin yalnızca üretildiği an gösterilir, kayıtta kullanıcıya özel tuzla HMAC'lenir
const normalizeRecovery = code => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const recoveryDigest = (user, code) => createHmac('sha256', user.recoverySalt).update(normalizeRecovery(code)).digest('hex')
export const recoveryRemaining = user => (Array.isArray(user?.recoveryCodes) ? user.recoveryCodes : []).filter(item => !item.usedAt).length
function generateRecoveryCodes(user) {
  user.recoverySalt = randomBytes(16).toString('hex')
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => { const raw = base32Encode(randomBytes(5)); return `${raw.slice(0, 4)}-${raw.slice(4, 8)}` })
  user.recoveryCodes = codes.map(code => ({ hash: recoveryDigest(user, code), usedAt: null }))
  user.recoveryCodesCreatedAt = Date.now()
  return codes
}
function consumeRecoveryCode(user, code) {
  if (!user.recoverySalt || !Array.isArray(user.recoveryCodes) || normalizeRecovery(code).length !== 8) return false
  const hash = recoveryDigest(user, code)
  const entry = user.recoveryCodes.find(item => !item.usedAt && equalHash(item.hash, hash))
  if (!entry) return false
  entry.usedAt = Date.now()
  return true
}

// ---- Giriş değerlendirmesi
const clientIp = req => String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '')
const networkOf = ip => ip.includes(':') ? ip.split(':').slice(0, 3).join(':') : ip.split('.').slice(0, 3).join('.')
function assessLogin(user, deviceKey, req) {
  const deviceId = deviceKeyThumbprint(deviceKey)
  const ip = clientIp(req)
  const network = networkOf(ip)
  const history = user.loginHistory || []
  const newDevice = !(user.knownDevices || []).some(device => device.id === deviceId)
  const knownNetwork = history.some(entry => entry.network === network)
  const recentFailures = (user.failedLogins || []).filter(time => time > Date.now() - FAILED_LOGIN_WINDOW).length
  const reasons = []
  if (newDevice && history.length && !knownNetwork) reasons.push('yeni cihaz ve daha önce görülmemiş bir ağ')
  if (recentFailures >= 5) reasons.push(`son 15 dakikada ${recentFailures} hatalı şifre denemesi`)
  return { deviceId, ip, network, newDevice, firstLogin: !history.length, suspicious: reasons.length > 0, reasons, userAgent: String(req.headers?.['user-agent'] || '').slice(0, 200) }
}
function recordLogin(user, assessment, method) {
  const now = Date.now()
  const device = deviceLabel(assessment.userAgent)
  user.knownDevices = [...(user.knownDevices || []).filter(item => item.id !== assessment.deviceId), { id: assessment.deviceId, firstSeenAt: (user.knownDevices || []).find(item => item.id === assessment.deviceId)?.firstSeenAt || now, lastSeenAt: now }].slice(-30)
  user.loginHistory = [{ at: now, ip: assessment.ip, network: assessment.network, device, method, newDevice: assessment.newDevice, suspicious: assessment.suspicious, reasons: assessment.reasons }, ...(user.loginHistory || [])].slice(0, 20)
  user.failedLogins = []
  // İlk giriş (kayıt) dışında yeni cihaz e-postası; şüpheli girişte ayar kapalı olsa da gönderilir
  if (!assessment.firstLogin && assessment.newDevice && (assessment.suspicious || user.loginAlerts !== false)) {
    void sendSecurityEmail(user, assessment.suspicious ? 'Duckie hesabında şüpheli giriş' : 'Duckie hesabına yeni bir cihazdan giriş yapıldı', assessment.suspicious ? 'Şüpheli giriş' : 'Yeni cihazdan giriş', [
      `${device} üzerinden hesabına giriş yapıldı.`,
      ...(assessment.suspicious ? [`Neden şüpheli: ${assessment.reasons.join(', ')}.`] : []),
      'Bu sen değilsen hemen şifreni değiştir ve Ayarlar > Hesabım > Hesap koruması bölümünden tüm cihazlardan çıkış yap.',
    ], assessment).catch(error => console.warn('[auth] security email failed:', error?.message || error))
  }
}

async function sendSecurityEmail(user, subject, heading, lines, assessment = null) {
  if (!user?.email || !smtpConfigured()) return false
  const { default: nodemailer } = await import('nodemailer')
  const smtpUser = process.env.SMTP_USER
  const transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === 'true', auth: { user: smtpUser, pass: process.env.SMTP_PASS } })
  const details = assessment ? [`Zaman: ${new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })}`, `IP adresi: ${assessment.ip || 'bilinmiyor'}`] : []
  const all = [...lines, ...details]
  await transporter.sendMail({
    from: process.env.SMTP_FROM || smtpUser,
    to: user.email,
    subject,
    text: `Merhaba ${user.displayName || user.username},\n\n${all.join('\n')}\n\nDuckie Güvenlik`,
    html: `<div style="margin:0;background:#070b14;padding:40px 16px;font-family:Arial,sans-serif;color:#edf4ff"><div style="max-width:520px;margin:auto;border:1px solid #203758;border-radius:22px;background:#0f1828;padding:30px"><div style="color:#79aaff;font-size:11px;font-weight:bold;letter-spacing:2px">DUCKIE GÜVENLİK</div><h1 style="margin:12px 0 8px;font-size:22px">${escapeHtml(heading)}</h1><p style="color:#9eacc2;font-size:14px">Merhaba ${escapeHtml(user.displayName || user.username)},</p>${all.map(line => `<p style="color:#c5d0e0;line-height:1.6;font-size:14px">${escapeHtml(line)}</p>`).join('')}</div></div>`,
  })
  return true
}

function deviceLabel(agent) {
  const view = sessionView({ userAgent: agent }, false)
  return view.os ? `${view.device} · ${view.os}` : view.device
}

// ---- Passkey
const passkeyView = passkey => ({ id: passkey.id.slice(0, 16), name: passkey.name, createdAt: passkey.createdAt, lastUsedAt: passkey.lastUsedAt || null })
const findPasskeyOwner = credentialId => {
  for (const user of database.users) { const passkey = (user.passkeys || []).find(item => item.id === credentialId); if (passkey) return { user, passkey } }
  return null
}

export function passkeyRegistrationOptions(req, res) {
  const user = req.authUser
  if (user.isBot) return res.status(403).json({ message: 'Bot hesabına passkey eklenemez.' })
  const rp = relyingParty(req)
  const challenge = randomBytes(32).toString('base64url')
  passkeyRegistrations.set(user.id, { challenge, expiresAt: Date.now() + challengeLifetime, ...rp })
  res.json({ publicKey: {
    challenge, rp: { id: rp.rpId, name: 'Duckie' },
    user: { id: Buffer.from(user.id).toString('base64url'), name: user.email || user.username, displayName: user.displayName || user.username },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    timeout: challengeLifetime, attestation: 'none',
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: (user.passkeys || []).map(passkey => ({ type: 'public-key', id: passkey.id })),
  } })
}

export async function registerPasskey(req, res) {
  const user = req.authUser
  const pending = passkeyRegistrations.get(user.id)
  passkeyRegistrations.delete(user.id)
  if (!pending || pending.expiresAt < Date.now()) return res.status(400).json({ message: 'Passkey isteğinin süresi doldu. Yeniden dene.' })
  if ((user.passkeys || []).length >= 10) return res.status(400).json({ message: 'Bir hesapta en çok 10 passkey olabilir.' })
  const result = verifyRegistration({ credential: req.body?.credential, challenge: pending.challenge, rpId: pending.rpId, origins: pending.origins })
  if (findPasskeyOwner(result.credentialId)) return res.status(409).json({ message: 'Bu passkey zaten kayıtlı.' })
  const passkey = { id: result.credentialId, publicKey: result.publicKey, alg: result.alg, signCount: result.signCount, rpId: pending.rpId, name: cleanText(req.body?.name, 40) || 'Passkey', createdAt: Date.now(), lastUsedAt: null }
  user.passkeys = [...(user.passkeys || []), passkey]
  await persistDatabase()
  void sendSecurityEmail(user, 'Duckie hesabına passkey eklendi', 'Yeni passkey', [`"${passkey.name}" adlı passkey hesabına eklendi.`, 'Bunu sen yapmadıysan passkey\'i Ayarlar > Hesabım bölümünden kaldır ve şifreni değiştir.']).catch(() => {})
  res.status(201).json({ passkey: passkeyView(passkey) })
}

export async function deletePasskey(req, res) {
  const user = req.authUser
  if (!(await passwordMatches(String(req.body?.password || ''), user))) return res.status(403).json({ message: 'Şifre hatalı.' })
  const target = String(req.params.passkeyId || '')
  const before = (user.passkeys || []).length
  user.passkeys = (user.passkeys || []).filter(passkey => passkey.id.slice(0, 16) !== target)
  if (user.passkeys.length === before) return res.status(404).json({ message: 'Passkey bulunamadı.' })
  await persistDatabase()
  res.json({ passkeys: user.passkeys.map(passkeyView) })
}

export async function passkeyLoginOptions(req, res) {
  let deviceKey
  try { deviceKey = normalizeDeviceKey(req.body?.deviceKey) } catch (error) { return res.status(400).json({ message: error.message, code: error.code }) }
  const rp = relyingParty(req)
  const challenge = randomBytes(32).toString('base64url')
  const challengeToken = newChallenge(null, 'passkey', deviceKey, { passkeyChallenge: challenge, rpId: rp.rpId, origins: rp.origins })
  await persistDatabase()
  res.json({ challengeToken, publicKey: { challenge, rpId: rp.rpId, timeout: challengeLifetime, userVerification: 'required', allowCredentials: [] } })
}

export async function passkeyLogin(req, res) {
  const challenge = findChallenge(req.body?.challengeToken)
  if (!challenge || challenge.stage !== 'passkey') return res.status(401).json({ message: 'Passkey isteğinin süresi doldu. Yeniden dene.' })
  let deviceKey
  try { deviceKey = normalizeDeviceKey(req.body?.deviceKey) } catch (error) { return res.status(400).json({ message: error.message, code: error.code }) }
  if (challenge.deviceId !== deviceKeyThumbprint(deviceKey)) return res.status(401).json({ message: 'Giriş başka bir cihazda başlatıldı. Yeniden dene.' })
  database.challenges = database.challenges.filter(item => item !== challenge)
  const credentialId = String(req.body?.credential?.id || '').replace(/=+$/, '')
  const owner = findPasskeyOwner(credentialId)
  if (!owner || owner.passkey.rpId !== challenge.rpId) return res.status(401).json({ message: 'Bu passkey hiçbir Duckie hesabına kayıtlı değil.' })
  const { user, passkey } = owner
  const { signCount } = verifyAssertion({ credential: req.body.credential, challenge: challenge.passkeyChallenge, rpId: challenge.rpId, origins: challenge.origins, stored: passkey })
  if (user.disabledAt) return res.status(403).json({ message: 'Duckie hesabına erişim geçici olarak kapatıldı.', accountDisabled: true })
  if (!user.emailVerified) return res.status(403).json({ message: 'E-posta adresin henüz doğrulanmadı.' })
  passkey.signCount = signCount
  passkey.lastUsedAt = Date.now()
  // Kullanıcı doğrulamalı passkey zaten iki etkenlidir (cihaz + PIN/biyometri): ayrıca kod istenmez
  const result = await finishLogin(user, deviceKey, assessLogin(user, deviceKey, req), 'passkey')
  await persistDatabase()
  res.json(result)
}

// ---- Güvenlik özeti ve ayarları
export function getSecurityOverview(req, res) {
  const user = req.authUser
  res.set('Cache-Control', 'no-store').json({
    mfaEnabled: Boolean(user.totpSecret),
    recoveryCodesRemaining: recoveryRemaining(user),
    recoveryCodesTotal: (user.recoveryCodes || []).length,
    recoveryCodesCreatedAt: user.recoveryCodesCreatedAt || null,
    passkeys: (user.passkeys || []).map(passkeyView),
    loginAlerts: user.loginAlerts !== false,
    loginHistory: (user.loginHistory || []).map(({ network, ...entry }) => entry),
  })
}

export async function updateSecuritySettings(req, res) {
  if (req.body?.loginAlerts !== undefined) req.authUser.loginAlerts = Boolean(req.body.loginAlerts)
  await persistDatabase()
  res.json({ loginAlerts: req.authUser.loginAlerts !== false })
}

export async function regenerateRecoveryCodes(req, res) {
  const user = req.authUser
  if (!user.totpSecret) return res.status(400).json({ message: 'Kurtarma kodları için önce çok aşamalı doğrulamayı aç.' })
  if (!verifyTotp(user.totpSecret, req.body?.code)) return res.status(400).json({ message: 'Authenticator kodu hatalı.' })
  const recoveryCodes = generateRecoveryCodes(user)
  await persistDatabase()
  void sendSecurityEmail(user, 'Duckie kurtarma kodların yenilendi', 'Kurtarma kodları yenilendi', ['Hesabının kurtarma kodları yeniden oluşturuldu; eski kodlar artık çalışmaz.']).catch(() => {})
  res.json({ recoveryCodes, recoveryCodesRemaining: recoveryRemaining(user) })
}

// Şifre değişince bu cihaz dışındaki tüm oturumlar kapanır
export function revokeOtherSessions(user, keepSession) {
  const revoked = database.sessions.filter(session => session.userId === user.id && session !== keepSession)
  database.sessions = database.sessions.filter(session => !revoked.includes(session))
  for (const session of revoked) forgetSessionKey(session.tokenHash)
  return revoked.length
}
export const notifyPasswordChanged = (user, req) => sendSecurityEmail(user, 'Duckie şifren değiştirildi', 'Şifre değişti', ['Hesabının şifresi değiştirildi ve diğer tüm cihazlardaki oturumlar kapatıldı.', 'Bunu sen yapmadıysan hemen destekle iletişime geç.'], { ip: clientIp(req) }).catch(() => {})
export { WebAuthnError }
