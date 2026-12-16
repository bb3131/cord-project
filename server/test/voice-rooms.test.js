import test from 'node:test'
import assert from 'node:assert/strict'
import { VoiceRooms, cleanRtcSignal, sdpSendsAudio, serverRoomKey } from '../src/voiceRooms.js'

const createRooms = () => {
  const events = []
  let now = 1_000
  const rooms = new VoiceRooms({ push: (userId, event, data) => events.push({ userId: String(userId), event, data }), now: () => now })
  return { rooms, events, advance: ms => { now += ms } }
}
const user = id => ({ id, username: `u${id}`, displayName: `Kullanıcı ${id}` })

test('katılım diğer üyelere voice-join gönderir ve mevcut üyeleri döndürür', () => {
  const { rooms, events } = createRooms()
  const key = serverRoomKey('s1', 'c1')
  rooms.join({ key, user: user('1'), serverId: 's1', channelId: 'c1', canSpeak: true })
  const second = rooms.join({ key, user: user('2'), serverId: 's1', channelId: 'c1', canSpeak: true })
  assert.deepEqual(second.peers.map(peer => peer.id), ['1'])
  assert.ok(events.some(item => item.userId === '1' && item.event === 'voice-join' && item.data.participant.id === '2'))
})

test('kullanıcı başka kanala geçince eski kanaldan çıkar', () => {
  const { rooms } = createRooms()
  rooms.join({ key: serverRoomKey('s1', 'a'), user: user('1'), serverId: 's1', channelId: 'a', canSpeak: true })
  rooms.join({ key: serverRoomKey('s1', 'b'), user: user('1'), serverId: 's1', channelId: 'b', canSpeak: true })
  assert.equal(rooms.roomOf('1'), serverRoomKey('s1', 'b'))
  assert.equal(rooms.rooms.has(serverRoomKey('s1', 'a')), false)
})

test('sinyal yalnızca aynı odadaki hedefe iletilir', () => {
  const { rooms, events } = createRooms()
  const key = serverRoomKey('s1', 'c1')
  rooms.join({ key, user: user('1'), serverId: 's1', channelId: 'c1', canSpeak: true })
  rooms.join({ key, user: user('2'), serverId: 's1', channelId: 'c1', canSpeak: true })
  rooms.signal(key, '1', { targetId: '2', candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0 } })
  assert.ok(events.some(item => item.userId === '2' && item.event === 'voice-signal' && item.data.fromId === '1'))
  // Yayın izleme bildirimi yalnızca boolean olarak aktarılır
  rooms.signal(key, '2', { targetId: '1', watch: true })
  assert.ok(events.some(item => item.userId === '1' && item.event === 'voice-signal' && item.data.signal.watch === true && Object.keys(item.data.signal).length === 1))
  const before = events.length
  rooms.signal(key, '2', { targetId: '1', watch: 'evet' })
  assert.equal(events.length, before)
  assert.throws(() => rooms.signal(key, '1', { targetId: '3', candidate: { candidate: 'x' } }), /katılımcı bulunamadı/)
})

test('konuşma izni olmayan ses gönderen SDP reddedilir', () => {
  const { rooms } = createRooms()
  const key = serverRoomKey('s1', 'c1')
  rooms.join({ key, user: user('1'), serverId: 's1', channelId: 'c1', canSpeak: false })
  rooms.join({ key, user: user('2'), serverId: 's1', channelId: 'c1', canSpeak: true })
  const sdp = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n'
  assert.equal(sdpSendsAudio(sdp), true)
  assert.throws(() => rooms.signal(key, '1', { targetId: '2', description: { type: 'offer', sdp } }), /konuşma iznin yok/)
})

test('kalp atışı gelmeyen üye 45 saniye sonra düşer', () => {
  const { rooms, advance } = createRooms()
  const key = serverRoomKey('s1', 'c1')
  rooms.join({ key, user: user('1'), serverId: 's1', channelId: 'c1', canSpeak: true })
  advance(46_000)
  rooms.sweep()
  assert.equal(rooms.roomOf('1'), null)
})

