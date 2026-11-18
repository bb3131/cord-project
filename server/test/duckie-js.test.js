import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, scryptSync } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { createTestDevice } from './helpers/deviceProof.mjs'
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, ContainerBuilder, DuckieAPIError, EmbedBuilder, Events, MessageFlags, SlashCommandBuilder } from '../../packages/duckie.js/src/index.js'

// duckie.js kütüphanesi gerçek sunucuya karşı: giriş, önbellek, builder'lar, alt komut, yanıt,
// bileşen toplayıcı, mesaj olayı, durum, rol ve üye yönetimi, Gateway üye isteme, hata nesnesi.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('duckie.js istemcisi uçtan uca çalışır', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-js-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const account = (id, name) => {
    const salt = randomBytes(16).toString('hex')
    return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online' }
  }
  writeFileSync(accountFile, JSON.stringify({ users: [account('owner', 'sahip'), account('guest', 'misafir')], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await wait(150)
  }
  const signIn = async name => {
    const device = createTestDevice()
    const { token } = await (await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${name}@example.com`, password, deviceKey: device.publicJwk }) })).json()
    const call = (method, route, body) => fetch(origin + route, { method, headers: { ...device.headers(method, route, token), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const socket = io(origin, { auth: device.socketAuth(token), transports: ['websocket'], reconnection: false })
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject) })
    socket.emit('dm:register')
    t.after(() => socket.close())
    return { call, socket }
  }
  const owner = await signIn('sahip')
  const guest = await signIn('misafir')
  const server = (await (await owner.call('POST', '/api/servers', { name: 'Kütüphane' })).json()).server
  const channel = server.channels.find(item => item.type === 'text')
  await owner.call('PATCH', `/api/servers/${server.id}`, { customInviteCode: 'kutuphane', allowBotInvites: true })
  await guest.call('POST', '/api/invites/kutuphane/join')
  const { bot, token } = await (await owner.call('POST', '/api/developer/bots', { name: 'Kitapci' })).json()
  await owner.call('POST', `/api/developer/bots/${bot.id}/install`, { serverId: server.id, permissions: ['manageRoles', 'manageServer', 'manageMessages'] })

  const client = new Client({ baseURL: origin })
  t.after(() => client.destroy())
  const ready = new Promise(resolve => client.once(Events.Ready, resolve))
  await client.login(token)
  await ready
  assert.equal(client.user.id, bot.id)
  const cached = client.servers.get(server.id)
  assert.equal(cached.name, 'Kütüphane')
  assert.ok(cached.channels.get(channel.id).isTextBased())
  assert.ok(cached.members.get('guest'))

  // Builder'larla komut kaydı (alt komutlu)
  const commands = await client.application.commands.set([
    new SlashCommandBuilder().setName('kitap').setDescription('Kitap işlemleri')
      .addSubcommand(sub => sub.setName('ara').setDescription('Kitap ara').addStringOption(option => option.setName('ad').setDescription('Kitap adı').setRequired(true))),
  ])
  assert.equal(commands[0].options[0].type, 'subcommand')

  // Komut → yanıt (embed + düğme) → düğme toplayıcı → güncelleme
  client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'kitap') return
    assert.equal(interaction.options.getSubcommand(), 'ara')
    const name = interaction.options.getString('ad', true)
    const message = await interaction.reply({
      embeds: [new EmbedBuilder().setTitle('Sonuç').setDescription(name).setColor('#5865f2')],
      components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('al').setLabel('Ödünç al').setStyle(ButtonStyle.Success))],
      fetchReply: true,
    })
    const click = await message.awaitMessageComponent({ time: 4000 })
    await click.update({ content: `${click.user.displayName} ödünç aldı`, components: [] })
  })
  const interaction = await (await guest.call('POST', '/api/interactions', { type: 'command', serverId: server.id, channelId: channel.id, commandName: 'kitap', subcommand: 'ara', options: [{ name: 'ad', value: 'Sefiller' }] })).json()
  assert.ok(interaction.id)
  const replied = await new Promise(resolve => guest.socket.on('message:new', payload => { if (payload.message?.interaction?.name === 'kitap') resolve(payload.message) }))
  assert.equal(replied.embeds[0].description, 'Sefiller')
  await guest.call('POST', '/api/interactions', { type: 'component', serverId: server.id, channelId: channel.id, messageId: replied.id, customId: 'al' })
  const updated = await new Promise(resolve => guest.socket.on('message:update', payload => { if (payload.message.id === replied.id && payload.message.content) resolve(payload.message) }))
  assert.equal(updated.content, 'misafir ödünç aldı')

  // Mesaj olayı ve yanıt
  const replyPromise = new Promise(resolve => client.on(Events.MessageCreate, async message => {
    if (message.author.bot || message.content !== '!ping') return
    resolve(await message.reply('Pong!'))
  }))
  await guest.call('POST', `/api/servers/${server.id}/channels/${channel.id}/messages`, { content: '!ping' })
  const pong = await replyPromise
  assert.equal(pong.content, 'Pong!')
  assert.ok(pong.replyTo)

  // Bileşen V2 builder'ı
  const v2 = await cached.channels.get(channel.id).send({ flags: [MessageFlags.ComponentsV2], components: [new ContainerBuilder().setAccentColor(0x00aa00).addTextDisplayComponents(text => text.setContent('Merhaba'))] })
  assert.equal(v2.components[0].type, 'container')

  // Durum, rol ve üye yönetimi
  await client.user.setActivity('kitap okuyor', { type: 'watching' })
  const role = await cached.roles.create({ name: 'Okur', hoist: true })
  await cached.members.get('guest').roles.add(role)
  assert.ok((await cached.members.fetch('guest', { force: true })).roles.has(role.id))
  const requested = await cached.members.request({ query: 'mis' })
  assert.ok(requested.has('guest'))

  // Hata nesnesi
  await assert.rejects(cached.channels.get(channel.id).messages.fetch('yok-boyle-mesaj-12345'), error => error instanceof DuckieAPIError && error.errorCode === 10008 && error.code === 'UNKNOWN_MESSAGE')
})
