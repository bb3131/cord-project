import { EventEmitter } from 'node:events'
import { spawn } from 'node:child_process'
import { createSocket } from 'node:dgram'

// Ses kanalı bağlantısı (Duckie sesi katılımcılar arasında WebRTC ile akar).
// Gereken paket: npm install werift   (saf JavaScript WebRTC)
// Ses çalmak için sistemde ffmpeg kurulu olmalı.
//
//   import { joinVoiceChannel, createAudioPlayer, createAudioResource } from 'duckie.js/voice'
//   const connection = await joinVoiceChannel({ client, serverId, channelId })
//   const player = createAudioPlayer()
//   connection.subscribe(player)
//   player.play(createAudioResource('./muzik.mp3'))
//   connection.on('audio', (userId, rtpPacket) => { ... })   // gelen ses (Opus RTP)
//
// Kimin teklif başlattığı kullanıcı istemcisiyle aynıdır: kimliği küçük olan taraf teklif gönderir.

async function loadWerift() {
  try { return await import('werift') } catch { throw new Error('Ses için "werift" paketi gerekli: npm install werift') }
}

export class VoiceConnection extends EventEmitter {
  constructor(client, { serverId, channelId, selfMute = false, selfDeaf = false }) {
    super()
    Object.assign(this, { client, serverId: String(serverId), channelId: String(channelId), selfMute, selfDeaf })
    this.key = `voice:${this.serverId}:${this.channelId}`
    this.peers = new Map() // userId → { pc, track }
    this.players = new Set()
    this.state = 'connecting'
    this.base = `/api/voice/servers/${this.serverId}/channels/${this.channelId}`
  }
  api(method, path, body) { return this.client.rest.request(method, `${this.base}${path}`, { body, absolute: true }) }
  async connect() {
    this.werift = await loadWerift()
    this.ice = (await this.client.rest.request('GET', '/api/voice/ice-servers', { absolute: true })).iceServers || []
    this.onSignal = data => { if (data?.channelId === this.key) this.handleSignal(data.fromId, data.signal).catch(error => this.emit('error', error)) }
    this.onJoin = data => { if (data?.channelId === this.key && data.participant && String(this.client.user.id) < String(data.participant.id)) this.createPeer(String(data.participant.id), true).catch(error => this.emit('error', error)) }
    this.onLeave = data => { if (data?.channelId !== this.key) return; if (String(data.userId) === String(this.client.user.id)) this.destroy('kicked'); else this.closePeer(String(data.userId)) }
    this.client.socket.on('voice-signal', this.onSignal)
    this.client.socket.on('voice-join', this.onJoin)
    this.client.socket.on('voice-leave', this.onLeave)
    const joined = await this.api('POST', '/join', { muted: this.selfMute, deafened: this.selfDeaf })
    this.sessionId = joined.sessionId
    this.canSpeak = joined.canSpeak !== false
    for (const member of joined.members || []) {
      const id = String(member.id ?? member.user?.id)
      if (id && id !== String(this.client.user.id) && String(this.client.user.id) < id) await this.createPeer(id, true)
    }
    this.heartbeat = setInterval(() => this.api('POST', '/heartbeat').catch(error => this.emit('error', error)), 15_000)
    this.state = 'ready'
    this.emit('ready')
    return this
  }
  async createPeer(userId, initiate) {
    if (this.peers.has(userId)) return this.peers.get(userId)
    const { RTCPeerConnection, MediaStreamTrack, RTCRtpCodecParameters } = this.werift
    const pc = new RTCPeerConnection({ iceServers: this.ice.map(server => ({ urls: [].concat(server.urls)[0], username: server.username, credential: server.credential })), codecs: { audio: [new RTCRtpCodecParameters({ mimeType: 'audio/opus', clockRate: 48000, channels: 2 })] } })
    const track = new MediaStreamTrack({ kind: 'audio' })
    pc.addTransceiver(track, { direction: 'sendrecv' })
    const peer = { pc, track, pending: [], remoteSet: false }
    this.peers.set(userId, peer)
    pc.onIceCandidate.subscribe(candidate => { if (candidate) this.api('POST', '/signal', { targetId: userId, candidate: candidate.toJSON ? candidate.toJSON() : candidate }).catch(() => {}) })
    pc.onTrack.subscribe(remote => remote.onReceiveRtp.subscribe(rtp => this.emit('audio', userId, rtp)))
    pc.connectionStateChange.subscribe(state => { this.emit('peerState', userId, state); if (state === 'failed') this.closePeer(userId) })
    if (initiate) {
      await pc.setLocalDescription(await pc.createOffer())
      await this.api('POST', '/signal', { targetId: userId, description: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } })
    }
    return peer
  }
  async handleSignal(fromId, signal) {
    const userId = String(fromId)
    const peer = this.peers.get(userId) || await this.createPeer(userId, false)
    if (signal.description) {
      await peer.pc.setRemoteDescription(signal.description)
      peer.remoteSet = true
      for (const candidate of peer.pending.splice(0)) await peer.pc.addIceCandidate(candidate).catch(() => {})
      if (signal.description.type === 'offer') {
        await peer.pc.setLocalDescription(await peer.pc.createAnswer())
        await this.api('POST', '/signal', { targetId: userId, description: { type: peer.pc.localDescription.type, sdp: peer.pc.localDescription.sdp } })
      }
    } else if (signal.candidate) {
      if (peer.remoteSet) await peer.pc.addIceCandidate(signal.candidate).catch(() => {})
      else peer.pending.push(signal.candidate)
    }
  }
  closePeer(userId) { const peer = this.peers.get(userId); if (!peer) return; peer.pc.close().catch?.(() => {}); this.peers.delete(userId) }
  // Ses paketini tüm katılımcılara gönderir (Opus RTP)
  sendRtp(packet) { for (const peer of this.peers.values()) { try { peer.track.writeRtp(packet) } catch {} } }
  subscribe(player) { player.connections.add(this); this.players.add(player); return { unsubscribe: () => { player.connections.delete(this); this.players.delete(player) } } }
  setState({ muted, deafened, speaking }) { return this.api('POST', '/state', { muted, deafened, speaking }) }
  async destroy(reason = 'leave') {
    if (this.state === 'destroyed') return
    this.state = 'destroyed'
    clearInterval(this.heartbeat)
    this.client.socket?.off('voice-signal', this.onSignal)
    this.client.socket?.off('voice-join', this.onJoin)
    this.client.socket?.off('voice-leave', this.onLeave)
    for (const id of [...this.peers.keys()]) this.closePeer(id)
    for (const player of this.players) player.connections.delete(this)
    if (reason !== 'kicked') await this.api('POST', '/leave', { sessionId: this.sessionId }).catch(() => {})
    this.emit('destroyed', reason)
  }
}

