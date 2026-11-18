import * as THREE from 'three'
import { toon } from './characters'

// Harita ayrıntı katmanı: her haritaya süsler, canlılar, ek engeller ve
// küçük hareketler ekler. Çok sayıda tekrar eden süs InstancedMesh ile çizilir.

const outline = new THREE.MeshBasicMaterial({ color: '#1b1430', side: THREE.BackSide })
function solid(geometry, material, { line = 0, shadow = true } = {}) {
  const object = new THREE.Mesh(geometry, material)
  object.castShadow = shadow
  object.receiveShadow = true
  if (line) { const shell = new THREE.Mesh(geometry, outline); shell.scale.setScalar(1 + line); object.add(shell) }
  return object
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d)
const cyl = (rt, rb, h, s = 16) => new THREE.CylinderGeometry(rt, rb, h, s)
const glow = color => new THREE.MeshBasicMaterial({ color })

function textPanel(text, { width = 2, height = 0.6, bg = '#6f4518', fg = '#ffe8a3', font = 40 } = {}) {
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = Math.round(512 * height / width)
  const context = canvas.getContext('2d')
  context.fillStyle = bg; context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = fg; context.font = `800 ${font * (512 / 256)}px system-ui, sans-serif`; context.textAlign = 'center'; context.textBaseline = 'middle'
  context.fillText(text, canvas.width / 2, canvas.height / 2)
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }))
}

// Tekrarlı süsleri tek çizimde yerleştir
function scatter(group, geometry, material, count, place, rand) {
  const instanced = new THREE.InstancedMesh(geometry, material, count)
  const matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3(), position = new THREE.Vector3(), euler = new THREE.Euler()
  let used = 0
  for (let attempt = 0; attempt < count * 4 && used < count; attempt++) {
    const spot = place(rand)
    if (!spot) continue
    position.set(spot.x, spot.y, spot.z)
    euler.set(spot.rx || 0, spot.ry ?? rand() * Math.PI * 2, spot.rz || 0); quaternion.setFromEuler(euler)
    const s = spot.s || 1; scale.set(s * (spot.sx || 1), s * (spot.sy || 1), s * (spot.sz || 1))
    matrix.compose(position, quaternion, scale)
    instanced.setMatrixAt(used, matrix)
    if (spot.color && instanced.setColorAt) instanced.setColorAt(used, new THREE.Color(spot.color))
    used++
  }
  instanced.count = used
  instanced.instanceMatrix.needsUpdate = true
  if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true
  instanced.receiveShadow = true
  group.add(instanced)
  return instanced
}

function cloud(rand) {
  const group = new THREE.Group()
  const material = new THREE.MeshToonMaterial({ color: '#ffffff', transparent: true, opacity: 0.94 })
  const puffs = 4 + Math.floor(rand() * 4)
  for (let index = 0; index < puffs; index++) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 + rand() * 1.6, 2), material)
    puff.position.set((index - puffs / 2) * 1.7, rand() * 0.9, (rand() - 0.5) * 1.6)
    puff.scale.y = 0.72
    group.add(puff)
  }
  return group
}
function addClouds(group, rand, { count = 10, radius = 90, height = 34 } = {}) {
  const clouds = []
  for (let index = 0; index < count; index++) {
    const item = cloud(rand)
    const angle = rand() * Math.PI * 2, r = radius * (0.6 + rand() * 0.5)
    item.position.set(Math.cos(angle) * r, height + rand() * 12, Math.sin(angle) * r)
    item.scale.setScalar(1 + rand() * 1.4)
    item.userData = { angle, r, speed: 0.004 + rand() * 0.006 }
    group.add(item); clouds.push(item)
  }
  return time => { for (const item of clouds) { const a = item.userData.angle + time * item.userData.speed; item.position.x = Math.cos(a) * item.userData.r; item.position.z = Math.sin(a) * item.userData.r } }
}

function mountainRing(group, rand, { radius = 120, count = 16, colors = ['#6c7a99', '#596886'], snow = true, centerZ = 0, arc = Math.PI * 2, start = 0 } = {}) {
  for (let index = 0; index < count; index++) {
    const angle = start + (index / count) * arc + rand() * 0.1
    const height = 22 + rand() * 30, width = 18 + rand() * 16
    const mountain = new THREE.Mesh(new THREE.ConeGeometry(width, height, 7), new THREE.MeshToonMaterial({ color: colors[index % colors.length] }))
    mountain.position.set(Math.cos(angle) * radius, height / 2 - 4, centerZ + Math.sin(angle) * radius)
    mountain.rotation.y = rand() * Math.PI
    group.add(mountain)
    if (snow) { const cap = new THREE.Mesh(new THREE.ConeGeometry(width * 0.32, height * 0.32, 7), new THREE.MeshToonMaterial({ color: '#f8f9fa' })); cap.position.set(mountain.position.x, height - 4 - height * 0.16 + 0.2, mountain.position.z); cap.rotation.y = mountain.rotation.y; group.add(cap) }
  }
}

