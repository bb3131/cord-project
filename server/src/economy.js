import { readFileSync } from 'node:fs'
import { dataFile } from './dataStorage.js'
import { replaceFileAtomically } from './filePersistence.js'

// DuckCoin ekonomisi ve 3D karakter dolabı.
// 3D dünyada geçirilen her dakika ve tamamlanan görevler DuckCoin kazandırır;
// coinler dolaptaki kıyafetleri almak için harcanır.

export const WARDROBE_SLOTS = ['hat', 'glasses', 'top', 'pants', 'shoes']

// Katalog istemcideki client/src/world3d/catalog.js ile aynı kimlikleri kullanır.
export const WARDROBE_ITEMS = [
  // Şapkalar
  { id: 'hat-none', slot: 'hat', name: 'Şapkasız', price: 0, starter: true },
  { id: 'hat-cap-red', slot: 'hat', name: 'Kırmızı Kep', price: 60 },
  { id: 'hat-cap-blue', slot: 'hat', name: 'Mavi Kep', price: 60 },
  { id: 'hat-beanie', slot: 'hat', name: 'Kar Beresi', price: 90 },
  { id: 'hat-top', slot: 'hat', name: 'Silindir Şapka', price: 220 },
  { id: 'hat-cowboy', slot: 'hat', name: 'Kovboy Şapkası', price: 180 },
  { id: 'hat-crown', slot: 'hat', name: 'Altın Taç', price: 600 },
  { id: 'hat-party', slot: 'hat', name: 'Parti Külahı', price: 120 },
  { id: 'hat-chef', slot: 'hat', name: 'Aşçı Şapkası', price: 150 },
  { id: 'hat-fisher', slot: 'hat', name: 'Balıkçı Şapkası', price: 140 },
  // Gözlükler
  { id: 'glasses-none', slot: 'glasses', name: 'Gözlüksüz', price: 0, starter: true },
  { id: 'glasses-round', slot: 'glasses', name: 'Yuvarlak Gözlük', price: 70 },
  { id: 'glasses-sun', slot: 'glasses', name: 'Güneş Gözlüğü', price: 110 },
  { id: 'glasses-heart', slot: 'glasses', name: 'Kalp Gözlük', price: 160 },
  { id: 'glasses-pixel', slot: 'glasses', name: 'Piksel Gözlük', price: 250 },
  { id: 'glasses-3d', slot: 'glasses', name: '3D Sinema Gözlüğü', price: 90 },
  // Üstler
  { id: 'top-tee-white', slot: 'top', name: 'Beyaz Tişört', price: 0, starter: true },
  { id: 'top-tee-yellow', slot: 'top', name: 'Ördek Sarısı Tişört', price: 40 },
  { id: 'top-hoodie-purple', slot: 'top', name: 'Mor Kapüşonlu', price: 140 },
  { id: 'top-hoodie-green', slot: 'top', name: 'Yeşil Kapüşonlu', price: 140 },
  { id: 'top-jacket-leather', slot: 'top', name: 'Deri Ceket', price: 320 },
  { id: 'top-tux', slot: 'top', name: 'Smokin', price: 400 },
  { id: 'top-hawaii', slot: 'top', name: 'Hawaii Gömleği', price: 200 },
  { id: 'top-jersey', slot: 'top', name: 'Forma', price: 160 },
  // Pantolonlar
  { id: 'pants-jeans', slot: 'pants', name: 'Kot Pantolon', price: 0, starter: true },
  { id: 'pants-black', slot: 'pants', name: 'Siyah Pantolon', price: 50 },
  { id: 'pants-shorts', slot: 'pants', name: 'Şort', price: 60 },
  { id: 'pants-cargo', slot: 'pants', name: 'Kargo Pantolon', price: 120 },
  { id: 'pants-plaid', slot: 'pants', name: 'Ekose Pantolon', price: 170 },
  { id: 'pants-gold', slot: 'pants', name: 'Altın Pantolon', price: 450 },
  // Ayakkabılar
  { id: 'shoes-sneakers', slot: 'shoes', name: 'Spor Ayakkabı', price: 0, starter: true },
  { id: 'shoes-boots', slot: 'shoes', name: 'Bot', price: 90 },
  { id: 'shoes-red', slot: 'shoes', name: 'Kırmızı Spor', price: 110 },
  { id: 'shoes-slippers', slot: 'shoes', name: 'Ördek Terlik', price: 150 },
  { id: 'shoes-gold', slot: 'shoes', name: 'Altın Ayakkabı', price: 380 },
]
const ITEMS_BY_ID = new Map(WARDROBE_ITEMS.map(item => [item.id, item]))
export const BODY_COLORS = ['#ffd75e', '#ffb35c', '#9be7ff', '#c8a2ff', '#8ee6a4', '#ff9eb5', '#f2f2f2', '#6b6b6b', '#c98b5a']
const STARTER_EQUIPPED = Object.fromEntries(WARDROBE_SLOTS.map(slot => [slot, WARDROBE_ITEMS.find(item => item.slot === slot && item.starter).id]))
const STARTING_COINS = 50

