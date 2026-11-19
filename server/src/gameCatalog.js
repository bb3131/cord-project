import { resolveSteamArt, steamAppIdFrom } from './gameArt.js'

const metadataCache = new Map()
let tokenCache = { value: '', expiresAt: 0 }
let tokenRequest = null

const normalize = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en-US').replace(/[^a-z0-9]+/g, ' ').trim()

function remember(key, value, ttlMs) {
	metadataCache.delete(key)
	metadataCache.set(key, { value, expiresAt: Date.now() + ttlMs })
	while (metadataCache.size > 300) metadataCache.delete(metadataCache.keys().next().value)
}

async function getAccessToken() {
	const clientId = process.env.IGDB_CLIENT_ID?.trim()
	const clientSecret = process.env.IGDB_CLIENT_SECRET?.trim()
	if (!clientId || !clientSecret) return null
	if (tokenCache.value && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.value
	if (!tokenRequest) {
		tokenRequest = (async () => {
			const params = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials' })
			const response = await fetch(`https://id.twitch.tv/oauth2/token?${params}`, { method: 'POST', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) })
			if (!response.ok) throw new Error(`Twitch token request returned ${response.status}`)
			const result = await response.json()
			if (typeof result.access_token !== 'string' || !Number.isFinite(result.expires_in)) throw new Error('Twitch token response was invalid')
			tokenCache = { value: result.access_token, expiresAt: Date.now() + result.expires_in * 1000 }
			return tokenCache.value
		})().finally(() => { tokenRequest = null })
	}
	return tokenRequest
}

const igdbConfigured = () => Boolean(process.env.IGDB_CLIENT_ID?.trim() && process.env.IGDB_CLIENT_SECRET?.trim())

