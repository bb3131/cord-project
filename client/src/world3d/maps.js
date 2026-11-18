import * as THREE from 'three'
import { toon } from './characters'
import { decorateMap } from './mapDetails'

// Haritalar: geometri, ışık, çarpışma (zemin yüksekliği + engel kutuları),
// oturma yerleri ve haritaya özel etkileşim noktaları.

// Harita herkes için aynı görünsün diye rastgelelik haritaya göre sabit tohumludur.
let seed = 1
function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }

const outline = new THREE.MeshBasicMaterial({ color: '#1b1430', side: THREE.BackSide })
function solid(geometry, material, { line = 0, shadow = true } = {}) {
  const object = new THREE.Mesh(geometry, material)
  object.castShadow = shadow
  object.receiveShadow = true
  if (line) { const shell = new THREE.Mesh(geometry, outline); shell.scale.setScalar(1 + line); object.add(shell) }
  return object
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d)
const cyl = (rt, rb, h, s = 20) => new THREE.CylinderGeometry(rt, rb, h, s)
const glow = color => new THREE.MeshBasicMaterial({ color })

function canvasTexture(width, height, draw, { repeat = null } = {}) {
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  draw(canvas.getContext('2d'), width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  if (repeat) { texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(repeat[0], repeat[1]) }
  return texture
}

// Çarpışma: taban fonksiyonu + üzerine çıkılabilen/engelleyen kutular.
function physics({ base, boxes = [], bounds, water = null }) {
  const STEP = 0.45
  const inside = (b, x, z, pad) => x > b.x1 - pad && x < b.x2 + pad && z > b.z1 - pad && z < b.z2 + pad
  return {
    water,
    // Ayrıntı katmanındaki engelleri (masa, dolap, sandık) sonradan ekle.
    addColliders(list) { for (const item of list) boxes.push(item) },
    // Ayakların bulunabileceği en yüksek zemin (yalnızca adım yüksekliğinde çıkılabilenler).
    groundAt(x, z, feetY = Infinity) {
      let ground = base(x, z)
      for (const b of boxes) if (inside(b, x, z, 0) && b.top <= feetY + STEP && b.top > ground) ground = b.top
      return ground
    },
    // Eşyalar için: o noktadaki en üst yüzey.
    surfaceAt(x, z) {
      let ground = base(x, z)
      for (const b of boxes) if (inside(b, x, z, 0) && b.top > ground) ground = b.top
      return ground
    },
    blocked(x, z, feetY, radius = 0.32) {
      for (const b of boxes) if (b.solid !== false && inside(b, x, z, radius) && b.top > feetY + STEP && (b.bottom ?? -Infinity) < feetY + 1.6) return true
      return !bounds(x, z)
    },
  }
}

// ======================= SİNEMA =======================
function buildCinema() {
  const group = new THREE.Group()
  const W = 30, FRONT = -20, BACK = 18, TIER = 0.38, ROW = 2.3, ROWS = 8, FIRST = -11.2
  const tierAt = z => z < FIRST ? 0 : Math.min(ROWS, Math.floor((z - FIRST) / ROW) + 1)
  const base = (x, z) => tierAt(z) * TIER
  const boxes = []

  // Halı
  const carpet = canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#3b0d1d'; c.fillRect(0, 0, w, h)
    c.strokeStyle = '#5c1a2e'; c.lineWidth = 6
    for (let i = -w; i < w * 2; i += 64) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + h, h); c.stroke(); c.beginPath(); c.moveTo(i + h, 0); c.lineTo(i, h); c.stroke() }
    c.fillStyle = '#d4a017'; for (let x = 32; x < w; x += 64) for (let y = 32; y < h; y += 64) { c.beginPath(); c.arc(x, y, 5, 0, Math.PI * 2); c.fill() }
  }, { repeat: [10, 3] })
  const carpetMaterial = new THREE.MeshToonMaterial({ map: carpet })
  const frontFloor = solid(box(W, 0.2, FIRST - FRONT), carpetMaterial, { shadow: false }); frontFloor.position.set(0, -0.1, (FRONT + FIRST) / 2); group.add(frontFloor)
  // Kademeler
  const stepEdge = glow('#ffcf6e')
  for (let k = 1; k <= ROWS; k++) {
    const z1 = FIRST + (k - 1) * ROW, z2 = k === ROWS ? BACK : FIRST + k * ROW
    const tier = solid(box(W, k * TIER, z2 - z1), carpetMaterial, { shadow: false }); tier.position.set(0, (k * TIER) / 2, (z1 + z2) / 2); group.add(tier)
    for (const x of [-1.05, 1.05]) { const led = new THREE.Mesh(box(0.05, 0.03, 0.9), stepEdge); led.position.set(x, k * TIER + 0.02, z1 + 0.5); group.add(led) }
  }

  // Duvarlar ve tavan
  const wallMaterial = toon('#241431')
  const panelMaterial = toon('#3a1f4f')
  for (const side of [-1, 1]) {
    const wall = solid(box(0.4, 12, BACK - FRONT), wallMaterial, { shadow: false }); wall.position.set(side * (W / 2 + 0.2), 6, (FRONT + BACK) / 2); group.add(wall)
    for (let z = FRONT + 3; z < BACK - 1; z += 3.2) {
      const panel = solid(box(0.12, 3.6, 2.6), panelMaterial); panel.position.set(side * (W / 2 - 0.05), 4.8, z); group.add(panel)
      const sconce = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), glow('#ffd28a')); sconce.rotation.x = Math.PI; sconce.position.set(side * (W / 2 - 0.15), 7.2, z); group.add(sconce)
    }
  }
  const backWall = solid(box(W, 12, 0.4), wallMaterial, { shadow: false }); backWall.position.set(0, 6, BACK + 0.2); group.add(backWall)
  const frontWall = solid(box(W, 14, 0.4), toon('#120a1a'), { shadow: false }); frontWall.position.set(0, 7, FRONT - 0.2); group.add(frontWall)
  const ceiling = new THREE.Mesh(box(W, 0.3, BACK - FRONT), toon('#120a1a')); ceiling.position.set(0, 12, (FRONT + BACK) / 2); group.add(ceiling)
  const stars = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 6, 4), glow('#fff4d6'), 220)
  const matrix = new THREE.Matrix4()
  for (let i = 0; i < 220; i++) { matrix.setPosition((rand() - 0.5) * (W - 1), 11.8, FRONT + rand() * (BACK - FRONT)); stars.setMatrixAt(i, matrix) }
  group.add(stars)

  // Sahne, perde, kadife perdeler
  const stage = solid(box(W - 2, 0.6, 3.6), toon('#1b1022')); stage.position.set(0, 0.3, FRONT + 1.8); group.add(stage)
  boxes.push({ x1: -W / 2 + 1, x2: W / 2 - 1, z1: FRONT, z2: FRONT + 3.6, top: 0.6 })
  const stageLip = new THREE.Mesh(box(W - 2, 0.05, 0.08), glow('#ffcf6e')); stageLip.position.set(0, 0.6, FRONT + 3.6); group.add(stageLip)
  const frame = solid(box(23.4, 10.4, 0.3), toon('#0b0b10')); frame.position.set(0, 6.4, FRONT + 0.15); group.add(frame)
  const screenPlaceholder = canvasTexture(1024, 432, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#1b1530'); g.addColorStop(1, '#0d0b18'); c.fillStyle = g; c.fillRect(0, 0, w, h)
    c.fillStyle = '#ffd75e'; c.font = '700 96px "DM Sans", system-ui'; c.textAlign = 'center'; c.fillText('DUCKIE SİNEMA', w / 2, h / 2 - 10)
    c.fillStyle = '#c9c3e6'; c.font = '500 34px "DM Sans", system-ui'; c.fillText('Ses kanalında yayın açıldığında burada görünür', w / 2, h / 2 + 60)
  })
  const screenMaterial = new THREE.MeshBasicMaterial({ map: screenPlaceholder, toneMapped: false })
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(22.4, 9.45), screenMaterial)
  screen.position.set(0, 6.4, FRONT + 0.32); group.add(screen)
  const curtainMaterial = toon('#8d0f24')
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const fold = solid(cyl(0.32, 0.36, 11.5, 10), curtainMaterial); fold.position.set(side * (11.9 + i * 0.36), 5.9, FRONT + 0.7 + (i % 2) * 0.12); group.add(fold)
    }
    const tie = solid(new THREE.TorusGeometry(0.5, 0.08, 8, 16), toon('#d4a017')); tie.position.set(side * 12.6, 4.2, FRONT + 1); tie.rotation.y = Math.PI / 2; group.add(tie)
  }
  const valance = solid(box(W, 1.2, 0.6), curtainMaterial); valance.position.set(0, 11.6, FRONT + 0.6); group.add(valance)
  for (let x = -14; x <= 14; x += 0.8) { const tassel = solid(new THREE.ConeGeometry(0.1, 0.35, 6), toon('#d4a017')); tassel.position.set(x, 10.85, FRONT + 0.92); tassel.rotation.x = Math.PI; group.add(tassel) }

  // Koltuklar (instanced)
  const seats = []
  const seatXs = []
  for (let x = -12.6; x <= 12.6; x += 1.15) if (Math.abs(x) > 1.4) seatXs.push(x)
  const count = seatXs.length * ROWS
  const cushionMesh = new THREE.InstancedMesh(box(0.85, 0.22, 0.75), toon('#b5122e'), count)
  const backMesh = new THREE.InstancedMesh(box(0.85, 0.95, 0.18), toon('#b5122e'), count)
  const armMesh = new THREE.InstancedMesh(box(0.12, 0.45, 0.75), toon('#2a1630'), count * 2)
  const cupMesh = new THREE.InstancedMesh(cyl(0.07, 0.06, 0.08, 10), toon('#d4a017'), count)
  for (const mesh of [cushionMesh, backMesh, armMesh, cupMesh]) { mesh.castShadow = true; mesh.receiveShadow = true }
  let index = 0, armIndex = 0
  for (let row = 0; row < ROWS; row++) {
    const zRow = FIRST + row * ROW + 1.2, y = (row + 1) * TIER
    for (const x of seatXs) {
      matrix.makeTranslation(x, y + 0.45, zRow); cushionMesh.setMatrixAt(index, matrix)
      matrix.makeTranslation(x, y + 0.95, zRow + 0.42); backMesh.setMatrixAt(index, matrix)
      for (const side of [-1, 1]) { matrix.makeTranslation(x + side * 0.48, y + 0.6, zRow); armMesh.setMatrixAt(armIndex++, matrix) }
      matrix.makeTranslation(x + 0.48, y + 0.86, zRow - 0.25); cupMesh.setMatrixAt(index, matrix)
      seats.push({ p: [x, y + 0.12, zRow - 0.05], r: Math.PI })
      index++
    }
  }
  group.add(cushionMesh, backMesh, armMesh, cupMesh)

  // Projektör odası ve ışık huzmesi
  const topY = ROWS * TIER
  const booth = solid(box(6, 3, 2), toon('#1b1022')); booth.position.set(0, topY + 7.5, BACK - 0.6); group.add(booth)
  const boothWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.8), glow('#fff2c4')); boothWindow.position.set(0, topY + 7.5, BACK - 1.62); boothWindow.rotation.y = Math.PI; group.add(boothWindow)
  const beamLength = BACK - FRONT - 1
  const beam = new THREE.Mesh(new THREE.ConeGeometry(5.2, beamLength, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#fff3d6', transparent: true, opacity: 0.055, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }))
  beam.rotation.x = -Math.PI / 2 - Math.atan2(topY + 7.5 - 6.4, beamLength)
  beam.position.set(0, (topY + 7.5 + 6.4) / 2, (BACK - 1.6 + FRONT) / 2); group.add(beam)
  const dustGeometry = new THREE.BufferGeometry()
  const dust = new Float32Array(400 * 3)
  for (let i = 0; i < 400; i++) { const t = rand(); dust[i * 3] = (rand() - 0.5) * 9 * t; dust[i * 3 + 1] = 6.4 + (topY + 1.1) * (1 - t) + (rand() - 0.5) * 4 * t; dust[i * 3 + 2] = FRONT + 1 + (beamLength) * (1 - t) }
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dust, 3))
  const dustPoints = new THREE.Points(dustGeometry, new THREE.PointsMaterial({ color: '#fff3d6', size: 0.05, transparent: true, opacity: 0.6, depthWrite: false }))
  group.add(dustPoints)

  // Çıkış tabelaları
  const exitTexture = canvasTexture(256, 96, (c, w, h) => { c.fillStyle = '#0b3d1f'; c.fillRect(0, 0, w, h); c.fillStyle = '#4dff88'; c.font = '700 52px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ÇIKIŞ', w / 2, h / 2) })
  for (const side of [-1, 1]) { const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.45), new THREE.MeshBasicMaterial({ map: exitTexture, toneMapped: false })); sign.position.set(side * (W / 2 - 0.02), 3.4 + topY, BACK - 3); sign.rotation.y = -side * Math.PI / 2; group.add(sign) }

  // Afişler
  const posters = [['ÖRDEK GECESİ', '#ff6b6b', '#2b0f3a'], ['VAK VAK 2', '#ffd166', '#0f2a3a'], ['GÖLÜN SIRRI', '#06d6a0', '#102a20'], ['UZAY ÖRDEĞİ', '#a78bfa', '#140f2e']]
  posters.forEach(([title, accent, bg], i) => {
    const texture = canvasTexture(256, 384, (c, w, h) => {
      c.fillStyle = bg; c.fillRect(0, 0, w, h)
      c.fillStyle = accent; c.beginPath(); c.arc(w / 2, h * 0.42, 80, 0, Math.PI * 2); c.fill()
      c.fillStyle = '#ff9f1c'; c.beginPath(); c.ellipse(w / 2 + 50, h * 0.45, 40, 16, 0, 0, Math.PI * 2); c.fill()
      c.fillStyle = '#fff'; c.beginPath(); c.arc(w / 2 + 20, h * 0.37, 16, 0, Math.PI * 2); c.fill(); c.fillStyle = '#111'; c.beginPath(); c.arc(w / 2 + 24, h * 0.37, 7, 0, Math.PI * 2); c.fill()
      c.fillStyle = '#fff'; c.font = '800 34px system-ui'; c.textAlign = 'center'; c.fillText(title, w / 2, h * 0.8)
      c.fillStyle = accent; c.font = '600 18px system-ui'; c.fillText('YAKINDA · DUCKIE', w / 2, h * 0.88)
      c.strokeStyle = '#d4a017'; c.lineWidth = 10; c.strokeRect(5, 5, w - 10, h - 10)
    })
    const side = i % 2 ? 1 : -1
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.7), new THREE.MeshBasicMaterial({ map: texture }))
    poster.position.set(side * (W / 2 - 0.03), topY + 2.2, 9 + Math.floor(i / 2) * 4); poster.rotation.y = -side * Math.PI / 2; group.add(poster)
  })

  // Büfe (arka sağ, en üst kademe)
  const counter = solid(box(4, 1, 3.4), toon('#5c2a12'), { line: 0.01 }); counter.position.set(12.2, topY + 0.5, 14.9); group.add(counter)
  const counterTop = solid(box(4.2, 0.08, 3.6), toon('#d4a017')); counterTop.position.set(12.2, topY + 1.02, 14.9); group.add(counterTop)
  boxes.push({ x1: 10.2, x2: 14.2, z1: 13.2, z2: 16.6, top: topY + 1.06 })
  const machine = new THREE.Group(); machine.position.set(13.6, topY + 1.06, 16.9)
  machine.add(solid(box(1.2, 0.4, 0.8), toon('#c1121f')))
  const glass = new THREE.Mesh(box(1.1, 1.1, 0.7), new THREE.MeshPhysicalMaterial({ color: '#fff7e0', transparent: true, opacity: 0.25, roughness: 0.1 })); glass.position.y = 0.75; machine.add(glass)
  for (let i = 0; i < 40; i++) { const kernel = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), toon('#fff4c2')); kernel.position.set((rand() - 0.5) * 0.9, 0.3 + rand() * 0.4, (rand() - 0.5) * 0.5); machine.add(kernel) }
  const roof = solid(box(1.3, 0.25, 0.9), toon('#c1121f')); roof.position.y = 1.42; machine.add(roof)
  group.add(machine)
  const menu = canvasTexture(512, 256, (c, w, h) => {
    c.fillStyle = '#1a0f24'; c.fillRect(0, 0, w, h); c.strokeStyle = '#ffd166'; c.lineWidth = 8; c.strokeRect(6, 6, w - 12, h - 12)
    c.fillStyle = '#ffd166'; c.font = '800 40px system-ui'; c.fillText('BÜFE', 24, 56)
    c.fillStyle = '#fff'; c.font = '500 28px system-ui'
    ;['Patlamış mısır ......... 5 DC', 'Gazoz .................... 3 DC', 'Ördek şekeri ........... 2 DC'].forEach((line, i) => c.fillText(line, 24, 110 + i * 44))
  })
  const menuBoard = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), new THREE.MeshBasicMaterial({ map: menu, toneMapped: false })); menuBoard.position.set(12.2, topY + 3.4, BACK - 0.02); menuBoard.rotation.y = Math.PI; group.add(menuBoard)

  // Işıklar
  const lights = new THREE.Group()
  lights.add(new THREE.HemisphereLight('#8a78bf', '#2a1830', 1.15))
  lights.add(new THREE.AmbientLight('#4a3a66', 0.6))
  const key = new THREE.DirectionalLight('#ffe7c2', 0.7); key.position.set(-8, 16, 10); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, far: 60 }); lights.add(key)
  const screenLight = new THREE.PointLight('#9fb4ff', 18, 30, 1.6); screenLight.position.set(0, 6, FRONT + 4); lights.add(screenLight)
  for (const side of [-1, 1]) { const wallLight = new THREE.PointLight('#ffbf69', 6, 14, 1.8); wallLight.position.set(side * 12, 7, 2); lights.add(wallLight) }
  group.add(lights)

  const world = physics({ base, boxes, bounds: (x, z) => Math.abs(x) < W / 2 - 0.4 && z > FRONT + 0.6 && z < BACK - 0.5 })
  return {
    group, ...world, seats,
    background: '#0b0812', fog: null,
    screen: { mesh: screen, placeholder: screenPlaceholder, light: screenLight },
    near: { watch: p => p[2] > FIRST && p[2] < BACK - 2 },
    update(dt, time) { dustPoints.rotation.z = Math.sin(time * 0.05) * 0.02; screenLight.intensity = 16 + Math.sin(time * 3) * 2 },
  }
}

