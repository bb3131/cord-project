import * as THREE from 'three'
import { toon } from './characters'

// Alınıp fırlatılabilen eşyaların modelleri.
const outline = new THREE.MeshBasicMaterial({ color: '#1b1430', side: THREE.BackSide })
function part(geometry, material, { line = 0.05 } = {}) {
  const object = new THREE.Mesh(geometry, material)
  object.castShadow = true
  object.receiveShadow = true
  if (line) { const shell = new THREE.Mesh(geometry, outline); shell.scale.setScalar(1 + line); object.add(shell) }
  return object
}
const cyl = (rt, rb, h, s = 18) => new THREE.CylinderGeometry(rt, rb, h, s)
const sph = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h)

function stripedTexture(colors, stripes = 8) {
  const canvas = document.createElement('canvas')
  canvas.width = 128; canvas.height = 8
  const context = canvas.getContext('2d')
  for (let index = 0; index < stripes; index++) { context.fillStyle = colors[index % colors.length]; context.fillRect((index * 128) / stripes, 0, 128 / stripes + 1, 8) }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}
let popcornStripe = null, ballStripe = null, buoyStripe = null

export function buildItem(kind) {
  const group = new THREE.Group()
  switch (kind) {
    case 'popcorn': {
      popcornStripe ||= stripedTexture(['#e63946', '#ffffff'], 10)
      const bucket = part(cyl(0.17, 0.12, 0.3, 20), new THREE.MeshToonMaterial({ map: popcornStripe })); bucket.position.y = 0.15; group.add(bucket)
      for (let index = 0; index < 14; index++) {
        const kernel = part(sph(0.05, 8, 6), toon(index % 4 ? '#fff4c2' : '#ffd166'), { line: 0 })
        const angle = Math.random() * Math.PI * 2, radius = Math.random() * 0.13
        kernel.position.set(Math.cos(angle) * radius, 0.31 + Math.random() * 0.08, Math.sin(angle) * radius); group.add(kernel)
      }
      break
    }
    case 'soda': {
      const cup = part(cyl(0.11, 0.085, 0.3, 18), toon('#2196f3')); cup.position.y = 0.15; group.add(cup)
      const band = part(cyl(0.112, 0.105, 0.08, 18), toon('#ffffff'), { line: 0 }); band.position.y = 0.17; group.add(band)
      const lid = part(cyl(0.115, 0.115, 0.03, 18), toon('#f1f1f1')); lid.position.y = 0.31; group.add(lid)
      const straw = part(cyl(0.012, 0.012, 0.22, 8), toon('#ff4d6d'), { line: 0 }); straw.position.set(0.03, 0.4, 0); straw.rotation.z = -0.25; group.add(straw)
      break
    }
    case 'cushion': {
      const pillow = part(new THREE.SphereGeometry(0.3, 18, 12), toon('#9d4edd')); pillow.scale.set(1, 0.38, 0.85); pillow.position.y = 0.11; group.add(pillow)
      const button = part(sph(0.035, 8, 6), toon('#ffd60a'), { line: 0 }); button.position.y = 0.23; group.add(button)
      break
    }
    case 'ball': {
      ballStripe ||= stripedTexture(['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93'], 10)
      const ball = part(sph(0.22, 24, 16), new THREE.MeshToonMaterial({ map: ballStripe })); ball.position.y = 0.22; group.add(ball)
      break
    }
    case 'candy': {
      const body = part(cyl(0.07, 0.07, 0.18, 14), toon('#ff70a6')); body.rotation.z = Math.PI / 2; body.position.y = 0.08; group.add(body)
      for (const side of [-1, 1]) { const wrap = part(new THREE.ConeGeometry(0.07, 0.1, 10), toon('#ffd6e8'), { line: 0 }); wrap.rotation.z = side * Math.PI / 2; wrap.position.set(side * 0.13, 0.08, 0); group.add(wrap) }
      break
    }
    case 'log': {
      const log = part(cyl(0.16, 0.17, 0.8, 14), toon('#8b5a2b')); log.rotation.z = Math.PI / 2; log.position.y = 0.16; group.add(log)
      for (const side of [-1, 1]) { const ring = part(cyl(0.15, 0.15, 0.01, 14), toon('#e9c46a'), { line: 0 }); ring.rotation.z = Math.PI / 2; ring.position.set(side * 0.405, 0.16, 0); group.add(ring) }
      break
    }
    case 'marshmallow': {
      const stick = part(cyl(0.012, 0.012, 0.7, 6), toon('#a0673a'), { line: 0 }); stick.rotation.z = Math.PI / 2.4; stick.position.y = 0.05; group.add(stick)
      for (let index = 0; index < 2; index++) { const mallow = part(cyl(0.05, 0.05, 0.08, 12), toon(index ? '#fff5e1' : '#f4d6a0')); mallow.rotation.z = Math.PI / 2.4; mallow.position.set(0.24 + index * 0.06, 0.15 + index * 0.025, 0); group.add(mallow) }
      break
    }
    case 'lantern': {
      const base = part(cyl(0.12, 0.13, 0.05, 14), toon('#3a3a46')); base.position.y = 0.03; group.add(base)
      const glass = new THREE.Mesh(cyl(0.1, 0.1, 0.22, 14), new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.85 })); glass.position.y = 0.17; group.add(glass)
      const cap = part(new THREE.ConeGeometry(0.13, 0.1, 14), toon('#3a3a46')); cap.position.y = 0.33; group.add(cap)
      const ring = part(new THREE.TorusGeometry(0.05, 0.012, 6, 14), toon('#3a3a46'), { line: 0 }); ring.position.y = 0.41; group.add(ring)
      const light = new THREE.PointLight('#ffb347', 1.2, 4); light.position.y = 0.17; group.add(light)
      break
    }
    case 'guitar': {
      const bodyMaterial = toon('#c1440e')
      const lower = part(sph(0.17, 18, 12), bodyMaterial); lower.scale.set(1, 1, 0.35); lower.position.set(0, 0.06, 0); group.add(lower)
      const upper = part(sph(0.13, 18, 12), bodyMaterial); upper.scale.set(1, 1, 0.35); upper.position.set(0.2, 0.06, 0); group.add(upper)
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.045, 16), new THREE.MeshBasicMaterial({ color: '#1a0f08' })); hole.position.set(0.07, 0.06, 0.062); group.add(hole)
      const neck = part(new THREE.BoxGeometry(0.42, 0.045, 0.03), toon('#4a2c18')); neck.position.set(0.5, 0.06, 0); group.add(neck)
      const head = part(new THREE.BoxGeometry(0.1, 0.07, 0.035), toon('#2b1a0e')); head.position.set(0.75, 0.06, 0); group.add(head)
      group.rotation.x = -Math.PI / 2; group.position.y = 0.06
      break
    }
    case 'shell': {
      const shell = part(new THREE.ConeGeometry(0.12, 0.2, 9), toon('#ffcad4')); shell.rotation.z = Math.PI / 2; shell.position.y = 0.08; group.add(shell)
      for (let index = 0; index < 4; index++) { const ridge = part(new THREE.TorusGeometry(0.1 - index * 0.022, 0.012, 6, 14), toon('#ffb3c1'), { line: 0 }); ridge.rotation.y = Math.PI / 2; ridge.position.set(-0.04 + index * 0.04, 0.08, 0); group.add(ridge) }
      break
    }
    case 'lifebuoy': {
      buoyStripe ||= stripedTexture(['#e63946', '#ffffff'], 8)
      const ring = part(new THREE.TorusGeometry(0.3, 0.1, 12, 32), new THREE.MeshToonMaterial({ map: buoyStripe })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.1; group.add(ring)
      break
    }
    case 'rope': {
      for (let index = 0; index < 3; index++) { const coil = part(new THREE.TorusGeometry(0.22 - index * 0.04, 0.04, 8, 24), toon('#c9a66b')); coil.rotation.x = Math.PI / 2; coil.position.y = 0.04 + index * 0.07; group.add(coil) }
      break
    }
    case 'crate': {
      const crate = part(new THREE.BoxGeometry(0.5, 0.5, 0.5), toon('#b07d48')); crate.position.y = 0.25; group.add(crate)
      for (const y of [0.04, 0.46]) for (const z of [-0.25, 0.25]) { const plank = part(new THREE.BoxGeometry(0.52, 0.06, 0.03), toon('#8a5a2b'), { line: 0 }); plank.position.set(0, y, z); group.add(plank) }
      const cross = part(new THREE.BoxGeometry(0.6, 0.06, 0.03), toon('#8a5a2b'), { line: 0 }); cross.rotation.z = Math.PI / 4; cross.position.set(0, 0.25, 0.26); group.add(cross)
      break
    }
    case 'rod': {
      const pole = part(cyl(0.012, 0.025, 1.5, 8), toon('#3d405b'), { line: 0 }); pole.position.y = 0.75; group.add(pole)
      const grip = part(cyl(0.03, 0.03, 0.3, 10), toon('#e07a5f')); grip.position.y = 0.15; group.add(grip)
      const reel = part(cyl(0.05, 0.05, 0.04, 12), toon('#c0c0c0')); reel.rotation.z = Math.PI / 2; reel.position.set(0.05, 0.35, 0); group.add(reel)
      group.rotation.z = Math.PI / 2; group.position.y = 0.05
      break
    }
    case 'bucket': {
      const pail = part(cyl(0.18, 0.14, 0.3, 18, 1), toon('#4ea8de')); pail.position.y = 0.15; group.add(pail)
      const water = new THREE.Mesh(new THREE.CircleGeometry(0.16, 18), new THREE.MeshBasicMaterial({ color: '#90e0ef' })); water.rotation.x = -Math.PI / 2; water.position.y = 0.27; group.add(water)
      const handle = part(new THREE.TorusGeometry(0.17, 0.01, 6, 20, Math.PI), toon('#adb5bd'), { line: 0 }); handle.position.y = 0.3; group.add(handle)
      break
    }
    case 'bait': {
      const tin = part(cyl(0.1, 0.1, 0.08, 16), toon('#6a994e')); tin.position.y = 0.04; group.add(tin)
      for (let index = 0; index < 3; index++) { const worm = part(new THREE.TorusGeometry(0.03, 0.012, 6, 12, Math.PI), toon('#e5989b'), { line: 0 }); worm.position.set(-0.04 + index * 0.04, 0.09, 0); group.add(worm) }
      break
    }
    case 'fish': {
      const body = part(sph(0.15, 18, 12), toon('#48cae4')); body.scale.set(1.6, 0.8, 0.5); body.position.y = 0.1; group.add(body)
      const belly = part(sph(0.12, 14, 10), toon('#caf0f8'), { line: 0 }); belly.scale.set(1.5, 0.55, 0.42); belly.position.set(0, 0.06, 0); group.add(belly)
      const tail = part(new THREE.ConeGeometry(0.1, 0.16, 4), toon('#0096c7')); tail.rotation.z = Math.PI / 2; tail.position.set(-0.3, 0.1, 0); tail.scale.z = 0.3; group.add(tail)
      for (const side of [-1, 1]) { const eye = new THREE.Mesh(sph(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: '#111' })); eye.position.set(0.17, 0.13, side * 0.06); group.add(eye) }
      break
    }
    default: {
      group.add(part(new THREE.BoxGeometry(0.3, 0.3, 0.3), toon('#999999')))
    }
  }
  group.userData.kind = kind
  return group
}

// Eşyanın yerdeyken taban yüksekliği (fizik için yaklaşık yarıçap).
export const ITEM_RADIUS = { popcorn: 0.18, soda: 0.12, cushion: 0.28, ball: 0.22, candy: 0.12, log: 0.3, marshmallow: 0.2, lantern: 0.14, guitar: 0.3, shell: 0.12, lifebuoy: 0.35, rope: 0.22, crate: 0.3, rod: 0.4, bucket: 0.18, bait: 0.1, fish: 0.22 }