function jumpingFish(group, rand, { count = 3, area, waterLevel = 0, color = '#ffb703' }) {
  const fish = []
  for (let index = 0; index < count; index++) {
    const body = new THREE.Group()
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), toon(color)); torso.scale.set(0.5, 0.6, 1.4); body.add(torso)
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.28, 4), toon(color)); tail.rotation.x = -Math.PI / 2; tail.position.z = -0.38; body.add(tail)
    body.visible = false
    group.add(body)
    fish.push({ body, next: rand() * 6, t: -1, from: new THREE.Vector3(), dir: new THREE.Vector3() })
  }
  return (dt, time) => {
    for (const item of fish) {
      if (item.t < 0) {
        item.next -= dt
        if (item.next <= 0) {
          item.t = 0
          item.from.set(area.x[0] + rand() * (area.x[1] - area.x[0]), waterLevel, area.z[0] + rand() * (area.z[1] - area.z[0]))
          const a = rand() * Math.PI * 2; item.dir.set(Math.cos(a), 0, Math.sin(a))
          item.body.visible = true
        }
        continue
      }
      item.t += dt / 1.1
      const t = item.t
      item.body.position.copy(item.from).addScaledVector(item.dir, t * 2.2)
      item.body.position.y = waterLevel + Math.sin(t * Math.PI) * 1.4 - 0.2
      item.body.lookAt(item.body.position.clone().add(new THREE.Vector3(item.dir.x, Math.cos(t * Math.PI) * 1.2, item.dir.z)))
      if (t >= 1) { item.t = -1; item.next = 3 + rand() * 7; item.body.visible = false }
    }
  }
}

// ======================= SİNEMA =======================
function decorateCinema(level, rand) {
  const group = new THREE.Group(); level.group.add(group)
  const topY = level.surfaceAt(0, 16)
  // Duvar aplikleri
  const sconceGlow = glow('#ffcf7a')
  for (const side of [-1, 1]) for (let z = -14; z <= 14; z += 5.6) {
    const plate = solid(cyl(0.32, 0.18, 0.5, 12, 1), toon('#d4a017', { shiny: true })); plate.rotation.z = side * Math.PI / 2; plate.position.set(side * 14.75, 6.2, z); group.add(plate)
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), sconceGlow); bulb.position.set(side * 14.5, 6.45, z); group.add(bulb)
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.2), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.12, depthWrite: false })); halo.rotation.y = -side * Math.PI / 2; halo.position.set(side * 14.92, 6.4, z); group.add(halo)
  }
  // Sahne hoparlörleri
  for (const side of [-1, 1]) {
    const speaker = solid(box(1.4, 2.4, 1), toon('#1b1b22'), { line: 0.01 }); speaker.position.set(side * 11.5, 8.6, -18.6); group.add(speaker)
    for (const [y, r] of [[0.55, 0.42], [-0.45, 0.32]]) { const cone = new THREE.Mesh(new THREE.CircleGeometry(r, 20), toon('#343440')); cone.position.set(side * 11.5, 8.6 + y, -18.09); group.add(cone); const dust = new THREE.Mesh(new THREE.CircleGeometry(r * 0.35, 16), toon('#4a4a58')); dust.position.set(side * 11.5, 8.6 + y, -18.08); group.add(dust) }
  }
  // Tavan akustik panelleri
  for (let z = -14; z <= 12; z += 4.2) for (const x of [-7.5, 0, 7.5]) { const panel = solid(box(5.2, 0.18, 2.6), toon(x === 0 ? '#2b1a3d' : '#24152f')); panel.position.set(x, 11.2, z); panel.rotation.x = 0.05; group.add(panel) }
  // Arka bölüm: atari makinesi, pençe makinesi, çöp kutuları, kadife iplik
  const arcade = new THREE.Group(); arcade.position.set(-12.6, topY, 15.6); arcade.rotation.y = Math.PI / 2
  const cabinet = solid(box(1.1, 2.2, 1), toon('#3a0ca3'), { line: 0.01 }); cabinet.position.y = 1.1; arcade.add(cabinet)
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.62), glow('#4cc9f0')); screen.position.set(0, 1.55, 0.51); screen.rotation.x = -0.15; arcade.add(screen)
  const marquee = textPanel('DUCK RUN', { width: 0.95, height: 0.28, bg: '#f72585', fg: '#ffffff', font: 46 }); marquee.position.set(0, 2.05, 0.52); arcade.add(marquee)
  const panel = solid(box(1.05, 0.12, 0.45), toon('#111111')); panel.position.set(0, 1.08, 0.62); panel.rotation.x = 0.35; arcade.add(panel)
  for (const [x, c] of [[-0.25, '#ffd60a'], [0.12, '#ef233c'], [0.3, '#06d6a0']]) { const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), toon(c)); knob.position.set(x, 1.18, 0.66); arcade.add(knob) }
  group.add(arcade)
  const claw = new THREE.Group(); claw.position.set(-12.6, topY, 12.6)
  const clawBase = solid(box(1.3, 1.1, 1.3), toon('#ff4d6d'), { line: 0.01 }); clawBase.position.y = 0.55; claw.add(clawBase)
  const glass = new THREE.Mesh(box(1.25, 1.2, 1.25), new THREE.MeshStandardMaterial({ color: '#bde0fe', transparent: true, opacity: 0.25, roughness: 0.05 })); glass.position.y = 1.7; claw.add(glass)
  const roof = solid(box(1.35, 0.25, 1.35), toon('#ff4d6d')); roof.position.y = 2.42; claw.add(roof)
  for (let index = 0; index < 9; index++) { const plush = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), toon(['#ffd60a', '#90e0ef', '#ffafcc', '#b5e48c'][index % 4])); plush.position.set(-0.4 + (index % 3) * 0.4, 1.25 + Math.floor(index / 3) * 0.12, -0.4 + Math.floor(index / 3) * 0.4); claw.add(plush) }
  const clawArm = new THREE.Group(); clawArm.position.set(0, 2.15, 0); claw.add(clawArm)
  const string = new THREE.Mesh(cyl(0.01, 0.01, 0.4, 4), toon('#adb5bd')); string.position.y = -0.2; clawArm.add(string)
  for (let index = 0; index < 3; index++) { const finger = new THREE.Mesh(box(0.03, 0.18, 0.03), toon('#adb5bd', { shiny: true })); const a = (index / 3) * Math.PI * 2; finger.position.set(Math.cos(a) * 0.07, -0.45, Math.sin(a) * 0.07); finger.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4); clawArm.add(finger) }
  group.add(claw)
  for (const [x, z] of [[9.4, 17], [-9.5, 17]]) { const bin = solid(cyl(0.32, 0.28, 0.8, 14), toon('#495057'), { line: 0.02 }); bin.position.set(x, topY + 0.4, z); group.add(bin); const lid = solid(cyl(0.34, 0.34, 0.08, 14), toon('#343a40')); lid.position.set(x, topY + 0.84, z); group.add(lid) }
  for (const x of [3.2, 6.2]) { const post = solid(cyl(0.05, 0.05, 1, 8), toon('#d4a017', { shiny: true })); post.position.set(x, topY + 0.5, 12.3); group.add(post); const knob = solid(new THREE.SphereGeometry(0.08, 10, 8), toon('#d4a017', { shiny: true })); knob.position.set(x, topY + 1.02, 12.3); group.add(knob); const foot = solid(cyl(0.18, 0.2, 0.05, 14), toon('#d4a017', { shiny: true })); foot.position.set(x, topY + 0.03, 12.3); group.add(foot) }
  const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(3.2, topY + 0.92, 12.3), new THREE.Vector3(4.7, topY + 0.6, 12.3), new THREE.Vector3(6.2, topY + 0.92, 12.3)), 12, 0.035, 6), toon('#9d0208')); group.add(rope)
  // Yere dökülmüş mısırlar
  scatter(group, new THREE.IcosahedronGeometry(0.05, 0), toon('#fff4c2'), 70, r => ({ x: 9 + r() * 6, y: topY + 0.03, z: 12.6 + r() * 4.5, s: 0.7 + r() * 0.6 }), rand)
  level.addColliders([
    { x1: -13.2, x2: -12, z1: 15, z2: 16.2, top: topY + 2.3 },
    { x1: -13.3, x2: -11.9, z1: 11.9, z2: 13.3, top: topY + 2.5 },
  ])
  return (dt, time) => {
    screen.material.color.setHSL((time * 0.05) % 1, 0.75, 0.55)
    clawArm.position.x = Math.sin(time * 0.6) * 0.35; clawArm.position.z = Math.cos(time * 0.45) * 0.35
  }
}

