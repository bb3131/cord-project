import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import useStore from '../store/useStore'
import { getRealtimeSocket } from '../components/Voice/DirectCallListener'
import { getVoiceSnapshot } from '../components/Voice/voiceEngine'
import { animateCharacter, applyOutfit, createCharacter, disposeCharacter, flickCigarette, isSmoking, playEmote, playPickup, playThrow, takeDrag } from './characters'
import { buildItem, ITEM_RADIUS } from './items'
import { buildMap } from './maps'
import { EMOTES, ITEM_LABELS, WORLD_MAP_LIST } from './catalog'
import styles from './World3D.module.css'
import CoinIcon from './CoinIcon'
import GameIcon from './GameIcons'

const GRAVITY = 24, JUMP = 8.6, WALK = 4.2, RUN = 7.4, SLOTS = 3

export default function World3D({ serverId, channelId, map, onClose }) {
  const mountRef = useRef(null)
  const me = useStore(state => state.me)
  const voiceParticipants = useStore(state => state.voiceParticipants)
  const screenStream = useStore(state => state.screenStream)
  const [status, setStatus] = useState('Dünya yükleniyor…')
  const [quests, setQuests] = useState([])
  const [coins, setCoins] = useState(null)
  const [slots, setSlots] = useState([null, null, null])
  const [selectedSlot, setSelectedSlot] = useState(0)
  const [charge, setCharge] = useState(0)
  const [wheelOpen, setWheelOpen] = useState(false)
  const [wheelHover, setWheelHover] = useState(-1)
  const [toast, setToast] = useState('')
  const [hint, setHint] = useState('')
  const [fishing, setFishing] = useState(null)
  const [streamId, setStreamId] = useState('')
  const [streamMenuOpen, setStreamMenuOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(true)
  const runtime = useRef({})
  const isSpeaking = useStore(state => state.isSpeaking)
  const [firstPerson, setFirstPerson] = useState(false)
  // G: arayüzün tamamı ve birinci şahısta eller gizlenir; tekrar G ile geri gelir
  const [hudHidden, setHudHidden] = useState(false)
  const mapInfo = WORLD_MAP_LIST.find(item => item.id === map)

  // Ses kanalındaki yayınlar (sinema perdesi için)
  const streams = [
    ...(screenStream ? [{ id: `self`, name: `${me?.displayName || me?.username || 'Sen'} (sen)`, stream: screenStream }] : []),
    ...voiceParticipants.filter(participant => participant.stream?.getVideoTracks().some(track => track.readyState === 'live')).map(participant => ({ id: String(participant.id), name: participant.user?.displayName || participant.user?.username || 'Yayın', stream: participant.stream })),
  ]
  const activeStream = streams.find(item => item.id === streamId) || streams[0] || null

  useEffect(() => {
    const showToast = message => { setToast(message); window.clearTimeout(runtime.current.toastTimer); runtime.current.toastTimer = window.setTimeout(() => setToast(''), 3200) }
    runtime.current.showToast = showToast
    const container = mountRef.current
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(container.clientWidth, container.clientHeight)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    container.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const level = buildMap(map)
    scene.add(level.group)
    scene.background = new THREE.Color(level.background)
    if (level.fog) scene.fog = level.fog
    // Açık hava haritalarında düz renk yerine ufuktan tepeye geçişli gökyüzü
    let sky = null
    if (level.fog) {
      const horizon = new THREE.Color(level.fog.color), zenith = new THREE.Color(level.background).lerp(new THREE.Color('#1b2a6b'), 0.45)
      sky = new THREE.Mesh(new THREE.SphereGeometry(600, 24, 16), new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { horizon: { value: horizon }, zenith: { value: zenith } },
        vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform vec3 horizon; uniform vec3 zenith; varying float h; void main(){ gl_FragColor = vec4(mix(horizon, zenith, smoothstep(0.0, 0.75, h)), 1.0); }',
      }))
      sky.renderOrder = -1
      scene.add(sky)
    }
    // Havada süzülen ışık tanecikleri (oyuncunun çevresinde dolaşır). Sinemada yok: perdenin önünde filmi bozuyordu.
    const MOTES = map === 'cinema' ? 0 : 140
    const moteSeeds = Array.from({ length: MOTES }, () => [Math.random() * 40 - 20, Math.random() * 7 + 0.4, Math.random() * 40 - 20, Math.random() * 6.28, 0.3 + Math.random() * 0.7])
    const moteGeometry = new THREE.BufferGeometry()
    moteGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3))
    const motes = new THREE.Points(moteGeometry, new THREE.PointsMaterial({ color: level.fog ? '#fff6d8' : '#ffd9a0', size: 0.07, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }))
    motes.frustumCulled = false
    scene.add(motes)
    const camera = new THREE.PerspectiveCamera(62, container.clientWidth / container.clientHeight, 0.1, 900)
    const clock = new THREE.Clock()
    // Parlama (bloom): ateş, ekran ve ışıklar hafifçe ışıldar. Kurulamazsa düz çizime dönülür.
    // Sinemada yok: filmin parlak yerleri perdeden taşıp görüntüyü bulanıklaştırıyordu.
    let composer = null, bloom = null
    if (map !== 'cinema') try {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2())
      composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 }))
      composer.addPass(new RenderPass(scene, camera))
      bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.32, 0.7, 0.9)
      composer.addPass(bloom)
      composer.addPass(new OutputPass())
    } catch (error) { console.warn('[3d] Parlama efekti kurulamadı:', error?.message || error); composer = null }
    const draw = () => {
      const time = clock.elapsedTime
      const positions = moteGeometry.attributes.position
      for (let index = 0; index < MOTES; index++) {
        const seed = moteSeeds[index]
        positions.setXYZ(index, state.pos.x + seed[0] + Math.sin(time * 0.2 * seed[4] + seed[3]) * 1.5, seed[1] + Math.sin(time * 0.5 * seed[4] + seed[3]) * 0.5, state.pos.z + seed[2] + Math.cos(time * 0.17 * seed[4] + seed[3]) * 1.5)
      }
      positions.needsUpdate = true
      if (sky) sky.position.copy(camera.position)
      if (composer) composer.render(); else renderer.render(scene, camera)
    }
    const state = {
      selfId: String(me?.id || ''), players: new Map(), items: new Map(), flying: new Map(),
      keys: new Set(), yaw: Math.PI, pitch: 0.28, distance: 6.5, velocity: new THREE.Vector3(),
      self: null, pos: new THREE.Vector3(), facing: Math.PI, grounded: true, anim: 'idle', sitting: null,
      slots: [null, null, null], selected: 0, charging: false, chargeStart: 0, lastSend: 0, lastMinute: performance.now(),
      fishing: null, joined: false, disposed: false,
    }
    runtime.current.state = state

    const socket = getRealtimeSocket()
    const selfCharacter = createCharacter({ name: me?.displayName || me?.username, showName: false })
    scene.add(selfCharacter.root)
    state.self = selfCharacter

    const addPlayer = data => {
      if (!data?.id || data.id === state.selfId || state.players.has(data.id)) return
      const character = createCharacter({ name: data.name, outfit: data.outfit })
      character.root.position.set(...data.p)
      character.root.rotation.y = data.r || 0
      scene.add(character.root)
      state.players.set(data.id, { character, target: new THREE.Vector3(...data.p), r: data.r || 0, a: data.a || 'idle', h: data.held || null, heldMesh: null })
    }
    const removePlayer = id => { const player = state.players.get(id); if (!player) return; disposeCharacter(player.character); state.players.delete(id) }
    const surfaceY = (x, z, kind) => level.surfaceAt(x, z) + (kind === 'ball' ? 0 : 0)
    const placeItem = item => {
      let entry = state.items.get(item.id)
      if (!entry) { const object = buildItem(item.kind); scene.add(object); entry = { id: item.id, kind: item.kind, object, holder: null }; state.items.set(item.id, entry) }
      entry.holder = item.holder
      entry.object.visible = !item.holder
      if (!item.holder && !state.flying.has(item.id)) entry.object.position.set(item.p[0], surfaceY(item.p[0], item.p[2], item.kind), item.p[2])
      // Bana verilen eşya (ör. yakalanan balık) envantere girer
      if (item.holder === state.selfId && !state.slots.includes(item.id)) {
        const free = state.slots.indexOf(null)
        if (free >= 0) { state.slots[free] = item.id; setSlots([...state.slots]); if (item.kind === 'fish') showToast('Bir balık yakaladın!') }
      }
    }
    const heldKindOf = id => state.items.get(id)?.kind || null
    const syncHeldMesh = (character, kind, holder) => {
      if (holder.heldKind === kind) return
      if (holder.heldMesh) { holder.heldMesh.parent?.remove(holder.heldMesh); holder.heldMesh = null }
      holder.heldKind = kind
      if (kind) { const mesh = buildItem(kind); mesh.scale.setScalar(0.85); mesh.position.set(0, -0.05, 0.05); character.parts.rightHand.add(mesh); holder.heldMesh = mesh }
    }

    // ---- Ağ ----
    const onJoined = snapshot => {
      for (const player of snapshot.players || []) {
        if (player.id === state.selfId) { state.pos.set(...player.p); state.facing = player.r; state.yaw = player.r }
        else addPlayer(player)
      }
      for (const item of snapshot.items || []) placeItem(item)
      setQuests(snapshot.quests || [])
      if (snapshot.economy) { setCoins(snapshot.economy.unlimited ? 'Sınırsız' : snapshot.economy.coins); applyOutfit(selfCharacter, { bodyColor: snapshot.economy.bodyColor, equipped: snapshot.economy.equipped }) }
      state.joined = true
      setStatus('')
    }
    socket.timeout(8000).emit('world:join', { serverId, channelId, map }, (error, result) => {
      if (state.disposed) return
      if (error || !result?.ok) { setStatus(result?.message || '3D odaya bağlanılamadı.'); return }
      state.selfId = String(result.selfId)
      onJoined(result)
    })
    const handlers = {
      'world:player-joined': addPlayer,
      'world:player-left': ({ id }) => removePlayer(id),
      'world:moved': data => { const player = state.players.get(data.id); if (!player) return; player.target.set(...data.p); player.r = data.r; player.a = data.a; if (!player.h && data.h) playPickup(player.character); player.h = data.h },
      'world:emote': ({ id, emote }) => { const character = id === state.selfId ? selfCharacter : state.players.get(id)?.character; if (character && id !== state.selfId) playEmote(character, emote) },
      'world:item': ({ item }) => placeItem(item),
      'world:item:removed': ({ id }) => { const entry = state.items.get(id); if (entry) { scene.remove(entry.object); state.items.delete(id) } },
      'world:item:thrown': data => {
        if (data.by === state.selfId) return
        const entry = state.items.get(data.id); if (!entry) return
        entry.holder = null; entry.object.visible = true; entry.object.position.set(...data.p)
        state.flying.set(data.id, { velocity: new THREE.Vector3(...data.v), owner: false, spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, 0) })
        const thrower = state.players.get(data.by); if (thrower) playThrow(thrower.character)
      },
      'world:quests': ({ quests: next, rewarded, coins: total }) => {
        if (next) setQuests(next)
        if (Number.isFinite(total)) setCoins(current => current === 'Sınırsız' ? current : total)
        for (const quest of rewarded || []) showToast(`Görev tamamlandı: ${quest.title} · +${quest.reward} DuckCoin`)
      },
      'world:coins': ({ coins: total, gained }) => { setCoins(current => current === 'Sınırsız' ? current : total); if (gained) runtime.current.coinFlash = performance.now() },
      'world:outfit': ({ id, outfit }) => { const character = id === state.selfId ? selfCharacter : state.players.get(id)?.character; if (character) applyOutfit(character, outfit) },
    }
    for (const [event, handler] of Object.entries(handlers)) socket.on(event, handler)

    // ---- Girdi ----
    const nearestItem = () => {
      let best = null, bestDistance = 2.4
      for (const entry of state.items.values()) {
        if (entry.holder || state.flying.has(entry.id)) continue
        const distance = entry.object.position.distanceTo(state.pos)
        if (distance < bestDistance) { best = entry; bestDistance = distance }
      }
      return best
    }
    const nearestSeat = () => {
      let best = null, bestDistance = 1.6
      for (const seat of level.seats || []) { const distance = Math.hypot(seat.p[0] - state.pos.x, seat.p[2] - state.pos.z); if (distance < bestDistance && Math.abs(seat.p[1] - state.pos.y) < 1.2) { best = seat; bestDistance = distance } }
      return best
    }
    const pickup = () => {
      const entry = nearestItem()
      if (!entry) return
      const free = state.slots.indexOf(null)
      if (free < 0) { showToast('Envanter dolu. Bir eşyayı Q ile fırlat.'); return }
      if (state.pickupBusy) return
      state.pickupBusy = true
      playPickup(selfCharacter)
      state.pickupLock = performance.now() + 450
      socket.timeout(4000).emit('world:item:pickup', { itemId: entry.id }, (error, result) => {
        state.pickupBusy = false
        if (error || !result?.ok) { if (result?.message) showToast(result.message); return }
        if (!state.slots.includes(entry.id)) { const slot = state.slots.indexOf(null); if (slot >= 0) { state.slots[slot] = entry.id; state.selected = slot; setSlots([...state.slots]); setSelectedSlot(slot) } }
        placeItem(result.item)
      })
    }
    const throwSelected = power => {
      const itemId = state.slots[state.selected]
      if (!itemId) return
      const entry = state.items.get(itemId)
      state.slots[state.selected] = null; setSlots([...state.slots])
      if (!entry) return
      // Kameranın baktığı yöne fırlat; karakter de o yöne döner.
      const aim = new THREE.Vector3()
      camera.getWorldDirection(aim)
      if (state.distance > 0) aim.y += 0.32
      aim.normalize()
      state.facing = Math.atan2(aim.x, aim.z)
      const forward = new THREE.Vector3(aim.x, 0, aim.z).normalize()
      const start = new THREE.Vector3(state.pos.x, state.pos.y + 1.55, state.pos.z).addScaledVector(forward, 0.6)
      const speed = 7 + power * 21
      const velocity = aim.clone().multiplyScalar(speed).add(new THREE.Vector3(0, 1.5 + power * 2.5, 0))
      entry.holder = null; entry.object.visible = true; entry.object.position.copy(start)
      state.flying.set(itemId, { velocity, owner: true, spin: new THREE.Vector3(6 + power * 10, 4, 0) })
      playThrow(selfCharacter)
      socket.emit('world:item:throw', { itemId, p: start.toArray(), v: velocity.toArray() })
    }
    const interact = () => {
      if (state.fishing) {
        if (state.fishing.biting) { socket.emit('world:act', { kind: 'fish' }); showToast('Çektin!') }
        else showToast('Çok erken çektin, balık kaçtı.')
        endFishing(); return
      }
      if (state.sitting) { state.sitting = null; setHint(''); return }
      const holdingRod = heldKindOf(state.slots[state.selected]) === 'rod'
      if (holdingRod && level.near?.fish?.(state.pos.toArray())) { startFishing(); return }
      const seat = nearestSeat()
      if (seat) {
        state.sitting = seat; state.pos.set(...seat.p); state.facing = seat.r; state.velocity.set(0, 0, 0)
        socket.emit('world:act', { kind: map === 'camp' && level.near?.campfire?.(seat.p) ? 'campfire' : 'sit' })
      }
    }
    const startFishing = () => {
      const bobber = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshToonMaterial({ color: '#ff4d4d' }))
      const forward = new THREE.Vector3(Math.sin(state.facing), 0, Math.cos(state.facing))
      bobber.position.set(state.pos.x, (level.water?.level ?? 0) + 0.05, state.pos.z).addScaledVector(forward, 6)
      scene.add(bobber)
      state.fishing = { bobber, biteAt: performance.now() + 2500 + Math.random() * 5000, biting: false, endAt: 0 }
      setFishing({ biting: false })
    }
    const endFishing = () => { if (state.fishing) scene.remove(state.fishing.bobber); state.fishing = null; setFishing(null) }
    const emote = id => { playEmote(selfCharacter, id); socket.emit('world:emote', { emote: id }); if (id === 'sit') state.sitting = null }
    runtime.current.emote = emote
    runtime.current.selectSlot = index => { state.selected = index; setSelectedSlot(index) }

    const onKeyDown = event => {
      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA'].includes(event.target.tagName)) return
      const key = event.key.toLowerCase()
      if (['w', 'a', 's', 'd', 'shift', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key) || key === 'q' || key === 'r') event.preventDefault()
      if (event.repeat) return
      state.keys.add(key)
      if (key === 'e') pickup()
      if (key === 'f') interact()
      if (key === 'q' && state.slots[state.selected]) { state.charging = true; state.chargeStart = performance.now() }
      if (key === 'r') { setWheelOpen(true); setWheelHover(-1); document.exitPointerLock?.() }
      // Elde sigara varken: 1 bir nefes çeker, 2 sigarayı fırlatır
      if (isSmoking(selfCharacter) && (key === '1' || key === '2')) {
        if (key === '1' && takeDrag(selfCharacter)) socket.emit('world:emote', { emote: 'smoke-drag' })
        if (key === '2' && flickCigarette(selfCharacter)) socket.emit('world:emote', { emote: 'smoke-flick' })
      } else if (['1', '2', '3'].includes(key)) runtime.current.selectSlot(Number(key) - 1)
      if (key === ' ' && state.sitting) { state.sitting = null }
      if (key === 'h') setHelpOpen(open => !open)
      if (key === 'g') setHudHidden(hidden => { runtime.current.hudHidden = !hidden; return !hidden })
    }
    const onKeyUp = event => {
      const key = event.key.toLowerCase()
      state.keys.delete(key)
      if (key === 'q' && state.charging) { const power = Math.min(1, (performance.now() - state.chargeStart) / 1200); state.charging = false; setCharge(0); throwSelected(power) }
      if (key === 'r') { setWheelOpen(false); const index = runtime.current.wheelHover; if (index >= 0) emote(EMOTES[index].id) }
    }
    const onMouseMove = event => {
      if (document.pointerLockElement !== renderer.domElement && !(event.buttons & 2)) return
      state.yaw -= event.movementX * 0.0032
      state.pitch = Math.max(state.distance === 0 ? -0.9 : -0.35, Math.min(state.distance === 0 ? 1.5 : 1.1, state.pitch + event.movementY * 0.0026))
    }
    // Tekerlek: yeterince yakınlaşınca birinci şahsa geçer, uzaklaşınca üçüncü şahsa döner.
    const onWheel = event => {
      if (state.distance === 0) { if (event.deltaY > 0) { state.distance = 2.6; setFirstPerson(false) } return }
      const next = state.distance + event.deltaY * 0.006
      if (next < 1.9) { state.distance = 0; setFirstPerson(true); return }
      state.distance = Math.min(14, next)
    }
    const onKeyView = event => {
      if (event.repeat || event.key.toLowerCase() !== 'v' || (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA'].includes(event.target.tagName))) return
      if (state.distance === 0) { state.distance = 6.5; setFirstPerson(false) } else { state.distance = 0; setFirstPerson(true) }
    }
    window.addEventListener('keydown', onKeyView)
    const onClick = () => { if (document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock?.() }
    const onContext = event => event.preventDefault()
    // Pencere odağı kaybedilince basılı tuşlar takılı kalmasın
    const onBlur = () => { state.keys.clear(); if (state.charging) { state.charging = false; setCharge(0) } setWheelOpen(false) }
    const onResize = () => { renderer.setSize(container.clientWidth, container.clientHeight); composer?.setSize(container.clientWidth, container.clientHeight); camera.aspect = container.clientWidth / container.clientHeight; camera.updateProjectionMatrix() }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('mousemove', onMouseMove)
    renderer.domElement.addEventListener('wheel', onWheel, { passive: true })
    renderer.domElement.addEventListener('click', onClick)
    renderer.domElement.addEventListener('contextmenu', onContext)
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', onBlur)

    // ---- Döngü ----
    const forward = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3()
    let frame = 0
    const tick = () => {
      frame = requestAnimationFrame(tick)
      const dt = Math.min(0.05, clock.getDelta())
      const time = clock.elapsedTime
      level.update?.(dt, time)

      // Kendi hareketin
      if (state.joined) {
        const keys = state.keys
        forward.set(Math.sin(state.yaw), 0, Math.cos(state.yaw))
        right.set(-forward.z, 0, forward.x)
        move.set(0, 0, 0)
        if (keys.has('w') || keys.has('arrowup')) move.add(forward)
        if (keys.has('s') || keys.has('arrowdown')) move.sub(forward)
        if (keys.has('a') || keys.has('arrowleft')) move.sub(right)
        if (keys.has('d') || keys.has('arrowright')) move.add(right)
        const moving = move.lengthSq() > 0
        if (moving && (state.sitting || state.fishing)) { state.sitting = null; endFishing() }
        const ground = level.groundAt(state.pos.x, state.pos.z, state.pos.y)
        const swimming = level.water && ground < level.water.level - 0.6 && state.pos.y <= level.water.level - 0.3
        const speed = (keys.has('shift') ? RUN : WALK) * (swimming ? 0.55 : 1) * (state.charging ? 0.5 : 1)
        const firstPersonView = state.distance === 0
        if (firstPersonView || state.charging) state.facing = state.yaw
        if (moving && !state.sitting && !(performance.now() < (state.pickupLock || 0))) {
          move.normalize()
          if (!firstPersonView && !state.charging) state.facing = Math.atan2(move.x, move.z)
          const nx = state.pos.x + move.x * speed * dt, nz = state.pos.z + move.z * speed * dt
          if (!level.blocked(nx, state.pos.z, state.pos.y)) state.pos.x = nx
          if (!level.blocked(state.pos.x, nz, state.pos.y)) state.pos.z = nz
        }
        if (!state.sitting) {
          if (keys.has(' ') && (state.grounded || swimming)) { state.velocity.y = swimming ? 5 : JUMP; state.grounded = false }
          state.velocity.y -= GRAVITY * dt
          state.pos.y += state.velocity.y * dt
          const floor = level.groundAt(state.pos.x, state.pos.z, state.pos.y)
          if (swimming && state.velocity.y <= 0) { state.pos.y = level.water.level - 0.55; state.velocity.y = 0; state.grounded = true }
          else if (state.pos.y <= floor) { state.pos.y = floor; state.velocity.y = 0; state.grounded = true }
          else if (state.pos.y - floor > 0.08) state.grounded = false
          if (state.pos.y < -12) { state.pos.set(0, 4, 10); state.velocity.set(0, 0, 0) }
        }
        state.anim = state.sitting ? 'sit' : state.fishing ? 'fish' : swimming ? 'swim' : !state.grounded ? (state.velocity.y > 0 ? 'jump' : 'fall') : state.charging ? 'charge' : moving ? (keys.has('shift') ? 'run' : 'walk') : 'idle'
        selfCharacter.root.position.copy(state.pos)
        const turn = ((state.facing - selfCharacter.root.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI
        selfCharacter.root.rotation.y += turn * Math.min(1, dt * 14)
        const chargePower = state.charging ? Math.min(1, (performance.now() - state.chargeStart) / 1200) : 0
        if (state.charging) setCharge(chargePower)
        const heldKind = heldKindOf(state.slots[state.selected])
        runtime.current.selfHeld ||= {}
        syncHeldMesh(selfCharacter, heldKind, runtime.current.selfHeld)
        animateCharacter(selfCharacter, dt, { anim: state.anim, charge: chargePower, holding: Boolean(heldKind), talking: Boolean(runtime.current.selfTalking), scene })
        // Birinci şahısta baş ve kollar (eller dahil) gizli: ekranın önünde el görünmez
        selfCharacter.parts.neck.visible = !firstPersonView
        // Arayüz gizliyken (G) birinci şahısta kollar ve eller de görünmez
        for (const arm of Object.values(selfCharacter.parts.arms)) arm.shoulder.visible = !(firstPersonView && runtime.current.hudHidden)

        // Ağa gönder
        const now = performance.now()
        if (now - state.lastSend > 80) {
          state.lastSend = now
          socket.volatile.emit('world:move', { p: state.pos.toArray(), r: state.facing, a: state.anim, h: heldKind })
        }
        // Dakikalık harita görevleri
        if (now - state.lastMinute > 60_000) {
          state.lastMinute = now
          if (map === 'cinema' && runtime.current.hasStream && level.near?.watch?.(state.pos.toArray())) socket.emit('world:act', { kind: 'watch' })
          if (map === 'boat') socket.emit('world:act', { kind: 'ride' })
        }
        // İpuçları
        const item = nearestItem(), seat = nearestSeat()
        const nextHint = state.fishing ? (state.fishing.biting ? 'Balık vurdu! Hemen F' : 'Şamandırayı izle…')
          : heldKind === 'rod' && level.near?.fish?.(state.pos.toArray()) ? 'F: Olta at'
          : item ? `E: ${ITEM_LABELS[item.kind] || 'Eşya'} al` : seat && !state.sitting ? 'F: Otur' : state.sitting ? 'F veya Space: Kalk' : ''
        if (nextHint !== runtime.current.hint) { runtime.current.hint = nextHint; setHint(nextHint) }
      }

      // Balık tutma
      if (state.fishing) {
        const now = performance.now()
        const bob = state.fishing.bobber
        if (!state.fishing.biting && now > state.fishing.biteAt) { state.fishing.biting = true; state.fishing.endAt = now + 1300; setFishing({ biting: true }) }
        bob.position.y = (level.water?.level ?? 0) + 0.05 + (state.fishing.biting ? -0.18 + Math.sin(now * 0.03) * 0.06 : Math.sin(now * 0.004) * 0.04)
        if (state.fishing.biting && now > state.fishing.endAt) { showToast('Balık kaçtı! Tekrar dene.'); endFishing() }
      }

      // Diğer oyuncular
      for (const player of state.players.values()) {
        const root = player.character.root
        root.position.lerp(player.target, Math.min(1, dt * 10))
        const turn = ((player.r - root.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI
        root.rotation.y += turn * Math.min(1, dt * 10)
        syncHeldMesh(player.character, player.h, player)
        animateCharacter(player.character, dt, { anim: player.a, holding: Boolean(player.h), talking: Boolean(runtime.current.talking?.has(player.id)), scene })
      }

      // Uçan eşyalar
      for (const [itemId, flight] of state.flying) {
        const entry = state.items.get(itemId)
        if (!entry) { state.flying.delete(itemId); continue }
        const object = entry.object
        flight.velocity.y -= GRAVITY * 0.85 * dt
        object.position.addScaledVector(flight.velocity, dt)
        object.rotation.x += flight.spin.x * dt; object.rotation.y += flight.spin.y * dt
        const floor = level.surfaceAt(object.position.x, object.position.z)
        const waterLevel = level.water?.level
        const inWater = waterLevel !== undefined && floor < waterLevel - 0.3 && object.position.y < waterLevel
        if (inWater) {
          flight.velocity.multiplyScalar(0.9); flight.velocity.y = Math.max(flight.velocity.y, -1)
          object.position.y = Math.max(object.position.y, waterLevel - 0.15)
          if (flight.velocity.length() < 1.2 || object.position.y <= waterLevel - 0.14) {
            state.flying.delete(itemId)
            if (flight.owner) {
              if (entry.kind === 'fish') socket.emit('world:act', { kind: 'release' })
              socket.emit('world:item:rest', { itemId, p: [object.position.x, -5, object.position.z] })
              object.visible = false
            }
          }
          continue
        }
        if (object.position.y <= floor) {
          object.position.y = floor
          if (Math.abs(flight.velocity.y) > 1.8) { flight.velocity.y *= -0.38; flight.velocity.x *= 0.62; flight.velocity.z *= 0.62; flight.spin.multiplyScalar(0.6) }
          else {
            flight.velocity.set(0, 0, 0)
            object.rotation.set(0, object.rotation.y, 0)
            state.flying.delete(itemId)
            if (flight.owner) socket.emit('world:item:rest', { itemId, p: object.position.toArray() })
          }
        }
        // Duvarlardan sek
        if (level.blocked(object.position.x, object.position.z, object.position.y, ITEM_RADIUS[entry.kind] || 0.2)) { flight.velocity.x *= -0.5; flight.velocity.z *= -0.5; object.position.addScaledVector(flight.velocity, dt * 2) }
      }
      // Yerdeki eşyalar hafifçe süzülsün (seçilebilirlik için)
      for (const entry of state.items.values()) if (!entry.holder && !state.flying.has(entry.id) && entry.object.visible) entry.object.rotation.y += dt * 0.3

      // Birinci şahıs: kamera gözlerin hizasında, bakış yönü fareyle
      if (state.distance === 0) {
        // Kamera göğsün üstünde, hafif önde: öne uzanan eller görüş alanında kalır
        const eye = new THREE.Vector3(state.pos.x, selfCharacter.root.position.y + selfCharacter.parts.body.position.y + 1.84, state.pos.z)
        const lookPitch = Math.max(-1.2, Math.min(1.25, state.pitch - 0.3))
        const look = new THREE.Vector3(Math.sin(state.yaw) * Math.cos(lookPitch), -Math.sin(lookPitch), Math.cos(state.yaw) * Math.cos(lookPitch))
        eye.addScaledVector(new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw)), 0.24)
        if (camera.fov !== 75) { camera.fov = 75; camera.near = 0.04; camera.updateProjectionMatrix() }
        camera.position.copy(eye)
        camera.lookAt(eye.clone().add(look))
        draw()
        return
      }
      // Üçüncü şahıs kamera (karakterin arkasında)
      if (camera.fov !== 62) { camera.fov = 62; camera.near = 0.1; camera.updateProjectionMatrix() }
      const target = new THREE.Vector3(state.pos.x, state.pos.y + 1.7, state.pos.z)
      const offset = new THREE.Vector3(-Math.sin(state.yaw) * Math.cos(state.pitch), Math.sin(state.pitch), -Math.cos(state.yaw) * Math.cos(state.pitch)).multiplyScalar(state.distance)
      // Kamera duvarın veya harita sınırının dışına çıkmasın: gerekirse karaktere yaklaş.
      const direction = offset.clone().normalize()
      let reach = state.distance
      while (reach > 1.2) {
        const probe = target.clone().addScaledVector(direction, reach)
        if (!level.blocked(probe.x, probe.z, probe.y - 1.2, 0.25)) break
        reach -= 0.25
      }
      const desired = target.clone().addScaledVector(direction, reach)
      const cameraFloor = level.surfaceAt(desired.x, desired.z) + 0.3
      if (desired.y < cameraFloor) desired.y = cameraFloor
      camera.position.lerp(desired, Math.min(1, dt * 12))
      camera.lookAt(target)
      draw()
    }
    tick()

    runtime.current.setScreenStream = stream => {
      if (!level.screen) return
      const material = level.screen.mesh.material
      if (runtime.current.video) { runtime.current.video.srcObject = null; runtime.current.videoTexture?.dispose() }
      if (!stream) { material.map = level.screen.placeholder; material.needsUpdate = true; runtime.current.hasStream = false; return }
      const video = document.createElement('video')
      video.muted = true; video.playsInline = true; video.autoplay = true; video.srcObject = stream
      video.play().catch(() => {})
      const texture = new THREE.VideoTexture(video)
      texture.colorSpace = THREE.SRGBColorSpace
      material.map = texture; material.needsUpdate = true
      runtime.current.video = video; runtime.current.videoTexture = texture; runtime.current.hasStream = true
    }

    return () => {
      state.disposed = true
      cancelAnimationFrame(frame)
      socket.emit('world:leave')
      for (const [event, handler] of Object.entries(handlers)) socket.off(event, handler)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keydown', onKeyView)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('blur', onBlur)
      if (document.pointerLockElement === renderer.domElement) document.exitPointerLock?.()
      if (runtime.current.video) runtime.current.video.srcObject = null
      composer?.dispose(); bloom?.dispose(); moteGeometry.dispose(); motes.material.dispose(); sky?.geometry.dispose(); sky?.material.dispose()
      for (const player of state.players.values()) disposeCharacter(player.character)
      disposeCharacter(selfCharacter)
      scene.traverse(object => { object.geometry?.dispose?.(); if (object.material && !Array.isArray(object.material)) object.material.map?.dispose?.() })
      renderer.dispose()
      renderer.domElement.remove()
      window.clearTimeout(runtime.current.toastTimer)
    }
  }, [serverId, channelId, map, me?.id])

  // Sinema perdesine seçili yayını bağla
  useEffect(() => { runtime.current.setScreenStream?.(map === 'cinema' ? activeStream?.stream || null : null) }, [map, activeStream?.stream, status])
  useEffect(() => { runtime.current.wheelHover = wheelHover }, [wheelHover])
  // Konuşan kişilerin gagası oynasın
  useEffect(() => {
    runtime.current.selfTalking = isSpeaking
    runtime.current.talking = new Set(voiceParticipants.filter(participant => participant.user?.voice?.isSpeaking).map(participant => String(participant.id)))
  }, [isSpeaking, voiceParticipants])

  const extraStreams = Math.max(0, streams.length - 1)
  return <div className={styles.world} role="dialog" aria-label={`3D sohbet · ${mapInfo?.name || ''}`}>
    <div ref={mountRef} className={styles.canvas} />
    {!hudHidden && <>
    <header className={styles.topBar}>
      <div className={styles.mapTitle}><span><GameIcon name={mapInfo?.icon} size={20} /></span><strong>{mapInfo?.name}</strong><small>3D sohbet</small></div>
      {map === 'cinema' && <div className={styles.streamPicker}>
        <button type="button" onClick={() => setStreamMenuOpen(open => !open)} disabled={!streams.length}><GameIcon name="screen" size={16} />{activeStream ? activeStream.name : 'Yayın yok'}{extraStreams > 0 && <b>+{extraStreams} yayın</b>}</button>
        {streamMenuOpen && streams.length > 0 && <div className={styles.streamMenu}>{streams.map(item => <button type="button" key={item.id} className={item.id === activeStream?.id ? styles.streamActive : ''} onClick={() => { setStreamId(item.id); setStreamMenuOpen(false) }}>{item.name}</button>)}</div>}
      </div>}
      <div className={styles.coins} title="DuckCoin: 3D sohbette geçirdiğin her dakika ve tamamladığın görevler kazandırır."><CoinIcon size={22} /><strong>{coins ?? '—'}</strong><small>DuckCoin</small></div>
      <button type="button" className={styles.close} onClick={onClose} aria-label="3D sohbetten çık"><GameIcon name="close" size={18} /></button>
    </header>

    <aside className={styles.quests} aria-label="Görevler">
      <strong>Görevler</strong>
      {quests.map(quest => <div key={quest.id} className={quest.progress >= quest.goal ? styles.questDone : ''}><span><GameIcon name={quest.progress >= quest.goal ? 'check' : 'wait'} size={14} /> {quest.title}</span><small>{quest.progress}/{quest.goal} · +{quest.reward} DuckCoin</small><i style={{ width: `${(quest.progress / quest.goal) * 100}%` }} /></div>)}
    </aside>

    {status && <div className={styles.status}>{status}</div>}
    {hint && !status && <div className={styles.hint}>{hint}</div>}
    {toast && <div className={styles.toast} role="status">{toast}</div>}
    {fishing && <div className={`${styles.fishing} ${fishing.biting ? styles.fishingBite : ''}`}>{fishing.biting ? <><GameIcon name="alert" size={18} /> ŞİMDİ F!</> : <><GameIcon name="fishing" size={18} /> Bekle…</>}</div>}

    {firstPerson && <div className={styles.crosshair} aria-hidden="true" />}
    {charge > 0 && <div className={styles.charge}><span style={{ width: `${charge * 100}%` }} /><small>Fırlatma gücü</small></div>}

    <div className={styles.hotbar} aria-label="Envanter">
      {slots.map((itemId, index) => {
        const kind = itemId ? runtime.current.state?.items.get(itemId)?.kind : null
        return <button type="button" key={index} className={`${styles.slot} ${selectedSlot === index ? styles.slotSelected : ''}`} onClick={() => runtime.current.selectSlot?.(index)} title={kind ? ITEM_LABELS[kind] : 'Boş'}>
          <small>{index + 1}</small>{kind ? <span><GameIcon name={kind} size={24} /></span> : null}
        </button>
      })}
    </div>

    {wheelOpen && <div className={styles.wheel} onMouseLeave={() => setWheelHover(-1)}>
      {EMOTES.map((item, index) => {
        const angle = (index / EMOTES.length) * Math.PI * 2 - Math.PI / 2
        return <button type="button" key={item.id} className={`${styles.wheelItem} ${wheelHover === index ? styles.wheelItemActive : ''}`} style={{ left: `calc(50% + ${Math.cos(angle) * 150}px)`, top: `calc(50% + ${Math.sin(angle) * 150}px)` }} onMouseEnter={() => setWheelHover(index)} onClick={() => { runtime.current.emote?.(item.id); setWheelOpen(false) }}>
          <span><GameIcon name={item.icon} size={26} /></span><small>{item.label}</small>
        </button>
      })}
      <div className={styles.wheelCenter}>{wheelHover >= 0 ? EMOTES[wheelHover].label : 'İfade seç'}</div>
    </div>}

    {helpOpen && <div className={styles.help}>
      <strong>Kontroller</strong>
      <span><kbd>W A S D</kbd> yürü · <kbd>Shift</kbd> koş · <kbd>Space</kbd> zıpla</span>
      <span><kbd>Tıkla</kbd> kamerayı fareye bağla · <kbd>Tekerlek</kbd> yakınlaş, en yakında 1. şahıs · <kbd>V</kbd> görünüm</span>
      <span><kbd>E</kbd> eşya al · <kbd>Q</kbd> basılı tut, bırak: fırlat · <kbd>1-3</kbd> kutucuk</span>
      <span><kbd>F</kbd> otur / olta at · <kbd>R</kbd> basılı tut: ifade tekerleği</span>
      <span>Sigara elindeyken <kbd>1</kbd> nefes çek · <kbd>2</kbd> fırlat</span>
      <span><kbd>G</kbd> arayüzü ve elleri gizle / geri getir</span>
      <button type="button" onClick={() => setHelpOpen(false)}>Anladım (H)</button>
    </div>}
    </>}
  </div>
}