async function lookupIgdb(query) {
	const accessToken = await getAccessToken()
	const headers = { 'Client-ID': process.env.IGDB_CLIENT_ID.trim(), Authorization: `Bearer ${accessToken}`, Accept: 'application/json', 'Content-Type': 'text/plain' }
	const response = await fetch('https://api.igdb.com/v4/games', {
		method: 'POST',
		headers,
		body: `search ${JSON.stringify(query)}; fields id,name,slug,summary,first_release_date,cover.image_id,genres.name,platforms.name; limit 10;`,
		signal: AbortSignal.timeout(12_000),
	})
	if (!response.ok) throw new Error(`IGDB returned ${response.status}`)
	const games = await response.json()
	const normalizedQuery = normalize(query)
	// Never attach a cover from a merely similar result (for example, a game
	// whose title contains "Roblox") to the detected process. If IGDB does not
	// return the exact title, leave the artwork empty instead of showing the
	// wrong game's image.
	const game = games.find(item => normalize(item.name) === normalizedQuery)
	if (!game) return null
	const imageId = game.cover?.image_id
	let logoUrl = null
	try {
		const logoResponse = await fetch('https://api.igdb.com/v4/logos', { method: 'POST', headers, body: `fields image_id,width,height; where game = ${Number(game.id)}; limit 5;`, signal: AbortSignal.timeout(8_000) })
		if (logoResponse.ok) {
			const logo = (await logoResponse.json()).find(item => typeof item.image_id === 'string' && item.image_id)
			if (logo) logoUrl = `https://images.igdb.com/igdb/image/upload/t_logo_med_2x/${encodeURIComponent(logo.image_id)}.png`
		}
	} catch (error) {
		console.warn('[IGDB] Game logo lookup failed:', error?.message || error)
	}
	return {
		id: game.id,
		name: game.name,
		slug: game.slug || null,
		summary: typeof game.summary === 'string' ? game.summary.slice(0, 600) : null,
		logoUrl,
		coverUrl: imageId ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${encodeURIComponent(imageId)}.jpg` : null,
		genres: (game.genres || []).map(item => item.name).filter(Boolean).slice(0, 8),
		platforms: (game.platforms || []).map(item => item.name).filter(Boolean).slice(0, 12),
		releaseYear: Number.isFinite(game.first_release_date) ? new Date(game.first_release_date * 1000).getUTCFullYear() : null,
		catalog: 'igdb',
	}
}

// Anahtar gerektirmeyen yedek kaynaklar: IGDB ayarlı değilse veya oyunu bulamazsa kullanılır.
async function lookupSteam(query) {
	const response = await fetch(`https://store.steampowered.com/api/storesearch/?${new URLSearchParams({ term: query, l: 'english', cc: 'US' })}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8_000) })
	if (!response.ok) throw new Error(`Steam returned ${response.status}`)
	const normalizedQuery = normalize(query)
	const item = ((await response.json()).items || []).find(entry => normalize(entry.name) === normalizedQuery && Number.isInteger(entry.id))
	if (!item) return null
	// Sürümsüz steam/apps/<id>/header.jpg yolu eski görseli verir; görsel çözücüden gelir
	return { id: `steam-${item.id}`, steamAppId: String(item.id), name: item.name, slug: null, summary: null, logoUrl: null, coverUrl: null, genres: [], platforms: [], releaseYear: null, catalog: 'steam' }
}

async function lookupWikipedia(query) {
	const params = new URLSearchParams({ action: 'query', format: 'json', redirects: '1', prop: 'pageimages|description', piprop: 'thumbnail', pithumbsize: '512', pilicense: 'any', titles: query })
	const response = await fetch(`https://en.wikipedia.org/w/api.php?${params}`, { headers: { Accept: 'application/json', 'User-Agent': 'DuckieGameCatalog/1.0 (https://duckie.com.tr)' }, signal: AbortSignal.timeout(8_000) })
	if (!response.ok) throw new Error(`Wikipedia returned ${response.status}`)
	const page = Object.values((await response.json()).query?.pages || {})[0]
	// Yalnızca oyun sayfaları: aynı adı taşıyan film ya da kişi görseli eklenmesin
	if (!page?.pageid || !/\bgames?\b|battle royale|shooter|MMO/i.test(page.description || '')) return null
	let image = page.thumbnail?.source || null
	if (!image) {
		// Sayfanın ana görseli yoksa sayfadaki oyun logosunu seç (örn. "Roblox logo.svg")
		const listParams = new URLSearchParams({ action: 'query', format: 'json', redirects: '1', generator: 'images', gimlimit: '50', prop: 'imageinfo', iiprop: 'url', iiurlwidth: '512', titles: query })
		const listResponse = await fetch(`https://en.wikipedia.org/w/api.php?${listParams}`, { headers: { Accept: 'application/json', 'User-Agent': 'DuckieGameCatalog/1.0 (https://duckie.com.tr)' }, signal: AbortSignal.timeout(8_000) })
		if (!listResponse.ok) throw new Error(`Wikipedia returned ${listResponse.status}`)
		const compactName = normalize(query).replace(/ /g, '')
		const logos = Object.values((await listResponse.json()).query?.pages || {})
			.map(file => ({ title: normalize(String(file.title || '').replace(/^File:|\.[a-z]+$/gi, '')).replace(/ /g, ''), url: file.imageinfo?.[0]?.thumburl || file.imageinfo?.[0]?.url }))
			.filter(file => file.url && file.title.startsWith(compactName) && /logo|icon/.test(file.title))
			// En sade ad güncel logodur; yıl ve renk ekleri eski sürümleri gösterir
			.sort((a, b) => a.title.length - b.title.length)
		image = logos[0]?.url || null
	}
	if (!image) return null
	return { id: `wiki-${page.pageid}`, name: query, slug: null, summary: null, logoUrl: null, coverUrl: image, genres: [], platforms: [], releaseYear: null, catalog: 'wikipedia' }
}

// Wikidata'daki resmi logo kaydı (P154). Birden çok logo varsa "tercih edilen" ya da bitiş
// tarihi olmayan (güncel) logo seçilir; böylece eski logolar yerine en güncel logo gösterilir.
async function lookupWikidata(query) {
	const params = new URLSearchParams({ action: 'wbgetentities', sites: 'enwiki', titles: query, props: 'claims|descriptions', languages: 'en', format: 'json', normalize: '1' })
	const response = await fetch(`https://www.wikidata.org/w/api.php?${params}`, { headers: { Accept: 'application/json', 'User-Agent': 'DuckieGameCatalog/1.0 (https://duckie.com.tr)' }, signal: AbortSignal.timeout(8_000) })
	if (!response.ok) throw new Error(`Wikidata returned ${response.status}`)
	const entity = Object.values((await response.json()).entities || {})[0]
	if (!entity?.claims || !/games?|battle royale|shooter|MMO|platform/i.test(entity.descriptions?.en?.value || '')) return null
	const claims = (entity.claims.P154 || []).filter(claim => claim.rank !== 'deprecated' && typeof claim.mainsnak?.datavalue?.value === 'string')
	const current = claims.find(claim => claim.rank === 'preferred') || claims.filter(claim => !claim.qualifiers?.P582).at(-1) || claims.at(-1)
	if (!current) return null
	const file = current.mainsnak.datavalue.value
	return { id: `wikidata-${entity.id}`, name: query, slug: null, summary: null, logoUrl: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=512`, coverUrl: null, genres: [], platforms: [], releaseYear: null, catalog: 'wikidata' }
}

// Oyun adını kataloglarda arar; sonuç (bulunamadı dahil) önbelleğe alınır.
export async function findGame(name) {
	const query = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) : ''
	if (!query) return null
	const key = normalize(query)
	const cached = metadataCache.get(key)
	if (cached && cached.expiresAt > Date.now()) return cached.value
	let game = null
	let failed = 0
	const attempt = async lookup => { try { return await lookup(query) } catch (error) { failed += 1; console.warn('[games] Katalog araması başarısız:', error?.message || error); return null } }
	if (igdbConfigured()) game = await attempt(lookupIgdb)
	if (!game) {
		// Güncel logo Wikidata'dan, kapak görseli Steam'den; ikisi de bulunursa birleştirilir
		const [logo, steam] = await Promise.all([attempt(lookupWikidata), attempt(lookupSteam)])
		game = logo && steam ? { ...steam, logoUrl: logo.logoUrl } : logo || steam
	}
	if (!game) game = await attempt(lookupWikipedia)
	// Kaynaklar yanıt vermediyse kısa süre sonra yeniden denensin
	remember(key, game, failed ? 5 * 60 * 1000 : game ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000)
	return game
}

// Katalog bilgisi + güncel resmi görseller. Steam appid biliniyorsa (masaüstü appmanifest_<id>.acf
// dosyasından gönderir) ad aramasına güvenmeden doğrudan Steam'in görselleri kullanılır.
export async function resolveGame({ name, steamAppId } = {}) {
	const game = name ? await findGame(name).catch(() => null) : null
	const art = await resolveSteamArt(steamAppId || game?.steamAppId).catch(() => null)
	if (!art) return game && { ...game, coverUrl: game.coverUrl || null }
	return {
		...(game || { id: `steam-${art.steamAppId}`, name: art.name || name, slug: null, summary: null, genres: [], platforms: [], releaseYear: null, catalog: 'steam' }),
		steamAppId: art.steamAppId,
		logoUrl: art.logoUrl || game?.logoUrl || null,
		coverUrl: art.headerUrl || art.capsuleUrl || game?.coverUrl || null,
		libraryUrl: art.libraryUrl,
		iconUrl: art.iconUrl,
		artVersion: art.version || null,
	}
}

export async function getGameMetadata(req, res) {
	const query = typeof req.query.name === 'string' ? req.query.name.trim() : ''
	if (!query) return res.status(400).json({ message: 'Oyun adı gerekli.' })
	res.json({ game: await resolveGame({ name: query }) })
}

// GET /api/game-art?steam=<appid>&name=<ad>
export async function getGameArt(req, res) {
	const name = text(req.query.name, 80)
	const steamAppId = /^\d{1,10}$/.test(String(req.query.steam || '')) ? String(req.query.steam) : null
	if (!name && !steamAppId) return res.status(400).json({ message: 'Oyun adı veya Steam appid gerekli.' })
	res.set('Cache-Control', 'private, max-age=300')
	res.json({ game: await resolveGame({ name, steamAppId }) })
}

const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : ''
const httpsUrl = value => typeof value === 'string' && /^https:\/\/[^\s"'<>]{4,600}$/.test(value) ? value : null

// İstemciden gelen etkinliği temizler ve görseli yoksa katalogdan tamamlar.
// Böylece oyun görseli, oynayan kişinin cihazına bağlı kalmadan herkese görünür.
export async function normalizeActivity(activity) {
	if (!activity || typeof activity !== 'object' || Array.isArray(activity)) return null
	const name = text(activity.name, 80)
	if (!name) return null
	const startedAt = Number(activity.startedAt)
	const expiresAt = Number(activity.expiresAt)
	// Yerel mağaza görseli (data:) yalnızca küçükse ve katalog görsel bulamazsa kalır
	const localLogo = typeof activity.logoUrl === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]{1,120000}$/.test(activity.logoUrl) ? activity.logoUrl : null
	const clean = {
		type: text(activity.type, 20) || 'game',
		name,
		details: text(activity.details, 120) || undefined,
		source: text(activity.source, 40) || undefined,
		gameStore: text(activity.gameStore, 40) || null,
		gameId: ['string', 'number'].includes(typeof activity.gameId) ? String(activity.gameId).slice(0, 60) : undefined,
		steamAppId: steamAppIdFrom(activity) || undefined,
		logoUrl: httpsUrl(activity.logoUrl),
		coverUrl: httpsUrl(activity.coverUrl),
		catalog: text(activity.catalog, 20) || undefined,
		summary: text(activity.summary, 600) || null,
		genres: Array.isArray(activity.genres) ? activity.genres.map(item => text(item, 40)).filter(Boolean).slice(0, 8) : [],
		platforms: Array.isArray(activity.platforms) ? activity.platforms.map(item => text(item, 40)).filter(Boolean).slice(0, 12) : [],
		releaseYear: Number.isInteger(activity.releaseYear) ? activity.releaseYear : null,
		startedAt: Number.isFinite(startedAt) ? startedAt : Date.now(),
		expiresAt: Number.isFinite(expiresAt) ? expiresAt : undefined,
	}
	// Görseller her zaman sunucunun güncel kataloğundan gelir; istemcinin eski önbelleğindeki
	// görseller kullanılmaz. Katalog bulamazsa bilgisayardaki mağaza görseli kalır.
	if (clean.type === 'game') {
		const game = await resolveGame({ name, steamAppId: clean.steamAppId }).catch(() => null)
		if (game) Object.assign(clean, { gameId: String(game.id), steamAppId: game.steamAppId || clean.steamAppId, artVersion: game.artVersion || undefined, logoUrl: game.logoUrl, coverUrl: game.coverUrl, catalog: game.catalog, summary: game.summary || clean.summary, genres: game.genres?.length ? game.genres : clean.genres, platforms: game.platforms?.length ? game.platforms : clean.platforms, releaseYear: game.releaseYear || clean.releaseYear })
		else if (!clean.logoUrl && !clean.coverUrl && localLogo) clean.logoUrl = localLogo
	}
	return clean
}