// ======================= KAMP ADASI =======================
function decorateCamp(level, rand) {
  const group = new THREE.Group(); level.group.add(group)
  const groundY = (x, z) => level.surfaceAt(x, z)
  const free = (x, z) => Math.hypot(x, z) > 4.6 && !(Math.abs(x) < 3 && z > 2 && z < 22) && Math.hypot(x + 8, z + 6) > 2.6 && Math.hypot(x - 7, z + 7) > 2.6 && Math.hypot(x + 10, z - 5) > 2.6
  // Çimen tutamları, çiçekler, mantarlar
  const blade = new THREE.ConeGeometry(0.06, 0.42, 3); blade.translate(0, 0.21, 0)
  scatter(group, blade, new THREE.MeshToonMaterial({ color: '#ffffff' }), 900, r => { const a = r() * Math.PI * 2, d = 2 + r() * 18; const x = Math.cos(a) * d, z = Math.sin(a) * d; if (!free(x, z)) return null; return { x, y: groundY(x, z), z, s: 0.7 + r() * 0.8, rx: (r() - 0.5) * 0.4, rz: (r() - 0.5) * 0.4, color: r() > 0.5 ? '#76c043' : '#4f9a2f' } }, rand)
  const petal = new THREE.SphereGeometry(0.09, 8, 6); petal.translate(0, 0.3, 0)
  scatter(group, petal, new THREE.MeshToonMaterial({ color: '#ffffff' }), 160, r => { const a = r() * Math.PI * 2, d = 3 + r() * 17; const x = Math.cos(a) * d, z = Math.sin(a) * d; if (!free(x, z)) return null; return { x, y: groundY(x, z), z, s: 0.8 + r() * 0.5, color: ['#ffafcc', '#ffd166', '#cdb4db', '#ffffff', '#ef476f'][Math.floor(r() * 5)] } }, rand)
  const stem = cyl(0.015, 0.015, 0.3, 4); stem.translate(0, 0.15, 0)
  scatter(group, stem, toon('#4f9a2f'), 160, r => { const a = r() * Math.PI * 2, d = 3 + r() * 17; const x = Math.cos(a) * d, z = Math.sin(a) * d; if (!free(x, z)) return null; return { x, y: groundY(x, z), z } }, rand)
  for (let index = 0; index < 14; index++) {
    const a = rand() * Math.PI * 2, d = 6 + rand() * 13, x = Math.cos(a) * d, z = Math.sin(a) * d
    if (!free(x, z)) continue
    const mushroom = new THREE.Group(); mushroom.position.set(x, groundY(x, z), z)
    const stalk = solid(cyl(0.05, 0.07, 0.22, 8), toon('#f8edeb')); stalk.position.y = 0.11; mushroom.add(stalk)
    const cap = solid(new THREE.SphereGeometry(0.16, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon('#e63946')); cap.position.y = 0.2; mushroom.add(cap)
    for (let dot = 0; dot < 4; dot++) { const spot = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), toon('#ffffff')); const da = dot * 1.6; spot.position.set(Math.cos(da) * 0.1, 0.32, Math.sin(da) * 0.1); mushroom.add(spot) }
    group.add(mushroom)
  }
  // Doğma noktasından ateşe taş yol
  scatter(group, new THREE.CylinderGeometry(0.42, 0.48, 0.08, 7), toon('#b8b8aa'), 18, r => { const t = r(); const z = 4.8 + t * 3.4 * 3; const x = Math.sin(z * 0.7) * 0.5; return { x, y: groundY(x, z) + 0.02, z, s: 0.8 + r() * 0.4 } }, rand)
  // Piknik masası
  const table = new THREE.Group(); table.position.set(11, groundY(11, 5), 5); table.rotation.y = 0.4
  const top = solid(box(2.4, 0.1, 1), toon('#bc8a5f'), { line: 0.01 }); top.position.y = 0.8; table.add(top)
  for (const side of [-1, 1]) { const bench = solid(box(2.4, 0.08, 0.35), toon('#a47148')); bench.position.set(0, 0.45, side * 0.8); table.add(bench); for (const x of [-1, 1]) { const leg = solid(box(0.08, 0.8, 0.08), toon('#7f5539')); leg.position.set(x * 1, 0.4, side * 0.35); table.add(leg) } }
  const cloth = new THREE.Mesh(box(1.1, 0.012, 0.9), toon('#ef476f')); cloth.position.y = 0.86; table.add(cloth)
  const basket = solid(cyl(0.22, 0.18, 0.25, 12), toon('#c9a66b')); basket.position.set(0.5, 0.98, 0); table.add(basket)
  group.add(table)
  // Hamak
  const hammock = new THREE.Group(); hammock.position.set(-13, groundY(-13, -3), -3); hammock.rotation.y = 0.9
  for (const x of [-1.8, 1.8]) { const post = solid(cyl(0.12, 0.14, 2.2, 8), toon('#6f4518')); post.position.set(x, 1.1, 0); hammock.add(post) }
  const sling = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1.75, 1.6, 0), new THREE.Vector3(0, 0.4, 0), new THREE.Vector3(1.75, 1.6, 0)), 20, 0.32, 8), toon('#2a9d8f')); sling.scale.z = 0.35; hammock.add(sling)
  group.add(hammock)
  // Kumsalda kano ve kürek
  const canoe = new THREE.Group(); canoe.position.set(6, groundY(6, -22.3) + 0.15, -22.3); canoe.rotation.y = 0.3
  const hullBody = solid(new THREE.SphereGeometry(0.6, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), toon('#e76f51'), { line: 0.01 }); hullBody.scale.set(0.8, 0.6, 3.4); canoe.add(hullBody)
  const paddle = solid(box(0.08, 0.04, 2.2), toon('#a47148')); paddle.position.set(0.7, -0.05, 0); paddle.rotation.y = 0.2; canoe.add(paddle)
  group.add(canoe)
  // Tabela
  const signPost = solid(cyl(0.08, 0.08, 1.8, 8), toon('#6f4518')); signPost.position.set(3.4, groundY(3.4, 8) + 0.9, 8); group.add(signPost)
  const sign = textPanel('KAMP ADASI', { width: 1.6, height: 0.45, font: 34 }); sign.position.set(3.4, groundY(3.4, 8) + 1.6, 8.06); sign.rotation.y = -0.3; group.add(sign)
  // Odun yığını ve kütük
  for (let index = 0; index < 6; index++) { const log = solid(cyl(0.16, 0.16, 1.2, 10), toon('#8d5524')); log.rotation.z = Math.PI / 2; log.position.set(-5.2 + (index % 3) * 0.02, groundY(-5.2, 2.4) + 0.16 + Math.floor(index / 3) * 0.28, 2.1 + (index % 3) * 0.33 + Math.floor(index / 3) * 0.16); group.add(log) }
  const stump = solid(cyl(0.38, 0.45, 0.5, 14), toon('#7f5539'), { line: 0.01 }); stump.position.set(-4.6, groundY(-4.6, 3.8) + 0.25, 3.8); group.add(stump)
  const axeHandle = solid(cyl(0.035, 0.035, 0.7, 6), toon('#bc8a5f')); axeHandle.position.set(-4.5, groundY(-4.6, 3.8) + 0.75, 3.8); axeHandle.rotation.z = 0.5; group.add(axeHandle)
  // Uzaktaki dağlar, bulutlar, zıplayan balıklar
  mountainRing(group, rand, { radius: 150, count: 18, colors: ['#5b4b8a', '#6d5a96'], snow: false })
  const clouds = addClouds(group, rand, { count: 12, radius: 110, height: 30 })
  const fish = jumpingFish(group, rand, { count: 4, area: { x: [-30, 30], z: [-34, -26] }, waterLevel: 0 })
  level.addColliders([
    { x1: 9.6, x2: 12.4, z1: 3.9, z2: 6.1, top: groundY(11, 5) + 0.86 },
    { x1: -5, x2: -4.2, z1: 3.4, z2: 4.2, top: groundY(-4.6, 3.8) + 0.5 },
  ])
  return (dt, time) => { clouds(time); fish(dt, time); sling.rotation.x = Math.sin(time * 0.9) * 0.08 }
}

