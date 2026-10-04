import { createHash, createHmac, randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import nodemailer from 'nodemailer'
import QRCode from 'qrcode'

const scrypt = promisify(scryptCallback)
const storePath = process.env.AUTH_DATA_FILE
  ? path.resolve(process.env.AUTH_DATA_FILE)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/accounts.json')
const emailCodeLifetime = 10 * 60 * 1000
const challengeLifetime = 5 * 60 * 1000
const sessionLifetime = 30 * 24 * 60 * 60 * 1000
const phoneGracePeriod = 60 * 24 * 60 * 60 * 1000
const totpPeriod = 30

let database = { users: [], sessions: [], challenges: [], friendRequests: [], friendships: [] }
await loadDatabase()

async function loadDatabase() {
  try {
    database = { ...database, ...JSON.parse(await readFile(storePath, 'utf8')) }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

async function persistDatabase() {
  await mkdir(path.dirname(storePath), { recursive: true })
  const temporaryFile = `${storePath}.${process.pid}.tmp`
  await writeFile(temporaryFile, JSON.stringify(database, null, 2), 'utf8')
  await rename(temporaryFile, storePath)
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
  const actual = await passwordHash(password, user.passwordSalt)
  return equalHash(actual.hash, user.passwordHash)
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    emailVerified: user.emailVerified,
    avatarColor: user.avatarColor || '#5865f2',
    avatar: user.avatar || null,
    avatarMediaKey: user.avatarMediaKey || null,
    avatarMediaType: user.avatarMediaType || '',
    banner: user.banner || null,
    bannerMediaKey: user.bannerMediaKey || null,
    bannerMediaType: user.bannerMediaType || '',
    bio: user.bio || '',
    pronouns: user.pronouns || '',
    bannerColor: user.bannerColor || '#111113',
    customStatus: user.customStatus || '',
    status: user.status || 'online',
    statusUntil: user.statusUntil || null,
    createdAt: user.createdAt,
    phoneNumber: user.phoneNumber || null,
    mfaEnabled: Boolean(user.totpSecret),
    isAdmin: Boolean(user.isAdmin),
  }
}

function friendUser(user) {
  const { email, emailVerified, mfaEnabled, isAdmin, ...profile } = publicUser(user)
  return profile
}

export function areFriends(leftId, rightId) {
  return database.friendships.some(pair => (pair.leftId === leftId && pair.rightId === rightId) || (pair.leftId === rightId && pair.rightId === leftId))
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
  const friendIds = database.friendships.flatMap(pair => pair.leftId === userId ? [pair.rightId] : pair.rightId === userId ? [pair.leftId] : [])
  const pendingInIds = database.friendRequests.filter(request => request.toId === userId).map(request => request.fromId)
  const pendingOutIds = database.friendRequests.filter(request => request.fromId === userId).map(request => request.toId)
  const byIds = ids => ids.map(id => database.users.find(user => user.id === id)).filter(Boolean).map(friendUser)
  res.json({ friends: byIds(friendIds), pendingIn: byIds(pendingInIds), pendingOut: byIds(pendingOutIds) })
}

export async function createFriendRequest(req, res) {
  const username = String(req.body?.username || '').trim().toLowerCase()
  const target = database.users.find(user => user.username.toLowerCase() === username)
  if (!target || target.id === req.authUser.id) return res.status(404).json({ message: target ? 'Kendine arkadaşlık isteği gönderemezsin.' : 'Bu kullanıcı bulunamadı.' })
  if (areFriends(req.authUser.id, target.id)) return res.status(409).json({ message: `${target.displayName || target.username} zaten arkadaşın.` })
  const reverse = database.friendRequests.find(item => item.fromId === target.id && item.toId === req.authUser.id)
  if (reverse) {
    database.friendRequests = database.friendRequests.filter(item => item !== reverse)
    database.friendships.push({ leftId: req.authUser.id, rightId: target.id, createdAt: Date.now() })
    await persistDatabase()
    return res.json({ status: 'accepted', user: friendUser(target), message: `${target.displayName || target.username} ile artık arkadaşsınız!` })
  }
  if (database.friendRequests.some(item => item.fromId === req.authUser.id && item.toId === target.id)) return res.status(409).json({ message: 'Bu kullanıcıya zaten istek gönderdin.' })
  database.friendRequests.push({ fromId: req.authUser.id, toId: target.id, createdAt: Date.now() })
  await persistDatabase()
  res.json({ status: 'pending', user: friendUser(target), message: `${target.displayName || target.username} adlı kullanıcıya istek gönderildi.` })
}

export async function acceptFriendRequest(req, res) {
  const request = database.friendRequests.find(item => item.fromId === req.params.userId && item.toId === req.authUser.id)
  if (!request) return res.status(404).json({ message: 'Gelen arkadaşlık isteği bulunamadı.' })
  database.friendRequests = database.friendRequests.filter(item => item !== request)
  if (!areFriends(req.authUser.id, request.fromId)) database.friendships.push({ leftId: req.authUser.id, rightId: request.fromId, createdAt: Date.now() })
  await persistDatabase()
  res.json({ ok: true })
}

export async function declineFriendRequest(req, res) {
  const request = database.friendRequests.find(item => item.fromId === req.params.userId && item.toId === req.authUser.id)
  if (!request) return res.status(404).json({ message: 'Gelen arkadaşlık isteği bulunamadı.' })
  database.friendRequests = database.friendRequests.filter(item => item !== request)
  await persistDatabase()
  res.json({ ok: true })
}

export async function removeFriend(req, res) {
  database.friendships = database.friendships.filter(pair => !((pair.leftId === req.authUser.id && pair.rightId === req.params.userId) || (pair.rightId === req.authUser.id && pair.leftId === req.params.userId)))
  database.friendRequests = database.friendRequests.filter(item => !((item.fromId === req.authUser.id && item.toId === req.params.userId) || (item.toId === req.authUser.id && item.fromId === req.params.userId)))
  await persistDatabase()
  res.json({ ok: true })
}

function findUserByEmail(email) {
  const normalized = email.trim().toLowerCase()
  return database.users.find(user => user.email === normalized)
}

async function seedAdminAccount() {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase()
  const password = process.env.ADMIN_PASSWORD || ''
  if (!email || !password) return
  if (password.length < 16) throw new Error('ADMIN_PASSWORD must contain at least 16 characters.')

  const username = String(process.env.ADMIN_USERNAME || 'cord-admin').trim()
  const displayName = String(process.env.ADMIN_DISPLAY_NAME || 'Cord Admin').trim()
  const existing = findUserByEmail(email)
  if (existing) {
    existing.isAdmin = true
    existing.emailVerified = true
    await persistDatabase()
    return
  }
  if (database.users.some(user => user.username.toLowerCase() === username.toLowerCase())) {
    throw new Error('ADMIN_USERNAME is already in use by another account.')
  }

  const hashed = await passwordHash(password)
  database.users.push({
    id: randomBytes(16).toString('hex'),
    username,
    displayName,
    email,
    emailVerified: true,
    passwordSalt: hashed.salt,
    passwordHash: hashed.hash,
    createdAt: Date.now(),
    avatarColor: '#a77cff',
    status: 'online',
    phoneNumber: null,
    totpSecret: null,
    isAdmin: true,
  })
  await persistDatabase()
  console.log(`Seeded Cord admin account: ${username} (${email})`)
}

await seedAdminAccount()

async function sendEmailCode(user, code) {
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
  await transporter.sendMail({
    from: process.env.SMTP_FROM || smtpUser,
    to: user.email,
    subject: 'Cord e-posta doğrulama kodun',
    text: `Merhaba ${user.displayName}, Cord hesabını doğrulamak için kodun: ${code}. Kod 10 dakika geçerlidir.`,
  })
}

function randomCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

async function issueSession(user) {
  const token = randomBytes(32).toString('base64url')
  database.sessions = database.sessions.filter(session => session.expiresAt > Date.now())
  database.sessions.push({ tokenHash: digest(token), userId: user.id, expiresAt: Date.now() + sessionLifetime })
  await persistDatabase()
  return token
}

function newChallenge(userId, stage) {
  const token = randomBytes(32).toString('base64url')
  database.challenges = database.challenges.filter(challenge => challenge.expiresAt > Date.now())
  database.challenges.push({ tokenHash: digest(token), userId, stage, expiresAt: Date.now() + challengeLifetime })
  return token
}

function requiresPhone(user) {
  return !user.phoneNumber && Date.now() - user.createdAt >= phoneGracePeriod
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

function findChallenge(token) {
  const tokenHash = digest(token || '')
  const challenge = database.challenges.find(item => equalHash(item.tokenHash, tokenHash) && item.expiresAt > Date.now())
  return challenge
}

function phoneDeadlineResponse(user) {
  const token = newChallenge(user.id, 'phone')
  return { requiresPhone: true, challengeToken: token, message: 'Hesabını kullanmaya devam etmek için telefon numarası eklemelisin.' }
}

async function finishLogin(user) {
  if (requiresPhone(user)) return phoneDeadlineResponse(user)
  const token = await issueSession(user)
  return { token, user: publicUser(user) }
}

export async function register(req, res) {
  const { username, displayName, email, password } = req.body || {}
  const normalizedEmail = String(email || '').trim().toLowerCase()
  const cleanUsername = String(username || '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return res.status(400).json({ message: 'Geçerli bir e-posta adresi gir.' })
  if (!/^[\p{L}\p{N}_.-]{2,32}$/u.test(cleanUsername)) return res.status(400).json({ message: 'Kullanıcı adı 2-32 karakter olmalı.' })
  if (String(displayName || '').trim().length < 2 || String(displayName || '').trim().length > 32) return res.status(400).json({ message: 'Görünen ad 2-32 karakter olmalı.' })
  if (String(password || '').length < 8) return res.status(400).json({ message: 'Şifre en az 8 karakter olmalı.' })
  if (database.users.some(user => user.email === normalizedEmail)) return res.status(409).json({ message: 'Bu e-posta zaten kayıtlı.' })
  if (database.users.some(user => user.username.toLowerCase() === cleanUsername.toLowerCase())) return res.status(409).json({ message: 'Bu kullanıcı adı kullanımda.' })

  const hashed = await passwordHash(password)
  const code = randomCode()
  const now = Date.now()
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

export async function verifyEmail(req, res) {
  const user = findUserByEmail(req.body?.email || '')
  const code = String(req.body?.code || '')
  if (!user || user.emailVerified || user.verificationCodeExpiresAt < Date.now() || !equalHash(user.verificationCodeHash, digest(code))) {
    if (user) {
      user.verificationAttempts = (user.verificationAttempts || 0) + 1
      if (user.verificationAttempts >= 10) {
        database.users = database.users.filter(item => item.id !== user.id)
      }
      await persistDatabase()
    }
    return res.status(400).json({ message: 'Kod hatalı veya süresi dolmuş.' })
  }
  user.emailVerified = true
  delete user.verificationCodeHash
  delete user.verificationCodeExpiresAt
  const token = await issueSession(user)
  res.json({ token, user: publicUser(user) })
}

export async function login(req, res) {
  const user = findUserByEmail(req.body?.email || '')
  if (!user || !(await passwordMatches(String(req.body?.password || ''), user))) {
    return res.status(401).json({ message: 'E-posta veya şifre hatalı.' })
  }
  if (!user.emailVerified) return res.status(403).json({ message: 'Önce e-posta adresini doğrula.', emailNotVerified: true })
  user.loginAttempts = 0
  if (user.totpSecret) {
    const challengeToken = newChallenge(user.id, 'totp')
    await persistDatabase()
    return res.json({ requiresTotp: true, challengeToken, message: 'Authenticator kodunu gir.' })
  }
  const result = await finishLogin(user)
  await persistDatabase()
  res.json(result)
}

export async function completeLogin(req, res) {
  const challenge = findChallenge(req.body?.challengeToken)
  const user = database.users.find(item => item.id === challenge?.userId)
  if (!challenge || !user) return res.status(401).json({ message: 'Giriş isteğinin süresi doldu. Yeniden giriş yap.' })

  if (challenge.stage === 'totp') {
    if (!verifyTotp(user.totpSecret, req.body?.code)) return res.status(401).json({ message: 'Authenticator kodu hatalı.' })
    database.challenges = database.challenges.filter(item => item !== challenge)
    if (requiresPhone(user)) {
      const phoneChallenge = newChallenge(user.id, 'phone')
      await persistDatabase()
      return res.json({ requiresPhone: true, challengeToken: phoneChallenge, message: 'Hesabını kullanmaya devam etmek için telefon numarası eklemelisin.' })
    }
  } else if (challenge.stage === 'phone') {
    const phoneNumber = String(req.body?.phoneNumber || '').trim()
    const digits = phoneNumber.replace(/\D/g, '')
    if (digits.length < 7 || digits.length > 15) return res.status(400).json({ message: 'Geçerli bir telefon numarası gir.' })
    user.phoneNumber = phoneNumber
    user.phoneAddedAt = Date.now()
    database.challenges = database.challenges.filter(item => item !== challenge)
  } else {
    return res.status(400).json({ message: 'Giriş isteği geçersiz.' })
  }

  const token = await issueSession(user)
  await persistDatabase()
  res.json({ token, user: publicUser(user) })
}

export function authenticate(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '')
  const session = database.sessions.find(item => equalHash(item.tokenHash, digest(token || '')) && item.expiresAt > Date.now())
  const user = database.users.find(item => item.id === session?.userId)
  if (!session || !user) return res.status(401).json({ message: 'Oturum geçersiz veya süresi dolmuş.' })
  if (requiresPhone(user) && req.path !== '/users/@me/phone') {
    return res.status(403).json({ phoneRequired: true, message: 'Devam etmek için telefon numarası eklemelisin.' })
  }
  req.authUser = user
  req.authSession = session
  next()
}

export async function getMe(req, res) {
  res.json(publicUser(req.authUser))
}

export async function updateMe(req, res) {
  const allowedFields = ['displayName', 'avatarColor', 'avatar', 'avatarMediaKey', 'avatarMediaType', 'banner', 'bannerMediaKey', 'bannerMediaType', 'bio', 'pronouns', 'bannerColor', 'customStatus', 'status', 'statusUntil']
  for (const field of allowedFields) {
    if (req.body?.[field] !== undefined) req.authUser[field] = req.body[field]
  }
  await persistDatabase()
  res.json(publicUser(req.authUser))
}

export async function addPhoneNumber(req, res) {
  const phoneNumber = String(req.body?.phoneNumber || '').trim()
  const digits = phoneNumber.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return res.status(400).json({ message: 'Geçerli bir telefon numarası gir.' })
  req.authUser.phoneNumber = phoneNumber
  req.authUser.phoneAddedAt = Date.now()
  await persistDatabase()
  res.json({ user: publicUser(req.authUser), message: 'Telefon numarası hesaba eklendi.' })
}

export async function logout(req, res) {
  database.sessions = database.sessions.filter(session => session !== req.authSession)
  await persistDatabase()
  res.json({ ok: true })
}

export async function startTotpSetup(req, res) {
  const secret = base32Encode(randomBytes(20))
  req.authUser.totpPendingSecret = secret
  await persistDatabase()
  const label = encodeURIComponent(`Cord:${req.authUser.email}`)
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=Cord&algorithm=SHA1&digits=6&period=${totpPeriod}`
  const qrCode = await QRCode.toDataURL(uri)
  res.json({ secret, qrCode, issuer: 'Cord', account: req.authUser.email })
}

export async function enableTotp(req, res) {
  if (!req.authUser.totpPendingSecret || !verifyTotp(req.authUser.totpPendingSecret, req.body?.code)) {
    return res.status(400).json({ message: 'Kod doğrulanamadı. Authenticator kodunu tekrar kontrol et.' })
  }
  req.authUser.totpSecret = req.authUser.totpPendingSecret
  req.authUser.totpPendingSecret = null
  await persistDatabase()
  res.json({ user: publicUser(req.authUser), message: 'Çok aşamalı doğrulama açıldı.' })
}

export async function disableTotp(req, res) {
  if (!verifyTotp(req.authUser.totpSecret, req.body?.code)) return res.status(400).json({ message: 'Authenticator kodu hatalı.' })
  req.authUser.totpSecret = null
  req.authUser.totpPendingSecret = null
  await persistDatabase()
  res.json({ user: publicUser(req.authUser), message: 'Çok aşamalı doğrulama kapatıldı.' })
}