const storePath = dataFile('economy.json')
let store = { users: {} }
try {
  const saved = JSON.parse(readFileSync(storePath, 'utf8'))
  if (saved && typeof saved.users === 'object') store = saved
} catch (error) { if (error.code !== 'ENOENT') throw error }
let writeQueue = Promise.resolve()
let writeTimer = null
const persistSoon = () => {
  if (writeTimer) return
  writeTimer = setTimeout(() => {
    writeTimer = null
    const snapshot = JSON.stringify(store)
    writeQueue = writeQueue.catch(() => {}).then(() => replaceFileAtomically(storePath, snapshot, 'utf8'))
  }, 1500)
  writeTimer.unref?.()
}

function account(userId) {
  const id = String(userId)
  let record = store.users[id]
  if (!record) {
    record = { coins: STARTING_COINS, owned: WARDROBE_ITEMS.filter(item => item.starter).map(item => item.id), equipped: { ...STARTER_EQUIPPED }, bodyColor: BODY_COLORS[0], minutes: 0, quests: {} }
    store.users[id] = record
    persistSoon()
  }
  for (const slot of WARDROBE_SLOTS) if (!ITEMS_BY_ID.has(record.equipped?.[slot])) record.equipped = { ...record.equipped, [slot]: STARTER_EQUIPPED[slot] }
  return record
}

export function publicOutfit(userId) {
  const record = account(userId)
  return { equipped: { ...record.equipped }, bodyColor: record.bodyColor }
}

// Duckie yönetici rozetine sahip hesapların DuckCoin'i sınırsızdır.
// Rozet bilgisi auth modülünde olduğundan kontrol index.js tarafından verilir.
let unlimitedCheck = () => false
export function setUnlimitedCoinsCheck(check) { unlimitedCheck = typeof check === 'function' ? check : () => false }
export function hasUnlimitedCoins(userId) {
  try { return Boolean(unlimitedCheck(String(userId))) } catch { return false }
}

export function economySnapshot(userId) {
  const record = account(userId)
  const unlimited = hasUnlimitedCoins(userId)
  return { coins: record.coins, unlimited, owned: unlimited ? WARDROBE_ITEMS.map(item => item.id) : [...record.owned], equipped: { ...record.equipped }, bodyColor: record.bodyColor, minutes: record.minutes }
}

// Yönetici panelinden bir üyeye DuckCoin gönderme.
export const MAX_ADMIN_GRANT = 1_000_000
export function adminGrantCoins(userId, amount) {
  const value = Math.floor(Number(amount))
  if (!Number.isFinite(value) || value < 1 || value > MAX_ADMIN_GRANT) return { ok: false, message: `Miktar 1 ile ${MAX_ADMIN_GRANT.toLocaleString('tr-TR')} arasında olmalı.` }
  const record = account(userId)
  record.coins += value
  record.grants = [...(record.grants || []).slice(-19), { amount: value, at: Date.now() }]
  persistSoon()
  return { ok: true, coins: record.coins }
}

