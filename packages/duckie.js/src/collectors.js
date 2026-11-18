import { EventEmitter } from 'node:events'
import { Collection } from './collection.js'

// Toplayıcı: belirli süre / sayı boyunca gelen öğeleri toplar.
// Seçenekler: { filter, time, idle, max, maxProcessed }. Olaylar: 'collect', 'ignore', 'end' (collected, reason)
export class Collector extends EventEmitter {
  constructor(client, { filter = () => true, time, idle, max, maxProcessed } = {}) {
    super()
    this.client = client
    this.filter = filter
    this.options = { time, idle, max, maxProcessed }
    this.collected = new Collection()
    this.processed = 0
    this.ended = false
    this.endReason = null
    if (time) this.timer = setTimeout(() => this.stop('time'), time)
    if (idle) this.idleTimer = setTimeout(() => this.stop('idle'), idle)
  }
  async handle(item) {
    if (this.ended) return
    this.processed += 1
    if (await this.filter(item, this.collected)) {
      this.collected.set(item.id, item)
      this.emit('collect', item)
      if (this.options.idle) { clearTimeout(this.idleTimer); this.idleTimer = setTimeout(() => this.stop('idle'), this.options.idle) }
      if (this.options.max && this.collected.size >= this.options.max) this.stop('limit')
    } else this.emit('ignore', item)
    if (this.options.maxProcessed && this.processed >= this.options.maxProcessed) this.stop('processedLimit')
  }
  stop(reason = 'user') {
    if (this.ended) return
    this.ended = true
    this.endReason = reason
    clearTimeout(this.timer)
    clearTimeout(this.idleTimer)
    this.cleanup?.()
    this.emit('end', this.collected, reason)
  }
  resetTimer({ time, idle } = {}) {
    if (time ?? this.options.time) { clearTimeout(this.timer); this.timer = setTimeout(() => this.stop('time'), time ?? this.options.time) }
    if (idle ?? this.options.idle) { clearTimeout(this.idleTimer); this.idleTimer = setTimeout(() => this.stop('idle'), idle ?? this.options.idle) }
  }
  // for await (const item of collector) { ... }
  async *[Symbol.asyncIterator]() {
    const queue = []
    let wake = null
    this.on('collect', item => { queue.push(item); wake?.() })
    while (!this.ended || queue.length) {
      if (!queue.length) await new Promise(resolve => { wake = resolve; this.once('end', resolve) })
      if (queue.length) yield queue.shift()
    }
  }
}

export class MessageCollector extends Collector {
  constructor(client, channel, options) {
    super(client, options)
    const listener = message => { if (message.channel?.id === channel.id) this.handle(message) }
    client.on('messageCreate', listener)
    this.cleanup = () => client.off('messageCreate', listener)
  }
}

// Etkileşim toplayıcı: { message, channel, componentType, interactionType }
export class InteractionCollector extends Collector {
  constructor(client, options = {}) {
    super(client, options)
    const messageId = options.message?.id ?? options.messageId
    const channelId = options.channel?.id ?? options.channelId
    const listener = interaction => {
      if (messageId && interaction.message?.id !== messageId) return
      if (channelId && interaction.channelId !== channelId) return
      if (options.componentType && interaction.componentType !== options.componentType) return
      if (options.interactionType && interaction.type !== options.interactionType) return
      this.handle(interaction)
    }
    client.on('interactionCreate', listener)
    this.cleanup = () => client.off('interactionCreate', listener)
  }
}

// Tek seferlik bekleme yardımcıları
export function awaitCollector(collector, { errors = ['time'] } = {}) {
  return new Promise((resolve, reject) => collector.once('end', (collected, reason) => (errors.includes(reason) ? reject(Object.assign(new Error(`Toplama bitti: ${reason}`), { collected, reason })) : resolve(collected))))
}