// ======================= SU (ortak) =======================
function waterPlane(size, color = '#2a9df4', segments = 96) {
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments)
  geometry.rotateX(-Math.PI / 2)
  const material = new THREE.MeshPhongMaterial({ color, transparent: true, opacity: 0.86, shininess: 90, specular: '#d7f3ff', flatShading: true })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.receiveShadow = true
  const base = geometry.attributes.position.array.slice()
  return {
    mesh,
    update(time, level = 0) {
      const position = geometry.attributes.position
      for (let i = 0; i < position.count; i++) {
        const x = base[i * 3], z = base[i * 3 + 2]
        position.array[i * 3 + 1] = level + Math.sin(x * 0.35 + time * 1.4) * 0.12 + Math.cos(z * 0.3 + time * 1.1) * 0.1
      }
      position.needsUpdate = true
      geometry.computeVertexNormals()
    },
  }
}

function palm(height = 5) {
  const tree = new THREE.Group()
  const trunkMaterial = toon('#8d6346')
  for (let i = 0; i < 7; i++) { const seg = solid(cyl(0.2 - i * 0.012, 0.24 - i * 0.012, height / 7, 8), trunkMaterial); seg.position.set(Math.sin(i * 0.3) * 0.15 * i, (i + 0.5) * (height / 7), 0); tree.add(seg) }
  const top = new THREE.Vector3(Math.sin(6 * 0.3) * 0.9, height, 0)
  for (let i = 0; i < 7; i++) {
    const leaf = solid(new THREE.ConeGeometry(0.35, 2.4, 4), toon(i % 2 ? '#2d6a4f' : '#40916c'))
    const angle = (i / 7) * Math.PI * 2
    leaf.position.copy(top).add(new THREE.Vector3(Math.cos(angle) * 1, -0.2, Math.sin(angle) * 1))
    leaf.rotation.set(Math.sin(angle) * 1.2, 0, -Math.cos(angle) * 1.2); leaf.scale.z = 0.25
    tree.add(leaf)
  }
  for (let i = 0; i < 3; i++) { const coconut = solid(new THREE.SphereGeometry(0.16, 10, 8), toon('#5c3d2e')); coconut.position.copy(top).add(new THREE.Vector3((i - 1) * 0.25, -0.35, 0.15)); tree.add(coconut) }
  return tree
}
function pine(height = 4.5) {
  const tree = new THREE.Group()
  const trunk = solid(cyl(0.18, 0.25, height * 0.35, 8), toon('#6b4226')); trunk.position.y = height * 0.17; tree.add(trunk)
  for (let i = 0; i < 4; i++) { const layer = solid(new THREE.ConeGeometry(1.5 - i * 0.3, 1.6, 10), toon(i % 2 ? '#2d6a4f' : '#1b4332'), { line: 0.02 }); layer.position.y = height * 0.35 + i * 0.85; tree.add(layer) }
  return tree
}
function rock(scale = 1, color = '#8d99ae') {
  const object = solid(new THREE.DodecahedronGeometry(0.8 * scale, 0), toon(color), { line: 0.02 })
  object.rotation.set(rand(), rand(), rand()); object.scale.y = 0.6
  return object
}
function skyDome(top, bottom) {
  const texture = canvasTexture(16, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, top); g.addColorStop(1, bottom); c.fillStyle = g; c.fillRect(0, 0, w, h) })
  return new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide, fog: false }))
}

