import * as THREE from 'three'
import { DEFAULT_OUTFIT, WARDROBE_LOOKS } from './catalog'

// Duckie karakteri: büyük kafalı, gagalı, iri gözlü, insansı oranlı bir figür.
// İskelet: kalça > omurga > göğüs > boyun > kafa; omuz > kol dönüşü > dirsek >
// bilek > avuç > parmaklar (her parmakta iki boğum, başparmak dahil).
// Animasyonlar: yürüme/koşma döngüsü, zıplama-iniş, eğilip alma, kurulup
// fırlatma ve ara karelerle (keyframe) tanımlanmış ifadeler. Tüm pozlar
// kanal kanal harmanlanır ve yumuşatılır.

let toonGradient = null
function gradient() {
  if (toonGradient) return toonGradient
  const data = new Uint8Array([70, 70, 70, 255, 150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255])
  toonGradient = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat)
  toonGradient.minFilter = THREE.NearestFilter
  toonGradient.magFilter = THREE.NearestFilter
  toonGradient.needsUpdate = true
  return toonGradient
}
const materialCache = new Map()
export function toon(color, { shiny = false, emissive = null } = {}) {
  const key = `${color}|${shiny}|${emissive}`
  if (materialCache.has(key)) return materialCache.get(key)
  const material = shiny
    ? new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness: 0.25 })
    : new THREE.MeshToonMaterial({ color, gradientMap: gradient(), ...(emissive ? { emissive, emissiveIntensity: 0.9 } : {}) })
  materialCache.set(key, material)
  return material
}
const outlineMaterial = new THREE.MeshBasicMaterial({ color: '#1b1430', side: THREE.BackSide })

function mesh(geometry, material, { outline = 0, cast = true } = {}) {
  const object = new THREE.Mesh(geometry, material)
  object.castShadow = cast
  object.receiveShadow = true
  if (outline) {
    const shell = new THREE.Mesh(geometry, outlineMaterial)
    shell.scale.setScalar(1 + outline)
    object.add(shell)
  }
  return object
}
const geometryCache = new Map()
const cached = (key, make) => { if (!geometryCache.has(key)) geometryCache.set(key, make()); return geometryCache.get(key) }
const sphere = (r, w = 24, h = 18) => cached(`s${r}|${w}|${h}`, () => new THREE.SphereGeometry(r, w, h))
const capsule = (r, l, c = 8, s = 16) => cached(`c${r}|${l}|${c}|${s}`, () => new THREE.CapsuleGeometry(r, l, c, s))
const cyl = (rt, rb, h, s = 20) => new THREE.CylinderGeometry(rt, rb, h, s)
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d)
const roundedBox = (w, h, d, r) => cached(`rb${w}|${h}|${d}|${r}`, () => {
  const shape = new THREE.Shape()
  const x = -w / 2, y = -h / 2
  shape.moveTo(x + r, y); shape.lineTo(x + w - r, y); shape.quadraticCurveTo(x + w, y, x + w, y + r)
  shape.lineTo(x + w, y + h - r); shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  shape.lineTo(x + r, y + h); shape.quadraticCurveTo(x, y + h, x, y + h - r)
  shape.lineTo(x, y + r); shape.quadraticCurveTo(x, y, x + r, y)
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: d - r, bevelEnabled: true, bevelThickness: r / 2, bevelSize: r / 2, bevelSegments: 3, curveSegments: 6 })
  geometry.translate(0, 0, -(d - r) / 2)
  return geometry
})
const joint = (parent, x = 0, y = 0, z = 0) => { const group = new THREE.Group(); group.position.set(x, y, z); parent.add(group); return group }
const lighten = (hex, amount) => { const color = new THREE.Color(hex); color.offsetHSL(0, 0, amount); return `#${color.getHexString()}` }

function nameSprite(name) {
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 128
  const context = canvas.getContext('2d')
  context.font = '700 52px "DM Sans", Inter, system-ui, sans-serif'
  const label = String(name || 'Duckie').slice(0, 20)
  const width = Math.min(500, context.measureText(label).width + 56)
  context.fillStyle = 'rgba(16,14,28,0.72)'
  const x = (512 - width) / 2
  context.beginPath(); context.roundRect(x, 24, width, 80, 40); context.fill()
  context.fillStyle = '#ffffff'; context.textAlign = 'center'; context.textBaseline = 'middle'
  context.fillText(label, 256, 66)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false, transparent: true }))
  sprite.scale.set(1.6, 0.4, 1)
  sprite.renderOrder = 10
  return sprite
}

// ---------- Kıyafet modelleri ----------
export function buildHat(look) {
  const group = new THREE.Group()
  const main = toon(look.color || '#333'), accent = toon(look.accent || '#fff')
  switch (look.model) {
    case 'cap': {
      const dome = mesh(new THREE.SphereGeometry(0.47, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), main, { outline: 0.03 }); group.add(dome)
      for (let index = 0; index < 6; index++) { const seam = mesh(new THREE.TorusGeometry(0.47, 0.006, 4, 24, Math.PI / 2), toon(lighten(look.color, -0.1))); seam.rotation.set(0, (index / 6) * Math.PI * 2, Math.PI / 2); group.add(seam) }
      const brim = mesh(cyl(0.34, 0.36, 0.035, 28), main, { outline: 0.03 }); brim.scale.set(1, 1, 1.35); brim.position.set(0, 0.02, 0.38); brim.rotation.x = 0.08; group.add(brim)
      const button = mesh(sphere(0.055), accent); button.position.y = 0.465; group.add(button)
      group.position.y = -0.06; break
    }
    case 'beanie': {
      const dome = mesh(new THREE.SphereGeometry(0.49, 24, 12, 0, Math.PI * 2, 0, Math.PI / 1.9), main, { outline: 0.03 }); group.add(dome)
      for (let index = 0; index < 16; index++) { const rib = mesh(box(0.025, 0.12, 0.02), toon(lighten(look.color, -0.06))); const angle = (index / 16) * Math.PI * 2; rib.position.set(Math.sin(angle) * 0.5, 0.06, Math.cos(angle) * 0.5); rib.rotation.y = angle; group.add(rib) }
      const cuff = mesh(new THREE.TorusGeometry(0.48, 0.075, 10, 32), accent); cuff.rotation.x = Math.PI / 2; cuff.position.y = 0.03; group.add(cuff)
      const pom = mesh(new THREE.IcosahedronGeometry(0.14, 2), accent, { outline: 0.05 }); pom.position.y = 0.56; group.add(pom)
      group.position.y = -0.03; break
    }
    case 'tophat': {
      const brim = mesh(cyl(0.62, 0.62, 0.05, 32), main, { outline: 0.02 }); brim.scale.z = 0.9; group.add(brim)
      const body = mesh(cyl(0.37, 0.35, 0.75, 32), main, { outline: 0.02 }); body.position.y = 0.4; group.add(body)
      const top = mesh(cyl(0.375, 0.37, 0.02, 32), toon(lighten(look.color, 0.06))); top.position.y = 0.78; group.add(top)
      const band = mesh(cyl(0.38, 0.38, 0.12, 32), accent); band.position.y = 0.12; group.add(band)
      const buckle = mesh(box(0.1, 0.09, 0.02), toon('#e9c46a', { shiny: true })); buckle.position.set(0, 0.12, 0.38); group.add(buckle)
      group.position.y = 0.11; group.rotation.z = -0.08; break
    }
    case 'cowboy': {
      const brim = mesh(new THREE.TorusGeometry(0.52, 0.16, 8, 32), main, { outline: 0.02 }); brim.rotation.x = Math.PI / 2; brim.scale.set(1, 1, 0.35); group.add(brim)
      const disk = mesh(cyl(0.6, 0.6, 0.03, 32), main); group.add(disk)
      const crown = mesh(cyl(0.3, 0.38, 0.42, 24), main, { outline: 0.02 }); crown.position.y = 0.22; crown.scale.z = 0.8; group.add(crown)
      const dent = mesh(box(0.06, 0.06, 0.5), toon(lighten(look.color, -0.12))); dent.position.y = 0.43; group.add(dent)
      const band = mesh(cyl(0.385, 0.385, 0.07, 24), accent); band.position.y = 0.06; band.scale.z = 0.8; group.add(band)
      group.position.y = 0.12; break
    }
    case 'crown': {
      const gold = toon(look.color, { shiny: true })
      const ring = mesh(cyl(0.36, 0.36, 0.2, 32, 1), gold); group.add(ring)
      const velvet = mesh(new THREE.SphereGeometry(0.33, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon('#9d0208')); velvet.position.y = 0.06; group.add(velvet)
      for (let index = 0; index < 6; index++) {
        const angle = (index / 6) * Math.PI * 2
        const spike = mesh(new THREE.ConeGeometry(0.08, 0.24, 8), gold); spike.position.set(Math.cos(angle) * 0.33, 0.2, Math.sin(angle) * 0.33); group.add(spike)
        const pearl = mesh(sphere(0.035, 10, 8), toon('#fff8e7', { shiny: true })); pearl.position.set(Math.cos(angle) * 0.33, 0.34, Math.sin(angle) * 0.33); group.add(pearl)
        const gem = mesh(sphere(0.045, 10, 8), toon(index % 2 ? look.accent : '#3a86ff', { shiny: true })); gem.position.set(Math.cos(angle) * 0.365, 0.02, Math.sin(angle) * 0.365); group.add(gem)
      }
      group.position.y = 0.08; break
    }
    case 'party': {
      const cone = mesh(new THREE.ConeGeometry(0.26, 0.62, 24), main, { outline: 0.03 }); cone.position.y = 0.3; group.add(cone)
      for (let index = 0; index < 3; index++) { const stripe = mesh(new THREE.TorusGeometry(0.2 - index * 0.06, 0.025, 6, 20), accent); stripe.rotation.x = Math.PI / 2; stripe.position.y = 0.1 + index * 0.17; group.add(stripe) }
      const pom = mesh(new THREE.IcosahedronGeometry(0.09, 1), accent); pom.position.y = 0.64; group.add(pom)
      group.position.set(0.1, 0.17, 0); group.rotation.z = -0.25; break
    }
    case 'chef': {
      const band = mesh(cyl(0.4, 0.4, 0.2, 28), main, { outline: 0.02 }); group.add(band)
      for (let index = 0; index < 5; index++) { const angle = (index / 5) * Math.PI * 2; const puff = mesh(sphere(0.24), main, { outline: 0.03 }); puff.position.set(Math.cos(angle) * 0.2, 0.32, Math.sin(angle) * 0.2); group.add(puff) }
      const top = mesh(sphere(0.28), main); top.position.y = 0.42; group.add(top)
      group.position.y = 0.1; break
    }
    case 'bucket': {
      const crown = mesh(cyl(0.34, 0.44, 0.34, 28), main, { outline: 0.02 }); crown.position.y = 0.15; group.add(crown)
      const brim = mesh(cyl(0.44, 0.62, 0.1, 28), toon(look.accent)); brim.position.y = -0.02; group.add(brim)
      for (let index = 0; index < 3; index++) { const stitch = mesh(new THREE.TorusGeometry(0.5 + index * 0.035, 0.005, 4, 32), toon(lighten(look.accent, -0.15))); stitch.rotation.x = Math.PI / 2; stitch.position.y = -0.03; group.add(stitch) }
      group.position.y = 0.02; break
    }
    default: return null
  }
  return group
}

export function buildGlasses(look) {
  const group = new THREE.Group()
  const frame = toon(look.color || '#111')
  const lensGlass = new THREE.MeshStandardMaterial({ color: '#bfe3ff', transparent: true, opacity: 0.28, metalness: 0.1, roughness: 0.05 })
  switch (look.model) {
    case 'round': {
      for (const side of [-1, 1]) {
        const rim = mesh(new THREE.TorusGeometry(0.12, 0.02, 8, 24), frame); rim.position.x = side * 0.17; group.add(rim)
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.115, 24), lensGlass); lens.position.set(side * 0.17, 0, 0.004); group.add(lens)
        const arm = mesh(box(0.02, 0.02, 0.36), frame); arm.position.set(side * 0.29, 0.01, -0.18); group.add(arm)
      }
      const bridge = mesh(cyl(0.015, 0.015, 0.1, 6), frame); bridge.rotation.z = Math.PI / 2; group.add(bridge)
      break
    }
    case 'sun': {
      for (const side of [-1, 1]) {
        const lens = mesh(roundedBox(0.26, 0.16, 0.03, 0.02), toon('#111111', { shiny: true })); lens.position.x = side * 0.16; group.add(lens)
        const arm = mesh(box(0.02, 0.025, 0.36), toon(look.accent || '#222')); arm.position.set(side * 0.3, 0.05, -0.18); group.add(arm)
      }
      const bar = mesh(box(0.62, 0.035, 0.04), toon(look.accent || '#222')); bar.position.y = 0.07; group.add(bar)
      break
    }
    case 'heart': {
      const shape = new THREE.Shape()
      shape.moveTo(0, -0.1); shape.bezierCurveTo(-0.16, 0.02, -0.08, 0.14, 0, 0.06); shape.bezierCurveTo(0.08, 0.14, 0.16, 0.02, 0, -0.1)
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 })
      for (const side of [-1, 1]) { const lens = mesh(geometry, frame); lens.position.set(side * 0.17, 0, -0.015); group.add(lens) }
      const bridge = mesh(cyl(0.012, 0.012, 0.08, 6), frame); bridge.rotation.z = Math.PI / 2; bridge.position.y = 0.03; group.add(bridge)
      break
    }
    case 'pixel': {
      const black = toon(look.color)
      const bar = mesh(box(0.66, 0.05, 0.03), black); bar.position.y = 0.06; group.add(bar)
      for (const [x, y] of [[-0.24, 0], [-0.18, 0], [-0.12, 0], [-0.18, -0.05], [0.12, 0], [0.18, 0], [0.24, 0], [0.18, -0.05], [-0.24, -0.05], [0.24, -0.05]]) {
        const block = mesh(box(0.055, 0.055, 0.03), black); block.position.set(x, y, 0); group.add(block)
      }
      break
    }
    case 'threed': {
      const card = mesh(roundedBox(0.66, 0.2, 0.025, 0.02), toon(look.color)); group.add(card)
      const left = mesh(box(0.22, 0.12, 0.03), new THREE.MeshBasicMaterial({ color: look.accent, transparent: true, opacity: 0.8 })); left.position.set(-0.16, 0, 0.01); group.add(left)
      const right = mesh(box(0.22, 0.12, 0.03), new THREE.MeshBasicMaterial({ color: look.accent2, transparent: true, opacity: 0.8 })); right.position.set(0.16, 0, 0.01); group.add(right)
      break
    }
    default: return null
  }
  return group
}

