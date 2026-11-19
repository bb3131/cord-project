// Oyun görseli çözücüsü: güncel resmi görselleri Steam'in kendi API'lerinden alır.
// Eski sürüm görsellerin sebebi sürümsüz "steam/apps/<id>/header.jpg" yolları ve
// bilgisayardaki eski Steam önbelleğiydi; burada yalnızca API'nin verdiği, ?t=<zaman>
// sürüm parametresi taşıyan hash'li yollar kullanılır.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { dataFile } from './dataStorage.js'

// Şema değişince diskteki eski kayıtlar açılışta silinir (geçiş).
export const GAME_ART_SCHEMA = 2
const TTL_MS = 24 * 60 * 60 * 1000
const MISS_TTL_MS = 60 * 60 * 1000
const FAILURE_RETRY_MS = 5 * 60 * 1000
const MAX_ENTRIES = 5000
const MAX_QUEUE_PER_HOST = 50

const env = (name, fallback) => String(process.env[name] || '').trim() || fallback
const upstream = () => ({
	store: env('GAME_ART_STEAM_STORE_URL', 'https://store.steampowered.com'),
	api: env('GAME_ART_STEAM_API_URL', 'https://api.steampowered.com'),
	assets: env('GAME_ART_STEAM_ASSET_URL', 'https://shared.akamai.steamstatic.com/store_item_assets'),
	community: env('GAME_ART_STEAM_COMMUNITY_URL', 'https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images'),
	steamGridDb: env('GAME_ART_STEAMGRIDDB_URL', 'https://www.steamgriddb.com'),
})
// Steam appdetails için bilinen sınır yaklaşık 200 istek / 5 dk; varsayılan 1,5 sn aralık bunun altında kalır.
const minIntervalMs = () => Math.max(0, Number(env('GAME_ART_MIN_INTERVAL_MS', '1500')) || 0)
const cacheFile = () => dataFile('game-art-cache.json')

let entries = new Map()
let loadPromise = null
let saveTimer = null
const inflight = new Map()

// --- Giden istekler: sunucu başına sıra, en az aralık, 429'da bekleme ---
const hosts = new Map()
function limitedFetch(url, init = {}) {
	const host = new URL(url).host
	const state = hosts.get(host) || { tail: Promise.resolve(), pending: 0, nextAt: 0 }
	hosts.set(host, state)
	if (state.pending >= MAX_QUEUE_PER_HOST) return Promise.reject(new Error(`game-art queue full for ${host}`))
	state.pending += 1
	const run = state.tail.then(async () => {
		const wait = state.nextAt - Date.now()
		if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
		try {
			const response = await fetch(url, { ...init, headers: { Accept: 'application/json', 'User-Agent': 'DuckieGameArt/1.0 (+https://duckie.com.tr)', ...init.headers }, signal: AbortSignal.timeout(10_000) })
			const retryAfter = Number(response.headers.get('retry-after'))
			state.nextAt = Date.now() + (response.status === 429 ? (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 60_000) : minIntervalMs())
			return response
		} catch (error) {
			state.nextAt = Date.now() + minIntervalMs()
			throw error
		}
	}).finally(() => { state.pending -= 1 })
	state.tail = run.catch(() => {})
	return run
}

// --- Disk önbelleği ---
export function loadGameArtCache() {
	loadPromise ||= (async () => {
		let stored = null
		try { stored = JSON.parse(await readFile(cacheFile(), 'utf8')) } catch (error) {
			if (error.code !== 'ENOENT') console.warn('[game-art] cache unreadable, starting empty:', error?.message || error)
		}
		if (stored?.schema === GAME_ART_SCHEMA && stored.entries && typeof stored.entries === 'object') {
			entries = new Map(Object.entries(stored.entries))
			return
		}
		entries = new Map()
		if (stored) await flushGameArtCache()
	})()
	return loadPromise
}

export async function flushGameArtCache() {
	clearTimeout(saveTimer)
	saveTimer = null
	const file = cacheFile()
	await mkdir(path.dirname(file), { recursive: true })
	const temporary = `${file}.${process.pid}.tmp`
	await writeFile(temporary, JSON.stringify({ schema: GAME_ART_SCHEMA, entries: Object.fromEntries(entries) }))
	await rename(temporary, file)
}

