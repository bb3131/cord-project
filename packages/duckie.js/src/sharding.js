import { EventEmitter } from 'node:events'
import { fork } from 'node:child_process'

// Sharding: sunucular shard'lar arasında bölünür, her shard ayrı bir süreçte çalışır.
//   const manager = new ShardingManager('./bot.js', { token, totalShards: 'auto' })
//   manager.on('shardCreate', shard => console.log(`Shard ${shard.id} başladı`))
//   manager.spawn()
// bot.js içinde new Client() shard bilgisini ortam değişkenlerinden kendisi alır.
export class ShardingManager extends EventEmitter {
  constructor(file, { token = process.env.DUCKIE_BOT_TOKEN, totalShards = 'auto', shardList, respawn = true, baseURL = 'https://duckie.com.tr', execArgv = [], env = {} } = {}) {
    super()
    Object.assign(this, { file, token, totalShards, shardList, respawn, baseURL, execArgv, env })
    this.shards = new Map()
  }
  // Önerilen shard sayısı: GET /api/bot/v1/gateway/bot → { shards } (1000 sunucu başına bir shard)
  async recommendedShards() {
    const response = await fetch(`${this.baseURL.replace(/\/+$/, '')}/api/bot/v1/gateway/bot`, { headers: { Authorization: `Bot ${this.token}` } })
    if (!response.ok) throw new Error(`Önerilen shard sayısı alınamadı (${response.status}).`)
    return (await response.json()).shards
  }
  async spawn({ delay = 5500 } = {}) {
    if (this.totalShards === 'auto') this.totalShards = await this.recommendedShards()
    const list = this.shardList || Array.from({ length: this.totalShards }, (_, id) => id)
    for (const id of list) {
      this.createShard(id)
      if (id !== list.at(-1)) await new Promise(resolve => setTimeout(resolve, delay))
    }
    return this.shards
  }
  createShard(id) {
    const child = fork(this.file, [], { execArgv: this.execArgv, env: { ...process.env, ...this.env, DUCKIE_BOT_TOKEN: this.token, DUCKIE_SHARD_ID: String(id), DUCKIE_SHARD_COUNT: String(this.totalShards) } })
    const shard = { id, process: child, ready: false, eval: script => this.request(shard, { type: 'eval', script: String(script) }) }
    child.on('message', message => {
      if (message?.type === 'ready') { shard.ready = true; this.emit('shardReady', shard) }
      if (message?.type === 'broadcastEval') this.broadcastEval(message.script).then(result => child.send({ type: 'reply', nonce: message.nonce, result }), error => child.send({ type: 'reply', nonce: message.nonce, error: error.message }))
      this.emit('message', shard, message)
    })
    child.on('exit', code => {
      this.emit('shardDeath', shard, code)
      if (this.respawn) setTimeout(() => this.createShard(id), 2000)
    })
    this.shards.set(id, shard)
    this.emit('shardCreate', shard)
    return shard
  }
  request(shard, payload) {
    const nonce = Math.random().toString(36).slice(2)
    return new Promise((resolve, reject) => {
      const onMessage = message => {
        if (message?.type !== 'reply' || message.nonce !== nonce) return
        shard.process.off('message', onMessage)
        if (message.error) reject(new Error(message.error)); else resolve(message.result)
      }
      shard.process.on('message', onMessage)
      shard.process.send({ ...payload, nonce })
    })
  }
  // Her shard'da client ile bir fonksiyon çalıştırır: manager.broadcastEval(c => c.servers.size)
  broadcastEval(script) { return Promise.all([...this.shards.values()].map(shard => shard.eval(script))) }
  async fetchClientValues(property) { return this.broadcastEval(`client => client.${property}`) }
}

// Shard sürecinin içinden yöneticiye erişim: new ShardClientUtil(client)
export class ShardClientUtil {
  constructor(client) {
    this.client = client
    this.id = Number(process.env.DUCKIE_SHARD_ID)
    this.count = Number(process.env.DUCKIE_SHARD_COUNT)
    process.on('message', async message => {
      if (message?.type !== 'eval') return
      try {
        // Yalnızca yöneticinin (aynı bot sahibinin süreci) gönderdiği betik çalışır
        // eslint-disable-next-line no-new-func
        const result = await new Function(`return (${message.script})`)()(client)
        process.send({ type: 'reply', nonce: message.nonce, result })
      } catch (error) { process.send({ type: 'reply', nonce: message.nonce, error: error.message }) }
    })
    client.once('ready', () => process.send?.({ type: 'ready' }))
  }
  broadcastEval(script) {
    const nonce = Math.random().toString(36).slice(2)
    return new Promise((resolve, reject) => {
      const onMessage = message => { if (message?.type === 'reply' && message.nonce === nonce) { process.off('message', onMessage); if (message.error) reject(new Error(message.error)); else resolve(message.result) } }
      process.on('message', onMessage)
      process.send({ type: 'broadcastEval', nonce, script: String(script) })
    })
  }
  fetchClientValues(property) { return this.broadcastEval(`client => client.${property}`) }
}