// ======================= KAMP ADASI =======================
function buildCamp() {
  const group = new THREE.Group()
  const R = 24
  const base = (x, z) => {
    const r = Math.hypot(x, z)
    if (r > R + 3) return -2
    if (r > R) return 0.35 - (r - R) * 0.8
    const hill = Math.max(0, 1 - r / R)
    return 0.35 + hill * 1.4 + Math.sin(x * 0.4) * Math.cos(z * 0.35) * 0.18 * hill
  }
  const boxes = []
  group.add(skyDome('#2b1d4f', '#ff9e6d'))
  // Ada zemini
  const terrainGeometry = new THREE.CircleGeometry(R + 3, 96, 0, Math.PI * 2)
  terrainGeometry.rotateX(-Math.PI / 2)
  const colors = []
  const position = terrainGeometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i), r = Math.hypot(x, z)
    position.setY(i, base(x, z) - 0.02)
    const color = new THREE.Color(r > R - 3 ? '#f2d58b' : r > R - 5 ? '#c9b66b' : (Math.sin(x * 2) * Math.cos(z * 2) > 0.2 ? '#6aa84f' : '#5b9a3f'))
    colors.push(color.r, color.g, color.b)
  }
  terrainGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  terrainGeometry.computeVertexNormals()
  const terrain = new THREE.Mesh(terrainGeometry, new THREE.MeshToonMaterial({ vertexColors: true }))
  terrain.receiveShadow = true; group.add(terrain)
  const water = waterPlane(260, '#1f8fd6', 90); group.add(water.mesh)

  // Kamp ateşi
  const fire = new THREE.Group(); fire.position.set(0, base(0, 0), 0)
  for (let i = 0; i < 8; i++) { const stone = rock(0.35, '#6c757d'); const a = (i / 8) * Math.PI * 2; stone.position.set(Math.cos(a) * 0.85, 0.1, Math.sin(a) * 0.85); fire.add(stone) }
  for (let i = 0; i < 4; i++) { const log = solid(cyl(0.09, 0.1, 1.2, 8), toon('#5c3a1e')); log.rotation.set(Math.PI / 2.6, (i / 4) * Math.PI * 2, 0); log.position.y = 0.25; fire.add(log) }
  const flames = []
  for (let i = 0; i < 5; i++) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.22 - i * 0.03, 0.9 - i * 0.1, 8), new THREE.MeshBasicMaterial({ color: i % 2 ? '#ffba08' : '#f48c06', transparent: true, opacity: 0.9 }))
    flame.position.set((rand() - 0.5) * 0.3, 0.5, (rand() - 0.5) * 0.3); fire.add(flame); flames.push(flame)
  }
  const fireLight = new THREE.PointLight('#ff8c42', 26, 16, 1.7); fireLight.position.y = 1.2; fire.add(fireLight)
  const sparkGeometry = new THREE.BufferGeometry(); const sparks = new Float32Array(60 * 3)
  sparkGeometry.setAttribute('position', new THREE.BufferAttribute(sparks, 3))
  const sparkPoints = new THREE.Points(sparkGeometry, new THREE.PointsMaterial({ color: '#ffd166', size: 0.08, transparent: true, depthWrite: false }))
  fire.add(sparkPoints)
  group.add(fire)
  boxes.push({ x1: -0.9, x2: 0.9, z1: -0.9, z2: 0.9, top: base(0, 0) + 0.9 })
  // Kütük oturaklar
  const seats = []
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, x = Math.cos(a) * 3.2, z = Math.sin(a) * 3.2, y = base(x, z)
    const seatLog = solid(cyl(0.28, 0.3, 1.6, 10), toon('#7f5539'), { line: 0.02 }); seatLog.rotation.set(0, -a, Math.PI / 2); seatLog.position.set(x, y + 0.25, z); group.add(seatLog)
    seats.push({ p: [x, y + 0.08, z], r: Math.atan2(-x, -z) })
  }
  // Çadırlar
  const tentColors = ['#e76f51', '#2a9d8f', '#f4a261']
  ;[[-8, -6, 0.6], [7, -7, -0.5], [-10, 5, 2.2]].forEach(([x, z, r], i) => {
    const tent = new THREE.Group()
    const shape = new THREE.Shape(); shape.moveTo(-1.4, 0); shape.lineTo(0, 1.8); shape.lineTo(1.4, 0); shape.lineTo(-1.4, 0)
    const body = solid(new THREE.ExtrudeGeometry(shape, { depth: 2.4, bevelEnabled: false }), toon(tentColors[i]), { line: 0.01 }); body.position.z = -1.2; tent.add(body)
    const door = new THREE.Mesh(new THREE.ShapeGeometry((() => { const s = new THREE.Shape(); s.moveTo(-0.6, 0); s.lineTo(0, 1.2); s.lineTo(0.6, 0); return s })()), toon('#1d1d1d')); door.position.z = 1.21; tent.add(door)
    tent.position.set(x, base(x, z), z); tent.rotation.y = r; group.add(tent)
    boxes.push({ x1: x - 1.5, x2: x + 1.5, z1: z - 1.5, z2: z + 1.5, top: base(x, z) + 1.8 })
  })
  // Ağaçlar
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, r = 9 + rand() * 12, x = Math.cos(a) * r, z = Math.sin(a) * r
    if (Math.hypot(x - 0, z - 26) < 6 || Math.hypot(x + 16, z + 14) < 4 || (Math.abs(x) < 5.5 && z > 2 && z < 22)) continue
    const tree = r > 17 ? palm(4 + rand() * 2) : pine(4 + rand() * 2)
    tree.position.set(x, base(x, z), z); tree.rotation.y = rand() * Math.PI; group.add(tree)
    boxes.push({ x1: x - 0.35, x2: x + 0.35, z1: z - 0.35, z2: z + 0.35, top: base(x, z) + 6 })
  }
  for (let i = 0; i < 14; i++) { const a = rand() * Math.PI * 2, r = 20 + rand() * 5, s = rock(0.6 + rand()); s.position.set(Math.cos(a) * r, base(Math.cos(a) * r, Math.sin(a) * r), Math.sin(a) * r); group.add(s) }
  // İskele
  const pierY = 0.55
  const pier = solid(box(2.2, 0.15, 10), toon('#a47148'), { line: 0.005 }); pier.position.set(0, pierY, 27); group.add(pier)
  for (let z = 22.5; z <= 31.5; z += 1.5) for (const x of [-1, 1]) { const post = solid(cyl(0.1, 0.1, 2.2, 8), toon('#6f4518')); post.position.set(x, -0.3, z); group.add(post) }
  boxes.push({ x1: -1.1, x2: 1.1, z1: 22, z2: 32, top: pierY + 0.07 })
  // Deniz feneri
  const lighthouse = new THREE.Group(); lighthouse.position.set(-16, base(-16, -14), -14)
  for (let i = 0; i < 5; i++) { const ring = solid(cyl(1.1 - i * 0.12, 1.2 - i * 0.12, 1.6, 20), toon(i % 2 ? '#ffffff' : '#e63946'), { line: 0.01 }); ring.position.y = 0.8 + i * 1.6; lighthouse.add(ring) }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), glow('#fff3b0')); lamp.position.y = 8.6; lighthouse.add(lamp)
  const lampLight = new THREE.SpotLight('#fff3b0', 40, 60, 0.25, 0.4); lampLight.position.y = 8.6; lighthouse.add(lampLight); lighthouse.add(lampLight.target)
  const cap = solid(new THREE.ConeGeometry(0.9, 1, 16), toon('#22223b')); cap.position.y = 9.5; lighthouse.add(cap)
  group.add(lighthouse)
  boxes.push({ x1: -17.2, x2: -14.8, z1: -15.2, z2: -12.8, top: base(-16, -14) + 10 })
  // Ateş böcekleri
  const flyGeometry = new THREE.BufferGeometry(); const flies = new Float32Array(80 * 3)
  for (let i = 0; i < 80; i++) { const a = rand() * Math.PI * 2, r = 4 + rand() * 16; flies[i * 3] = Math.cos(a) * r; flies[i * 3 + 1] = 1 + rand() * 3; flies[i * 3 + 2] = Math.sin(a) * r }
  flyGeometry.setAttribute('position', new THREE.BufferAttribute(flies, 3))
  const fireflies = new THREE.Points(flyGeometry, new THREE.PointsMaterial({ color: '#d8f3a6', size: 0.12, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
  group.add(fireflies)
  // Işık
  group.add(new THREE.HemisphereLight('#ffc9a9', '#2b3d5b', 0.9))
  const sun = new THREE.DirectionalLight('#ffb38a', 1.3); sun.position.set(30, 25, -20); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, far: 100 }); group.add(sun)

  const world = physics({ base, boxes, bounds: (x, z) => Math.hypot(x, z) < 34, water: { level: 0 } })
  return {
    group, ...world, seats, background: '#ff9e6d', fog: new THREE.Fog('#c98aa0', 40, 140),
    near: { campfire: p => Math.hypot(p[0], p[2]) < 4.5 },
    update(dt, time) {
      water.update(time, 0)
      flames.forEach((flame, i) => { flame.scale.set(1 + Math.sin(time * 9 + i) * 0.15, 1 + Math.sin(time * 13 + i * 2) * 0.25, 1); flame.position.y = 0.5 + Math.sin(time * 7 + i) * 0.05 })
      fireLight.intensity = 22 + Math.sin(time * 17) * 3 + Math.sin(time * 7) * 2
      for (let i = 0; i < 60; i++) { const life = (time * 0.6 + i / 60) % 1; sparks[i * 3] = Math.sin(i * 12.9 + time) * 0.3 * life; sparks[i * 3 + 1] = 0.6 + life * 3; sparks[i * 3 + 2] = Math.cos(i * 7.3 + time) * 0.3 * life }
      sparkGeometry.attributes.position.needsUpdate = true
      lampLight.target.position.set(Math.cos(time * 0.6) * 20, 0, Math.sin(time * 0.6) * 20)
      const fly = flyGeometry.attributes.position
      for (let i = 0; i < 80; i++) fly.array[i * 3 + 1] = 1.5 + Math.sin(time * 1.5 + i) * 0.8
      fly.needsUpdate = true
      fireflies.material.opacity = 0.6 + Math.sin(time * 3) * 0.3
    },
  }
}