export function credit(userId, amount, reason = '') {
  const value = Math.max(0, Math.floor(Number(amount) || 0))
  if (!value) return economySnapshot(userId).coins
  const record = account(userId)
  record.coins += value
  if (reason === 'minute') record.minutes = (record.minutes || 0) + 1
  persistSoon()
  return record.coins
}

// Görev ödülü: aynı görev günde bir kez ödüllendirilir.
export function claimQuest(userId, questId, reward) {
  const record = account(userId)
  const day = new Date().toISOString().slice(0, 10)
  record.quests ||= {}
  if (record.quests[questId] === day) return { ok: false, coins: record.coins }
  record.quests[questId] = day
  record.coins += Math.max(0, Math.floor(reward))
  persistSoon()
  return { ok: true, coins: record.coins }
}

export function questsCompletedToday(userId) {
  const record = account(userId)
  const day = new Date().toISOString().slice(0, 10)
  return Object.entries(record.quests || {}).filter(([, value]) => value === day).map(([key]) => key)
}

const fail = (res, status, message) => res.status(status).json({ message })

export function getEconomy(req, res) {
  res.set('Cache-Control', 'no-store').json({ ...economySnapshot(req.authUser.id), catalog: WARDROBE_ITEMS, bodyColors: BODY_COLORS })
}

export function buyWardrobeItem(req, res) {
  const item = ITEMS_BY_ID.get(String(req.body?.itemId || ''))
  if (!item) return fail(res, 404, 'Eşya bulunamadı.')
  const record = account(req.authUser.id)
  const unlimited = hasUnlimitedCoins(req.authUser.id)
  if (record.owned.includes(item.id) && !unlimited) return fail(res, 409, 'Bu eşya zaten dolabında.')
  if (!unlimited && record.coins < item.price) return fail(res, 402, `Bu eşya için ${item.price - record.coins} DuckCoin daha gerekiyor.`)
  if (!unlimited) record.coins -= item.price
  if (!record.owned.includes(item.id)) record.owned.push(item.id)
  record.equipped[item.slot] = item.id
  persistSoon()
  req.outfitChanged = true
  res.json(economySnapshot(req.authUser.id))
}

export function equipWardrobeItem(req, res) {
  const item = ITEMS_BY_ID.get(String(req.body?.itemId || ''))
  if (!item) return fail(res, 404, 'Eşya bulunamadı.')
  const record = account(req.authUser.id)
  if (!record.owned.includes(item.id) && !hasUnlimitedCoins(req.authUser.id)) return fail(res, 403, 'Bu eşya sende yok.')
  record.equipped[item.slot] = item.id
  persistSoon()
  req.outfitChanged = true
  res.json(economySnapshot(req.authUser.id))
}

export function setBodyColor(req, res) {
  const color = String(req.body?.bodyColor || '')
  if (!BODY_COLORS.includes(color)) return fail(res, 400, 'Bu renk kullanılamıyor.')
  account(req.authUser.id).bodyColor = color
  persistSoon()
  req.outfitChanged = true
  res.json(economySnapshot(req.authUser.id))
}

// Uygulama içi satın alma: DuckCoin düşülür (sınırsız hesaplar hariç). Yetmezse false döner.
export function spendCoins(userId, amount) {
  const value = Math.max(0, Math.floor(Number(amount) || 0))
  if (!value || hasUnlimitedCoins(userId)) return { ok: true, coins: economySnapshot(userId).coins }
  const record = account(userId)
  if (record.coins < value) return { ok: false, missing: value - record.coins }
  record.coins -= value
  persistSoon()
  return { ok: true, coins: record.coins }
}