// ---------- El ----------
// Avuç öne bakar (+z), parmaklar aşağı sarkar (-y). Başparmak dış yanda.
const FINGERS = [
  { key: 'index', x: 0.058, a: 0.058, b: 0.046 },
  { key: 'middle', x: 0.02, a: 0.064, b: 0.05 },
  { key: 'ring', x: -0.018, a: 0.058, b: 0.046 },
  { key: 'pinky', x: -0.054, a: 0.046, b: 0.036 },
]
function buildHand(wrist, side, skin) {
  const hand = { side, fingers: [], meshes: [] }
  const palmJoint = joint(wrist, 0, 0, 0)
  const palm = mesh(roundedBox(0.16, 0.15, 0.075, 0.03), skin, { outline: 0.05 }); palm.position.y = -0.085; palmJoint.add(palm)
  hand.meshes.push(palm)
  for (const finger of FINGERS) {
    const base = joint(palmJoint, side * finger.x, -0.158, 0.004)
    base.rotation.z = side * finger.x * -0.9
    const proximal = mesh(capsule(0.021, finger.a, 4, 8), skin); proximal.position.y = -finger.a / 2 - 0.006; base.add(proximal)
    const middle = joint(base, 0, -finger.a - 0.012, 0)
    const distal = mesh(capsule(0.019, finger.b, 4, 8), skin); distal.position.y = -finger.b / 2 - 0.004; middle.add(distal)
    const nail = mesh(sphere(0.012, 6, 4), toon('#fff1c9')); nail.scale.set(1, 1.3, 0.4); nail.position.set(0, -finger.b - 0.006, -0.012); middle.add(nail)
    hand.fingers.push({ key: finger.key, base, middle })
    hand.meshes.push(proximal, distal)
  }
  const thumbBase = joint(palmJoint, side * 0.074, -0.05, 0.026)
  thumbBase.rotation.set(0.35, side * -0.5, side * 0.75)
  const thumbA = mesh(capsule(0.024, 0.05, 4, 8), skin); thumbA.position.y = -0.032; thumbBase.add(thumbA)
  const thumbTip = joint(thumbBase, 0, -0.07, 0)
  const thumbB = mesh(capsule(0.022, 0.04, 4, 8), skin); thumbB.position.y = -0.024; thumbTip.add(thumbB)
  hand.thumb = { base: thumbBase, tip: thumbTip }
  hand.meshes.push(thumbA, thumbB)
  hand.palmJoint = palmJoint
  hand.anchor = joint(palmJoint, side * 0.01, -0.15, 0.075) // tutulan eşyanın yeri
  return hand
}
function poseHand(hand, curl, thumb, index, spread, rate, dt) {
  const side = hand.side
  for (const finger of hand.fingers) {
    const amount = finger.key === 'index' && index >= 0 ? index : curl
    const fan = finger.key === 'index' ? 1 : finger.key === 'middle' ? 0.3 : finger.key === 'ring' ? -0.3 : -1
    finger.base.rotation.x = damp(finger.base.rotation.x, -amount * 1.45, rate, dt)
    finger.middle.rotation.x = damp(finger.middle.rotation.x, -amount * 1.6, rate, dt)
    finger.base.rotation.z = damp(finger.base.rotation.z, side * fan * spread * 0.22, rate, dt)
  }
  hand.thumb.base.rotation.x = damp(hand.thumb.base.rotation.x, 0.35 - thumb * 0.7, rate, dt)
  hand.thumb.base.rotation.z = damp(hand.thumb.base.rotation.z, side * (0.75 - thumb * 0.55), rate, dt)
  hand.thumb.tip.rotation.x = damp(hand.thumb.tip.rotation.x, -thumb * 1.1, rate, dt)
}