export async function joinVoiceChannel({ client, serverId, channelId, selfMute, selfDeaf }) {
  return new VoiceConnection(client, { serverId, channelId, selfMute, selfDeaf }).connect()
}

// Ses kaynağı: ffmpeg dosyayı/akışı Opus RTP'ye çevirip yerel bir UDP portuna yollar
export function createAudioResource(input, { volume = 1, ffmpeg = 'ffmpeg', seek } = {}) {
  return { input, volume, ffmpeg, seek }
}

export class AudioPlayer extends EventEmitter {
  constructor() { super(); this.connections = new Set(); this.state = 'idle' }
  async play(resource) {
    this.stop()
    const werift = await loadWerift()
    const socket = createSocket('udp4')
    await new Promise(resolve => socket.bind(0, '127.0.0.1', resolve))
    const port = socket.address().port
    const args = ['-hide_banner', '-loglevel', 'error', '-re', ...(resource.seek ? ['-ss', String(resource.seek)] : []), '-i', String(resource.input), '-filter:a', `volume=${resource.volume}`, '-vn', '-c:a', 'libopus', '-ar', '48000', '-ac', '2', '-b:a', '96k', '-f', 'rtp', `rtp://127.0.0.1:${port}`]
    const process = spawn(resource.ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    process.stderr.on('data', chunk => this.emit('debug', String(chunk)))
    socket.on('message', buffer => {
      const packet = werift.RtpPacket.deSerialize(buffer)
      for (const connection of this.connections) connection.sendRtp(packet)
    })
    this.current = { process, socket }
    this.state = 'playing'
    this.emit('playing', resource)
    process.on('exit', code => { if (this.current?.process === process) { this.cleanup(); this.emit('idle', code) } })
    process.on('error', error => this.emit('error', new Error(`ffmpeg çalıştırılamadı: ${error.message}`)))
  }
  cleanup() { try { this.current?.socket.close() } catch {} this.current = null; this.state = 'idle' }
  stop() { if (!this.current) return false; this.current.process.kill('SIGKILL'); this.cleanup(); return true }
  pause() { this.current?.process.kill('SIGSTOP'); this.state = 'paused' }
  unpause() { this.current?.process.kill('SIGCONT'); this.state = 'playing' }
}
export const createAudioPlayer = () => new AudioPlayer()