// ======================= TEKNE TURU =======================
function decorateBoat(level, rand) {
  const boat = level.boatGroup
  const DECK = level.deckY
  if (!boat) return null
  // Can simitleri (kabin duvarında)
  for (const side of [-1, 1]) {
    const ring = solid(new THREE.TorusGeometry(0.36, 0.11, 10, 22), toon('#ff6b35'), { line: 0.02 }); ring.position.set(side * 2.05, DECK + 1.25, -3.6); ring.rotation.y = Math.PI / 2; boat.add(ring)
    for (let index = 0; index < 4; index++) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.115, 6, 4, 0.25), toon('#ffffff')); band.position.copy(ring.position); band.rotation.set(0, Math.PI / 2, index * Math.PI / 2); boat.add(band) }
  }
  // Kıç tarafında sandıklar ve halat
  const crateMaterial = toon('#b5835a')
  for (const [x, y, z, s] of [[-2, 0, -8.4, 1], [-1.05, 0, -8.5, 0.9], [-1.6, 0.95, -8.4, 0.85]]) { const crate = solid(box(0.9 * s, 0.9 * s, 0.9 * s), crateMaterial, { line: 0.01 }); crate.position.set(x, DECK + 0.45 * s + y, z); boat.add(crate); for (const dy of [-0.3, 0.3]) { const plankLine = new THREE.Mesh(box(0.92 * s, 0.05, 0.92 * s), toon('#8c5a33')); plankLine.position.set(x, DECK + 0.45 * s + y + dy * s, z); boat.add(plankLine) } }
  const coil = solid(new THREE.TorusGeometry(0.35, 0.07, 8, 20), toon('#e9d8a6')); coil.rotation.x = Math.PI / 2; coil.position.set(1.8, DECK + 0.08, -8.3); boat.add(coil)
  const coil2 = solid(new THREE.TorusGeometry(0.26, 0.07, 8, 20), toon('#e9d8a6')); coil2.rotation.x = Math.PI / 2; coil2.position.set(1.8, DECK + 0.2, -8.3); boat.add(coil2)
  // Pruvada çapa ve dürbün
  const anchor = new THREE.Group(); anchor.position.set(0, DECK + 0.1, 10.2); anchor.rotation.x = -Math.PI / 2
  anchor.add(solid(cyl(0.06, 0.06, 1, 8), toon('#495057', { shiny: true })))
  const arms = solid(new THREE.TorusGeometry(0.35, 0.06, 8, 16, Math.PI), toon('#495057', { shiny: true })); arms.rotation.z = Math.PI; arms.position.y = -0.35; anchor.add(arms)
  boat.add(anchor)
  const scope = new THREE.Group(); scope.position.set(1.6, DECK, 8.4)
  { const stand = solid(cyl(0.05, 0.05, 1.1, 8), toon('#343a40')); stand.position.y = 0.55; scope.add(stand) }
  const tube = solid(cyl(0.1, 0.07, 0.7, 12), toon('#d4a017', { shiny: true })); tube.rotation.x = Math.PI / 2 - 0.2; tube.position.set(0, 1.15, 0.1); scope.add(tube)
  boat.add(scope)
  // Direkten pruvaya ve kıça flama dizisi
  const colors = ['#ef476f', '#ffd166', '#06d6a0', '#118ab2', '#ffffff']
  const bunting = []
  for (const [from, to] of [[new THREE.Vector3(0, DECK + 6.8, 2), new THREE.Vector3(0, DECK + 1.1, 11.6)], [new THREE.Vector3(0, DECK + 6.8, 2), new THREE.Vector3(0, DECK + 2.4, -9)]]) {
    const curve = new THREE.QuadraticBezierCurve3(from, from.clone().lerp(to, 0.5).add(new THREE.Vector3(0, -0.8, 0)), to)
    boat.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.015, 4), toon('#f8f9fa')))
    for (let index = 1; index < 14; index++) {
      const point = curve.getPoint(index / 14)
      const flagShape = new THREE.Shape(); flagShape.moveTo(-0.16, 0); flagShape.lineTo(0.16, 0); flagShape.lineTo(0, -0.34); flagShape.closePath()
      const flag = new THREE.Mesh(new THREE.ShapeGeometry(flagShape), new THREE.MeshToonMaterial({ color: colors[index % colors.length], side: THREE.DoubleSide }))
      flag.position.copy(point); flag.rotation.y = Math.PI / 2; boat.add(flag); bunting.push(flag)
    }
  }
  // Soğutucu kutu
  const cooler = solid(box(0.8, 0.5, 0.5), toon('#4895ef'), { line: 0.01 }); cooler.position.set(-2.2, DECK + 0.25, 7.2); boat.add(cooler)
  const coolerLid = solid(box(0.84, 0.1, 0.54), toon('#ffffff')); coolerLid.position.set(-2.2, DECK + 0.55, 7.2); boat.add(coolerLid)
  level.addColliders([
    { x1: -2.5, x2: -0.55, z1: -8.95, z2: -7.9, top: DECK + 1.8 },
    { x1: 1.4, x2: 1.8, z1: 8.2, z2: 8.6, top: DECK + 1.4 },
    { x1: -2.6, x2: -1.8, z1: 6.95, z2: 7.45, top: DECK + 0.6 },
  ])
  // Su üstünde şamandıralar, uzakta deniz feneri, zıplayan yunuslar
  const group = level.group
  const buoys = []
  for (let index = 0; index < 8; index++) {
    const a = (index / 8) * Math.PI * 2, r = 22 + rand() * 14
    const buoy = new THREE.Group(); buoy.position.set(Math.cos(a) * r, 0, Math.sin(a) * r)
    buoy.add(solid(new THREE.SphereGeometry(0.6, 12, 10), toon(index % 2 ? '#ef233c' : '#ffd60a')))
    const pole = solid(cyl(0.06, 0.06, 1.4, 6), toon('#343a40')); pole.position.y = 0.9; buoy.add(pole)
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), glow('#fffbe6')); lamp.position.y = 1.65; buoy.add(lamp)
    group.add(buoy); buoys.push(buoy)
  }
  const lighthouse = new THREE.Group(); lighthouse.position.set(-70, 0, -40)
  const rocky = solid(new THREE.CylinderGeometry(7, 9, 3, 12), toon('#8d99ae')); rocky.position.y = 0.5; lighthouse.add(rocky)
  for (let index = 0; index < 5; index++) { const ringPart = solid(cyl(1.6 - index * 0.15, 1.75 - index * 0.15, 2.4, 16), toon(index % 2 ? '#ef233c' : '#ffffff')); ringPart.position.y = 3.2 + index * 2.4; lighthouse.add(ringPart) }
  const lamp = new THREE.Mesh(cyl(0.9, 0.9, 1.4, 12), glow('#fff3b0')); lamp.position.y = 15.8; lighthouse.add(lamp)
  const cap = solid(new THREE.ConeGeometry(1.3, 1.4, 12), toon('#1d3557')); cap.position.y = 17.2; lighthouse.add(cap)
  const beam = new THREE.Mesh(new THREE.ConeGeometry(4, 30, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#fff3b0', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide })); beam.rotation.z = Math.PI / 2; beam.position.set(15, 0, 0)
  const beamPivot = new THREE.Group(); beamPivot.position.y = 15.8; beamPivot.add(beam); lighthouse.add(beamPivot)
  group.add(lighthouse)
  const dolphins = []
  for (let index = 0; index < 3; index++) {
    const dolphin = new THREE.Group()
    const bodyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), toon('#7aa5c4')); bodyMesh.scale.set(0.6, 0.6, 2.2); dolphin.add(bodyMesh)
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 4), toon('#5d8aa8')); fin.position.set(0, 0.35, -0.1); fin.rotation.x = -0.4; dolphin.add(fin)
    const tail = new THREE.Mesh(box(0.8, 0.05, 0.3), toon('#5d8aa8')); tail.position.z = -1.15; dolphin.add(tail)
    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.4, 8), toon('#7aa5c4')); snout.rotation.x = Math.PI / 2; snout.position.z = 1.2; dolphin.add(snout)
    group.add(dolphin); dolphins.push({ dolphin, offset: index * 2.1, side: index % 2 ? 1 : -1 })
  }
  const clouds = addClouds(group, rand, { count: 14, radius: 130, height: 40 })
  return (dt, time) => {
    clouds(time)
    beamPivot.rotation.y = time * 0.8
    buoys.forEach((buoy, index) => { buoy.position.y = Math.sin(time * 1.3 + index) * 0.18; buoy.rotation.z = Math.sin(time * 1.1 + index) * 0.1 })
    bunting.forEach((flag, index) => { flag.rotation.x = Math.sin(time * 4 + index * 0.6) * 0.35 })
    for (const { dolphin, offset, side } of dolphins) {
      const t = (time * 0.45 + offset) % 4
      const along = (time * 0.12 + offset) % (Math.PI * 2)
      const radius = 9 + offset
      dolphin.position.set(Math.cos(along) * radius * side, 0, Math.sin(along) * radius + 2)
      if (t < 1) { dolphin.position.y = Math.sin(t * Math.PI) * 2.2 - 0.4; dolphin.visible = true }
      else { dolphin.position.y = -1.5; dolphin.visible = false }
      const ahead = new THREE.Vector3(Math.cos(along + 0.05 * side) * radius * side, dolphin.position.y + Math.cos(t * Math.PI) * 0.8, Math.sin(along + 0.05 * side) * radius + 2)
      dolphin.lookAt(ahead)
    }
  }
}