// ---------- Karakter ----------
export function createCharacter({ name = '', outfit = DEFAULT_OUTFIT, showName = true } = {}) {
  const root = new THREE.Group()
  const body = joint(root, 0, 0, 0)
  const hips = joint(body, 0, 0.92, 0)
  const parts = { root, body, hips, outfitParts: [], skinMeshes: [] }
  const skin = toon('#ffd75e')

  const pelvis = mesh(sphere(0.3), toon('#3b5b92'), { outline: 0.035 }); pelvis.scale.set(1.12, 0.62, 0.86); pelvis.position.y = 0.02; hips.add(pelvis)
  parts.pelvis = pelvis
  const spine = joint(hips, 0, 0.08, 0)
  const chest = joint(spine, 0, 0.3, 0)
  parts.spine = spine; parts.chest = chest
  const waist = mesh(capsule(0.3, 0.12), toon('#ffffff'), { outline: 0.035 }); waist.position.y = 0.08; waist.scale.set(1.04, 1, 0.82); spine.add(waist)
  const torso = mesh(capsule(0.35, 0.22), toon('#ffffff'), { outline: 0.035 }); torso.position.y = 0.08; torso.scale.set(1.12, 1, 0.8); chest.add(torso)
  parts.torso = torso; parts.waist = waist
  const belly = mesh(sphere(0.28), toon('#ffffff')); belly.position.set(0, -0.08, 0.1); belly.scale.set(1, 0.9, 0.7); chest.add(belly)
  parts.belly = belly

  // Kafa
  const neck = joint(chest, 0, 0.36, 0)
  const neckMesh = mesh(cyl(0.12, 0.14, 0.14, 14), skin); neckMesh.position.y = 0.04; neck.add(neckMesh)
  parts.skinMeshes.push(neckMesh)
  const head = joint(neck, 0, 0.42, 0)
  parts.neck = neck; parts.head = head
  const skull = mesh(sphere(0.47, 32, 24), skin, { outline: 0.03 }); skull.scale.set(1, 0.95, 0.95); head.add(skull)
  parts.skull = skull
  const cheekMaterial = new THREE.MeshBasicMaterial({ color: '#ff8fa3', transparent: true, opacity: 0.55 })
  for (const side of [-1, 1]) { const cheek = new THREE.Mesh(sphere(0.07), cheekMaterial); cheek.position.set(side * 0.27, -0.1, 0.36); cheek.scale.set(1, 0.6, 0.4); head.add(cheek) }
  const beakTop = mesh(sphere(0.2), toon('#ff9f1c'), { outline: 0.04 }); beakTop.position.set(0, -0.08, 0.42); beakTop.scale.set(1.15, 0.42, 0.9); head.add(beakTop)
  for (const side of [-1, 1]) { const nostril = new THREE.Mesh(sphere(0.014, 6, 4), new THREE.MeshBasicMaterial({ color: '#8a4b00' })); nostril.position.set(side * 0.055, -0.01, 0.57); head.add(nostril) }
  const beakJaw = joint(head, 0, -0.13, 0.36)
  const beakBottom = mesh(sphere(0.17), toon('#f77f00'), { outline: 0.04 }); beakBottom.position.set(0, -0.02, 0.05); beakBottom.scale.set(1.05, 0.32, 0.85); beakJaw.add(beakBottom)
  const tongue = new THREE.Mesh(sphere(0.07, 10, 8), toon('#e85d75')); tongue.position.set(0, 0.0, 0.06); tongue.scale.set(1, 0.35, 1); beakJaw.add(tongue)
  parts.beakJaw = beakJaw
  parts.mouth = joint(head, 0, -0.12, 0.62) // sigara dumanı buradan çıkar
  parts.eyes = []
  for (const side of [-1, 1]) {
    const eye = joint(head, side * 0.17, 0.1, 0.36)
    const white = mesh(sphere(0.13, 20, 16), toon('#ffffff'), { outline: 0.06 }); white.scale.set(0.95, 1.15, 0.6); eye.add(white)
    const pupil = new THREE.Mesh(sphere(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: '#141021' })); pupil.position.set(side * -0.01, -0.01, 0.07); pupil.scale.set(0.9, 1.1, 0.5); eye.add(pupil)
    const shine = new THREE.Mesh(sphere(0.022, 8, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' })); shine.position.set(0.02, 0.03, 0.105); eye.add(shine)
    const lid = mesh(new THREE.SphereGeometry(0.135, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), skin); lid.scale.set(0.98, 1.18, 0.65); lid.rotation.x = -1.6; eye.add(lid)
    const brow = mesh(capsule(0.018, 0.12), toon('#3b2a1a')); brow.rotation.z = Math.PI / 2 + side * 0.15; brow.position.set(0, 0.2, 0.04); eye.add(brow)
    parts.eyes.push({ side, eye, lid, brow, pupil })
  }
  const tuft = joint(head, 0, 0.42, 0.02)
  for (const [x, rz, s] of [[0, 0, 1], [-0.07, 0.5, 0.8], [0.07, -0.5, 0.8]]) { const curl = mesh(new THREE.ConeGeometry(0.06 * s, 0.24 * s, 10), skin, { outline: 0.06 }); curl.position.set(x, 0.08, 0); curl.rotation.z = rz; tuft.add(curl) }
  parts.tuft = tuft
  parts.hatAnchor = joint(head, 0, 0.18, 0)
  parts.glassesAnchor = joint(head, 0, 0.1, 0.47)

  // Kollar: r = karakterin sağı (-x), l = solu (+x)
  parts.arms = {}
  for (const [key, side] of [['r', -1], ['l', 1]]) {
    const shoulder = joint(chest, side * 0.38, 0.15, 0)
    const sleeve = mesh(sphere(0.122), toon('#ffffff'), { outline: 0.03 }); sleeve.scale.set(1, 0.95, 0.92); shoulder.add(sleeve)
    // Boyundan omuza inen yumuşak geçiş (trapez): omuz artık gövdeden kopuk bir top gibi durmaz.
    const trap = mesh(capsule(0.13, 0.22), toon('#ffffff')); trap.rotation.z = side * (Math.PI / 2 - 0.42); trap.position.set(side * 0.24, 0.22, -0.01); trap.scale.set(1, 1, 0.85); chest.add(trap)
    parts.traps = [...(parts.traps || []), trap]
    const twist = joint(shoulder, 0, 0, 0)
    const upper = mesh(capsule(0.095, 0.24), toon('#ffffff'), { outline: 0.04 }); upper.position.y = -0.18; twist.add(upper)
    const elbow = joint(twist, 0, -0.34, 0)
    const elbowCap = mesh(sphere(0.088), skin); elbow.add(elbowCap)
    const fore = mesh(capsule(0.082, 0.22), skin, { outline: 0.04 }); fore.position.y = -0.15; elbow.add(fore)
    const cuff = mesh(cyl(0.09, 0.09, 0.05, 14), toon('#ffffff')); cuff.position.y = -0.27; cuff.visible = false; elbow.add(cuff)
    const wrist = joint(elbow, 0, -0.32, 0)
    const hand = buildHand(wrist, side, skin)
    parts.arms[key] = { side, shoulder, twist, elbow, wrist, sleeve, upper, elbowCap, fore, cuff, hand }
    parts.skinMeshes.push(elbowCap, fore, ...hand.meshes)
  }
  parts.rightHand = parts.arms.r.hand.anchor
  parts.leftHand = parts.arms.l.hand.anchor

  // Bacaklar
  parts.legs = {}
  for (const [key, side] of [['r', -1], ['l', 1]]) {
    const thigh = joint(hips, side * 0.17, 0, 0)
    const thighMesh = mesh(capsule(0.135, 0.22), toon('#3b5b92'), { outline: 0.04 }); thighMesh.position.y = -0.2; thigh.add(thighMesh)
    const knee = joint(thigh, 0, -0.4, 0)
    const kneeCap = mesh(sphere(0.12), toon('#3b5b92')); knee.add(kneeCap)
    const shinMesh = mesh(capsule(0.115, 0.22), toon('#3b5b92'), { outline: 0.04 }); shinMesh.position.y = -0.18; knee.add(shinMesh)
    const ankle = joint(knee, 0, -0.38, 0)
    const shoe = new THREE.Group(); ankle.add(shoe)
    parts.legs[key] = { side, thigh, knee, ankle, thighMesh, kneeCap, shinMesh, shoe }
  }

  if (showName && name) {
    const label = nameSprite(name)
    label.position.y = 2.95
    root.add(label)
    parts.nameSprite = label
  }

  const character = { root, parts, state: makeState() }
  applyOutfit(character, outfit)
  return character
}

function makeState() {
  return {
    phase: 0, blink: 0, nextBlink: 2 + Math.random() * 3, emote: null, emoteTime: 0,
    throwTime: 0, pickupTime: 0, landTime: 0, castTime: 0, wasAir: false, lastAnim: 'idle',
    smoke: [], smokeTimer: 0, look: 0, lookTarget: 0, nextLook: 3, pose: null, weight: 0,
  }
}

export function applyOutfit(character, outfit = DEFAULT_OUTFIT) {
  const { parts } = character
  for (const item of parts.outfitParts) item.parent?.remove(item)
  parts.outfitParts = []
  const equipped = { ...DEFAULT_OUTFIT.equipped, ...(outfit?.equipped || {}) }
  const skin = outfit?.bodyColor || DEFAULT_OUTFIT.bodyColor
  const skinMaterial = toon(skin)
  parts.skull.material = skinMaterial
  for (const { lid } of parts.eyes) lid.material = skinMaterial
  for (const child of parts.tuft.children) child.material = toon(lighten(skin, -0.05))
  for (const object of parts.skinMeshes) object.material = skinMaterial
  const addTo = (parent, object) => { parent.add(object); parts.outfitParts.push(object) }
  const arms = Object.values(parts.arms), legs = Object.values(parts.legs)

  // Üst
  const top = WARDROBE_LOOKS[equipped.top] || WARDROBE_LOOKS['top-tee-white']
  const topMaterial = toon(top.color)
  parts.torso.material = topMaterial
  for (const trap of parts.traps || []) trap.material = topMaterial
  parts.waist.material = topMaterial
  parts.belly.material = top.model === 'tux' ? toon(top.accent) : top.model === 'jacket' ? toon('#e9ecef') : toon(lighten(top.color, 0.04))
  const longSleeves = ['hoodie', 'jacket', 'tux'].includes(top.model)
  for (const arm of arms) {
    arm.sleeve.material = topMaterial
    arm.upper.material = top.model === 'tee' || top.model === 'hawaii' || top.model === 'jersey' ? skinMaterial : topMaterial
    arm.fore.material = longSleeves ? topMaterial : skinMaterial
    arm.elbowCap.material = longSleeves ? topMaterial : skinMaterial
    arm.cuff.visible = longSleeves
    arm.cuff.material = toon(top.model === 'tux' ? '#ffffff' : lighten(top.color, -0.08))
    if (!longSleeves && top.model !== 'tank') { const hem = mesh(cyl(0.105, 0.105, 0.05, 14), toon(top.accent || lighten(top.color, -0.1))); hem.position.y = -0.12; addTo(arm.twist, hem) }
  }
  if (top.model === 'hoodie') {
    const hood = mesh(new THREE.TorusGeometry(0.3, 0.1, 10, 24, Math.PI * 1.3), toon(top.accent), { outline: 0.03 }); hood.position.set(0, 0.36, -0.14); hood.rotation.set(-0.4, 0, Math.PI * 0.85); addTo(parts.chest, hood)
    const pocket = mesh(roundedBox(0.4, 0.15, 0.04, 0.02), toon(top.accent)); pocket.position.set(0, -0.12, 0.275); addTo(parts.chest, pocket)
    for (const side of [-1, 1]) { const string = mesh(cyl(0.012, 0.012, 0.22, 6), toon('#ffffff')); string.position.set(side * 0.07, 0.15, 0.285); addTo(parts.chest, string); const tip = mesh(cyl(0.016, 0.016, 0.03, 6), toon('#dddddd')); tip.position.set(side * 0.07, 0.03, 0.288); addTo(parts.chest, tip) }
  } else if (top.model === 'jacket') {
    for (const side of [-1, 1]) { const lapel = mesh(box(0.12, 0.42, 0.04), toon(top.color)); lapel.position.set(side * 0.12, 0.08, 0.275); lapel.rotation.z = side * 0.2; addTo(parts.chest, lapel) }
    const zip = mesh(box(0.02, 0.5, 0.02), toon('#c0c0c0', { shiny: true })); zip.position.set(0, -0.02, 0.29); addTo(parts.chest, zip)
    for (let index = 0; index < 3; index++) { const stud = mesh(sphere(0.022, 8, 6), toon(top.accent, { shiny: true })); stud.position.set(0.17, 0.12 - index * 0.13, 0.27); addTo(parts.chest, stud) }
  } else if (top.model === 'tux') {
    const bow = new THREE.Group(); bow.position.set(0, 0.27, 0.27)
    for (const side of [-1, 1]) { const wing = mesh(new THREE.ConeGeometry(0.06, 0.12, 4), toon('#111111')); wing.rotation.z = side * Math.PI / 2; wing.position.x = side * 0.06; bow.add(wing) }
    bow.add(mesh(sphere(0.03), toon('#111111'))); addTo(parts.chest, bow)
    for (let index = 0; index < 3; index++) { const button = mesh(sphere(0.025, 8, 6), toon('#111111')); button.position.set(0, 0.1 - index * 0.13, [0.285, 0.3, 0.3][index]); addTo(parts.chest, button) }
    for (const side of [-1, 1]) { const tail = mesh(box(0.2, 0.36, 0.04), toon(top.color)); tail.position.set(side * 0.13, -0.08, -0.3); tail.rotation.x = 0.12; addTo(parts.spine, tail) }
  } else if (top.model === 'hawaii') {
    for (let index = 0; index < 12; index++) {
      const flower = new THREE.Group()
      for (let petal = 0; petal < 5; petal++) { const leaf = mesh(sphere(0.026, 6, 4), toon(index % 2 ? top.accent : '#ffffff')); const a = (petal / 5) * Math.PI * 2; leaf.position.set(Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0); flower.add(leaf) }
      flower.add(mesh(sphere(0.018, 6, 4), toon('#ffd60a')))
      const angle = (index / 12) * Math.PI * 2
      flower.position.set(Math.sin(angle) * 0.36, -0.15 + (index % 3) * 0.17, Math.cos(angle) * 0.29); flower.lookAt(flower.position.clone().multiplyScalar(3)); addTo(parts.chest, flower)
    }
  } else if (top.model === 'jersey') {
    const stripe = mesh(box(0.74, 0.08, 0.62), toon(top.accent)); stripe.position.set(0, 0.16, 0); addTo(parts.chest, stripe)
    const number = mesh(box(0.12, 0.22, 0.03), toon(top.accent)); number.position.set(0, -0.08, 0.288); addTo(parts.chest, number)
  } else if (top.model === 'tee') {
    const collar = mesh(new THREE.TorusGeometry(0.16, 0.03, 8, 20), toon(top.accent)); collar.rotation.x = Math.PI / 2; collar.position.y = 0.34; addTo(parts.chest, collar)
  }

  // Pantolon
  const pants = WARDROBE_LOOKS[equipped.pants] || WARDROBE_LOOKS['pants-jeans']
  const pantsMaterial = toon(pants.color, { shiny: Boolean(pants.shiny) })
  parts.pelvis.material = pantsMaterial
  for (const leg of legs) {
    leg.thighMesh.material = pantsMaterial
    leg.shinMesh.material = pants.model === 'short' ? skinMaterial : pantsMaterial
    leg.kneeCap.material = pants.model === 'short' ? skinMaterial : pantsMaterial
    if (pants.model === 'cargo') { const pocket = mesh(roundedBox(0.08, 0.15, 0.18, 0.02), toon(lighten(pants.color, -0.08))); pocket.position.set(leg.side * 0.13, -0.22, 0); addTo(leg.thigh, pocket) }
    if (pants.model === 'short') { const hem = mesh(cyl(0.145, 0.145, 0.05, 16), toon(lighten(pants.color, -0.1))); hem.position.y = -0.4; addTo(leg.thigh, hem) }
    if (pants.model === 'jeans' || !pants.model) { const seam = mesh(box(0.012, 0.5, 0.012), toon(lighten(pants.color, 0.18))); seam.position.set(leg.side * 0.135, -0.2, 0); addTo(leg.thigh, seam) }
    if (pants.accent) { const stripe = mesh(cyl(0.135, 0.135, 0.04, 16), toon(pants.accent)); stripe.position.y = -0.12; addTo(leg.knee, stripe) }
  }
  const belt = mesh(cyl(0.355, 0.355, 0.08, 24), toon(lighten(pants.color, -0.12))); belt.position.y = 0.12; belt.scale.z = 0.82; addTo(parts.hips, belt)
  const buckle = mesh(roundedBox(0.1, 0.07, 0.03, 0.01), toon('#d4a373', { shiny: true })); buckle.position.set(0, 0.12, 0.3); addTo(parts.hips, buckle)

  // Ayakkabılar
  const shoes = WARDROBE_LOOKS[equipped.shoes] || WARDROBE_LOOKS['shoes-sneakers']
  for (const leg of legs) {
    leg.shoe.clear()
    const main = toon(shoes.color, { shiny: Boolean(shoes.shiny) })
    if (shoes.model === 'boot') {
      const shaft = mesh(cyl(0.13, 0.13, 0.24, 16), main, { outline: 0.04 }); shaft.position.y = 0.02; leg.shoe.add(shaft)
      const foot = mesh(capsule(0.12, 0.16), main, { outline: 0.04 }); foot.rotation.x = Math.PI / 2; foot.position.set(0, -0.08, 0.07); leg.shoe.add(foot)
      const heel = mesh(box(0.2, 0.06, 0.12), toon(lighten(shoes.color, -0.15))); heel.position.set(0, -0.18, -0.06); leg.shoe.add(heel)
    } else if (shoes.model === 'slipper') {
      const foot = mesh(capsule(0.13, 0.18), main, { outline: 0.04 }); foot.rotation.x = Math.PI / 2; foot.position.set(0, -0.08, 0.08); foot.scale.y = 1.1; leg.shoe.add(foot)
      const beak = mesh(sphere(0.08), toon(shoes.accent)); beak.position.set(0, -0.06, 0.3); beak.scale.set(1.2, 0.4, 1); leg.shoe.add(beak)
      for (const side of [-1, 1]) { const eye = mesh(sphere(0.03), toon('#111111')); eye.position.set(side * 0.06, 0.0, 0.2); leg.shoe.add(eye) }
    } else {
      const foot = mesh(capsule(0.12, 0.16), main, { outline: 0.04 }); foot.rotation.x = Math.PI / 2; foot.position.set(0, -0.07, 0.07); leg.shoe.add(foot)
      const sole = mesh(capsule(0.126, 0.17), toon(shoes.accent || '#ffffff')); sole.rotation.x = Math.PI / 2; sole.scale.set(1.02, 1.02, 0.38); sole.position.set(0, -0.15, 0.07); leg.shoe.add(sole)
      for (let index = 0; index < 3; index++) { const lace = mesh(box(0.14, 0.018, 0.02), toon(shoes.accent || '#ffffff')); lace.position.set(0, 0.02 - index * 0.025, 0.08 + index * 0.05); leg.shoe.add(lace) }
      const swoosh = mesh(box(0.012, 0.035, 0.16), toon(shoes.accent || '#ffffff')); swoosh.position.set(leg.side * 0.125, -0.08, 0.06); leg.shoe.add(swoosh)
    }
  }

  const hat = buildHat(WARDROBE_LOOKS[equipped.hat] || { model: 'none' })
  parts.tuft.visible = !hat
  if (hat) addTo(parts.hatAnchor, hat)
  const glasses = buildGlasses(WARDROBE_LOOKS[equipped.glasses] || { model: 'none' })
  if (glasses) addTo(parts.glassesAnchor, glasses)
}

// ---------- Animasyon ----------
// Poz kanalları. Kol kanalları "dışa doğru pozitif" yazılır, uygulanırken tarafla çarpılır.
const ARM_KEYS = ['sx', 'sy', 'sz', 'tw', 'ex', 'wx', 'wy', 'wz', 'curl', 'thumb', 'index', 'spread', 'lift']
const LEG_KEYS = ['tx', 'tz', 'kx', 'ax']
function restPose() {
  const pose = { bodyY: 0, hipX: 0, hipYaw: 0, hipRoll: 0, spineX: 0, spineY: 0, spineZ: 0, chestX: 0, chestY: 0, headX: 0, headY: 0, headZ: 0, jaw: 0, squint: 0, brow: 0 }
  for (const side of ['r', 'l']) {
    Object.assign(pose, { [`${side}sx`]: 0.04, [`${side}sy`]: 0, [`${side}sz`]: 0.1, [`${side}tw`]: 0, [`${side}ex`]: -0.18, [`${side}wx`]: 0, [`${side}wy`]: 1.35, [`${side}wz`]: 0, [`${side}curl`]: 0.35, [`${side}thumb`]: 0.2, [`${side}index`]: -1, [`${side}spread`]: 0.1, [`${side}lift`]: 0 })
    Object.assign(pose, { [`${side}tx`]: 0, [`${side}tz`]: 0, [`${side}kx`]: 0.04, [`${side}ax`]: 0 })
  }
  return pose
}
const POSE_KEYS = Object.keys(restPose())

const smooth = t => t * t * (3 - 2 * t)
// Ara kare: [[zaman, değer], ...] dizisinde yumuşak geçiş
function kf(time, keys) {
  if (time <= keys[0][0]) return keys[0][1]
  for (let index = 1; index < keys.length; index++) {
    const [t1, v1] = keys[index]
    if (time <= t1) {
      const [t0, v0] = keys[index - 1]
      return v0 + (v1 - v0) * smooth((time - t0) / Math.max(1e-6, t1 - t0))
    }
  }
  return keys[keys.length - 1][1]
}

// İfadeler: süre ve zamana bağlı kısmi poz.
const EMOTES_DEF = {
  wave: { duration: 2.8, pose: e => {
    const lift = kf(e, [[0, 0], [0.35, 1], [2.4, 1], [2.8, 0]])
    return { rsz: 0.1 + lift * 2.35, rsx: -0.25 * lift, rtw: 0.35 * lift, rex: -0.18 - lift * (0.55 + Math.sin(e * 10) * 0.25), rwz: lift * Math.sin(e * 10) * 0.45, rwy: 1.35 - lift * 1.35, rcurl: 0.35 - lift * 0.33, rspread: 0.1 + lift * 0.9, rthumb: 0.2 - lift * 0.2, headZ: -0.12 * lift, headY: -0.1 * lift, jaw: 0.18 * lift, spineZ: 0.06 * lift }
  } },
  dance: { duration: 6, pose: e => {
    const beat = e * Math.PI * 2 * 1.9
    const s = Math.sin(beat), up = s > 0 ? 1 : 0, bounce = Math.abs(Math.sin(beat))
    return {
      bodyY: -0.04 + bounce * 0.1, hipX: Math.sin(beat / 2) * 0.09, hipYaw: Math.sin(beat / 2) * 0.25, spineZ: -Math.sin(beat / 2) * 0.12, chestY: -Math.sin(beat / 2) * 0.3, headZ: Math.sin(beat) * 0.15, headX: -0.08,
      rsz: up ? 2.35 : -0.25, rsx: up ? -0.45 : -0.55, rex: up ? -0.1 : -1.2, rcurl: up ? 1 : 0.6, rindex: up ? 0 : -1, rthumb: 0.8, rwy: 0.6,
      lsz: up ? 0.2 : 1.1, lsx: up ? -0.2 : 0.1, lex: up ? -1.5 : -1.4, lcurl: 0.6, lwy: 1,
      rkx: 0.25 + up * 0.35, lkx: 0.25 + (1 - up) * 0.35, rtx: -0.15 - up * 0.25, ltx: -0.15 - (1 - up) * 0.25, rtz: -0.08, ltz: 0.08,
      jaw: 0.12,
    }
  } },
  clap: { duration: 2.8, pose: e => {
    const lift = kf(e, [[0, 0], [0.3, 1], [2.4, 1], [2.8, 0]])
    const c = Math.abs(Math.sin(e * 9))
    const inward = -0.18 - (1 - c) * 0.3
    return { rsx: -1.15 * lift, lsx: -1.15 * lift, rsz: 0.1 + (inward - 0.1) * lift, lsz: 0.1 + (inward - 0.1) * lift, rex: -0.18 - 1.05 * lift, lex: -0.18 - 1.05 * lift, rwy: 1.35, lwy: 1.35, rcurl: 0.1, lcurl: 0.1, rspread: 0.3, lspread: 0.3, rthumb: 0, lthumb: 0, jaw: 0.25 * lift, squint: 0.3 * lift, bodyY: c * 0.015 }
  } },
  laugh: { duration: 3, pose: e => {
    const lift = kf(e, [[0, 0], [0.25, 1], [2.6, 1], [3, 0]])
    const shake = Math.sin(e * 22)
    return { spineX: -0.22 * lift, chestX: -0.1 * lift, headX: (-0.3 + shake * 0.05) * lift, bodyY: Math.abs(Math.sin(e * 11)) * 0.035 * lift, jaw: (0.42 + shake * 0.12) * lift, squint: 0.8 * lift, brow: 0.5 * lift,
      rsx: -0.55 * lift, lsx: -0.55 * lift, rsz: 0.1 - 0.45 * lift, lsz: 0.1 - 0.45 * lift, rex: -0.18 - 1.45 * lift, lex: -0.18 - 1.45 * lift, rwy: 2.2, lwy: 2.2, rcurl: 0.3, lcurl: 0.3, rkx: 0.2 * lift, lkx: 0.2 * lift }
  } },
  point: { duration: 2.4, pose: e => {
    const lift = kf(e, [[0, 0], [0.3, 1], [2.0, 1], [2.4, 0]])
    return { rsx: -1.5 * lift, rsz: 0.1 - 0.05 * lift, rex: -0.18 + 0.14 * lift, rwy: 1.35 - 0.3 * lift, rwx: 0.1 * lift, rcurl: 0.35 + 0.65 * lift, rindex: 0, rthumb: 0.2 + 0.7 * lift, chestY: 0.15 * lift, headY: 0.1 * lift, jaw: 0.15 * lift, brow: 0.3 * lift }
  } },
  sit: { duration: Infinity, pose: () => ({}) },
  facepalm: { duration: 2.8, pose: e => {
    const lift = kf(e, [[0, 0], [0.4, 1], [2.3, 1], [2.8, 0]])
    const shake = Math.sin(e * 5) * 0.12 * lift
    return { rsx: -0.95 * lift, rsz: 0.1 - 0.52 * lift, rsy: 0.3 * lift, rex: -0.18 - 2.05 * lift, rwx: -0.4 * lift, rwy: 1.35 + 0.9 * lift, rcurl: 0.15, rspread: 0.4, headX: 0.42 * lift, headY: shake, spineX: 0.18 * lift, chestX: 0.12 * lift, lsx: -0.2 * lift, lex: -0.5, squint: 0.9 * lift }
  } },
  cheer: { duration: 2.8, pose: e => {
    const lift = kf(e, [[0, 0], [0.25, 1], [2.4, 1], [2.8, 0]])
    const hop = Math.max(0, Math.sin(e * 8))
    return { rsz: 0.1 + 2.55 * lift, lsz: 0.1 + 2.55 * lift, rsx: -0.25 * lift, lsx: -0.25 * lift, rex: -0.18 - 0.25 * lift + hop * 0.2, lex: -0.18 - 0.25 * lift + hop * 0.2, rcurl: 0.35 + 0.65 * lift, lcurl: 0.35 + 0.65 * lift, rthumb: 0.9, lthumb: 0.9, rwy: 0.5, lwy: 0.5, bodyY: hop * 0.14 * lift, rkx: (1 - hop) * 0.3 * lift, lkx: (1 - hop) * 0.3 * lift, rtx: -(1 - hop) * 0.15 * lift, ltx: -(1 - hop) * 0.15 * lift, jaw: 0.5 * lift, headX: -0.2 * lift, squint: 0.4 * lift }
  } },
  shrug: { duration: 2.2, pose: e => {
    const lift = kf(e, [[0, 0], [0.35, 1], [1.7, 1], [2.2, 0]])
    return { rlift: 0.08 * lift, llift: 0.08 * lift, rsz: 0.1 + 0.42 * lift, lsz: 0.1 + 0.42 * lift, rsx: -0.15 * lift, lsx: -0.15 * lift, rtw: -0.6 * lift, ltw: -0.6 * lift, rex: -0.18 - 1.3 * lift, lex: -0.18 - 1.3 * lift, rwy: 1.35 - 2.5 * lift, lwy: 1.35 - 2.5 * lift, rcurl: 0.1, lcurl: 0.1, rspread: 0.6, lspread: 0.6, headZ: 0.22 * lift, headX: 0.05, brow: 1 * lift, jaw: 0.08 * lift }
  } },
  thumbs: { duration: 2.4, pose: e => {
    const lift = kf(e, [[0, 0], [0.3, 1], [2.0, 1], [2.4, 0]])
    return { rsx: -0.55 * lift, rsz: 0.1 + 0.15 * lift, rex: -0.18 - 1.35 * lift, rwy: 1.35 - 2.75 * lift, rwx: 0.1 * lift, rcurl: 0.35 + 0.65 * lift, rthumb: 0.2 - 0.2 * lift, rindex: -1, headZ: -0.12 * lift, jaw: 0.2 * lift, squint: 0.35 * lift, brow: 0.3 * lift }
  } },
  flex: { duration: 2.8, pose: e => {
    const lift = kf(e, [[0, 0], [0.4, 1], [2.4, 1], [2.8, 0]])
    const pump = Math.sin(e * 6) * 0.08 * lift
    return { rsz: 0.1 + 1.45 * lift, lsz: 0.1 + 1.45 * lift, rtw: 1.55 * lift, ltw: 1.55 * lift, rex: -0.18 - (1.85 + pump) * lift, lex: -0.18 - (1.85 + pump) * lift, rcurl: 0.35 + 0.65 * lift, lcurl: 0.35 + 0.65 * lift, rthumb: 0.9, lthumb: 0.9, rwy: 0.2, lwy: 0.2, chestX: -0.12 * lift, spineX: -0.05 * lift, headX: -0.12 * lift, jaw: 0.1 * lift, brow: -0.4 * lift, rtz: -0.08 * lift, ltz: 0.08 * lift }
  } },
}

export function playEmote(character, emote) {
  if (emote === 'smoke') { startSmoking(character); return }
  if (emote === 'smoke-drag') { takeDrag(character); return }
  if (emote === 'smoke-flick') { flickCigarette(character); return }
  if (!EMOTES_DEF[emote]) return
  character.state.emote = emote
  character.state.emoteTime = 0
}
// İki kemikli ters kinematik: sağ el (avuç) kafaya göre verilen noktaya uzanır.
const ikTemp = { a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion(), p: new THREE.Quaternion(), m: new THREE.Matrix4() }
const MOUTH_REACH_TARGET = new THREE.Vector3(-0.33, -0.15, 0.33)
function applyMouthReach(parts, weight) {
  const arm = parts.arms.r
  parts.root.updateMatrixWorld(true)
  const shoulder = arm.shoulder.getWorldPosition(ikTemp.a)
  const target = parts.head.localToWorld(ikTemp.b.copy(MOUTH_REACH_TARGET))
  const L1 = 0.34, L2 = 0.46
  const toTarget = target.clone().sub(shoulder)
  const d = Math.max(Math.abs(L1 - L2) + 0.02, Math.min(L1 + L2 - 0.02, toTarget.length()))
  const dir = toTarget.normalize()
  const rootQuaternion = parts.root.getWorldQuaternion(ikTemp.q)
  // Dirsek aşağı ve dışa (karakterin sağına) baksın
  const pole = new THREE.Vector3(-0.7, -1, -0.15).applyQuaternion(rootQuaternion).normalize()
  const clamp = value => Math.max(-1, Math.min(1, value))
  const a1 = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)))
  const bend = Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)))
  const normal = new THREE.Vector3().crossVectors(dir, pole)
  if (normal.lengthSq() < 1e-6) return
  normal.normalize()
  const upper = dir.clone().applyAxisAngle(normal, a1)
  const zAxis = dir.clone().sub(upper.clone().multiplyScalar(dir.dot(upper))).normalize()
  const yAxis = upper.clone().negate()
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize()
  const desired = new THREE.Quaternion().setFromRotationMatrix(ikTemp.m.makeBasis(xAxis, yAxis, zAxis))
  const parentQuaternion = arm.shoulder.parent.getWorldQuaternion(ikTemp.p).invert()
  const local = parentQuaternion.multiply(desired)
  arm.shoulder.quaternion.slerp(local, weight)
  arm.twist.rotation.y *= 1 - weight
  arm.elbow.rotation.x = arm.elbow.rotation.x * (1 - weight) - bend * weight
  // Avuç yüze dönük, parmaklar yukarı; sigara ağız köşesine yatay uzanır
  arm.wrist.rotation.set(arm.wrist.rotation.x * (1 - weight) + 0.15 * weight, arm.wrist.rotation.y * (1 - weight) + (-arm.side * 1.0) * weight, arm.wrist.rotation.z * (1 - weight) + arm.side * 0.35 * weight)
}

