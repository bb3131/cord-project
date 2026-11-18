#!/usr/bin/env node
// Dry-run-first import of Aven's portable account/community data into Duckie.
// Run on the VDS against a backed-up Aven SQLite database. This deliberately
// does not import sessions, API tokens, admin privileges, or Aven runtime state.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { dataDirectory, dataFile } from '../src/dataStorage.js'
import { decodeChatSnapshot, encodeChatSnapshot } from '../src/secureChatStore.js'
import { replaceFileAtomically } from '../src/filePersistence.js'
import '../src/loadEnv.js'

const args = process.argv.slice(2)
const argValue = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : '' }
const source = path.resolve(argValue('--source') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'aven', 'data', 'aven.db'))
const apply = args.includes('--apply')
const markerPath = dataFile('aven-import-manifest.json')
const customBadgesPath = dataFile('custom-badges.json')
const backupRoot = path.join(dataDirectory, 'import-backups')
const authPath = resolveAuthStorePath(process.env.AUTH_DATA_FILE)
const invitePath = resolveStorePath(process.env.DUCKIE_INVITES_FILE, 'invites.json')
const dmPath = process.env.DUCKIE_DM_FILE ? path.resolve(process.env.DUCKIE_DM_FILE) : dataFile('direct-messages.json')
const dmRequestsPath = dataFile('dm-requests.json')
const channelPath = dataFile('channel-messages.json')
const announcementsPath = dataFile('announcements.json')
const mediaIndexPath = dataFile('message-media/index.json')
const mediaDirectory = dataFile('message-media')
const avenDataDirectory = path.dirname(source)
const avenUploadsDirectory = path.join(avenDataDirectory, 'uploads')
const avenProfileDirectory = path.join(avenDataDirectory, 'profile-media')
const avenBadgeDirectory = path.resolve(argValue('--badge-assets') || path.join(avenDataDirectory, '..', 'public', 'rozetler'))
const customBadgeDirectory = dataFile('custom-badges')

