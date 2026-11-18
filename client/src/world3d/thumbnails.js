import * as THREE from 'three'
import { animateCharacter, createCharacter, THUMBNAIL_FRAMES } from './characters'
import { DEFAULT_OUTFIT } from './catalog'

// Dolap kartları için eşyaların 3D küçük resimleri. Tek bir gizli çizici
// sırayla çalışır; sonuçlar bellekte saklanır.
const SIZE = 256
const cache = new Map()
const queue = []
let renderer = null, scene = null, camera = null, busy = false

function setup() {
  if (renderer) return
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(SIZE, SIZE, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.setClearColor(0x000000, 0)
  scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight('#f4ecff', '#3a2d5c', 1.25))
  const key = new THREE.DirectionalLight('#fff3dc', 1.7); key.position.set(2.5, 4, 5); scene.add(key)
  const rim = new THREE.DirectionalLight('#9fb4ff', 0.9); rim.position.set(-3, 2, -3); scene.add(rim)
  camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30)
}

function draw({ slot, itemId, bodyColor }) {
  setup()
  // Sadece denenen eşya + sade bir taban kıyafet; şapka/gözlük kartında diğerleri yok.
  const equipped = { ...DEFAULT_OUTFIT.equipped, hat: 'hat-none', glasses: 'glasses-none', [slot]: itemId }
  const character = createCharacter({ showName: false, outfit: { bodyColor: bodyColor || DEFAULT_OUTFIT.bodyColor, equipped } })
  for (let index = 0; index < 4; index++) animateCharacter(character, 0.05, { anim: 'idle' })
  const frame = THUMBNAIL_FRAMES[slot] || THUMBNAIL_FRAMES.top
  character.root.rotation.y = slot === 'shoes' ? 0.6 : slot === 'glasses' ? 0.2 : 0.35
  scene.add(character.root)
  const target = new THREE.Vector3(...frame.target)
  camera.position.set(target.x, target.y + frame.distance * 0.12, target.z + frame.distance)
  camera.lookAt(target)
  renderer.render(scene, camera)
  const url = renderer.domElement.toDataURL('image/png')
  scene.remove(character.root)
  return url
}

function pump() {
  if (busy || !queue.length) return
  busy = true
  const run = () => {
    const job = queue.shift()
    if (job) {
      try { const url = draw(job); cache.set(job.key, url); job.resolve(url) }
      catch (error) { job.reject(error) }
    }
    busy = false
    if (queue.length) schedule()
  }
  const schedule = () => { busy = true; (window.requestIdleCallback || (callback => setTimeout(callback, 16)))(run) }
  schedule()
}

export function itemThumbnail(slot, itemId, bodyColor) {
  const key = `${slot}|${itemId}|${bodyColor || ''}`
  if (cache.has(key)) return Promise.resolve(cache.get(key))
  const pending = queue.find(job => job.key === key)
  if (pending) return pending.promise
  let resolve, reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  queue.push({ key, slot, itemId, bodyColor, resolve, reject, promise })
  pump()
  return promise
}

export function cachedThumbnail(slot, itemId, bodyColor) {
  return cache.get(`${slot}|${itemId}|${bodyColor || ''}`) || null
}