function scheduleSave() {
	if (saveTimer) return
	saveTimer = setTimeout(() => flushGameArtCache().catch(error => console.warn('[game-art] cache save failed:', error?.message || error)), 1000)
	saveTimer.unref?.()
}

function store(key, entry) {
	entries.delete(key)
	entries.set(key, entry)
	while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value)
	scheduleSave()
}

// --- Steam ---
const versionOf = url => { try { return new URL(url).searchParams.get('t') || '' } catch { return '' } }
const httpsOrNull = value => typeof value === 'string' && /^https:\/\//.test(value) ? value : null

async function steamLibraryAssets(appid) {
	const input = { ids: [{ appid: Number(appid) }], context: { language: 'english', country_code: 'US' }, data_request: { include_assets: true } }
	const response = await limitedFetch(`${upstream().api}/IStoreBrowseService/GetItems/v1?${new URLSearchParams({ input_json: JSON.stringify(input) })}`)
	if (!response.ok) return {}
	const assets = (await response.json())?.response?.store_items?.[0]?.assets
	if (!assets?.asset_url_format) return {}
	const asset = name => typeof assets[name] === 'string' && /^[\w./-]+$/.test(assets[name])
		? `${upstream().assets}/${assets.asset_url_format.replace('${FILENAME}', assets[name])}`
		: null
	return {
		libraryUrl: asset('library_capsule_2x') || asset('library_capsule'),
		heroUrl: asset('library_hero'),
		logoUrl: asset('library_logo_2x') || asset('library_logo'),
		iconUrl: /^[a-f0-9]{40}$/.test(assets.community_icon || '') ? `${upstream().community}/apps/${Number(appid)}/${assets.community_icon}.jpg` : null,
		assetVersion: String(assets.last_modified || ''),
	}
}

async function steamGridDbLogo(appid) {
	const key = process.env.STEAMGRIDDB_API_KEY?.trim()
	if (!key) return null
	try {
		const response = await limitedFetch(`${upstream().steamGridDb}/api/v2/logos/steam/${Number(appid)}`, { headers: { Authorization: `Bearer ${key}` } })
		if (!response.ok) return null
		return httpsOrNull((await response.json())?.data?.[0]?.url)
	} catch { return null }
}

async function revalidateSteam(appid, previous) {
	const key = `steam:${appid}`
	const headers = {}
	if (previous?.etag) headers['If-None-Match'] = previous.etag
	if (previous?.lastModified) headers['If-Modified-Since'] = previous.lastModified
	try {
		const response = await limitedFetch(`${upstream().store}/api/appdetails?${new URLSearchParams({ appids: appid, filters: 'basic' })}`, { headers })
		if (response.status === 304 && previous) {
			store(key, { ...previous, fetchedAt: Date.now(), expiresAt: Date.now() + TTL_MS })
			return previous.art
		}
		if (!response.ok) throw new Error(`Steam appdetails returned ${response.status}`)
		const data = (await response.json())?.[appid]
		const validators = { etag: response.headers.get('etag') || '', lastModified: response.headers.get('last-modified') || '' }
		if (!data?.success || !data.data) {
			store(key, { art: null, miss: true, ...validators, fetchedAt: Date.now(), expiresAt: Date.now() + MISS_TTL_MS })
			return null
		}
		const headerUrl = httpsOrNull(data.data.header_image)
		const version = versionOf(headerUrl)
		// Görsel sürümü değişmediyse kütüphane görsellerini yeniden istemeye gerek yok
		const extra = previous?.art && previous.version === version ? previous.art : { ...await steamLibraryAssets(appid).catch(() => ({})), gridLogoUrl: await steamGridDbLogo(appid) }
		const art = {
			source: 'steam',
			steamAppId: String(appid),
			name: typeof data.data.name === 'string' ? data.data.name.slice(0, 120) : null,
			headerUrl,
			capsuleUrl: httpsOrNull(data.data.capsule_imagev5) || httpsOrNull(data.data.capsule_image),
			libraryUrl: extra.libraryUrl || null,
			heroUrl: extra.heroUrl || null,
			logoUrl: extra.logoUrl || extra.gridLogoUrl || null,
			gridLogoUrl: extra.gridLogoUrl || null,
			iconUrl: extra.iconUrl || null,
			version,
		}
		store(key, { art, version, ...validators, fetchedAt: Date.now(), expiresAt: Date.now() + TTL_MS })
		return art
	} catch (error) {
		console.warn('[game-art] Steam lookup failed:', error?.message || error)
		// Eski kayıt varsa korunur ve kısa süre sonra yeniden denenir. Kayıt yoksa (sıra dolu, ağ hatası) yanlış bir
		// "bulunamadı" yazılmaz: yoksa sıra dolduran biri o oyunları herkes için dakikalarca görselsiz bırakırdı.
		if (previous) store(key, { ...previous, expiresAt: Date.now() + FAILURE_RETRY_MS })
		return previous?.art || null
	}
}