test('DM araması kabul edilince iki taraf da arama odasına girer, bitince çıkar', () => {
  const { rooms, events } = createRooms()
  const call = rooms.startCall({ caller: user('1'), recipient: user('2') })
  assert.ok(events.some(item => item.userId === '2' && item.event === 'dm-call-incoming'))
  rooms.acceptCall(call.id, user('2'), active => {
    for (const id of [active.callerId, active.recipientId]) rooms.join({ key: `voice:dm:${active.pair}`, user: user(id), serverId: 'dm', channelId: active.pair, canSpeak: true })
  })
  assert.equal(rooms.roomOf('1', { dm: true }), 'voice:dm:1-2')
  assert.ok(events.some(item => item.userId === '1' && item.event === 'dm-call-accepted'))
  rooms.finishCall(call, 'ended', '1')
  assert.equal(rooms.roomOf('1', { dm: true }), null)
  assert.ok(events.some(item => item.userId === '2' && item.event === 'dm-call-ended'))
})

test('sunucu ses kanalı ve DM araması aynı anda sürer, biri diğerini kapatmaz', () => {
  const { rooms } = createRooms()
  const serverKey = serverRoomKey('s1', 'c1')
  rooms.join({ key: serverKey, user: user('1'), serverId: 's1', channelId: 'c1', canSpeak: true })
  const call = rooms.startCall({ caller: user('1'), recipient: user('2') })
  rooms.acceptCall(call.id, user('2'), active => {
    for (const id of [active.callerId, active.recipientId]) rooms.join({ key: `voice:dm:${active.pair}`, user: user(id), serverId: 'dm', channelId: active.pair, canSpeak: true })
  })
  assert.equal(rooms.roomOf('1'), serverKey)
  assert.equal(rooms.roomOf('1', { dm: true }), 'voice:dm:1-2')
  // DM sürerken başka sunucu kanalına geçmek yalnızca eski sunucu kanalından çıkarır
  rooms.join({ key: serverRoomKey('s1', 'c2'), user: user('1'), serverId: 's1', channelId: 'c2', canSpeak: true })
  assert.equal(rooms.roomOf('1'), serverRoomKey('s1', 'c2'))
  assert.equal(rooms.roomOf('1', { dm: true }), 'voice:dm:1-2')
  rooms.finishCall(call, 'ended', '1')
  assert.equal(rooms.roomOf('1'), serverRoomKey('s1', 'c2'))
  rooms.removeUser('1')
  assert.equal(rooms.roomOf('1'), null)
})

test('removeUser kullanıcıyı hem sunucu kanalından hem DM aramasından çıkarır', () => {
  const { rooms } = createRooms()
  rooms.join({ key: serverRoomKey('s1', 'c1'), user: user('1'), serverId: 's1', channelId: 'c1', canSpeak: true })
  rooms.join({ key: 'voice:dm:1-2', user: user('1'), serverId: 'dm', channelId: '1-2', canSpeak: true })
  rooms.removeUser('1')
  assert.equal(rooms.roomOf('1'), null)
  assert.equal(rooms.roomOf('1', { dm: true }), null)
})

test('geçersiz sinyaller reddedilir, boş aday yok sayılır', () => {
  assert.equal(cleanRtcSignal({ candidate: { candidate: '' } }), null)
  assert.throws(() => cleanRtcSignal({ description: { type: 'bogus', sdp: 'x' } }))
})

