#!/usr/bin/env node
// Duckie: e-postası doğrulanmış test hesaplarını hesap deposuna ekler (e2e canlı koşusu için).
// Sunucu DURDURULMUŞKEN çalıştırın: çalışan sunucu hesapları bellekte tutar ve kendi yazımıyla
// bu eklemeleri ezer.
//
// Kullanım: node scripts/seed-test-users.mjs <kullanicilar.json> [--dry-run]
//   kullanicilar.json: [{ "username", "displayName", "email", "password" }]
// Depo yolu sunucuyla aynı çözülür: .env / ortam (DUCKIE_DATA_DIR, AUTH_DATA_FILE).
// Çıktı yalnızca "eklendi: <username>", "zaten var: <username>" (ve --dry-run'da "eklenecek: ...").
// Şifre, özet veya ortam değeri hiçbir zaman yazdırılmaz.
import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const inputPath = args.find(arg => !arg.startsWith('--'))
const die = message => { console.error(message); process.exit(1) }
if (!inputPath) {
  console.error('Kullanım: node scripts/seed-test-users.mjs <kullanicilar.json> [--dry-run]')
  process.exit(2)
}

// dataStorage.js veri dizinini yazdırır; çıktı sözleşmesi gereği o satırı bastır.
const info = console.info
console.info = () => {}
const { dataDirectory, dataFile, legacyDataDirectory } = await import('../src/dataStorage.js')
const { replaceFileAtomically } = await import('../src/filePersistence.js')
console.info = info

// auth.js ile birebir aynı yol çözümü (auth.js içe aktarılamaz: yüklenince ADMIN_* ortamından
// yönetici hesabını yeniden yazar ve başka depoları da açar).
const configuredAuthFile = String(process.env.AUTH_DATA_FILE || '').trim()
const absoluteAuthFile = configuredAuthFile && path.isAbsolute(configuredAuthFile) ? path.resolve(configuredAuthFile) : ''
const authFileRelativeToLegacy = absoluteAuthFile ? path.relative(legacyDataDirectory, absoluteAuthFile) : ''
const isLegacyAuthFile = Boolean(authFileRelativeToLegacy && !authFileRelativeToLegacy.startsWith('..') && !path.isAbsolute(authFileRelativeToLegacy))
const storePath = configuredAuthFile
  ? absoluteAuthFile
    ? isLegacyAuthFile ? path.join(dataDirectory, authFileRelativeToLegacy) : absoluteAuthFile
    : path.join(dataDirectory, path.normalize(configuredAuthFile).replace(/^(?:\.\\|\.\/)?data[\\/]/i, ''))
  : dataFile('accounts.json')

// auth.js passwordHash() ile aynı: 16 bayt hex tuz (metin olarak), scrypt 64 bayt, hex.
async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  const derived = await scrypt(password, salt, 64)
  return { salt, hash: Buffer.from(derived).toString('hex') }
}

// auth.js register() doğrulamalarıyla aynı kurallar
function validate(entry, index) {
  const where = `kayıt ${index + 1}`
  if (!entry || typeof entry !== 'object') die(`${where}: nesne değil`)
  const email = String(entry.email || '').trim().toLowerCase()
  const username = String(entry.username || '').trim()
  const displayName = String(entry.displayName || username).trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) die(`${where}: e-posta geçersiz`)
  if (!/^[\p{L}\p{N}_.-]{2,32}$/u.test(username)) die(`${where}: kullanıcı adı 2-32 karakter olmalı`)
  if (displayName.length < 2 || displayName.length > 32) die(`${where}: görünen ad 2-32 karakter olmalı`)
  if (String(entry.password || '').length < 8) die(`${where}: şifre en az 8 karakter olmalı`)
  return { email, username, displayName, password: String(entry.password) }
}

// JSON hata iletisi dosyadan kesit içerebilir (şifre/özet): iletinin kendisini yazdırma.
const parseJson = (text, what) => { try { return JSON.parse(text) } catch { return die(`${what} JSON olarak çözümlenemedi`) } }

const entries = parseJson(await readFile(path.resolve(inputPath), 'utf8').catch(() => die('Girdi dosyası okunamadı')), 'Girdi dosyası')
if (!Array.isArray(entries)) die('Girdi bir dizi olmalı')
const users = entries.map(validate)

let database = { users: [], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }
// dataStorage.js yeni bir veri dizinine eski server/data içeriğini arka planda kopyalar: kopya sürerken
// dosya EBUSY olabilir ya da henüz yoktur. Bitmesini bekle; yoksa boş depoyla kopyanın üstüne yazılırdı.
const legacyStore = path.join(legacyDataDirectory, path.relative(dataDirectory, storePath))
const exists = file => readFile(file).then(() => true, () => false)
for (let attempt = 0; ; attempt++) {
  try {
    database = { ...database, ...parseJson(await readFile(storePath, 'utf8'), 'Hesap deposu') }
    break
  } catch (error) {
    const migrating = error.code === 'EBUSY' || (error.code === 'ENOENT' && storePath !== legacyStore && await exists(legacyStore))
    if (migrating && attempt < 25) { await new Promise(resolve => setTimeout(resolve, 200)); continue }
    if (error.code !== 'ENOENT') die(`Hesap deposu okunamadı (${error.code || 'hata'})`)
    break
  }
}
if (!Array.isArray(database.users)) die('Hesap deposu beklenen biçimde değil (users dizisi yok)')

let added = 0
for (const entry of users) {
  const taken = database.users.some(user => String(user.email || '').toLowerCase() === entry.email || String(user.username || '').toLowerCase() === entry.username.toLowerCase())
  if (taken) { console.log(`zaten var: ${entry.username}`); continue }
  if (dryRun) { console.log(`eklenecek: ${entry.username}`); continue }
  const hashed = await passwordHash(entry.password)
  // register() + verifyEmail() sonrası kaydın biçimi
  database.users.push({
    id: randomBytes(16).toString('hex'),
    username: entry.username,
    displayName: entry.displayName,
    email: entry.email,
    emailVerified: true,
    passwordSalt: hashed.salt,
    passwordHash: hashed.hash,
    verificationAttempts: 0,
    createdAt: Date.now(),
    avatarColor: '#5865f2',
    status: 'online',
    phoneNumber: null,
    totpSecret: null,
    totpPendingSecret: null,
    loginAttempts: 0,
  })
  added++
  console.log(`eklendi: ${entry.username}`)
}
// auth.js persistDatabase() ile aynı biçim ve atomik yazım
if (added) await replaceFileAtomically(storePath, JSON.stringify(database, null, 2), 'utf8').catch(error => die(`Hesap deposu yazılamadı (${error.code || 'hata'})`))