const validAppId = value => /^\d{1,10}$/.test(String(value ?? '')) && Number(value) > 0 ? String(Number(value)) : null

// Önbellekteki güncel görsel, ağa çıkmadan (kayıtlı etkinlikleri güncellemek için).
export function cachedSteamArt(appid) {
	const id = validAppId(appid)
	const entry = id && entries.get(`steam:${id}`)
	if (id && (!entry || entry.expiresAt <= Date.now())) void resolveSteamArt(id).catch(() => {})
	return entry?.art || null
}

// Taze kayıt hemen döner; bayat kayıt da hemen döner ve arka planda yenilenir
// (stale-while-revalidate). Kayıt yoksa ilk istek beklenir.
export async function resolveSteamArt(appid) {
	const id = validAppId(appid)
	if (!id) return null
	await loadGameArtCache()
	const key = `steam:${id}`
	const entry = entries.get(key)
	if (entry && entry.expiresAt > Date.now()) return entry.art
	if (!inflight.has(key)) inflight.set(key, revalidateSteam(id, entry?.miss ? null : entry).finally(() => inflight.delete(key)))
	return entry && !entry.miss ? entry.art : inflight.get(key)
}

// Eski sürümsüz Steam yollarından (ör. kayıtlı etkinliklerdeki .../steam/apps/730/header.jpg) appid çıkarır.
export function steamAppIdFrom(activity) {
	const direct = validAppId(activity?.steamAppId)
	if (direct) return direct
	for (const url of [activity?.coverUrl, activity?.logoUrl]) {
		const match = typeof url === 'string' && url.match(/^https:\/\/[^/]*steamstatic\.com\/(?:store_item_assets\/)?steam\/apps\/(\d{1,10})\//)
		if (match) return match[1]
	}
	return null
}

// Kayıtlı (sunucuda saklanan) etkinliklerdeki görselleri önbellekteki güncel sürümle değiştirir.
// Ağ isteğini beklemez; bayatsa arka planda yeniler, bir sonraki yanıtta güncel görsel gelir.
export function withCurrentArt(activity) {
	if (!activity || activity.type !== 'game') return activity
	const appid = steamAppIdFrom(activity)
	const art = appid && cachedSteamArt(appid)
	if (!art || (activity.artVersion === art.version && activity.coverUrl === (art.headerUrl || art.capsuleUrl))) return activity
	// Eski sürümsüz Steam logosu atılır; Steam logosu yoksa katalog (ör. Wikidata) logosu kalır
	const keptLogo = String(activity.logoUrl || '').includes('steamstatic.com') || String(activity.logoUrl || '').startsWith('data:') ? null : activity.logoUrl
	return { ...activity, steamAppId: appid, artVersion: art.version || null, coverUrl: art.headerUrl || art.capsuleUrl || null, logoUrl: art.logoUrl || keptLogo || null }
}

export function resetGameArtForTests() {
	clearTimeout(saveTimer)
	saveTimer = null
	entries = new Map()
	loadPromise = null
	inflight.clear()
	hosts.clear()
}