test('soketi açık ama kalp atışı göndermeyen hayalet üye odadan düşer', () => {
  let now = 1_000
  const rooms = new VoiceRooms({ push: () => {}, now: () => now, isConnected: () => true })
  const key = serverRoomKey('s1', 'c1')
  rooms.join({ key, user: user('1'), serverId: 's1', channelId: 'c1', canSpeak: true })
  now += 60_000
  rooms.sweep()
  assert.ok(rooms.participant(key, '1'), 'bağlı üye kısa gecikmede kalmalı')
  now += 120_000
  rooms.sweep()
  assert.equal(rooms.participant(key, '1'), null, 'uzun süre kalp atışı olmayan üye düşmeli')
})

test('uçtan uca medya: imzalı teklif ve mühürlü anahtar olduğu gibi iletilir, bozuk ya da büyük alanlar reddedilir', () => {
  const { rooms, events } = createRooms()
  const key = serverRoomKey('s1', 'c1')
  rooms.join({ key, user: user('1'), serverId: 's1', channelId: 'c1', canSpeak: true })
  rooms.join({ key, user: user('2'), serverId: 's1', channelId: 'c1', canSpeak: true })
  const description = { type: 'offer', sdp: 'v=0\r\na=fingerprint:sha-256 AB:CD\r\n' }
  const auth = { v: 1, fp: ['sha-256 ab:cd'], ts: 1_700_000_000_000, nonce: 'bm9uY2U', fe: true, kv: 1, sig: 'c2lnbmF0dXJl' }
  rooms.signal(key, '1', { targetId: '2', description, auth, extra: 'atılır' })
  const relayed = events.filter(item => item.event === 'voice-signal').at(-1).data.signal
  assert.deepEqual(relayed, { description, auth })
  // Eski istemci: imzasız teklif değişmeden geçer
  assert.deepEqual(cleanRtcSignal({ description }), { description })
  for (const broken of [{ ...auth, v: 2 }, { ...auth, fp: [] }, { ...auth, fp: ['sha-256 <script>'] }, { ...auth, sig: 'x'.repeat(201) }, { ...auth, sig: 'a+b' },
    { ...auth, ts: 'dün' }, { ...auth, kv: 0 }, { ...auth, fe: 'evet' }, { ...auth, fp: new Array(9).fill('sha-256 ab') }, 'imza']) {
    assert.throws(() => cleanRtcSignal({ description, auth: broken }), /bağlantı imzası/)
  }
  const envelope = { v: 1, sender: '1', skv: 1, iv: 'aXY', ct: 'Y3Q', keys: [{ to: '2', kv: 1, epk: { kty: 'EC' }, iv: 'aXY', wk: 'd2s' }], sig: 'c2ln' }
  rooms.signal(key, '1', { targetId: '2', mediaKey: envelope })
  assert.deepEqual(events.filter(item => item.event === 'voice-signal').at(-1).data.signal, { mediaKey: envelope })
  assert.throws(() => cleanRtcSignal({ mediaKey: { ...envelope, ct: 'x'.repeat(20_000) } }), /medya anahtarı/)
  assert.throws(() => cleanRtcSignal({ mediaKey: 'zarf' }), /medya anahtarı/)
  assert.throws(() => cleanRtcSignal({ mediaKey: [envelope] }), /medya anahtarı/)
})

test('DM araması da imzalı teklifi ve medya anahtarını iletir', () => {
  const { rooms, events } = createRooms()
  const call = rooms.startCall({ caller: user('1'), recipient: user('2') })
  rooms.acceptCall(call.id, user('2'), () => {})
  const auth = { v: 1, fp: ['sha-256 ab:cd'], ts: 5, nonce: 'bg', fe: false, kv: 2, sig: 'cw' }
  rooms.callSignal(call.id, '2', { description: { type: 'answer', sdp: 'v=0' }, auth })
  assert.deepEqual(events.filter(item => item.event === 'dm-call-signal').at(-1).data.signal.auth, auth)
  rooms.callSignal(call.id, '1', { mediaKey: { v: 1, sender: '1', keys: [] } })
  assert.equal(events.filter(item => item.event === 'dm-call-signal').at(-1).data.signal.mediaKey.sender, '1')
})
