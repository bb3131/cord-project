// Duckie Embedded App SDK: ses kanalında açılan gömülü etkinlik sayfası için (tarayıcıda çalışır).
//   import { DuckieSDK } from 'duckie.js/embedded'   // veya <script type="module" src="https://duckie.com.tr/sdk/duckie-embedded.js">
//   const sdk = new DuckieSDK(APPLICATION_ID)
//   const context = await sdk.ready()                 // { instanceId, serverId, channelId, user }
//   const { code } = await sdk.commands.authorize()   // sunucunda /api/oauth2/token ile identify anahtarına çevir
//   const participants = await sdk.commands.getParticipants()
//   sdk.subscribe('participantsUpdate', list => ...)
//   await sdk.commands.setActivity({ details: 'Seviye 3', state: 'Oynuyor' })
export class DuckieSDK {
  constructor(applicationId, { parent = typeof window !== 'undefined' ? window.parent : null, timeout = 10_000 } = {}) {
    this.applicationId = String(applicationId || '')
    this.parent = parent
    this.timeout = timeout
    this.pending = new Map()
    this.listeners = new Map()
    const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams()
    this.instanceId = params.get('instance_id')
    this.channelId = params.get('channel_id')
    this.serverId = params.get('server_id')
    if (typeof window !== 'undefined') window.addEventListener('message', event => this.receive(event))
    const sdk = this
    this.commands = {
      authorize: () => sdk.send('authorize'),
      getParticipants: async () => (await sdk.send('getParticipants')).participants,
      setActivity: activity => sdk.send('setActivity', { activity }),
      clearActivity: () => sdk.send('setActivity', { activity: null }),
      openExternalLink: url => sdk.send('openExternalLink', { url }),
      getChannel: async () => (await sdk.send('getChannel')).channel,
      getUser: async () => (await sdk.send('getUser')).user,
      close: () => sdk.send('close'),
    }
  }
  receive(event) {
    const data = event.data
    if (!data || typeof data !== 'object' || event.source !== this.parent) return
    if (data.nonce && this.pending.has(data.nonce)) {
      const { resolve, reject, timer } = this.pending.get(data.nonce)
      clearTimeout(timer)
      this.pending.delete(data.nonce)
      return data.cmd === 'error' ? reject(new Error(data.message)) : resolve(data)
    }
    if (data.cmd === 'event' && data.event) for (const listener of this.listeners.get(data.event) || []) listener(data.data)
  }
  send(cmd, args = {}) {
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(nonce); reject(new Error(`"${cmd}" komutu yanıtsız kaldı.`)) }, this.timeout)
      this.pending.set(nonce, { resolve, reject, timer })
      this.parent?.postMessage({ cmd, nonce, applicationId: this.applicationId, ...args }, '*')
    })
  }
  async ready() { const context = await this.send('ready'); Object.assign(this, { instanceId: context.instanceId, serverId: context.serverId, channelId: context.channelId, user: context.user }); return context }
  // Olaylar: participantsUpdate, activityEnd
  subscribe(event, listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event).add(listener)
    void this.send('subscribe', { event }).catch(() => {})
    return () => this.unsubscribe(event, listener)
  }
  unsubscribe(event, listener) { this.listeners.get(event)?.delete(listener) }
}
export default DuckieSDK