// ---------- Sigara ----------
// "Sigara" ifadesi sigarayı ele verir; 1 ile bir nefes çekilir, sigara her nefeste kısalır,
// bitince ya da 2 ile el silkerek fırlatılır.
const DRAG_TIME = 3.4
export function isSmoking(character) { return Boolean(character.state.cig) }
export function startSmoking(character) {
  if (character.state.cig) return
  character.state.cig = { length: 1, drag: 0, flick: 0, tap: 4 + Math.random() * 3 }
  character.state.emote = null
}
export function takeDrag(character) {
  const cig = character.state.cig
  if (!cig || cig.drag > 0 || cig.flick > 0) return false
  cig.drag = 0.0001
  return true
}
export function flickCigarette(character) {
  const cig = character.state.cig
  if (!cig || cig.flick > 0) return false
  cig.flick = 0.0001
  cig.drag = 0
  return true
}

export function playThrow(character) { character.state.throwTime = 0.0001; character.state.emote = null }
export function playPickup(character) { character.state.pickupTime = 0.0001; character.state.emote = null }
export function isPickupHidingItem(character) { const t = character.state.pickupTime; return t > 0 && t < 0.34 }

const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt))

function locomotionPose(state, anim, time, holding, charge, dt) {
  const pose = restPose()
  // Nefes alma, ağırlık aktarımı, etrafa bakınma
  const breath = Math.sin(time * 1.9)
  pose.chestX = breath * 0.015; pose.rlift = pose.llift = breath * 0.008
  state.nextLook -= dt
  if (state.nextLook <= 0) { state.lookTarget = (Math.random() - 0.5) * 0.9; state.nextLook = 2.5 + Math.random() * 4 }
  state.look = damp(state.look, state.lookTarget, 2.5, dt)
  if (anim === 'idle' || anim === 'charge') {
    const shift = Math.sin(time * 0.55)
    pose.hipX = shift * 0.025; pose.hipRoll = shift * 0.03; pose.spineZ = -shift * 0.025
    pose.rkx = 0.04 + Math.max(0, shift) * 0.08; pose.lkx = 0.04 + Math.max(0, -shift) * 0.08
    pose.headY = state.look * 0.6; pose.headX = Math.sin(time * 0.7) * 0.03
    pose.rsx = 0.04 + breath * 0.02; pose.lsx = 0.04 - breath * 0.02
  }
  if (anim === 'walk' || anim === 'run') {
    const run = anim === 'run'
    const p = state.phase
    const stride = run ? 0.85 : 0.55
    const s = Math.sin(p), c = Math.cos(p)
    pose.rtx = -stride * s; pose.ltx = stride * s
    pose.rkx = 0.08 + Math.max(0, c) * (run ? 1.55 : 0.95) + Math.max(0, s) * 0.12
    pose.lkx = 0.08 + Math.max(0, -c) * (run ? 1.55 : 0.95) + Math.max(0, -s) * 0.12
    pose.rax = Math.max(0, -s) * 0.35 - Math.max(0, c) * 0.2; pose.lax = Math.max(0, s) * 0.35 - Math.max(0, -c) * 0.2
    pose.rsx = stride * 0.95 * s; pose.lsx = -stride * 0.95 * s
    pose.rex = run ? -1.45 : -0.42 - Math.max(0, -s) * 0.3; pose.lex = run ? -1.45 : -0.42 - Math.max(0, s) * 0.3
    pose.rsz = pose.lsz = run ? 0.22 : 0.12
    pose.rcurl = pose.lcurl = run ? 0.8 : 0.45
    pose.bodyY = (run ? 0.06 : 0.035) * Math.cos(2 * p) - (run ? 0.05 : 0.01)
    pose.hipYaw = -s * (run ? 0.16 : 0.1); pose.chestY = s * (run ? 0.24 : 0.14); pose.hipX = s * (run ? 0.01 : 0.025)
    pose.spineX = run ? 0.22 : 0.05; pose.headX = run ? -0.12 : -0.02
    pose.hipRoll = -s * 0.04
  }
  if (anim === 'jump' || anim === 'fall') {
    const rising = anim === 'jump'
    pose.rsz = pose.lsz = rising ? 1.7 : 1.15; pose.rsx = pose.lsx = rising ? -0.5 : -0.2; pose.rex = pose.lex = -0.4
    pose.rcurl = pose.lcurl = 0.15; pose.rspread = pose.lspread = 0.6
    pose.rtx = rising ? -0.85 : -0.35; pose.rkx = rising ? 1.25 : 0.6; pose.ltx = rising ? 0.15 : -0.1; pose.lkx = rising ? 0.55 : 0.35
    pose.rax = 0.4; pose.lax = 0.3
    pose.spineX = rising ? 0.08 : -0.06; pose.headX = rising ? -0.15 : 0.12; pose.jaw = rising ? 0.25 : 0.1
  }
  if (anim === 'sit') {
    pose.bodyY = -0.45; pose.rtx = pose.ltx = -1.5; pose.rkx = pose.lkx = 1.5; pose.rax = pose.lax = -0.1; pose.rtz = -0.06; pose.ltz = 0.06
    pose.rsx = pose.lsx = -0.5; pose.rex = pose.lex = -0.85; pose.rsz = pose.lsz = 0.05; pose.rwy = pose.lwy = 2.2; pose.rcurl = pose.lcurl = 0.5
    pose.spineX = -0.08; pose.headY = state.look * 0.5
  }
  if (anim === 'swim') {
    const stroke = time * 5.2
    pose.spineX = 1.15; pose.bodyY = -0.55; pose.headX = -0.95
    pose.rsx = -Math.PI + ((stroke % (Math.PI * 2)) - Math.PI); pose.lsx = -Math.PI + (((stroke + Math.PI) % (Math.PI * 2)) - Math.PI)
    pose.rex = pose.lex = -0.25; pose.rcurl = pose.lcurl = 0.1; pose.rsz = pose.lsz = 0.25; pose.rwy = pose.lwy = 0
    pose.rtx = Math.sin(time * 11) * 0.35; pose.ltx = -Math.sin(time * 11) * 0.35; pose.rkx = pose.lkx = 0.2
  }
  if (anim === 'fish') {
    const bob = Math.sin(time * 1.4) * 0.03
    pose.rsx = -0.85 + bob; pose.rex = -0.85; pose.rsz = 0.05; pose.rwy = 1.35; pose.rcurl = 0.95; pose.rthumb = 0.8
    pose.lsx = -0.75 + bob; pose.lsz = -0.28; pose.lex = -1.15; pose.lwy = 1.6; pose.lcurl = 0.95; pose.lthumb = 0.7
    pose.spineX = 0.06; pose.headX = 0.12; pose.rkx = pose.lkx = 0.12; pose.rtx = -0.1; pose.ltx = 0.12
  }
  if (holding && anim !== 'fish' && anim !== 'swim') {
    pose.rsx = Math.min(pose.rsx, anim === 'run' ? pose.rsx : -0.35); pose.rex = Math.min(pose.rex, -1.05); pose.rcurl = 0.88; pose.rthumb = 0.75; pose.rwy = 1.6
  }
  // Fırlatmaya kurulma: kol geride, gövde dönük, ağırlık arka ayakta
  if (anim === 'charge' || charge > 0) {
    const k = smooth(Math.min(1, 0.25 + charge))
    pose.rsx = 0.25 + k * 1.05; pose.rsz = 0.55 + k * 0.5; pose.rtw = 0.6 * k; pose.rex = -1.35 - k * 0.45; pose.rwx = 0.35 * k; pose.rcurl = 0.9; pose.rthumb = 0.8
    pose.lsx = -0.75 * k; pose.lsz = 0.55 * k; pose.lex = -0.5; pose.lcurl = 0.2; pose.lspread = 0.6
    pose.chestY = -0.55 * k; pose.hipYaw = -0.25 * k; pose.spineX = -0.06 * k; pose.spineZ = 0.08 * k
    pose.rtx = 0.25 * k; pose.rkx = 0.35 * k; pose.ltx = -0.35 * k; pose.lkx = 0.15 * k; pose.bodyY = -0.06 * k
    pose.headY = 0.35 * k
  }
  return pose
}

