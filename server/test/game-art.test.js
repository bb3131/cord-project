import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'

process.env.DUCKIE_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'duckie-game-art-'))
process.env.GAME_ART_MIN_INTERVAL_MS = '0'
delete process.env.STEAMGRIDDB_API_KEY

// Steam'i taklit eden yerel sunucu: appdetails (ETag/Last-Modified) ve GetItems
const upstream = { version: '100', etag: '"v100"', requests: [] }
const stub = createServer((req, res) => {
	const url = new URL(req.url, 'http://stub')
	upstream.requests.push({ path: url.pathname, inm: req.headers['if-none-match'] || '', ims: req.headers['if-modified-since'] || '' })
	if (url.pathname === '/api/appdetails') {
		if (req.headers['if-none-match'] === upstream.etag) { res.writeHead(304); return res.end() }
		const appid = url.searchParams.get('appids')
		if (appid === '999') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ 999: { success: false } })) }
		const base = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/hash${upstream.version}`
		res.writeHead(200, { 'Content-Type': 'application/json', ETag: upstream.etag, 'Last-Modified': 'Thu, 19 Nov 2026 14:00:00 GMT' })
		return res.end(JSON.stringify({ [appid]: { success: true, data: { name: 'Counter-Strike 2', header_image: `${base}/header.jpg?t=${upstream.version}`, capsule_image: `${base}/capsule_231x87.jpg?t=${upstream.version}` } } }))
	}
	if (url.pathname === '/IStoreBrowseService/GetItems/v1') {
		const { ids: [{ appid }] } = JSON.parse(url.searchParams.get('input_json'))
		res.writeHead(200, { 'Content-Type': 'application/json' })
		return res.end(JSON.stringify({ response: { store_items: [{ assets: { asset_url_format: `steam/apps/${appid}/\${FILENAME}?t=${upstream.version}`, library_capsule: `lib${upstream.version}/library_600x900.jpg`, community_icon: 'a'.repeat(40), last_modified: Number(upstream.version) } }] } }))
	}
	res.writeHead(404); res.end()
})
await new Promise(resolve => stub.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${stub.address().port}`
process.env.GAME_ART_STEAM_STORE_URL = origin
process.env.GAME_ART_STEAM_API_URL = origin
test.after(() => stub.close())

const art = await import('../src/gameArt.js')
const cacheFile = path.join(process.env.DUCKIE_DATA_DIR, 'game-art-cache.json')
const expire = () => {
	const stored = JSON.parse(readFileSync(cacheFile, 'utf8'))
	for (const entry of Object.values(stored.entries)) entry.expiresAt = Date.now() - 1
	writeFileSync(cacheFile, JSON.stringify(stored))
	art.resetGameArtForTests()
}
const appdetailsCalls = () => upstream.requests.filter(item => item.path === '/api/appdetails')

test('ilk istek resmi, sürümlü URL döndürür ve diske yazar', async () => {
	const result = await art.resolveSteamArt('730')
	assert.equal(result.headerUrl, 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/hash100/header.jpg?t=100')
	assert.equal(result.version, '100')
	assert.match(result.libraryUrl, /lib100\/library_600x900\.jpg\?t=100$/)
	await art.flushGameArtCache()
	assert.equal(JSON.parse(readFileSync(cacheFile, 'utf8')).schema, art.GAME_ART_SCHEMA)
	// Taze kayıt ağa çıkmadan döner
	const before = appdetailsCalls().length
	await art.resolveSteamArt('730')
	assert.equal(appdetailsCalls().length, before)
})

test('ETag ile yeniden doğrulama: 304 kaydı korur ve süresini uzatır', async () => {
	expire()
	const stale = await art.resolveSteamArt('730')
	assert.equal(stale.version, '100', 'bayat kayıt hemen dönmeli (stale-while-revalidate)')
	await new Promise(resolve => setTimeout(resolve, 50))
	const last = appdetailsCalls().at(-1)
	assert.equal(last.inm, '"v100"')
	assert.equal(last.ims, 'Thu, 19 Nov 2026 14:00:00 GMT')
	const before = appdetailsCalls().length
	assert.equal((await art.resolveSteamArt('730')).version, '100')
	assert.equal(appdetailsCalls().length, before, '304 sonrası kayıt tazelenmiş olmalı')
})

test('yeni zaman damgası önbelleği geçersiz kılar; bayat kayıt önce döner, sonra yenisi gelir', async () => {
	await art.flushGameArtCache()
	expire()
	upstream.version = '200'
	upstream.etag = '"v200"'
	const stale = await art.resolveSteamArt('730')
	assert.equal(stale.version, '100', 'ilk yanıt bekletmeden bayat görseli vermeli')
	await new Promise(resolve => setTimeout(resolve, 50))
	const fresh = await art.resolveSteamArt('730')
	assert.equal(fresh.version, '200')
	assert.match(fresh.headerUrl, /hash200\/header\.jpg\?t=200$/)
	assert.match(fresh.libraryUrl, /lib200\//, 'sürüm değişince kütüphane görselleri de yenilenmeli')
})

test('kayıtlı etkinlikteki eski sürümsüz Steam görseli güncel sürümle değiştirilir', async () => {
	const legacy = { type: 'game', name: 'Counter-Strike 2', coverUrl: 'https://cdn.cloudflare.steamstatic.com/steam/apps/730/header.jpg' }
	const current = art.withCurrentArt(legacy)
	assert.equal(current.steamAppId, '730')
	assert.equal(current.artVersion, '200')
	assert.match(current.coverUrl, /\?t=200$/)
})

test('şema sürümü yükselince eski kayıtlar açılışta silinir', async () => {
	writeFileSync(cacheFile, JSON.stringify({ schema: art.GAME_ART_SCHEMA - 1, entries: { 'steam:730': { art: { version: 'old' }, expiresAt: Date.now() + 1e9 } } }))
	art.resetGameArtForTests()
	await art.loadGameArtCache()
	const stored = JSON.parse(readFileSync(cacheFile, 'utf8'))
	assert.equal(stored.schema, art.GAME_ART_SCHEMA)
	assert.deepEqual(stored.entries, {})
	const before = appdetailsCalls().length
	assert.equal((await art.resolveSteamArt('730')).version, '200')
	assert.equal(appdetailsCalls().length, before + 1)
})

test('bulunamayan appid negatif önbelleğe alınır', async () => {
	assert.equal(await art.resolveSteamArt('abc'), null)
	assert.equal(await art.resolveSteamArt('999'), null)
	const before = appdetailsCalls().length
	assert.equal(await art.resolveSteamArt('999'), null)
	assert.equal(appdetailsCalls().length, before, 'bulunamayan oyun için tekrar istek atılmamalı')
	assert.equal(art.steamAppIdFrom({ coverUrl: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/570/x/header.jpg' }), '570')
})
