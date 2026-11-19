// Canlı kontrol: birkaç bilinen Steam oyununun güncel resmi görsellerini çözer ve yazdırır.
// Kullanım: node tools/check-game-art.mjs [appid ...]   (ağ erişimi gerekir; anahtar gerekmez)
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

process.env.DUCKIE_DATA_DIR ||= mkdtempSync(path.join(tmpdir(), 'duckie-game-art-check-'))
const { resolveSteamArt } = await import('../server/src/gameArt.js')

const appids = process.argv.slice(2).length ? process.argv.slice(2) : ['730', '570', '1172470', '578080']
for (const appid of appids) {
	const art = await resolveSteamArt(appid)
	if (!art) { console.log(`${appid}: bulunamadı`); continue }
	console.log(`${appid} ${art.name} (sürüm t=${art.version || '-'}${art.version ? `, ${new Date(Number(art.version) * 1000).toISOString()}` : ''})`)
	for (const field of ['headerUrl', 'capsuleUrl', 'libraryUrl', 'heroUrl', 'logoUrl', 'iconUrl']) if (art[field]) console.log(`  ${field}: ${art[field]}`)
}