// ======================= TEKNE TURU =======================
function buildBoat() {
  const group = new THREE.Group()
  const DECK = 1.2
  group.add(skyDome('#5ab0ff', '#d6f0ff'))
  const water = waterPlane(320, '#1c7ed6', 100); group.add(water.mesh)
  const boat = new THREE.Group(); group.add(boat)
  // Gövde
  const hullShape = new THREE.Shape()
  hullShape.moveTo(-3.2, -9.5); hullShape.lineTo(3.2, -9.5); hullShape.lineTo(3.4, 6); hullShape.quadraticCurveTo(3.2, 10, 0, 12.5); hullShape.quadraticCurveTo(-3.2, 10, -3.4, 6); hullShape.lineTo(-3.2, -9.5)
  const hull = solid(new THREE.ExtrudeGeometry(hullShape, { depth: 2, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3 }), toon('#ffffff'), { line: 0.004 })
  hull.rotation.x = Math.PI / 2; hull.position.y = DECK; boat.add(hull)
  const stripe = solid(new THREE.ExtrudeGeometry(hullShape, { depth: 0.3, bevelEnabled: false }), toon('#1d3557')); stripe.rotation.x = Math.PI / 2; stripe.position.y = DECK - 1.4; stripe.scale.set(1.04, 1.02, 1); boat.add(stripe)
  const deckTexture = canvasTexture(64, 256, (c, w, h) => { c.fillStyle = '#c08552'; c.fillRect(0, 0, w, h); c.strokeStyle = '#8c5a33'; c.lineWidth = 2; for (let x = 0; x < w; x += 8) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke() } }, { repeat: [1, 4] })
  const deck = new THREE.Mesh(new THREE.ShapeGeometry(hullShape), new THREE.MeshToonMaterial({ map: deckTexture })); deck.rotation.x = -Math.PI / 2; deck.position.y = DECK + 0.01; deck.receiveShadow = true; boat.add(deck)
  // Kabin
  const cabin = solid(box(4, 2.2, 4), toon('#f8f9fa'), { line: 0.01 }); cabin.position.set(0, DECK + 1.1, -5); boat.add(cabin)
  const cabinRoof = solid(box(4.4, 0.25, 4.4), toon('#1d3557')); cabinRoof.position.set(0, DECK + 2.32, -5); boat.add(cabinRoof)
  for (const side of [-1, 1]) for (const z of [-6, -4]) { const window = new THREE.Mesh(new THREE.CircleGeometry(0.3, 16), glow('#9bd1ff')); window.position.set(side * 2.01, DECK + 1.3, z); window.rotation.y = side * Math.PI / 2; boat.add(window) }
  const wheel = solid(new THREE.TorusGeometry(0.4, 0.05, 8, 20), toon('#7f5539')); wheel.position.set(0, DECK + 1.4, -2.95); boat.add(wheel)
  // Direk ve bayrak
  const mast = solid(cyl(0.12, 0.15, 7, 10), toon('#d4a373')); mast.position.set(0, DECK + 3.5, 2); boat.add(mast)
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9, 8, 4), new THREE.MeshToonMaterial({ color: '#ffd166', side: THREE.DoubleSide })); flag.position.set(0.72, DECK + 6.4, 2); boat.add(flag)
  const flagBase = flag.geometry.attributes.position.array.slice()
  // Banklar ve korkuluk
  const seats = []
  for (const side of [-1, 1]) for (const z of [-0.5, 2.5, 5.5]) {
    const bench = solid(box(0.8, 0.45, 1.8), toon('#e9c46a'), { line: 0.01 }); bench.position.set(side * 2.4, DECK + 0.22, z); boat.add(bench)
    seats.push({ p: [side * 2.4, DECK + 0.07, z], r: side > 0 ? -Math.PI / 2 : Math.PI / 2 })
  }
  for (let z = -9; z <= 8; z += 1.2) for (const side of [-1, 1]) { const post = solid(cyl(0.04, 0.04, 0.9, 6), toon('#adb5bd')); post.position.set(side * 3.25, DECK + 0.45, z); boat.add(post) }
  for (const side of [-1, 1]) { const rail = solid(cyl(0.05, 0.05, 17.5, 8), toon('#adb5bd')); rail.rotation.x = Math.PI / 2; rail.position.set(side * 3.25, DECK + 0.9, -0.5); boat.add(rail) }
  // Dönen manzara
  const scenery = new THREE.Group(); group.add(scenery)
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, r = 55 + (i % 3) * 18
    const island = new THREE.Group(); island.position.set(Math.cos(a) * r, 0, Math.sin(a) * r)
    const land = solid(new THREE.CylinderGeometry(6 + (i % 3) * 3, 8 + (i % 3) * 3, 2, 18), toon('#e9d8a6')); land.position.y = 0.2; island.add(land)
    const hill = solid(new THREE.SphereGeometry(5 + (i % 2) * 2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon('#52b788')); hill.position.y = 1.2; island.add(hill)
    for (let t = 0; t < 4; t++) { const tree = palm(4); tree.position.set(Math.cos(t * 1.6) * 4, 1.2, Math.sin(t * 1.6) * 4); island.add(tree) }
    if (i % 3 === 0) { const cliff = rock(5, '#adb5bd'); cliff.position.set(4, 1, -3); island.add(cliff) }
    scenery.add(island)
  }
  const gulls = []
  for (let i = 0; i < 6; i++) {
    const gull = new THREE.Group()
    for (const side of [-1, 1]) { const wing = new THREE.Mesh(box(0.9, 0.04, 0.25), toon('#f8f9fa')); wing.position.x = side * 0.45; wing.userData.side = side; gull.add(wing) }
    gull.add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), toon('#f8f9fa')))
    gull.userData = { radius: 10 + i * 3, height: 9 + i, speed: 0.3 + i * 0.05, offset: i }
    group.add(gull); gulls.push(gull)
  }
  group.add(new THREE.HemisphereLight('#cfeaff', '#2a6f97', 1.0))
  const sun = new THREE.DirectionalLight('#fff4e0', 1.6); sun.position.set(25, 40, 15); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, far: 90 }); group.add(sun)

  const onDeck = (x, z) => z > -9.3 && z < 11.5 && Math.abs(x) < (z > 6 ? 3.1 * (1 - (z - 6) / 6.5) : 3.05)
  const boxes = [
    { x1: -2, x2: 2, z1: -7, z2: -3, top: DECK + 2.45 },
    { x1: -0.2, x2: 0.2, z1: 1.8, z2: 2.2, top: DECK + 7 },
    ...seats.map(seat => ({ x1: seat.p[0] - 0.4, x2: seat.p[0] + 0.4, z1: seat.p[2] - 0.9, z2: seat.p[2] + 0.9, top: DECK + 0.45 })),
  ]
  const world = physics({ base: (x, z) => onDeck(x, z) ? DECK : -2, boxes, bounds: (x, z) => onDeck(x, z), water: { level: 0 } })
  return {
    group, ...world, seats, background: '#bfe6ff', fog: new THREE.Fog('#bfe6ff', 60, 220),
    boatGroup: boat, deckY: DECK,
    near: { ride: () => true },
    update(dt, time) {
      water.update(time, 0)
      boat.rotation.z = Math.sin(time * 0.8) * 0.02; boat.rotation.x = Math.sin(time * 0.6) * 0.015; boat.position.y = Math.sin(time * 1.1) * 0.06
      scenery.rotation.y = time * 0.03
      const flagPosition = flag.geometry.attributes.position
      for (let i = 0; i < flagPosition.count; i++) { const x = flagBase[i * 3]; flagPosition.array[i * 3 + 2] = Math.sin(x * 4 + time * 6) * 0.12 * (x + 0.7) }
      flagPosition.needsUpdate = true
      for (const gull of gulls) {
        const { radius, height, speed, offset } = gull.userData
        const a = time * speed + offset
        gull.position.set(Math.cos(a) * radius, height + Math.sin(time + offset) * 0.6, Math.sin(a) * radius)
        gull.rotation.y = -a
        for (const wing of gull.children) if (wing.userData.side) wing.rotation.z = wing.userData.side * Math.sin(time * 8 + offset) * 0.5
      }
    },
  }
}