// ======================= BALIK TUTMA =======================
function decorateFishing(level, rand) {
  const group = new THREE.Group(); level.group.add(group)
  const LEVEL = level.water?.level ?? -0.25
  const groundY = (x, z) => level.surfaceAt(x, z)
  const onLand = (x, z) => z > 0.5 && !(Math.abs(x) < 2.6 && z < 6) && !(Math.abs(x - 9) < 3 && Math.abs(z - 7) < 2.6) && !(Math.abs(x + 5) < 1.6 && Math.abs(z - 5) < 1)
  // Çimen ve çiçekler
  const blade = new THREE.ConeGeometry(0.06, 0.4, 3); blade.translate(0, 0.2, 0)
  scatter(group, blade, new THREE.MeshToonMaterial({ color: '#ffffff' }), 1100, r => { const x = (r() - 0.5) * 56, z = 0.5 + r() * 24; if (!onLand(x, z)) return null; return { x, y: groundY(x, z), z, s: 0.7 + r() * 0.9, rx: (r() - 0.5) * 0.4, color: r() > 0.5 ? '#8bc34a' : '#689f38' } }, rand)
  const petal = new THREE.SphereGeometry(0.08, 8, 6); petal.translate(0, 0.28, 0)
  scatter(group, petal, new THREE.MeshToonMaterial({ color: '#ffffff' }), 180, r => { const x = (r() - 0.5) * 56, z = 0.8 + r() * 24; if (!onLand(x, z)) return null; return { x, y: groundY(x, z), z, color: ['#ffffff', '#ffd166', '#ff8fab', '#a0c4ff'][Math.floor(r() * 4)] } }, rand)
  // Karşı kıyıda dağlar
  mountainRing(group, rand, { radius: 95, count: 9, colors: ['#5c7d8a', '#6b8f71', '#4f6d7a'], centerZ: 0, arc: Math.PI * 0.9, start: Math.PI * 1.05 })
  // İskele ucunda soğutucu, olta kutusu, kova, fener
  const cooler = solid(box(0.7, 0.45, 0.45), toon('#e63946'), { line: 0.01 }); cooler.position.set(1.4, 0.83, -12.8); group.add(cooler)
  const coolerLid = solid(box(0.74, 0.08, 0.49), toon('#ffffff')); coolerLid.position.set(1.4, 1.09, -12.8); group.add(coolerLid)
  const tackle = solid(box(0.5, 0.28, 0.3), toon('#2a9d8f'), { line: 0.01 }); tackle.position.set(-1.4, 0.74, -11.6); group.add(tackle)
  const handle = solid(new THREE.TorusGeometry(0.1, 0.02, 6, 12, Math.PI), toon('#264653')); handle.position.set(-1.4, 0.88, -11.6); group.add(handle)
  const lanternPost = solid(cyl(0.06, 0.06, 1.6, 8), toon('#4a2f1b')); lanternPost.position.set(1.9, 1.4, -14); group.add(lanternPost)
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), glow('#ffd166')); lantern.position.set(1.9, 2.25, -14); group.add(lantern)
  // İskeleye bağlı sandal
  const rowboat = new THREE.Group(); rowboat.position.set(3.4, LEVEL + 0.1, -8)
  const hull = solid(new THREE.SphereGeometry(0.75, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), toon('#4361ee'), { line: 0.01 }); hull.scale.set(1, 0.7, 2.2); rowboat.add(hull)
  const seat = solid(box(1.2, 0.06, 0.3), toon('#bc8a5f')); seat.position.y = -0.12; rowboat.add(seat)
  for (const side of [-1, 1]) { const oar = solid(box(0.06, 0.04, 2), toon('#a47148')); oar.position.set(side * 0.8, -0.05, 0.2); oar.rotation.y = side * 0.25; rowboat.add(oar) }
  const tie = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(1.9, 0.9, -8), new THREE.Vector3(2.6, 0, -8), new THREE.Vector3(3.2, LEVEL + 0.3, -8.4)), 10, 0.02, 4), toon('#e9d8a6')); group.add(tie)
  group.add(rowboat)
  // Yüzen ördekler
  const ducks = []
  for (let index = 0; index < 4; index++) {
    const duck = new THREE.Group()
    const bodyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), toon(index === 0 ? '#ffffff' : '#a0522d')); bodyMesh.scale.set(0.8, 0.7, 1.15); duck.add(bodyMesh)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), toon(index === 0 ? '#ffffff' : '#2d6a4f')); head.position.set(0, 0.28, 0.24); duck.add(head)
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 8), toon('#ff9f1c')); beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.26, 0.42); duck.add(beak)
    const tailFeather = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 6), toon(index === 0 ? '#ffffff' : '#8d6346')); tailFeather.rotation.x = -Math.PI / 2 - 0.5; tailFeather.position.set(0, 0.12, -0.32); duck.add(tailFeather)
    group.add(duck)
    ducks.push({ duck, center: new THREE.Vector3(-8 + index * 1.2, LEVEL + 0.12, -12 - index * 0.8), radius: 2.2 + index * 0.6, speed: 0.25 + index * 0.06, offset: index * 1.3 })
  }
  // Su üstünde yusufçuklar
  const flies = []
  for (let index = 0; index < 6; index++) {
    const fly = new THREE.Group()
    const bodyMesh = new THREE.Mesh(cyl(0.02, 0.012, 0.3, 6), toon('#118ab2')); bodyMesh.rotation.x = Math.PI / 2; fly.add(bodyMesh)
    for (const side of [-1, 1]) { const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.07), new THREE.MeshBasicMaterial({ color: '#d0f4ff', transparent: true, opacity: 0.6, side: THREE.DoubleSide })); wing.rotation.x = -Math.PI / 2; wing.position.x = side * 0.15; fly.add(wing) }
    group.add(fly); flies.push({ fly, seed: rand() * 10 })
  }
  // Çit ve posta kutusu
  for (let x = -14; x <= 14; x += 2) { if (Math.abs(x) < 3) continue; const z = 13; const post = solid(box(0.12, 0.9, 0.12), toon('#bc8a5f')); post.position.set(x, groundY(x, z) + 0.45, z); group.add(post) }
  for (const side of [-1, 1]) for (const y of [0.35, 0.7]) { const rail = solid(box(11.2, 0.07, 0.05), toon('#a47148')); rail.position.set(side * 8.5, groundY(side * 8.5, 13) + y, 13); group.add(rail) }
  const mailboxPost = solid(cyl(0.06, 0.06, 1.1, 8), toon('#6f4518')); mailboxPost.position.set(3.2, groundY(3.2, 12) + 0.55, 12); group.add(mailboxPost)
  const mailbox = solid(cyl(0.2, 0.2, 0.5, 12, 1), toon('#457b9d'), { line: 0.02 }); mailbox.rotation.x = Math.PI / 2; mailbox.position.set(3.2, groundY(3.2, 12) + 1.2, 12); group.add(mailbox)
  const clouds = addClouds(group, rand, { count: 10, radius: 90, height: 30 })
  const fish = jumpingFish(group, rand, { count: 4, area: { x: [-18, 18], z: [-30, -8] }, waterLevel: LEVEL, color: '#90be6d' })
  level.addColliders([
    { x1: 1.05, x2: 1.75, z1: -13.05, z2: -12.55, top: 1.13 },
    { x1: 3, x2: 3.4, z1: 11.8, z2: 12.2, top: groundY(3.2, 12) + 1.4 },
    ...[-1, 1].map(side => ({ x1: side > 0 ? 3 : -14.2, x2: side > 0 ? 14.2 : -3, z1: 12.85, z2: 13.15, top: groundY(side * 8.5, 13) + 0.9 })),
  ])
  return (dt, time) => {
    clouds(time); fish(dt, time)
    rowboat.position.y = LEVEL + 0.1 + Math.sin(time * 1.2) * 0.05; rowboat.rotation.z = Math.sin(time * 0.9) * 0.05
    for (const item of ducks) {
      const a = time * item.speed + item.offset
      item.duck.position.set(item.center.x + Math.cos(a) * item.radius, item.center.y + Math.sin(time * 2 + item.offset) * 0.02, item.center.z + Math.sin(a) * item.radius)
      item.duck.rotation.y = -a
    }
    for (const { fly, seed } of flies) {
      const t = time * 0.7 + seed
      fly.position.set(Math.sin(t * 1.3) * 6 + Math.sin(seed) * 6, LEVEL + 0.8 + Math.sin(t * 3) * 0.3, -6 - Math.abs(Math.cos(t * 0.9)) * 8 - seed)
      fly.rotation.y = t * 2
      fly.children[1].rotation.z = Math.sin(time * 60) * 0.5; fly.children[2].rotation.z = -Math.sin(time * 60) * 0.5
    }
    lantern.material.color.setHSL(0.12, 1, 0.6 + Math.sin(time * 5) * 0.05)
  }
}

export function decorateMap(id, level, rand) {
  if (id === 'camp') return decorateCamp(level, rand)
  if (id === 'boat') return decorateBoat(level, rand)
  if (id === 'fishing') return decorateFishing(level, rand)
  return decorateCinema(level, rand)
}