function overlayPose(pose, partial, weight) {
  if (!partial || weight <= 0) return
  for (const key in partial) {
    const value = partial[key]
    if (value === undefined || !(key in pose)) continue
    pose[key] = pose[key] + (value - pose[key]) * weight
  }
}

export function animateCharacter(character, dt, { anim = 'idle', speed = 0, charge = 0, holding = false, talking = false, firstPerson = false, scene = null } = {}) {
  const { parts, state } = character
  const time = performance.now() / 1000
  state.phase += dt * (anim === 'run' ? 10.5 : anim === 'walk' ? 7.2 : 0)

  // İniş: havadan yere değince dizler esner
  const airborne = anim === 'jump' || anim === 'fall'
  if (state.wasAir && !airborne && anim !== 'swim') state.landTime = 0.0001
  state.wasAir = airborne
  if (anim === 'fish' && state.lastAnim !== 'fish') state.castTime = 0.0001
  state.lastAnim = anim

  if (state.emote && ['walk', 'run', 'jump', 'fall', 'swim'].includes(anim) && state.emote !== 'dance') state.emote = null
  if (state.emote) {
    state.emoteTime += dt
    if (state.emoteTime > (EMOTES_DEF[state.emote]?.duration ?? 2.5)) state.emote = null
  }
  const emote = state.emote, e = state.emoteTime
  const pose = locomotionPose(state, emote === 'sit' ? 'sit' : anim, time, holding, charge, dt)

  // İfade katmanı (girişte/çıkışta yumuşak)
  if (emote && emote !== 'sit') {
    const def = EMOTES_DEF[emote]
    const fadeIn = Math.min(1, e / 0.18)
    overlayPose(pose, def.pose(e), fadeIn)
  }

  // Sigara elde: dinlenme, nefes çekme ve fırlatma pozları
  const cig = state.cig
  if (cig) {
    if (cig.drag > 0) cig.drag += dt
    if (cig.flick > 0) cig.flick += dt
    const d = cig.drag
    const toMouth = d > 0 ? kf(d, [[0, 0], [0.7, 1], [1.75, 1], [2.25, 0], [DRAG_TIME, 0]]) : 0
    state.cigReach = toMouth
    const flick = cig.flick > 0 ? kf(cig.flick, [[0, 0], [0.18, 1], [0.32, 0.2], [0.55, 0]]) : 0
    cig.tap -= dt
    const tap = !d && !cig.flick && cig.tap < 0 && cig.tap > -0.45 ? Math.sin((cig.tap + 0.45) * 40) * 0.25 : 0
    if (cig.tap < -0.45) cig.tap = 5 + Math.random() * 4
    overlayPose(pose, {
      // Ağzın sağ köşesine götür: el yüzün önünde değil yanında durur, sigara görünür kalır.
      rsx: -0.32 - toMouth * 1.22 + flick * 0.35, rsz: 0.08 - toMouth * 0.3, rsy: toMouth * 0.12, rtw: -0.05 - toMouth * 0.25,
      rex: -1.35 - toMouth * 0.4 + flick * 0.4, rwx: -0.2 + toMouth * 0.05 - flick * 0.9, rwy: 1.9 + toMouth * 0.35, rwz: tap + flick * 0.6,
      rcurl: 0.85, rindex: flick > 0.3 ? 0.05 : 0.2, rthumb: flick > 0.3 ? 0.1 : 0.55, rspread: 0.25,
      headY: (pose.headY || 0) - toMouth * 0.22, headZ: (pose.headZ || 0) + toMouth * 0.08,
      squint: d > 0.8 && d < 1.75 ? 0.5 : pose.squint,
      jaw: d > 2.25 && d < 3.2 ? 0.17 : toMouth > 0.9 ? 0.05 : pose.jaw,
      headX: d > 2.25 && d < 3.2 ? -0.26 : pose.headX,
    }, ['walk', 'run'].includes(anim) && !d ? 0.75 : 1)
    if (d > 0.8 && d < 1.75) cig.length = Math.max(0, cig.length - dt * 0.095)
    if (d >= DRAG_TIME) { cig.drag = 0; if (cig.length < 0.18) cig.flick = 0.0001 }
  }

  // Eğilip eşya alma: çömel, uzan, kavra, kalk
  if (state.pickupTime > 0) {
    state.pickupTime += dt
    const t = state.pickupTime
    const down = kf(t, [[0, 0], [0.26, 1], [0.38, 1], [0.7, 0]])
    const grab = kf(t, [[0, 0], [0.28, 0], [0.36, 1], [0.7, 1]])
    overlayPose(pose, {
      bodyY: -0.42, rtx: -1.0, ltx: -0.55, rkx: 1.55, lkx: 1.05, rax: -0.5, lax: -0.3, spineX: 0.55, chestX: 0.15, headX: -0.25,
      rsx: -1.05, rsz: 0.12, rex: -0.12, rwx: 0.25, rwy: 1.1, rcurl: grab * 0.9, rthumb: 0.2 + grab * 0.6, rspread: (1 - grab) * 0.6,
      lsx: -0.25, lex: -0.9, lsz: 0.3,
    }, down)
    if (t > 0.72) state.pickupTime = 0
  }

  // Fırlatma: hızlı savuruş, öne adım, kolu gövdenin önünden geçir, toparlan
  if (state.throwTime > 0) {
    state.throwTime += dt
    const t = state.throwTime
    const w = kf(t, [[0, 1], [0.5, 1], [0.75, 0]])
    const swing = kf(t, [[0, 0], [0.12, 1], [0.5, 1]])
    overlayPose(pose, {
      rsx: 1.1 - swing * 2.5, rsz: 1.0 - swing * 1.05, rtw: 0.6 - swing * 0.9, rex: -1.6 + swing * 1.25, rwx: 0.35 - swing * 0.7, rcurl: kf(t, [[0, 0.9], [0.09, 0.9], [0.13, 0.05], [0.5, 0.3]]), rthumb: 0.2, rspread: 0.5,
      chestY: -0.5 + swing * 1.0, hipYaw: -0.2 + swing * 0.4, spineX: -0.05 + swing * 0.3, headY: 0.3 - swing * 0.3,
      lsx: -0.6 + swing * 0.8, lsz: 0.5 - swing * 0.2, lex: -0.5 - swing * 0.9,
      rtx: 0.2 + swing * 0.15, rkx: 0.3, ltx: -0.35 - swing * 0.2, lkx: 0.2 + swing * 0.25, bodyY: -0.04 - swing * 0.05,
    }, w)
    if (t > 0.78) state.throwTime = 0
  }

  // Olta atma
  if (state.castTime > 0) {
    state.castTime += dt
    const t = state.castTime
    const w = kf(t, [[0, 1], [0.55, 1], [0.8, 0]])
    const swing = kf(t, [[0, 0], [0.25, 0], [0.4, 1]])
    overlayPose(pose, { rsx: 0.2 - swing * 1.25, rex: -1.6 + swing * 0.9, lsx: -0.2 - swing * 0.6, lex: -1.3, spineX: -0.12 + swing * 0.2, chestY: -0.3 + swing * 0.35 }, w)
    if (t > 0.8) state.castTime = 0
  }

  // Yere iniş esnemesi
  if (state.landTime > 0) {
    state.landTime += dt
    const w = kf(state.landTime, [[0, 0], [0.06, 1], [0.3, 0]])
    overlayPose(pose, { bodyY: -0.2, rtx: -0.6, ltx: -0.5, rkx: 1.15, lkx: 1.05, rax: -0.35, lax: -0.35, spineX: 0.25, rsz: 0.7, lsz: 0.7, rsx: -0.4, lsx: -0.4 }, w)
    if (state.landTime > 0.32) state.landTime = 0
  }

  // Birinci şahıs: eller kameranın görebileceği yerde, önde durur
  if (firstPerson && !emote && !state.throwTime && !state.pickupTime && anim !== 'swim') {
    const sway = Math.sin(state.phase) * (['walk', 'run'].includes(anim) ? 0.08 : 0)
    overlayPose(pose, { rsx: -1.45 + sway, lsx: -1.45 - sway, rsz: -0.16, lsz: -0.16, rex: -1.0, lex: -1.0, rwy: 1.0, lwy: 1.0, rwx: -0.35, lwx: -0.35, rcurl: holding || cig ? 0.85 : 0.45, lcurl: 0.45 }, charge > 0 || cig?.drag > 0 ? 0.3 : 0.9)
  }

  // Konuşma: gaga ses gibi açılıp kapanır
  if (talking) pose.jaw = Math.max(pose.jaw, Math.max(0, Math.sin(time * 17) * 0.5 + Math.sin(time * 7.3) * 0.25) * 0.42)

  // Uygula (yumuşatılmış)
  const current = state.pose || (state.pose = restPose())
  const rate = 15
  for (const key of POSE_KEYS) current[key] = damp(current[key], pose[key], key === 'jaw' ? 24 : key.endsWith('curl') || key.endsWith('thumb') || key.endsWith('index') ? 20 : rate, dt)
  const p = current
  parts.body.position.y = p.bodyY
  parts.hips.position.x = p.hipX
  parts.hips.rotation.set(0, p.hipYaw, p.hipRoll)
  parts.spine.rotation.set(p.spineX, 0, p.spineZ)
  parts.chest.rotation.set(p.chestX, p.chestY - p.hipYaw * 0.5, 0)
  parts.head.rotation.set(p.headX + Math.sin(time * 1.3) * 0.02, p.headY - p.chestY * 0.4, p.headZ)
  parts.beakJaw.rotation.x = p.jaw
  parts.torso.scale.y = 1 + Math.sin(time * 1.9) * 0.015
  for (const key of ['r', 'l']) {
    const arm = parts.arms[key], side = arm.side
    arm.shoulder.position.y = 0.15 + p[`${key}lift`]
    arm.shoulder.rotation.set(p[`${key}sx`], -side * p[`${key}sy`], side * p[`${key}sz`])
    arm.twist.rotation.y = side * p[`${key}tw`]
    arm.elbow.rotation.x = p[`${key}ex`]
    arm.wrist.rotation.set(p[`${key}wx`], -side * p[`${key}wy`], side * p[`${key}wz`])
    poseHand(arm.hand, p[`${key}curl`], p[`${key}thumb`], pose[`${key}index`], p[`${key}spread`], 22, dt)
    const leg = parts.legs[key]
    leg.thigh.rotation.set(p[`${key}tx`], 0, side * p[`${key}tz`])
    leg.knee.rotation.x = p[`${key}kx`]
    leg.ankle.rotation.x = p[`${key}ax`] - p[`${key}tx`] * 0.25
  }
  // Sigara içerken sağ el ters kinematikle ağzın sağ köşesine uzanır (yüzün içine girmez)
  if (state.cig && state.cigReach > 0.001) applyMouthReach(parts, smooth(Math.min(1, state.cigReach)))

  // Tutulan eşya, eğilip alma sırasında el yere değince görünür
  parts.rightHand.visible = !isPickupHidingItem(character)

  // Göz kırpma, kısma, kaş
  state.nextBlink -= dt
  if (state.nextBlink <= 0) { state.blink = 0.15; state.nextBlink = 2.5 + Math.random() * 4 }
  const closed = state.blink > 0 ? 1 : p.squint * 0.75
  if (state.blink > 0) state.blink -= dt
  for (const { lid, brow, pupil, side } of parts.eyes) {
    lid.rotation.x = damp(lid.rotation.x, -1.6 + closed * 1.55, 30, dt)
    brow.position.y = 0.2 + p.brow * 0.05
    brow.rotation.z = Math.PI / 2 + side * (0.15 - p.brow * 0.12)
    pupil.position.x = side * -0.01 + state.look * 0.025
  }

  // Sigara modeli: işaret ve orta parmak arasında; boyu her nefeste kısalır
  if (cig && !parts.cigarette) {
    const group = new THREE.Group()
    const filter = mesh(cyl(0.0205, 0.0205, 0.07, 10), toon('#d9894a')); filter.position.y = -0.09; group.add(filter)
    const band = mesh(cyl(0.021, 0.021, 0.006, 10), toon('#c9a227', { shiny: true })); band.position.y = -0.056; group.add(band)
    const paper = mesh(cyl(0.02, 0.02, 0.2, 10), toon('#f8f8f2')); group.add(paper)
    const ash = mesh(cyl(0.019, 0.0205, 0.022, 10), toon('#8d8d8d')); group.add(ash)
    const ember = new THREE.Mesh(cyl(0.0205, 0.018, 0.012, 10), new THREE.MeshBasicMaterial({ color: '#ff5a1f' })); group.add(ember)
    const side = parts.arms.r.side
    group.position.set(-0.03 * side, -0.19, 0.035)
    group.rotation.set(Math.PI / 2 - 0.15, 0, side * 0.55)
    parts.arms.r.hand.palmJoint.add(group)
    parts.cigarette = group; parts.cigParts = { paper, ash, ember }
  }
  if (parts.cigarette && cig) {
    const len = Math.max(0.08, cig.length)
    const top = -0.055 + 0.2 * len
    parts.cigParts.paper.scale.y = len; parts.cigParts.paper.position.y = -0.055 + 0.1 * len
    parts.cigParts.ash.position.y = top + 0.011
    parts.cigParts.ember.position.y = top + 0.026
    const inhaling = cig.drag > 0.8 && cig.drag < 1.75
    parts.cigParts.ember.material.color.set(inhaling ? '#ffd166' : '#ff5a1f')
    parts.cigParts.ember.scale.setScalar(inhaling ? 1.3 : 1)
    if (scene) {
      state.smokeTimer -= dt
      if (state.smokeTimer <= 0) {
        state.smokeTimer = inhaling ? 0.05 : 0.11
        spawnSmoke(character, scene, parts.cigParts.ember, { size: 0.05, grow: 0.55, rise: 0.38, life: 2.2, opacity: 0.32, spread: 0.04 })
      }
      if (cig.drag > 2.25 && cig.drag < 3.2) {
        state.exhaleTimer = (state.exhaleTimer || 0) - dt
        if (state.exhaleTimer <= 0) { state.exhaleTimer = 0.04; spawnSmoke(character, scene, parts.mouth, { size: 0.09, grow: 1.2, rise: 0.3, life: 2.8, opacity: 0.38, spread: 0.12, push: 0.9 }) }
      }
    }
    // Fırlatma anı: izmarit elden uçar
    if (cig.flick > 0.2) {
      if (scene) launchButt(character, scene)
      parts.cigarette.parent?.remove(parts.cigarette); parts.cigarette = null; parts.cigParts = null
      state.cig = null
    }
  } else if (!cig && parts.cigarette) {
    parts.cigarette.parent?.remove(parts.cigarette); parts.cigarette = null; parts.cigParts = null
  }
  updateButts(character, dt)
  updateSmoke(character, dt)
}

