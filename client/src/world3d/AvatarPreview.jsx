import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { animateCharacter, applyOutfit, createCharacter, disposeCharacter, playEmote } from './characters'

const IDLE_EMOTES = ['wave', 'dance', 'flex', 'cheer', 'thumbs', 'laugh']

// Kendi 3D avatarının döner önizlemesi (mağaza dolabı ve ayarlar için).
export default function AvatarPreview({ outfit, height = 340, className = '' }) {
  const mountRef = useRef(null)
  const characterRef = useRef(null)

  useEffect(() => {
    const container = mountRef.current
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(container.clientWidth, height)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.shadowMap.enabled = true
    container.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(32, container.clientWidth / height, 0.1, 50)
    camera.position.set(0, 1.55, 6.2)
    camera.lookAt(0, 1.2, 0)
    scene.add(new THREE.HemisphereLight('#f4ecff', '#3a2d5c', 1.15))
    const key = new THREE.DirectionalLight('#fff3dc', 1.6); key.position.set(3, 6, 4); key.castShadow = true; scene.add(key)
    const rim = new THREE.DirectionalLight('#9fb4ff', 0.8); rim.position.set(-4, 3, -4); scene.add(rim)
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.4, 48), new THREE.MeshToonMaterial({ color: '#2a2140' })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.03, 8, 64), new THREE.MeshBasicMaterial({ color: '#ffd75e' })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; scene.add(ring)
    const character = createCharacter({ showName: false, outfit })
    character.root.rotation.y = 0.35
    scene.add(character.root)
    characterRef.current = character
    let dragging = false, lastX = 0, spin = 0.35, autoSpin = true
    const down = event => { dragging = true; autoSpin = false; lastX = event.clientX }
    const up = () => { dragging = false }
    const moveHandler = event => { if (!dragging) return; spin += (event.clientX - lastX) * 0.012; lastX = event.clientX }
    renderer.domElement.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointermove', moveHandler)
    const resize = () => { renderer.setSize(container.clientWidth, height); camera.aspect = container.clientWidth / height; camera.updateProjectionMatrix() }
    window.addEventListener('resize', resize)
    const clock = new THREE.Clock()
    let frame = 0, nextEmote = 3
    const tick = () => {
      frame = requestAnimationFrame(tick)
      const dt = Math.min(0.05, clock.getDelta())
      if (autoSpin) spin += dt * 0.35
      character.root.rotation.y = spin
      nextEmote -= dt
      if (nextEmote <= 0) { playEmote(character, IDLE_EMOTES[Math.floor(Math.random() * IDLE_EMOTES.length)]); nextEmote = 6 + Math.random() * 4 }
      animateCharacter(character, dt, { anim: 'idle', scene })
      renderer.render(scene, camera)
    }
    tick()
    return () => {
      cancelAnimationFrame(frame)
      renderer.domElement.removeEventListener('pointerdown', down)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointermove', moveHandler)
      window.removeEventListener('resize', resize)
      disposeCharacter(character)
      renderer.dispose()
      renderer.domElement.remove()
      characterRef.current = null
    }
  }, [height])

  useEffect(() => { if (characterRef.current && outfit) applyOutfit(characterRef.current, outfit) }, [outfit])

  return <div ref={mountRef} className={className} style={{ width: '100%', height, cursor: 'grab', touchAction: 'none' }} aria-label="3D avatar önizlemesi" role="img" />
}
