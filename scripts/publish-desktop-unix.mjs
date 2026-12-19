#!/usr/bin/env node
// Linux ve macOS masaüstü sürümünü yayımlar (Windows'a dokunmaz).
//
//   DUCKIE_VDS_SSH=Administrator@<sunucu> node scripts/publish-desktop-unix.mjs [desktop-1.0.39]
//
// 1. GitHub sürümündeki (desktop-<sürüm>) dosyaları indirir: Duckie.dmg, Duckie.app.tar.gz, Duckie.AppImage,
//    Duckie.deb, latest-linux.yml. Linux dosyalarının sha512 değerini latest-linux.yml ile karşılaştırır.
// 2. macOS güncelleme paketini %USERPROFILE%\.duckie-desktop\unix-updater.key ile imzalar ve imzayı
//    tauri.macos.conf.json'daki açık anahtarla doğrular.
// 3. VDS'te önce eski dosyaları C:\duckie-yedek altına yedekler, sonra yalnızca şunları yazar:
//    C:\duckie\updates\desktop (macOS güncellemesi), C:\duckie\updates\linux (Linux güncellemesi),
//    C:\duckie\client\public\downloads ve C:\duckie\client\dist\downloads (site indirmeleri).
import { createHash, createPublicKey, verify } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const macConfig = JSON.parse(readFileSync(join(root, 'client/src-tauri/tauri.macos.conf.json'), 'utf8'))
const version = macConfig.version
const tag = process.argv[2] || `desktop-${version}`
const host = process.env.DUCKIE_VDS_SSH
if (!host) throw new Error('DUCKIE_VDS_SSH ortam değişkeni gerekli (ör. Administrator@sunucu).')
const sshKey = process.env.DUCKIE_VDS_KEY || join(homedir(), '.ssh', 'duckie_vds')
const keyDir = join(homedir(), '.duckie-desktop')
const base = `https://github.com/bb3131/cord-project/releases/download/${tag}`
const stage = join(tmpdir(), `duckie-${tag}`)
mkdirSync(stage, { recursive: true })

const files = ['Duckie.dmg', 'Duckie.app.tar.gz', 'Duckie.AppImage', 'Duckie.deb', 'latest-linux.yml']
for (const name of files) {
  const target = join(stage, name)
  if (existsSync(target)) continue
  const response = await fetch(`${base}/${name}`)
  if (!response.ok) throw new Error(`${name} indirilemedi: HTTP ${response.status}`)
  writeFileSync(target, Buffer.from(await response.arrayBuffer()))
  console.log('indirildi', name)
}

// Linux: electron-builder'ın yazdığı sha512 değerleri dosyalarla eşleşmeli
const yml = readFileSync(join(stage, 'latest-linux.yml'), 'utf8')
if (!yml.includes(`version: ${version}`)) throw new Error(`latest-linux.yml sürümü ${version} değil.`)
for (const name of ['Duckie.AppImage', 'Duckie.deb']) {
  const expected = new RegExp(`url: ${name.replace('.', '\\.')}\\s+sha512: (\\S+)`).exec(yml)?.[1]
  const actual = createHash('sha512').update(readFileSync(join(stage, name))).digest('base64')
  if (expected !== actual) throw new Error(`${name} sha512 latest-linux.yml ile eşleşmiyor.`)
}

// macOS: Tauri güncelleme imzası (minisign, ön-özetli Ed25519)
const archive = join(stage, 'Duckie.app.tar.gz')
execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tauri', 'signer', 'sign', '-f', join(keyDir, 'unix-updater.key'), '-p', readFileSync(join(keyDir, 'unix-updater.password'), 'utf8').trim(), archive], { cwd: join(root, 'client'), stdio: 'ignore', shell: process.platform === 'win32' })
const signature = readFileSync(`${archive}.sig`, 'utf8').trim()
const publicKeyLines = Buffer.from(macConfig.plugins.updater.pubkey, 'base64').toString('utf8').trim().split('\n')
const publicKey = Buffer.from(publicKeyLines.at(-1), 'base64')
const sigBytes = Buffer.from(Buffer.from(signature, 'base64').toString('utf8').split('\n')[1], 'base64')
if (sigBytes.subarray(0, 2).toString() !== 'ED' || !sigBytes.subarray(2, 10).equals(publicKey.subarray(2, 10))) throw new Error('İmza anahtarı tauri.macos.conf.json ile eşleşmiyor.')
const spki = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), publicKey.subarray(10)]), format: 'der', type: 'spki' })
const digest = createHash('blake2b512').update(readFileSync(archive)).digest()
if (!verify(null, digest, spki, sigBytes.subarray(10))) throw new Error('macOS güncelleme imzası doğrulanamadı.')
console.log('macOS güncelleme imzası doğrulandı')

const archiveName = `Duckie-${version}.app.tar.gz`
const manifest = {
  version,
  notes: `Duckie ${version}`,
  pub_date: new Date().toISOString(),
  platforms: Object.fromEntries(['darwin-aarch64', 'darwin-x86_64'].map(platform => [platform, { signature, url: `https://duckie.com.tr/updates/desktop/${archiveName}` }])),
}
writeFileSync(join(stage, 'latest.json'), JSON.stringify(manifest, null, 2))

// DUCKIE_SSH_DIR: ssh/scp'nin bulunduğu klasör (ör. Git for Windows: C:/Program Files/Git/usr/bin). BatchMode: soru sorup takılmaz.
const sshDir = process.env.DUCKIE_SSH_DIR || ''
const sshOptions = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=30', '-i', sshKey]
const ssh = args => execFileSync(join(sshDir, 'ssh'), [...sshOptions, host, ...args], { stdio: ['ignore', 'pipe', 'inherit'] }).toString()
const scp = (local, remote) => execFileSync(join(sshDir, 'scp'), ['-q', ...sshOptions, local, `${host}:${remote}`], { stdio: ['ignore', 'inherit', 'inherit'] })
const backup = `C:/duckie-yedek/${new Date().toISOString().slice(0, 10)}-masaustu-yayin-${version}`
ssh([`powershell -NoProfile -Command "${[
  `New-Item -ItemType Directory -Force '${backup}', 'C:/duckie/updates/desktop', 'C:/duckie/updates/linux' | Out-Null`,
  `foreach ($p in 'C:/duckie/updates/desktop', 'C:/duckie/updates/linux') { if (Get-ChildItem $p) { Copy-Item $p '${backup}' -Recurse -Force } }`,
  `Get-ChildItem C:/duckie/client/public/downloads -Include Duckie.dmg, Duckie.AppImage, Duckie.deb -Recurse | Copy-Item -Destination '${backup}'`,
].join('; ').replace(/"/g, '\\"')}"`])
scp(archive, `C:/duckie/updates/desktop/${archiveName}`)
scp(join(stage, 'latest.json'), 'C:/duckie/updates/desktop/latest.json')
for (const name of ['Duckie.AppImage', 'Duckie.deb', 'latest-linux.yml']) scp(join(stage, name), `C:/duckie/updates/linux/${name}`)
for (const name of ['Duckie.dmg', 'Duckie.AppImage', 'Duckie.deb']) {
  scp(join(stage, name), `C:/duckie/client/public/downloads/${name}`)
  scp(join(stage, name), `C:/duckie/client/dist/downloads/${name}`)
}
console.log(`yayımlandı: ${tag} (yedek: ${backup})`)