// Yumuşak duman: bulanık kenarlı, düzensiz bir doku; parçacıklar yükselirken
// genişler, kıvrılır, döner ve yavaşça kaybolur.
let smokeTexture = null
function getSmokeTexture() {
  if (smokeTexture) return smokeTexture
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d')
  for (let index = 0; index < 18; index++) {
    const x = 64 + (Math.sin(index * 2.3) * 22), y = 64 + (Math.cos(index * 1.7) * 22), r = 26 + (index % 5) * 6
    const gradient = context.createRadialGradient(x, y, 0, x, y, r)
    gradient.addColorStop(0, 'rgba(255,255,255,0.22)')
    gradient.addColorStop(0.5, 'rgba(255,255,255,0.08)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 128, 128)
  }
  smokeTexture = new THREE.CanvasTexture(canvas)
  smokeTexture.colorSpace = THREE.SRGBColorSpace
  return smokeTexture
}
function spawnSmoke(character, scene, source, { size = 0.06, grow = 1, rise = 0.35, life = 2.4, opacity = 0.35, spread = 0.06, push = 0 } = {}) {
  const material = new THREE.SpriteMaterial({ map: getSmokeTexture(), color: '#dcdce6', transparent: true, opacity: 0, depthWrite: false })
  const puff = new THREE.Sprite(material)
  const origin = new THREE.Vector3()
  source.getWorldPosition(origin)
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(character.root.quaternion)
  puff.position.copy(origin)
  puff.scale.setScalar(size)
  puff.userData = {
    life: 0, maxLife: life * (0.8 + Math.random() * 0.4), peak: opacity, grow, size,
    velocity: new THREE.Vector3((Math.random() - 0.5) * spread, rise * (0.8 + Math.random() * 0.4), (Math.random() - 0.5) * spread).addScaledVector(forward, push * (0.7 + Math.random() * 0.6)),
    seed: Math.random() * 100, spin: (Math.random() - 0.5) * 1.2,
  }
  scene.add(puff)
  character.state.smoke.push(puff)
}
function updateSmoke(character, dt) {
  const list = character.state.smoke
  for (let index = list.length - 1; index >= 0; index--) {
    const puff = list[index]
    const data = puff.userData
    data.life += dt
    const t = data.life / data.maxLife
    // Kıvrılan yükseliş: hafif yatay salınım, ileri itki zamanla söner
    data.velocity.x += Math.sin(data.seed + data.life * 2.3) * dt * 0.08
    data.velocity.z += Math.cos(data.seed * 1.3 + data.life * 1.9) * dt * 0.08
    data.velocity.multiplyScalar(1 - dt * 0.6)
    data.velocity.y = Math.max(data.velocity.y, 0.12)
    puff.position.addScaledVector(data.velocity, dt)
    puff.scale.setScalar(data.size * (1 + t * 9 * data.grow))
    puff.material.rotation += data.spin * dt
    puff.material.opacity = data.peak * (t < 0.12 ? t / 0.12 : Math.pow(1 - (t - 0.12) / 0.88, 1.6))
    if (t >= 1) { puff.parent?.remove(puff); puff.material.dispose(); list.splice(index, 1) }
  }
}

// Fırlatılan izmarit: kıvılcımlı ucu ile yere düşer, söner
function launchButt(character, scene) {
  if (!character.parts.cigarette) return
  const group = new THREE.Group()
  const filter = mesh(cyl(0.0205, 0.0205, 0.07, 8), toon('#d9894a')); group.add(filter)
  const ember = new THREE.Mesh(cyl(0.02, 0.018, 0.02, 8), new THREE.MeshBasicMaterial({ color: '#ff5a1f' })); ember.position.y = 0.045; group.add(ember)
  character.parts.cigarette.getWorldPosition(group.position)
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(character.root.quaternion)
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(character.root.quaternion)
  group.userData = { velocity: forward.multiplyScalar(2.6).addScaledVector(right, -1.2).add(new THREE.Vector3(0, 2.4, 0)), spin: new THREE.Vector3(9, 4, 6), life: 0, floor: character.root.position.y + 0.03, ember }
  scene.add(group)
  character.state.butts = [...(character.state.butts || []), group]
}
function updateButts(character, dt) {
  const list = character.state.butts
  if (!list?.length) return
  for (let index = list.length - 1; index >= 0; index--) {
    const butt = list[index], data = butt.userData
    data.life += dt
    if (butt.position.y > data.floor) {
      data.velocity.y -= 9.8 * dt
      butt.position.addScaledVector(data.velocity, dt)
      butt.rotation.x += data.spin.x * dt; butt.rotation.y += data.spin.y * dt; butt.rotation.z += data.spin.z * dt
      if (butt.position.y <= data.floor) { butt.position.y = data.floor; butt.rotation.set(Math.PI / 2, butt.rotation.y, 0) }
    }
    data.ember.material.color.setHSL(0.05, 1, Math.max(0.12, 0.55 - data.life * 0.08))
    if (data.life > 8) { butt.parent?.remove(butt); list.splice(index, 1) }
  }
}

export function disposeCharacter(character) {
  for (const puff of character.state.smoke) { puff.parent?.remove(puff); puff.material.dispose() }
  character.state.smoke = []
  for (const butt of character.state.butts || []) butt.parent?.remove(butt)
  character.state.butts = []
  character.root.parent?.remove(character.root)
  character.parts.nameSprite?.material.map?.dispose()
  character.parts.nameSprite?.material.dispose()
}

// Dolap küçük resimleri için: eşya slotuna göre kamera kadrajı
export const THUMBNAIL_FRAMES = {
  hat: { target: [0, 2.38, 0], distance: 2.3 },
  glasses: { target: [0, 2.12, 0.2], distance: 1.45 },
  top: { target: [0, 1.4, 0], distance: 2.9 },
  pants: { target: [0, 0.68, 0], distance: 2.7 },
  shoes: { target: [0, 0.16, 0.08], distance: 1.55 },
}