// ======================= BALIK TUTMA =======================
function buildFishing() {
  const group = new THREE.Group()
  const DOCK = 0.6, LEVEL = -0.25
  group.add(skyDome('#7cc6fe', '#f1faee'))
  const base = (x, z) => z > -2 ? Math.min(0.4, (z + 2) * 0.12) + Math.sin(x * 0.3) * 0.05 : -2.5 + Math.max(0, (z + 6) * 0.5)
  const ground = new THREE.PlaneGeometry(80, 60, 80, 60); ground.rotateX(-Math.PI / 2)
  const position = ground.attributes.position, colors = []
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i) - 2
    position.setZ(i, z); position.setY(i, base(x, z))
    const color = new THREE.Color(z > 0 ? (Math.sin(x * 1.3 + z) > 0.4 ? '#7cb342' : '#689f38') : z > -3 ? '#c2b280' : '#8d7b5a')
    colors.push(color.r, color.g, color.b)
  }
  ground.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); ground.computeVertexNormals()
  const terrain = new THREE.Mesh(ground, new THREE.MeshToonMaterial({ vertexColors: true })); terrain.receiveShadow = true; group.add(terrain)
  const water = waterPlane(160, '#2f9e8f', 80); water.mesh.position.z = -50; group.add(water.mesh)
  // İskele
  const plank = toon('#a47148')
  for (let z = 4; z > -14; z -= 0.5) { const board = solid(box(4, 0.12, 0.45), plank); board.position.set(0, DOCK, z); group.add(board) }
  for (let z = 3.5; z >= -14; z -= 2) for (const x of [-1.9, 1.9]) { const post = solid(cyl(0.12, 0.12, 3, 8), toon('#6f4518')); post.position.set(x, -0.8, z); group.add(post); const cap = solid(cyl(0.14, 0.14, 0.08, 8), toon('#4a2f1b')); cap.position.set(x, DOCK + 0.7, z); group.add(cap); const upright = solid(cyl(0.08, 0.08, 0.8, 8), toon('#6f4518')); upright.position.set(x, DOCK + 0.3, z); group.add(upright) }
  const step = solid(box(4, 0.3, 1), plank); step.position.set(0, 0.3, 4.8); group.add(step)
  // Kulübe
  const hut = new THREE.Group(); hut.position.set(9, base(9, 7), 7)
  { const hutBody = solid(box(4, 2.6, 3.4), toon('#9c6644'), { line: 0.01 }); hutBody.position.set(0, 1.3, 0); hut.add(hutBody) }
  const roof = solid(new THREE.ConeGeometry(3.4, 1.8, 4), toon('#bc4749'), { line: 0.01 }); roof.position.y = 3.5; roof.rotation.y = Math.PI / 4; hut.add(roof)
  const hutDoor = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.6), toon('#582f0e')); hutDoor.position.set(0, 0.8, 1.71); hut.add(hutDoor)
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2, 0.6), new THREE.MeshBasicMaterial({ map: canvasTexture(256, 80, (c, w, h) => { c.fillStyle = '#6f4518'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffe8a3'; c.font = '700 40px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('YEM & OLTA', w / 2, h / 2) }) }))
  sign.position.set(0, 2.9, 1.75); hut.add(sign); group.add(hut)
  // Ağaçlar, sazlık, nilüfer, bank
  for (let i = 0; i < 18; i++) { const x = (rand() - 0.5) * 60, z = 6 + rand() * 20; if (Math.abs(x - 9) < 4 && Math.abs(z - 7) < 4) continue; const tree = pine(3.5 + rand() * 2); tree.position.set(x, base(x, z), z); group.add(tree) }
  for (let i = 0; i < 60; i++) { const x = (rand() - 0.5) * 50, z = -1.5 - rand() * 1.5; if (Math.abs(x) < 3) continue; const reed = solid(cyl(0.02, 0.03, 1 + rand() * 0.6, 5), toon('#6a994e'), { shadow: false }); reed.position.set(x, LEVEL + 0.4, z); group.add(reed); if (i % 3 === 0) { const tip = solid(cyl(0.05, 0.05, 0.25, 6), toon('#7f5539')); tip.position.set(x, LEVEL + 1.05, z); group.add(tip) } }
  const pads = []
  for (let i = 0; i < 16; i++) { const pad = new THREE.Mesh(new THREE.CircleGeometry(0.45, 14, 0.4, Math.PI * 1.8), toon('#52b788')); pad.rotation.x = -Math.PI / 2; pad.position.set((rand() - 0.5) * 30, LEVEL + 0.08, -5 - rand() * 18); group.add(pad); pads.push(pad); if (i % 4 === 0) { const flower = solid(new THREE.SphereGeometry(0.12, 8, 6), toon('#ffafcc')); flower.position.copy(pad.position).add(new THREE.Vector3(0.1, 0.08, 0)); group.add(flower) } }
  const bench = solid(box(2, 0.45, 0.6), toon('#bc8a5f'), { line: 0.01 }); bench.position.set(-5, base(-5, 5) + 0.25, 5); group.add(bench)
  const seats = [{ p: [-5, base(-5, 5) + 0.1, 5], r: Math.PI }]
  // Işık
  group.add(new THREE.HemisphereLight('#e0f4ff', '#55784a', 1.0))
  const sun = new THREE.DirectionalLight('#fff3d6', 1.5); sun.position.set(-20, 30, 20); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, far: 90 }); group.add(sun)

  const boxes = [
    { x1: -2, x2: 2, z1: -14.3, z2: 4.3, top: DOCK + 0.06 },
    { x1: -2, x2: 2, z1: 4.3, z2: 5.3, top: 0.45 },
    { x1: 7, x2: 11, z1: 5.3, z2: 8.7, top: base(9, 7) + 2.6 },
    { x1: -6, x2: -4, z1: 4.7, z2: 5.3, top: base(-5, 5) + 0.47 },
  ]
  const world = physics({ base, boxes, bounds: (x, z) => Math.abs(x) < 30 && z > -30 && z < 26, water: { level: LEVEL } })
  return {
    group, ...world, seats, background: '#c8e9ff', fog: new THREE.Fog('#c8e9ff', 50, 160),
    near: { fish: p => Math.abs(p[0]) < 2.2 && p[2] < -8 && p[1] > 0.3 },
    update(dt, time) { water.update(time, LEVEL); pads.forEach((pad, i) => { pad.position.y = LEVEL + 0.08 + Math.sin(time * 1.2 + i) * 0.03 }) },
  }
}

export function buildMap(id) {
  seed = [...String(id)].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 7)
  const level = id === 'camp' ? buildCamp() : id === 'boat' ? buildBoat() : id === 'fishing' ? buildFishing() : buildCinema()
  // Ayrıntı katmanı: haritaya özel süsler, canlılar ve ek engeller
  const extra = decorateMap(id, level, rand)
  if (extra) {
    const baseUpdate = level.update
    level.update = (dt, time) => { baseUpdate?.(dt, time); extra(dt, time) }
  }
  return level
}