function resolveStorePath(value, defaultName) {
  if (!value) return dataFile(defaultName)
  return path.isAbsolute(value) ? path.resolve(value) : path.resolve(String(value))
}
function resolveAuthStorePath(value) {
  if (!value) return dataFile('accounts.json')
  const absolute = path.isAbsolute(value) ? path.resolve(value) : ''
  if (absolute) {
    const legacyData = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server', 'data')
    const relative = path.relative(legacyData, absolute)
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) return path.join(dataDirectory, relative)
    return absolute
  }
  return path.join(dataDirectory, path.normalize(value).replace(/^(?:\.\\|\.\/)?data[\\/]/i, ''))
}
function out(message) { console.log(message) }
function safeError(error) { out(`Hata: ${String(error?.message || error).replace(/[\r\n]+/g, ' ')}`) }
function nowIso(value) {
  const n = Number(value)
  const date = new Date(Number.isFinite(n) ? n : Date.now())
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}
const AVEN_ONBOARDING_MOVIE_IDS = new Set(['invincible', 'iron-man', 'moon-knight', 'spider-man', 'uykucu', 'fight-club', 'smile'])
const AVEN_ONBOARDING_MUSIC_IDS = new Set(['uzi', 'blok3', 'lvbl-c5', 'killoki', 'wegh', 'keskin', 'rihenna', 'madonna'])
function normalizeOnboardingChoices(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const normalizeList = (list, allowed) => Array.isArray(list)
    && list.length <= 3
    && list.every(item => typeof item === 'string' && allowed.has(item))
    && new Set(list).size === list.length
    ? [...list]
    : null
  const movies = normalizeList(value.movies, AVEN_ONBOARDING_MOVIE_IDS)
  const music = normalizeList(value.music, AVEN_ONBOARDING_MUSIC_IDS)
  if (!movies || !music || (!movies.length && !music.length)) return null
  const selectedAt = Number(value.selectedAt)
  return { movies, music, ...(Number.isFinite(selectedAt) && selectedAt > 0 ? { selectedAt } : {}) }
}
function safeText(value, max = 500) { return String(value ?? '').trim().slice(0, max) }
function tableExists(db, name) { return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)) }
function rows(db, table, order = '') {
  if (!tableExists(db, table)) return []
  return db.prepare(`SELECT * FROM "${table}" ${order}`).all()
}
function s(value) { return value == null ? '' : String(value) }
function permissionsFromBits(bits) {
  const flags = Number(bits) || 0
  const mapping = [[1,'viewChannels'],[2,'sendMessages'],[4,'manageChannels'],[8,'manageRoles'],[16,'manageMessages'],[32,'connect'],[64,'speak'],[128,'manageServer'],[256,'createInvites'],[512,'attachFiles'],[1024,'administrator']]
  return mapping.filter(([bit]) => (flags & bit) === bit).map(([, name]) => name)
}
function duckieBadgeId(value) {
  const file = path.basename(s(value)).toLocaleLowerCase('tr-TR').replace(/\.(png|webp)$/i, '')
  return ({
    'admin': 'duckie-admin',
    'aven official': 'duckie-official',
    'aven early supporter': 'early-supporter',
    'avencreator': 'creator',
    'verified bot developer': 'verified-bot-developer',
  })[file] || ''
}
function slug(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'badge'
}
const AVEN_BADGE_ALIASES = new Set(['admin', 'aven official', 'aven early supporter', 'avencreator', 'verified bot developer'])
function safeThemeColor(value, fallback) {
  let color = String(value || '').trim().toLowerCase()
  if (/^#[\da-f]{3}$/.test(color)) color = `#${[...color.slice(1)].map(char => char + char).join('')}`
  if (/^#[\da-f]{4}$/.test(color)) color = `#${[...color.slice(1, 4)].map(char => char + char).join('')}`
  if (/^#[\da-f]{8}$/.test(color)) color = color.slice(0, 7)
  return /^#[\da-f]{6}$/.test(color) ? color : fallback
}
function avenThemePalette(css, id, name) {
  if (typeof css !== 'string' || css.length > 4000) return null
  const match = /^\s*:root\s*\{([\s\S]*)\}\s*$/.exec(css)
  if (!match) return null
  const allowed = new Set(['--bg', '--panel', '--p2', '--line', '--text', '--muted', '--accent', '--danger', '--ok'])
  const colors = {}
  for (const declaration of match[1].split(';').map(item => item.trim()).filter(Boolean)) {
    const split = declaration.indexOf(':')
    if (split < 0) return null
    const property = declaration.slice(0, split).trim().toLowerCase()
    const color = declaration.slice(split + 1).trim()
    if (!allowed.has(property) || colors[property] || !/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(color)) return null
    colors[property] = color
  }
  if (!Object.keys(colors).length) return null
  const palette = {
    id: `user-theme-${String(id).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 48) || randomUUID().slice(0, 8)}`,
    label: safeText(name, 32) || 'Özel tema',
    accent: safeThemeColor(colors['--accent'], '#eaa72d'), bright: safeThemeColor(colors['--text'], '#ffd674'),
    app: safeThemeColor(colors['--bg'], '#11100d'), deep: safeThemeColor(colors['--bg'], '#090909'),
    sidebar: safeThemeColor(colors['--panel'], '#15130f'), panel: safeThemeColor(colors['--panel'], '#1d1a14'),
    raised: safeThemeColor(colors['--p2'], '#292318'), hover: safeThemeColor(colors['--muted'], '#3a301b'),
    field: safeThemeColor(colors['--bg'], '#0e0d0b'), border: safeThemeColor(colors['--line'], '#59492a'),
  }
  palette.preview = `linear-gradient(135deg,${palette.accent},${palette.panel} 58%,${palette.deep})`
  palette.isPublic = false
  return palette
}
function duckieThemeId(value) {
  // Preserve the broad appearance preference where Duckie's fixed palette has
  // a close equivalent. Aven's light theme and user-authored CSS have no
  // equivalent and are reported as unsupported instead of silently altered.
  return ({ dark: 'amethyst', night: 'indigo' })[s(value).trim().toLowerCase()] || ''
}
const AVEN_PROFILE_EXTENSIONS = new Map([
  ['turkish-flag', 'turkey-flag'],
  [Buffer.from('almanya-bayragi.gif').toString('base64url'), 'duckie-germany-flag'],
  [Buffer.from('canadabayrak.gif').toString('base64url'), 'duckie-canada-flag'],
  [Buffer.from('Canada Bayragı.gif').toString('base64url'), 'duckie-canada-flag'],
  [Buffer.from('Kıbrıs Bayrağı.gif').toString('base64url'), 'duckie-cyprus-flag'],
  [Buffer.from('turkbayragı.gif').toString('base64url'), 'duckie-turkey-flag'],
  [Buffer.from('Türkıye Bayragı.gif').toString('base64url'), 'duckie-turkey-flag'],
])
function duckieNameplateId(value) { return AVEN_PROFILE_EXTENSIONS.get(s(value)) || '' }
function duckieServerTagIcon(value) {
  // Aven accepts its own badge names and emoji. Convert them to Duckie's
  // existing icon vocabulary so imported tags render without emoji glyphs.
  const icons = {
    crest: 'crown', leaf: 'leaf', swords: 'sword', heart: 'heart', flame: 'flame',
    drop: 'drop', skull: 'skull', bolt: 'bolt', spark: 'star', mushroom: 'mushroom',
    bee: 'bird', gem: 'diamond', trophy: 'trophy', sprout: 'leaf', butterfly: 'bird',
    flower: 'heart', shield: 'star', gamepad: 'star',
    '🌙': 'moon', '🍃': 'leaf', '⚔️': 'sword', '💗': 'heart', '🔥': 'flame',
    '💧': 'drop', '💀': 'skull', '⚡': 'bolt', '✨': 'star', '🍄': 'mushroom',
    '🐝': 'bird', '💎': 'diamond', '🏆': 'trophy', '🌿': 'leaf', '🦋': 'bird',
    '🌸': 'heart', '🛡️': 'star', '🎮': 'star',
  }
  return icons[s(value)] || 'star'
}
function randomInvite(used) {
  let code
  do { code = `d-${randomBytes(7).toString('hex')}` } while (used.has(code))
  used.add(code)
  return code
}
const DUCKIE_RESERVED_INVITE_CODES = new Set(['login', 'register', 'admin-panel', 'oauth', 'settings', 'join', 'friends', 'dm', 'servers', 'nitro', 'shop', 'quests', 'api', 'auth', 'users', 'admin', 'socket.io', 'v1', 'userinfo', 'assets'])
function timestampMs(value, fallback = Date.now()) {
  const timestamp = Number(value)
  if (!Number.isFinite(timestamp) || timestamp <= 0) return fallback
  return timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp
}
function profileMediaUrl(value) {
  const raw = safeText(value, 500)
  if (/^https:\/\//i.test(raw) || raw.startsWith('/assets/')) return raw
  return null // Aven-local files require a separate asset copy; never publish dead paths.
}

function encodeImportedProfileMedia(contents) {
  const rootKey = Buffer.from(process.env.MESSAGE_MEDIA_ENCRYPTION_KEY || '', 'hex')
  if (rootKey.length !== 32) throw new Error('MESSAGE_MEDIA_ENCRYPTION_KEY 64 karakter hex olmalı; profil medyası aktarılamaz.')
  const compressed = gzipSync(contents, { level: 6 })
  const useCompression = compressed.length < contents.length
  const plaintext = useCompression ? compressed : contents
  const iv = randomBytes(12)
  const key = createHmac('sha256', rootKey).update('duckie-profile-media-at-rest-v1').digest()
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()])
  return Buffer.concat([Buffer.from('CORDMED1'), Buffer.from([useCompression ? 1 : 0]), iv, cipher.getAuthTag(), encrypted])
}

async function readAvenMediaKey() {
  let configured = String(process.env.AVEN_MEDIA_ENCRYPTION_KEY || '').trim()
  if (!configured) {
    // Read only the media key setting from Aven's local .env. Never print it.
    try {
      const envText = await readFile(path.join(path.dirname(avenDataDirectory), '.env'), 'utf8')
      configured = envText.split(/\r?\n/).map(line => /^\s*AVEN_MEDIA_ENCRYPTION_KEY\s*=\s*(.*?)\s*$/.exec(line)?.[1] || '').find(Boolean) || ''
      configured = configured.replace(/^(["'])(.*)\1$/, '$2')
    } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  if (configured) {
    const key = /^[a-f\d]{64}$/i.test(configured) ? Buffer.from(configured, 'hex') : Buffer.from(configured, 'base64')
    if (key.length !== 32) throw new Error('Kaynak medya anahtarı geçersiz; Aven medya dosyaları güvenli biçimde açılamıyor.')
    return key
  }
  try {
    const key = await readFile(path.join(avenDataDirectory, '.media-encryption-key'))
    if (key.length !== 32) throw new Error('Aven medya anahtar dosyasının biçimi geçersiz.')
    return key
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function decryptAvenMedia(contents, ivValue, tagValue, expectedSize, key) {
  if (!ivValue || !tagValue) return contents
  if (!key) throw new Error('Aven mesaj ekleri şifreli; anahtar bulunamadı. Aven .env veya data/.media-encryption-key dosyasını aynı VDS üzerinde koru.')
  const iv = Buffer.from(String(ivValue), 'base64')
  const tag = Buffer.from(String(tagValue), 'base64')
  if (iv.length !== 12 || tag.length !== 16 || (expectedSize != null && contents.length !== Number(expectedSize))) throw new Error('Aven medya dosyasının şifreleme bilgisi veya boyutu geçersiz.')
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const plaintext = Buffer.concat([decipher.update(contents), decipher.final()])
  if (expectedSize != null && plaintext.length !== Number(expectedSize)) throw new Error('Aven medya dosyasının çözülen boyutu eşleşmedi.')
  return plaintext
}

function encodeDuckieMessageMedia(contents) {
  const key = Buffer.from(process.env.MESSAGE_MEDIA_ENCRYPTION_KEY || '', 'hex')
  if (key.length !== 32) throw new Error('MESSAGE_MEDIA_ENCRYPTION_KEY ayarlı değil; mesaj ekleri güvenli biçimde aktarılamaz.')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(contents), cipher.final()])
  return { bytes: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]) }
}

function avenMediaReference(value) {
  const match = /^\/profile-media\/(\d+)-([a-f0-9]{32})\.(gif|mp4|webm)$/i.exec(safeText(value, 500))
  if (!match) return null
  return { source: path.join(avenProfileDirectory, `${match[1]}-${match[2]}.${match[3].toLowerCase()}`), extension: match[3].toLowerCase() }
}

function safeMediaType(value, filename = '') {
  const type = s(value).toLowerCase()
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'])
  if (allowed.has(type)) return type
  const extension = path.extname(filename).toLowerCase()
  return ({ '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' })[extension] || ''
}

function safeMediaName(value) {
  return path.basename(s(value).replaceAll('\\', '/')).slice(0, 180) || 'dosya'
}

async function readTarget(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch (error) { if (error.code === 'ENOENT') return fallback; throw error }
}

async function main() {
  if (!apply && args.includes('--help')) {
    out('Önizleme: npm run data:import-aven -- --source C:\\path\\aven.db')
    out('Uygulama:   npm run data:import-aven -- --source C:\\path\\aven.db --apply')
    out('Rozet görselleri için isteğe bağlı: --badge-assets C:\\path\\aven\\public\\rozetler')
    return
  }
  const db = new DatabaseSync(source, { readOnly: true })
  let stagingDirectory = ''
  db.exec('PRAGMA query_only=ON')
  try {
    if (!tableExists(db, 'users')) throw new Error('Kaynak SQLite içinde users tablosu yok.')
    if (apply) {
      try { await readFile(markerPath); throw new Error(`Bu veritabanı daha önce içe aktarılmış. İşaret dosyası: ${markerPath}`) }
      catch (error) { if (error.code !== 'ENOENT') throw error }
    }

    const sourceUsers = rows(db, 'users', 'ORDER BY id')
      .filter(user => !user.is_bot && !user.is_guest && safeText(user.email).includes('@'))
    const sourcePreferences = new Map(rows(db, 'user_preferences').map(row => {
      let settings = {}
      try { settings = JSON.parse(s(row.settings) || '{}') } catch {}
      return [Number(row.user_id), settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {}]
    }))
    const sourceThemeRows = rows(db, 'custom_themes', 'ORDER BY created_at,id')
    const sourceThemesByOwner = new Map()
    for (const row of sourceThemeRows) {
      const owner = Number(row.owner_id)
      const list = sourceThemesByOwner.get(owner) || []
      list.push(row)
      sourceThemesByOwner.set(owner, list)
    }
    const currentAuth = await readTarget(authPath, { users: [], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] })
    const currentInvites = await readTarget(invitePath, {})
    const currentAnnouncementsValue = await readTarget(announcementsPath, [])
    const currentAnnouncements = Array.isArray(currentAnnouncementsValue) ? currentAnnouncementsValue : []
    let currentMediaIndex = {}
    if (apply) {
      try { currentMediaIndex = decodeChatSnapshot(await readFile(mediaIndexPath)).data || {} }
      catch (error) { if (error.code !== 'ENOENT') throw error }
    }
    const avenMediaKey = apply ? await readAvenMediaKey() : null
    const mediaWrites = []
    if (apply) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      stagingDirectory = path.join(backupRoot, `.aven-import-stage-${stamp}-${randomUUID()}`)
      await mkdir(stagingDirectory, { recursive: true })
    }
    const stageMediaWrite = async (target, contents) => {
      const staged = path.join(stagingDirectory, `${mediaWrites.length}.bin`)
      await writeFile(staged, contents, { flag: 'wx' })
      mediaWrites.push({ target, staged })
    }
    const savedBadgeCatalog = await readTarget(customBadgesPath, [])
    const customBadgeCatalog = Array.isArray(savedBadgeCatalog) ? savedBadgeCatalog : []
    const customBadgeBySourceName = new Map()
    const badgeAssetsToWrite = new Map()
    let customBadgesAdded = 0, customBadgeAssetsSkipped = 0
    try {
      const filenames = await readdir(avenBadgeDirectory)
      const sourceFiles = filenames.filter(filename => /\.(?:png|webp)$/i.test(filename))
      const existingById = new Map(Array.isArray(customBadgeCatalog) ? customBadgeCatalog.map(item => [item.id, item]) : [])
      for (const filename of sourceFiles) {
        const sourceName = path.basename(filename, path.extname(filename))
        if (AVEN_BADGE_ALIASES.has(sourceName.trim().toLocaleLowerCase('tr-TR'))) continue
        const alternate = path.join(avenBadgeDirectory, `${sourceName}${path.extname(filename).toLowerCase() === '.png' ? '.webp' : '.png'}`)
        const chosen = path.extname(filename).toLowerCase() === '.webp' ? path.join(avenBadgeDirectory, filename) : alternate
        let contents
        try { contents = await readFile(chosen) } catch (error) { if (error.code !== 'ENOENT') throw error; contents = await readFile(path.join(avenBadgeDirectory, filename)) }
        const isPng = contents.length >= 8 && contents.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        const isWebp = contents.length >= 12 && contents.toString('ascii', 0, 4) === 'RIFF' && contents.toString('ascii', 8, 12) === 'WEBP'
        if (contents.length > 2 * 1024 * 1024 || (!isPng && !isWebp)) { customBadgeAssetsSkipped++; continue }
        const extension = isWebp ? 'webp' : 'png'
        const contentType = isWebp ? 'image/webp' : 'image/png'
        const digest = createHash('sha256').update(contents).digest('hex').slice(0, 12)
        const id = `duckie-${slug(sourceName)}-${digest}`
        const storedFile = `${id}.${extension}`
        if (!existingById.has(id)) {
          const entry = { id, name: safeText(sourceName.replace(/[_-]+/g, ' '), 80) || 'Özel rozet', file: storedFile, contentType }
          customBadgeCatalog.push(entry)
          existingById.set(id, entry)
          customBadgesAdded++
          if (apply) badgeAssetsToWrite.set(id, { target: path.join(customBadgeDirectory, storedFile), contents })
        }
        customBadgeBySourceName.set(sourceName.toLocaleLowerCase('tr-TR'), id)
        customBadgeBySourceName.set(`${sourceName}.${extension}`.toLocaleLowerCase('tr-TR'), id)
        customBadgeBySourceName.set(`${sourceName}.png`.toLocaleLowerCase('tr-TR'), id)
        customBadgeBySourceName.set(`${sourceName}.webp`.toLocaleLowerCase('tr-TR'), id)
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error }
    for (const item of badgeAssetsToWrite.values()) await stageMediaWrite(item.target, item.contents)
    const getMessageAttachment = async ({ row, scope, uploadedBy, filename, sourceFilename, type, encryptedIv, encryptedTag, expectedSize, legacyClientEncryption = false }) => {
      if (!row?.file || legacyClientEncryption || !type) return null
      const safeFilename = safeMediaName(filename || row.file)
      const sourcePath = path.join(avenUploadsDirectory, safeMediaName(sourceFilename || row.file))
      let sourceBytes
      try { sourceBytes = await readFile(sourcePath) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
      const plaintext = decryptAvenMedia(sourceBytes, encryptedIv, encryptedTag, expectedSize, avenMediaKey)
      if (!plaintext.length || plaintext.length > 15 * 1024 * 1024) return null
      const id = randomUUID()
      const storedFile = `${id}.enc`
      const stored = encodeDuckieMessageMedia(plaintext)
      await stageMediaWrite(path.join(mediaDirectory, storedFile), stored.bytes)
      currentMediaIndex[id] = { id, name: safeMediaName(filename || 'dosya'), size: plaintext.length, type, uploadedBy, scope, storedFile, createdAt: nowIso(row.created_at) }
      return { id, name: safeMediaName(filename || 'dosya'), size: plaintext.length, type }
    }
    const currentDms = decodeChatSnapshot
    let dmSnapshot = {}
    if (apply) {
      try { dmSnapshot = (await currentDms(await readFile(dmPath))).data || {} }
      catch (error) { if (error.code !== 'ENOENT') throw error }
    }
    let dmRequestSnapshot = []
    if (apply) {
      try {
        const snapshot = await decodeChatSnapshot(await readFile(dmRequestsPath))
        dmRequestSnapshot = Array.isArray(snapshot.data) ? snapshot.data : []
      } catch (error) { if (error.code !== 'ENOENT') throw error }
    }
    const channelSnapshot = {}
    if (apply) {
      try { channelSnapshot.data = (await (await import('../src/secureChatStore.js')).decodeChatSnapshot(await readFile(channelPath))).data || {} }
      catch (error) { if (error.code !== 'ENOENT') throw error }
    }

    const idMap = new Map()
    const emailMap = new Map(currentAuth.users.map(user => [s(user.email).toLowerCase(), user.id]))
    const usernameSet = new Set(currentAuth.users.map(user => s(user.username).toLowerCase()))
    let usersAdded = 0, usersMatched = 0, mediaSkipped = 0, passwordHashes = 0, mediaCopied = 0
    const importedAnnouncements = rows(db, 'announcements', 'ORDER BY created_at DESC,id DESC').flatMap(row => {
      let translations = {}
      try {
        const parsed = JSON.parse(s(row.translations) || '{}')
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) translations = parsed
      } catch {}
      const validTranslations = Object.fromEntries(Object.entries(translations)
        .filter(([locale, value]) => ['tr', 'en', 'de'].includes(locale) && value && typeof value === 'object' && !Array.isArray(value))
        .map(([locale, value]) => [locale, {
          title: safeText(value.title, 100),
          body: safeText(value.body, 4000),
          links: Array.isArray(value.links) ? value.links.slice(0, 2).flatMap(link => {
            const url = safeText(link?.url, 500)
            if (!/^https:\/\//i.test(url)) return []
            return [{ label: safeText(link?.label, 60) || 'Daha fazla bilgi', url }]
          }) : [],
        }]))
      const sourceLocale = ['tr', 'en', 'de'].includes(s(row.source_locale)) ? s(row.source_locale) : 'tr'
      const primary = validTranslations.tr || validTranslations[sourceLocale] || { title: '', body: '', links: [] }
      const title = safeText(primary.title || row.title, 100)
      const body = safeText(primary.body || row.body, 1800)
      if (!Number.isSafeInteger(Number(row.id)) || !title || !body) return []
      const linkText = (primary.links || []).map(link => `${link.label}: ${link.url}`).join('\n')
      return [{
        id: `aven-${Number(row.id)}`,
        title,
        content: [body, linkText].filter(Boolean).join('\n\n').slice(0, 4000),
        published: true,
        createdAt: timestampMs(row.created_at),
        createdBy: safeText(row.created_by, 80) || 'Duckie ekibi',
        source: 'aven-import',
        sourceLocale,
        translations: validTranslations,
      }]
    })
    const currentAnnouncementIds = new Set(currentAnnouncements.map(item => String(item?.id || '')))
    const announcementsToAdd = importedAnnouncements.filter(item => !currentAnnouncementIds.has(item.id))
    const mergedAnnouncements = [...announcementsToAdd, ...currentAnnouncements]
      .sort((a, b) => Number(b?.createdAt || 0) - Number(a?.createdAt || 0))
      .slice(0, 200)
    let themePreferencesAdded = 0, themePreferencesUnsupported = 0, customThemesAdded = 0, customThemesUnsupported = 0, activitySharingPreferencesAdded = 0, nameplatePreferencesAdded = 0, onboardingChoicesAdded = 0, matchedPreferencesPreserved = 0
    const mappedSourceUsers = []
    for (const old of sourceUsers) {
      const email = safeText(old.email, 254).toLowerCase()
      let id = emailMap.get(email)
      const sourceSettings = sourcePreferences.get(Number(old.id)) || {}
      const onboardingChoices = normalizeOnboardingChoices(sourceSettings.onboardingChoices)
      const activeTheme = sourceSettings.activeCustomTheme
      const activeThemeRow = sourceThemeRows.find(theme => Number(theme.id) === Number(activeTheme?.id) && (Number(theme.owner_id) === Number(old.id) || Boolean(theme.is_public)))
      const activeThemePalette = activeThemeRow
        ? avenThemePalette(activeThemeRow.css, `duckie-${activeThemeRow.id}`, activeThemeRow.name)
        : avenThemePalette(activeTheme?.css, `duckie-${activeTheme?.id || old.id}`, activeTheme?.name)
      const matchedExisting = Boolean(id)
      if (id && (old.theme || activeTheme || typeof sourceSettings.showGameActivityInProfile === 'boolean' || duckieNameplateId(sourceSettings.profileExtension) || onboardingChoices)) matchedPreferencesPreserved++
      if (id) usersMatched++
      else {
        id = randomUUID().replaceAll('-', '')
        let username = safeText(old.username, 32).toLowerCase().replace(/[^\p{L}\p{N}_.-]/gu, '') || `user-${id.slice(0, 8)}`
        const baseUsername = username.slice(0, 20)
        while (usernameSet.has(username)) username = `${baseUsername}-${randomBytes(3).toString('hex')}`
        usernameSet.add(username)
        const hashParts = s(old.password).split(':')
        const legacyHashValid = hashParts.length === 2 && /^[a-f\d]{32}$/i.test(hashParts[0]) && /^[a-f\d]{128}$/i.test(hashParts[1])
        const avatar = profileMediaUrl(old.avatar)
        const banner = profileMediaUrl(old.banner)
        if (old.avatar && !avatar) mediaSkipped++
        if (old.banner && !banner) mediaSkipped++
        const importedTheme = activeThemePalette?.id || duckieThemeId(old.theme)
        if (importedTheme) themePreferencesAdded++
        else if (old.theme || activeTheme) themePreferencesUnsupported++
        const shareActivity = typeof sourceSettings.showGameActivityInProfile === 'boolean'
          ? sourceSettings.showGameActivityInProfile
          : false
        if (typeof sourceSettings.showGameActivityInProfile === 'boolean') activitySharingPreferencesAdded++
        const importedNameplate = duckieNameplateId(sourceSettings.profileExtension)
        if (importedNameplate) nameplatePreferencesAdded++
        currentAuth.users.push({
          id, username,
          displayName: safeText(old.display_name, 32) || username,
          email,
          emailVerified: old.email_verified === undefined ? true : Boolean(old.email_verified),
          passwordSalt: '', passwordHash: '',
          ...(legacyHashValid ? { legacyPasswordSalt: hashParts[0], legacyPasswordHash: hashParts[1] } : { needsPasswordReset: true }),
          avatar, banner, bio: safeText(old.bio, 300),
          ...(importedTheme ? { uiTheme: importedTheme } : {}),
          ...(importedNameplate ? { nameplate: importedNameplate } : {}),
          ...(onboardingChoices ? { onboardingChoices } : {}),
          avatarColor: '#5865f2', bannerColor: '#111113',
          status: 'offline',
          customStatus: safeText(old.custom_status, 80),
          createdAt: nowIso(old.created_at),
          isAdmin: false, badges: [], activitySharingEnabled: shareActivity, shareActivityWhenOnline: shareActivity,
        })
        emailMap.set(email, id)
        usersAdded++
        if (onboardingChoices) onboardingChoicesAdded++
        if (legacyHashValid) passwordHashes++
      }
      const targetUser = currentAuth.users.find(user => user.id === id)
      if (targetUser) {
        const themeRows = [
          ...(sourceThemesByOwner.get(Number(old.id)) || []),
          ...sourceThemeRows.filter(theme => Boolean(theme.is_public) && Number(theme.owner_id) !== Number(old.id)),
        ]
        const importedPalettes = themeRows.slice(0, 120).flatMap(theme => {
          const palette = avenThemePalette(theme.css, `duckie-${theme.id}`, theme.name)
          if (!palette) { customThemesUnsupported++; return [] }
          palette.isPublic = Boolean(theme.is_public)
          return [palette]
        })
        if (activeThemePalette && !importedPalettes.some(theme => theme.id === activeThemePalette.id)) {
          activeThemePalette.isPublic = Boolean(activeTheme?.isPublic)
          importedPalettes.unshift(activeThemePalette)
        }
        const existingColors = targetUser.uiThemeColors && typeof targetUser.uiThemeColors === 'object' ? targetUser.uiThemeColors : {}
        const existingUserThemes = Array.isArray(existingColors.userThemes) ? existingColors.userThemes : []
        const existingIds = new Set(existingUserThemes.map(theme => theme?.id))
        const missingPalettes = importedPalettes.filter(theme => !existingIds.has(theme.id))
        if (missingPalettes.length) {
          targetUser.uiThemeColors = { ...existingColors, userThemes: [...existingUserThemes, ...missingPalettes].slice(-120) }
          customThemesAdded += missingPalettes.length
        }
        const importedThemeId = activeThemePalette?.id || duckieThemeId(old.theme)
        if (!targetUser.uiTheme && importedThemeId) {
          targetUser.uiTheme = importedThemeId
          if (matchedExisting) themePreferencesAdded++
        }
      }
      // Preserve a local Duckie choice if this email already existed, but copy
      // Aven's saved choice when the Duckie account has none yet.
      if (targetUser && onboardingChoices && !targetUser.onboardingChoices) {
        targetUser.onboardingChoices = onboardingChoices
        onboardingChoicesAdded++
      }
      for (const [kind, value] of [['avatar', old.avatar], ['banner', old.banner]]) {
        const media = avenMediaReference(value)
        if (!media || !targetUser) continue
        try {
          const contents = await readFile(media.source)
          const filename = `${kind}-${randomUUID()}.${media.extension}`
          const target = path.join(dataDirectory, 'profile-media', id, filename)
          await stageMediaWrite(target, encodeImportedProfileMedia(contents))
          targetUser[kind] = `/users/${encodeURIComponent(id)}/media/${kind}/${encodeURIComponent(filename)}`
          targetUser[`${kind}MediaType`] = media.extension === 'gif' ? 'image/gif' : `video/${media.extension}`
          mediaCopied++
        } catch (error) {
          if (error.code !== 'ENOENT') throw error
          mediaSkipped++
        }
      }
      idMap.set(Number(old.id), id)
      mappedSourceUsers.push({ old, id })
    }

    // These are private, per-account contact settings. Merge them only after
    // every source account has an identity mapping, and never replace a local
    // Duckie value for a matched account.
    let hiddenDirectMessagesAdded = 0, personalNotesAndNicknamesAdded = 0
    for (const row of rows(db, 'dm_hides')) {
      const ownerId = idMap.get(Number(row.user_id))
      const peerId = idMap.get(Number(row.other_id))
      const owner = currentAuth.users.find(user => user.id === ownerId)
      if (!owner || !peerId || peerId === ownerId) continue
      owner.hiddenDmUserIds ||= []
      if (!owner.hiddenDmUserIds.includes(peerId)) {
        owner.hiddenDmUserIds.push(peerId)
        hiddenDirectMessagesAdded++
      }
    }
    for (const row of rows(db, 'user_personalizations')) {
      const ownerId = idMap.get(Number(row.user_id))
      const peerId = idMap.get(Number(row.target_id))
      const owner = currentAuth.users.find(user => user.id === ownerId)
      if (!owner || !peerId || peerId === ownerId) continue
      owner.contactPersonalizations ||= {}
      if (owner.contactPersonalizations[peerId]) continue
      const personalization = {
        note: safeText(row.note, 500),
        nickname: safeText(row.nickname, 32),
        updatedAt: Number(row.updated_at) || Date.now(),
      }
      if (!personalization.note && !personalization.nickname) continue
      owner.contactPersonalizations[peerId] = personalization
      personalNotesAndNicknamesAdded++
    }

    let badgeClaimsAdded = 0, badgeClaimsNotImported = 0
    for (const claim of rows(db, 'user_badges')) {
      const userId = idMap.get(Number(claim.user_id))
      const sourceBadgeName = path.basename(s(claim.badge_file)).toLocaleLowerCase('tr-TR')
      const badgeId = duckieBadgeId(claim.badge_file) || customBadgeBySourceName.get(sourceBadgeName) || customBadgeBySourceName.get(sourceBadgeName.replace(/\.(?:png|webp)$/i, '')) || ''
      const user = currentAuth.users.find(item => item.id === userId)
      if (!user || !badgeId) { badgeClaimsNotImported++; continue }
      user.badges ||= []
      if (!user.badges.includes(badgeId)) { user.badges.push(badgeId); badgeClaimsAdded++ }
    }

    const alreadyFriends = new Set(currentAuth.friendships.map(pair => [pair.leftId, pair.rightId].sort().join(':')))
    const friendRequests = new Set(currentAuth.friendRequests.map(item => `${item.fromId}:${item.toId}`))
    let friendshipsAdded = 0, requestsAdded = 0, blocksAdded = 0
    for (const edge of rows(db, 'friendships', 'ORDER BY id')) {
      const leftId = idMap.get(Number(edge.requester)), rightId = idMap.get(Number(edge.addressee))
      if (!leftId || !rightId || leftId === rightId) continue
      if (edge.status === 'accepted') {
        const key = [leftId, rightId].sort().join(':')
        if (!alreadyFriends.has(key)) { currentAuth.friendships.push({ leftId: [leftId,rightId].sort()[0], rightId: [leftId,rightId].sort()[1], createdAt: Number(edge.created_at) || Date.now() }); alreadyFriends.add(key); friendshipsAdded++ }
      } else if (edge.status === 'pending' && !friendRequests.has(`${leftId}:${rightId}`)) {
        currentAuth.friendRequests.push({ fromId: leftId, toId: rightId, createdAt: Number(edge.created_at) || Date.now() }); friendRequests.add(`${leftId}:${rightId}`); requestsAdded++
      }
    }
    for (const edge of rows(db, 'blocks')) {
      const blockerId = idMap.get(Number(edge.blocker)), blockedId = idMap.get(Number(edge.blocked))
      if (blockerId && blockedId && blockerId !== blockedId && !currentAuth.blockedUsers.some(item => item.blockerId === blockerId && item.blockedId === blockedId)) {
        currentAuth.blockedUsers.push({ blockerId, blockedId, createdAt: Number(edge.created_at) || Date.now() }); blocksAdded++
      }
    }

    let dmMessagesAdded = 0
    const sourceDmMessages = rows(db, 'messages', 'ORDER BY created_at,id')
    let dmAttachmentsSkipped = 0
    if (apply) {
      for (const old of sourceDmMessages) {
        const senderId = idMap.get(Number(old.sender)), receiverId = idMap.get(Number(old.receiver))
        if (!senderId || !receiverId || senderId === receiverId) continue
        const users = [senderId, receiverId].sort()
        const key = users.join(':')
        const conversation = dmSnapshot[key] ||= { users, messages: [] }
        conversation.users = users
        const oldId = `aven-${old.id}`
        if (conversation.messages.some(message => message.id === oldId)) continue
        const author = currentAuth.users.find(user => user.id === senderId)
        let attachments = []
        if (old.file) {
          const type = safeMediaType(old.file_type, old.file)
          const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' })[type]
          const attachment = await getMessageAttachment({ row: old, scope: { kind: 'dm', peerId: receiverId }, uploadedBy: senderId, filename: old.file_name || `aven-${old.id}.${extension || 'bin'}`, sourceFilename: old.storage_iv && old.storage_tag ? `${old.file}.aenc` : `${old.file}.${extension || 'enc'}`, type, encryptedIv: old.storage_iv, encryptedTag: old.storage_tag, expectedSize: old.file_size, legacyClientEncryption: Boolean(old.file_iv) || old.file_ready === 0 })
          if (attachment) attachments = [attachment]
          else dmAttachmentsSkipped++
        }
        conversation.messages.push({ id: oldId, author: { id: senderId, username: author?.username || 'user', displayName: author?.displayName || author?.username || 'User', avatar: author?.avatar || null, avatarColor: author?.avatarColor || '#5865f2' }, content: safeText(old.body, 4000), attachments, mentionIds: [], replyTo: null, timestamp: nowIso(old.created_at), ...(old.edited ? { edited: true } : {}) })
        dmMessagesAdded++
      }
    } else dmAttachmentsSkipped = sourceDmMessages.filter(message => message.file || message.attachment || message.file_url).length

    // Aven's non-friend DM requests are not friendship requests. Duckie has a
    // matching encrypted inbox, so preserve the request state and grant rather
    // than silently dropping it or changing it into a friend request.
    const sourceDmRequests = rows(db, 'dm_requests', 'ORDER BY created_at,id')
    const dmRequestCounts = { pending: 0, accepted: 0, declined: 0, skipped: 0 }
    let dmRequestsAdded = 0
    const blockedPairs = new Set([
      ...currentAuth.blockedUsers.map(item => [String(item.blockerId), String(item.blockedId)].sort().join(':')),
      ...rows(db, 'blocks').map(edge => {
        const left = idMap.get(Number(edge.blocker)), right = idMap.get(Number(edge.blocked))
        return left && right ? [left, right].sort().join(':') : ''
      }).filter(Boolean),
    ])
    const existingDmRequestKeys = new Set(dmRequestSnapshot.map(item =>
      `${item.senderId}:${item.recipientId}:${item.status}`
    ))
    const existingAcceptedPairs = new Set(dmRequestSnapshot
      .filter(item => item.status === 'accepted')
      .map(item => item.pairKey))
    for (const old of sourceDmRequests) {
      const status = ['pending', 'accepted', 'declined'].includes(old.status) ? old.status : ''
      const senderId = idMap.get(Number(old.sender_id ?? old.sender))
      const recipientId = idMap.get(Number(old.recipient_id ?? old.recipient))
      if (!status || !senderId || !recipientId || senderId === recipientId) {
        dmRequestCounts.skipped++
        continue
      }
      const pairKey = [senderId, recipientId].sort().join(':')
      // Do not migrate message grants across a block. Duckie's runtime blocks
      // override DM grants, and keeping those requests would leave stale access
      // records that could become active if the block is later removed.
      if (blockedPairs.has(pairKey)) {
        dmRequestCounts.skipped++
        continue
      }
      const dedupeKey = `${senderId}:${recipientId}:${status}`
      if ((status === 'accepted' && existingAcceptedPairs.has(pairKey)) || existingDmRequestKeys.has(dedupeKey)) {
        continue
      }
      dmRequestCounts[status]++
      if (apply) {
        dmRequestSnapshot.push({
          id: `aven-${safeText(old.id, 80) || randomUUID()}`,
          pairKey,
          senderId,
          recipientId,
          body: status === 'declined' ? '' : safeText(old.body ?? old.message, 2000),
          status,
          createdAt: timestampMs(old.created_at ?? old.createdAt),
          ...(status !== 'pending' ? { decidedAt: timestampMs(old.updated_at ?? old.decided_at ?? old.created_at) } : {}),
        })
        dmRequestsAdded++
        existingDmRequestKeys.add(dedupeKey)
        if (status === 'accepted') existingAcceptedPairs.add(pairKey)
      }
    }

    const currentCodes = new Set(Object.keys(currentInvites).map(code => code.toLowerCase()))
    const serverIdMap = new Map()
    const importedServers = []
    let serverCount = 0, channelCount = 0, memberCount = 0, serverMessagesAdded = 0, serverAttachmentsSkipped = 0
    let serverTagsAdded = 0, serverBansAdded = 0, memberTagsAdded = 0, channelOverwritesAdded = 0, channelOverwritesSkipped = 0
    let serverInvitesAdded = 0, serverInvitesRekeyed = 0, serverInvitesSkipped = 0
    for (const oldServer of rows(db, 'servers', 'ORDER BY id')) {
      const ownerId = idMap.get(Number(oldServer.owner_id))
      if (!ownerId) continue
      const serverId = `migrated-${oldServer.id}`
      serverIdMap.set(Number(oldServer.id), serverId)
      const sourceChannels = rows(db, 'server_channels', 'ORDER BY position,id').filter(channel => Number(channel.server_id) === Number(oldServer.id))
      const hasTextChannels = sourceChannels.some(channel => channel.type !== 'voice')
      const hasVoiceChannels = sourceChannels.some(channel => channel.type === 'voice')
      const categories = []
      const textCategory = { id: `${serverId}-text-category`, name: 'Metin Kanalları', position: 0 }
      const voiceCategory = { id: `${serverId}-voice-category`, name: 'Ses Kanalları', position: hasTextChannels ? 1 : 0 }
      if (hasTextChannels) categories.push(textCategory)
      if (hasVoiceChannels) categories.push(voiceCategory)
      const roles = rows(db, 'server_roles', 'ORDER BY position,id').filter(role => Number(role.server_id) === Number(oldServer.id)).map(role => ({ id: `${serverId}-role-${role.id}`, name: safeText(role.name, 48) || 'Üye', color: /^#[\da-f]{6}$/i.test(s(role.color)) ? role.color : '#8b93a7', style: 'solid', permissions: permissionsFromBits(role.permissions), position: Number(role.position) || 0, separateMembers: Boolean(role.display_separately), selfAssignable: Boolean(role.self_assignable), ...(role.is_everyone ? { everyone: true } : {}) }))
      const everyone = roles.find(role => role.everyone) || { id: `${serverId}-everyone`, name: '@everyone', color: '#8b93a7', style: 'solid', permissions: ['viewChannels','sendMessages','connect','speak'], position: 0 }
      if (!roles.some(role => role.id === everyone.id)) roles.unshift(everyone)
      const channels = sourceChannels.map((channel, index) => ({ id: `${serverId}-channel-${channel.id}`, name: safeText(channel.name, 80) || `kanal-${index + 1}`, type: channel.type === 'voice' ? 'voice' : 'text', topic: safeText(channel.topic, 300), position: Number(channel.position) || index, categoryId: channel.type === 'voice' ? voiceCategory.id : textCategory.id, everyoneCanView: true, everyoneCanSend: channel.type !== 'voice', everyoneCanConnect: channel.type === 'voice', readOnly: false, overwrites: [] }))
      const channelMap = new Map(sourceChannels.map(channel => [Number(channel.id), `${serverId}-channel-${channel.id}`]))
      const bannedRows = rows(db, 'server_bans').filter(ban => Number(ban.server_id) === Number(oldServer.id))
      const bannedIds = [...new Set(bannedRows.map(ban => idMap.get(Number(ban.user_id))).filter(Boolean))]
      const bannedSet = new Set(bannedIds)
      const members = rows(db, 'server_members').filter(member => Number(member.server_id) === Number(oldServer.id) && !bannedSet.has(idMap.get(Number(member.user_id)))).flatMap(member => {
        const id = idMap.get(Number(member.user_id)); const profile = currentAuth.users.find(user => user.id === id)
        if (!profile) return []
        memberCount++
        const roleIds = rows(db, 'member_roles').filter(role => Number(role.server_id) === Number(oldServer.id) && Number(role.user_id) === Number(member.user_id)).map(role => `${serverId}-role-${role.role_id}`).filter(roleId => roles.some(role => role.id === roleId))
        if (!roleIds.length) roleIds.push(everyone.id)
        return [{ id, username: profile.username, displayName: profile.displayName, avatar: profile.avatar || null, avatarColor: profile.avatarColor || '#5865f2', banner: profile.banner || null, nameplate: profile.nameplate || '', status: 'offline', roleIds }]
      })
      if (!members.some(member => member.id === ownerId)) {
        const owner = currentAuth.users.find(user => user.id === ownerId)
        if (owner) members.push({ id: ownerId, username: owner.username, displayName: owner.displayName, avatar: owner.avatar || null, avatarColor: owner.avatarColor || '#5865f2', status: 'offline', roleIds: [everyone.id] })
      }
      const importedRoleIds = new Map(rows(db, 'server_roles').filter(role => Number(role.server_id) === Number(oldServer.id)).map(role => [Number(role.id), `${serverId}-role-${role.id}`]))
      importedRoleIds.set(Number(rows(db, 'server_roles').find(role => Number(role.server_id) === Number(oldServer.id) && role.is_everyone)?.id), everyone.id)
      const channelsBySourceId = new Map(sourceChannels.map((channel, index) => [Number(channel.id), channels[index]]))
      for (const overwrite of rows(db, 'channel_overwrites').filter(item => sourceChannels.some(channel => Number(channel.id) === Number(item.channel_id)))) {
        const channel = channelsBySourceId.get(Number(overwrite.channel_id))
        let targetId = ''
        if (overwrite.target_type === 'role') targetId = importedRoleIds.get(Number(overwrite.target_id)) || ''
        else if (overwrite.target_type === 'member') targetId = idMap.get(Number(overwrite.target_id)) || ''
        const targetExists = overwrite.target_type === 'role'
          ? roles.some(role => String(role.id) === targetId)
          : members.some(member => String(member.id) === targetId)
        if (!channel || !targetId || !targetExists || !['role', 'member'].includes(overwrite.target_type)) {
          channelOverwritesSkipped++
          continue
        }
        channel.overwrites.push({ targetType: overwrite.target_type, targetId, allow: permissionsFromBits(overwrite.allow_bits), deny: permissionsFromBits(overwrite.deny_bits) })
        channelOverwritesAdded++
      }
      const discover = rows(db, 'discover_servers').find(item => Number(item.server_id) === Number(oldServer.id))
      const sourceTag = rows(db, 'server_tags').find(item => Number(item.server_id) === Number(oldServer.id))
      const tagText = safeText(sourceTag?.tag, 4).toLocaleUpperCase('tr-TR').replace(/[^\p{L}\p{N}]/gu, '')
      const tagEnabled = Boolean(sourceTag?.enabled && tagText)
      if (tagEnabled) serverTagsAdded++
      const memberTags = {}
      for (const claim of rows(db, 'user_server_tags').filter(item => Number(item.server_id) === Number(oldServer.id))) {
        const memberId = idMap.get(Number(claim.user_id))
        if (memberId && members.some(member => member.id === memberId) && tagEnabled) {
          memberTags[memberId] = true
          memberTagsAdded++
        }
      }
      serverBansAdded += bannedIds.length
      const server = { id: serverId, ownerId, name: safeText(oldServer.name, 80) || 'Topluluk', description: safeText(discover?.description, 500), icon: profileMediaUrl(oldServer.icon), banner: profileMediaUrl(oldServer.banner), letter: safeText(oldServer.name, 1).toLocaleUpperCase('tr-TR'), access: discover ? 'discoverable' : 'invite', isOfficial: false, verified: Boolean(oldServer.verified), settings: { discoverable: Boolean(discover), showMemberList: true, defaultNotifications: 'mentions' }, tag: { text: tagText, icon: duckieServerTagIcon(sourceTag?.badge), color: '#9b7cff', enabled: tagEnabled }, memberTags, channels, categories, roles, members, removedMemberIds: bannedIds, bans: bannedIds, invites: [] }
      const serverInviteCodes = new Set()
      const fallbackCode = randomInvite(currentCodes)
      serverInviteCodes.add(fallbackCode)
      const inviteDetails = [{ code: fallbackCode, createdAt: Date.now(), expiresAt: null, maxUses: null, uses: 0, createdBy: 'Duckie aktarımı' }]
      const sourceInvites = rows(db, 'server_invites').filter(item => Number(item.server_id) === Number(oldServer.id))
      for (const oldInvite of sourceInvites) {
        let inviteCode = safeText(oldInvite.code, 24).normalize('NFC').toLocaleLowerCase('tr-TR')
        if (!/^[\p{L}\p{N}-]{3,24}$/u.test(inviteCode) || DUCKIE_RESERVED_INVITE_CODES.has(inviteCode)) {
          serverInvitesSkipped++
          continue
        }
        if (currentCodes.has(inviteCode) || serverInviteCodes.has(inviteCode)) {
          inviteCode = randomInvite(currentCodes)
          serverInvitesRekeyed++
        } else currentCodes.add(inviteCode)
        serverInviteCodes.add(inviteCode)
        const creatorId = idMap.get(Number(oldInvite.creator_id))
        const createdBy = currentAuth.users.find(user => user.id === creatorId)?.displayName || 'Duckie üyesi'
        const uses = Math.max(0, Number(oldInvite.uses) || 0)
        const maxUsesValue = Number(oldInvite.max_uses)
        inviteDetails.push({
          code: inviteCode,
          createdAt: timestampMs(oldInvite.created_at),
          expiresAt: oldInvite.expires_at ? timestampMs(oldInvite.expires_at) : null,
          maxUses: Number.isFinite(maxUsesValue) && maxUsesValue > 0 ? maxUsesValue : null,
          uses,
          createdBy,
        })
        serverInvitesAdded++
      }
      server.invites = inviteDetails
      for (const detail of inviteDetails) currentInvites[detail.code] = { code: detail.code, serverId, server, updatedAt: Date.now() }
      importedServers.push({ oldId: Number(oldServer.id), serverId, channelMap, server })
      serverCount++; channelCount += channels.length
    }

    if (apply) {
      for (const imported of importedServers) {
        const channelsInServer = rows(db, 'server_channels').filter(channel => Number(channel.server_id) === imported.oldId)
        for (const channel of channelsInServer) {
          const targetChannelId = imported.channelMap.get(Number(channel.id))
          if (!targetChannelId || channel.type !== 'text') continue
          const items = rows(db, 'server_messages', 'ORDER BY created_at,id').filter(message => Number(message.channel_id) === Number(channel.id))
          const targetList = channelSnapshot.data[imported.serverId] ||= {}
          const list = targetList[targetChannelId] ||= []
          for (const old of items) {
            const authorId = idMap.get(Number(old.sender_id)); const author = currentAuth.users.find(user => user.id === authorId)
            if (!authorId || !author || list.some(item => item.id === `aven-${old.id}`)) continue
            let attachments = []
            if (old.file) {
              const type = safeMediaType(old.file_type, old.file)
              const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' })[type]
              const attachment = await getMessageAttachment({ row: old, scope: { kind: 'channel', serverId: imported.serverId, channelId: targetChannelId }, uploadedBy: authorId, filename: old.file_name || old.file || `aven-${old.id}.${extension || 'bin'}`, sourceFilename: old.storage_iv && old.storage_tag ? `${old.file}.aenc` : old.file, type, encryptedIv: old.storage_iv, encryptedTag: old.storage_tag, expectedSize: old.file_size })
              if (attachment) attachments = [attachment]
              else serverAttachmentsSkipped++
            }
            list.push({ id: `aven-${old.id}`, author: { id: authorId, username: author.username, displayName: author.displayName, avatar: author.avatar || null, avatarColor: author.avatarColor || '#5865f2' }, content: safeText(old.body, 4000), attachments, mentionIds: [], reactions: [], pinned: false, timestamp: nowIso(old.created_at) })
            serverMessagesAdded++
          }
          targetList[targetChannelId] = list.slice(-500)
        }
      }
    }

    const serverMessagesAvailable = rows(db, 'server_messages').length
    if (!apply) serverAttachmentsSkipped = rows(db, 'server_messages').filter(message => message.file).length
    const unsupportedPreferenceKeysFor = settings => Object.keys(settings).filter(key => {
      if (key === 'showGameActivityInProfile') return false
      if (key === 'profileExtension' && duckieNameplateId(settings.profileExtension)) return false
      if (key === 'onboardingChoices' && normalizeOnboardingChoices(settings.onboardingChoices)) return false
      if (key === 'activeCustomTheme' && avenThemePalette(settings.activeCustomTheme?.css, `duckie-${settings.activeCustomTheme?.id || 'active'}`, settings.activeCustomTheme?.name)) return false
      return true
    })
    const unsupportedPreferenceKeys = [...new Set(rows(db, 'user_preferences').flatMap(row =>
      unsupportedPreferenceKeysFor(sourcePreferences.get(Number(row.user_id)) || {})
    ))].sort()
    const unsupportedPreferenceRows = rows(db, 'user_preferences').filter(row => {
      const settings = sourcePreferences.get(Number(row.user_id)) || {}
      return unsupportedPreferenceKeysFor(settings).length > 0
    }).length
    const unsupportedPersonalizationRows = {
      personalNotesAndNicknames: 0,
      customThemes: customThemesUnsupported,
      hiddenDirectMessages: 0,
    }
    // Surface row counts for Aven-only workflows without copying their
    // credentials, private message contents, or administrative records.
    const excludedSourceRows = Object.fromEntries([
      'sessions', 'session_devices', 'account_devices', 'integration_tokens',
      'oauth_authorization_codes', 'oauth_access_tokens', 'duckie_oauth_states',
      'duckie_connections', 'account_email_codes', 'account_change_requests',
      'email_verifications', 'admin_sessions', 'site_admins', 'notifications',
      'user_games', 'lounge_rooms', 'lounge_room_members',
      'announcement_views', 'admin_email_campaigns',
      'admin_email_campaign_recipients', 'support_tickets', 'support_messages',
      'user_warnings',
    ].map(table => [table, rows(db, table).length]))
    const report = {
      source,
      mode: apply ? 'apply' : 'dry-run',
      usersAdded,
      usersMatched,
      usersSkipped: rows(db, 'users').length - sourceUsers.length,
      importedPasswords: passwordHashes,
      friendshipsAdded,
      requestsAdded,
      blocksAdded,
      badgeClaimsAdded,
      badgeClaimsNotImported,
      customBadgesAdded,
      customBadgeAssetsSkipped,
      announcementsAdded: announcementsToAdd.length,
      announcementViewsNotImported: rows(db, 'announcement_views').length,
      dmMessagesAdded: apply ? dmMessagesAdded : sourceDmMessages.length,
      dmRequestsAdded: apply ? dmRequestsAdded : Object.values(dmRequestCounts).reduce((sum, count) => sum + count, 0) - dmRequestCounts.skipped,
      dmRequestStates: dmRequestCounts,
      dmAttachmentsSkipped,
      serversAdded: serverCount,
      channelsAdded: channelCount,
      membersAdded: memberCount,
      serverMessagesAdded: apply ? serverMessagesAdded : serverMessagesAvailable,
      serverAttachmentsSkipped,
      profileMediaCopied: mediaCopied,
      profileMediaSkipped: mediaSkipped,
      serverTagsAdded,
      memberTagsAdded,
      serverBansAdded,
      serverInvitesAdded,
      serverInvitesRekeyed,
      serverInvitesSkipped,
      channelOverwritesAdded,
      channelOverwritesSkipped,
      themePreferencesAdded,
      themePreferencesUnsupported,
      customThemesAdded,
      customThemesUnsupported,
      activitySharingPreferencesAdded,
      nameplatePreferencesAdded,
      onboardingChoicesAdded,
      personalNotesAndNicknamesAdded,
      hiddenDirectMessagesAdded,
      matchedPreferencesPreserved,
      unsupportedPreferenceRows,
      unsupportedPreferenceKeys,
      unsupportedPersonalizationRows,
      excludedSourceRows,
      sessionsImported: 0,
      adminPrivilegesImported: 0,
    }
    out(JSON.stringify(report, null, 2))
    if (!apply) {
      out('Önizleme tamamlandı; hiçbir Duckie dosyası değiştirilmedi. Kaynağı yedekleyip aynı komutu --apply ile çalıştır.')
      return
    }

    if (dmMessagesAdded || dmRequestsAdded || serverMessagesAdded || mediaWrites.length) {
      // Encode before changing any target so a missing key aborts safely.
      var encodedDms = dmMessagesAdded ? await encodeChatSnapshot(dmSnapshot) : null
      var encodedDmRequests = dmRequestsAdded ? await encodeChatSnapshot(dmRequestSnapshot) : null
      var encodedChannels = serverMessagesAdded ? await encodeChatSnapshot(channelSnapshot.data) : null
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const backupDirectory = path.join(backupRoot, stamp)
    const manifest = { createdAt: new Date().toISOString(), source: path.basename(source), counts: report, idMap: Object.fromEntries(idMap), serverIdMap: Object.fromEntries(serverIdMap), backupDirectory }
    const targets = [
      [authPath, JSON.stringify(currentAuth, null, 2), 'utf8'],
      [invitePath, JSON.stringify(currentInvites, null, 2), 'utf8'],
      ...(customBadgesAdded ? [[customBadgesPath, JSON.stringify(customBadgeCatalog, null, 2), 'utf8']] : []),
      ...(announcementsToAdd.length ? [[announcementsPath, JSON.stringify(mergedAnnouncements, null, 2), 'utf8']] : []),
      ...(dmMessagesAdded ? [[dmPath, encodedDms, undefined]] : []),
      ...(dmRequestsAdded ? [[dmRequestsPath, encodedDmRequests, undefined]] : []),
      ...(serverMessagesAdded ? [[channelPath, encodedChannels, undefined]] : []),
      ...(mediaWrites.length ? [[mediaIndexPath, await encodeChatSnapshot(currentMediaIndex), undefined]] : []),
      [markerPath, JSON.stringify(manifest, null, 2), 'utf8'],
    ]
    await mkdir(backupDirectory, { recursive: true })
    const fileBackups = []
    for (const [index, [target]] of targets.entries()) {
      const backup = path.join(backupDirectory, `${index}-${path.basename(target)}`)
      try { await copyFile(target, backup); fileBackups.push({ target, backup, existed: true }) }
      catch (error) { if (error.code === 'ENOENT') fileBackups.push({ target, backup, existed: false }); else throw error }
    }
    const mediaBackups = []
    try {
      for (const [index, item] of mediaWrites.entries()) {
        await mkdir(path.dirname(item.target), { recursive: true })
        const backup = path.join(backupDirectory, `media-${index}-${path.basename(item.target)}`)
        try { await copyFile(item.target, backup); mediaBackups.push({ target: item.target, backup, existed: true }) }
        catch (error) { if (error.code === 'ENOENT') mediaBackups.push({ target: item.target, backup, existed: false }); else throw error }
      }
      for (const item of mediaWrites) await replaceFileAtomically(item.target, await readFile(item.staged))
      for (const [target, content, encoding] of targets) await replaceFileAtomically(target, content, encoding)
    } catch (error) {
      for (const item of [...fileBackups].reverse()) {
        try { if (item.existed) await replaceFileAtomically(item.target, await readFile(item.backup)); else await rm(item.target, { force: true }) } catch {}
      }
      for (const item of [...mediaBackups].reverse()) {
        try { if (item.existed) await replaceFileAtomically(item.target, await readFile(item.backup)); else await rm(item.target, { force: true }) } catch {}
      }
      throw error
    }
    out(`Aktarım uygulandı. Yedek: ${backupDirectory}`)
    out(`Rapor/tekrar çalıştırma kilidi: ${markerPath}`)
  } finally {
    db.close()
    if (stagingDirectory) await rm(stagingDirectory, { recursive: true, force: true }).catch(() => {})
  }
}

main().catch(error => { safeError(error); process.exitCode = 1 })
