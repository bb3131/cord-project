import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAuthToken } from '../utils/authSession'
import { SiteHeader, SiteFooter, site, LOGO } from '../components/Site/SiteChrome'
import styles from './DevelopersDocsPage.module.css'

// Herkese açık Duckie geliştirici dokümantasyonu: duckie.com.tr/developers
// Buradaki her uç nokta, olay ve sınır sunucu kodundan doğrulanmıştır ve şu testlerle denenir:
//   server/test/bots.test.js, server/test/bot-platform.test.js, server/test/server-permissions.test.js,
//   server/test/bot-extensions.test.js, server/test/duckie-js.test.js
// Kaynaklar: server/src/botPlatform.js, botExtensions.js, botApiGuard.js, botGateway.js, channelMessages.js,
// messageComponents.js, directMessages.js, platformFeatures.js, auth.js, invites.js, index.js, packages/duckie.js
const BASE = typeof window !== 'undefined' && /^https?:/.test(window.location.origin) && !window.location.origin.includes('tauri.localhost') ? window.location.origin : 'https://duckie.com.tr'
const V1 = '/api/bot/v1'

const SECTIONS = [
  ['giris', 'Giriş'],
  ['hizli-baslangic', 'Hızlı başlangıç'],
  ['duckie-js', 'duckie.js kütüphanesi'],
  ['kimlik', 'Kimlik doğrulama'],
  ['davet', 'Botu sunucuya ekleme'],
  ['gateway', 'Gateway'],
  ['olaylar', 'Olay listesi'],
  ['bot-durumu', 'Bot durumu ve profili'],
  ['komutlar', 'Uygulama komutları'],
  ['komut-izinleri', 'Komut izinleri'],
  ['kullanici-uygulamalari', 'Kullanıcıya kurulan uygulamalar'],
  ['etkilesimler', 'Etkileşimler'],
  ['bilesenler', 'Düğmeler ve menüler'],
  ['bilesen-v2', 'Bileşen V2'],
  ['embedler', "Embed'ler"],
  ['mesajlar', 'Mesajlar'],
  ['bahsetmeler', 'Bahsetme denetimi'],
  ['dm', 'Botla DM'],
  ['yonetim', 'Sunucu yönetimi'],
  ['uyeler', 'Üyeler'],
  ['roller', 'Roller'],
  ['yasaklar', 'Yasaklar ve budama'],
  ['istisnalar', 'Kanal izin istisnaları'],
  ['denetim', 'Denetim kaydı'],
  ['automod', 'AutoMod'],
  ['davetler', 'Davetler'],
  ['webhooklar', "Webhook'lar"],
  ['duyuru', 'Duyuru kanalları'],
  ['forum', 'Forum gönderileri'],
  ['nesneler', 'Nesneler'],
  ['izinler', 'İzinler'],
  ['sinirlar', 'Sınırlar ve hız sınırı'],
  ['hatalar', 'Hatalar'],
  ['guvenlik', 'Güvenlik'],
  ['dizin', 'Uygulama dizini'],
  ['alt-baslik', 'Alt başlıklar'],
  ['sahne', 'Sahne oturumları'],
  ['sunucu-ozellikleri', 'Hoş geldin, katılım, widget'],
  ['sablonlar', 'Sunucu şablonları'],
  ['entegrasyonlar', 'Entegrasyonlar'],
  ['ses-efektleri', 'Ses efektleri'],
  ['uygulama-emojileri', 'Uygulama emojileri'],
  ['anket', 'Anketler'],
  ['etkinlik-takvim', 'Zamanlanmış etkinlikler'],
  ['ifade', 'Emoji ve çıkartma'],
  ['http', 'HTTP etkileşimleri'],
  ['oauth2', 'Duckie ile giriş (OAuth2)'],
  ['bagli-roller', 'Bağlantılı roller'],
  ['magaza', 'Mağaza ve abonelik'],
  ['gomulu', 'Gömülü etkinlikler'],
  ['ses', 'Ses kanalı (botlar)'],
  ['artilar', "Duckie'ye özgü olanlar"],
  ['ornekler', 'Tam örnekler'],
]

function Code({ children, label }) {
  const [copied, setCopied] = useState(false)
  return <div className={styles.code}>
    <div className={styles.codeBar}><span>{label}</span><button type="button" onClick={() => navigator.clipboard?.writeText(children).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {})}>{copied ? 'Kopyalandı' : 'Kopyala'}</button></div>
    <pre><code>{children}</code></pre>
  </div>
}

function Endpoint({ method, path, children }) {
  return <div className={styles.endpoint}>
    <div className={styles.endpointHead}><b data-method={method}>{method}</b><code>{path}</code></div>
    {children}
  </div>
}

function Table({ head, rows }) {
  return <div className={styles.tableWrap}><table className={styles.table}>
    <thead><tr>{head.map(cell => <th key={cell}>{cell}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={`${row[0]}-${index}`}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cellIndex === 0 ? <code>{cell}</code> : cell}</td>)}</tr>)}</tbody>
  </table></div>
}

const nodeExample = `// package.json içinde "type": "module" olmalı
// npm install socket.io-client dotenv
import 'dotenv/config'
import { io } from 'socket.io-client'

const API = '${BASE}'
const TOKEN = process.env.DUCKIE_BOT_TOKEN
if (!TOKEN) throw new Error('.env dosyasında DUCKIE_BOT_TOKEN yok')

async function api(method, path, body) {
  const response = await fetch(API + path, {
    method,
    headers: { Authorization: \`Bot \${TOKEN}\`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (response.status === 429) {
    const { retryAfterMs = 1000 } = await response.json()
    await new Promise(resolve => setTimeout(resolve, retryAfterMs))
    return api(method, path, body)
  }
  if (response.status === 204) return null
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(\`\${response.status} \${data.message || ''}\`)
  return data
}

// Etkileşime yanıt (3 saniye içinde)
const respond = (interaction, type, data) =>
  api('POST', \`${V1}/interactions/\${interaction.id}/\${interaction.token}/callback\`, { type, data })

const socket = io(API, { auth: { botToken: TOKEN }, transports: ['websocket'] })

socket.on('connect', async () => {
  socket.emit('dm:register')                       // Botu çevrimiçi yapar
  await api('PUT', '${V1}/commands', [            // Komutları kaydet (her açılışta güvenle tekrarlanabilir)
    { name: 'ping', description: 'Gecikmeyi ölçer' },
    { name: 'oylama', description: 'Evet/hayır oylaması açar', options: [
      { type: 'string', name: 'soru', description: 'Oylanacak soru', required: true },
    ] },
    { name: 'geri-bildirim', description: 'Form açar' },
    { type: 'user', name: 'Kullanıcı bilgisi' },
  ])
  console.log('Hazır')
})

socket.on('interaction:create', async interaction => {
  try {
    if (interaction.type === 'command' && interaction.data.name === 'ping') {
      return respond(interaction, 'reply', { content: 'Pong!', ephemeral: true })
    }
    if (interaction.type === 'command' && interaction.data.name === 'oylama') {
      const soru = interaction.data.options.find(option => option.name === 'soru').value
      return respond(interaction, 'reply', {
        embeds: [{ title: 'Oylama', description: soru, color: 0x5865f2 }],
        components: [{ type: 'row', components: [
          { type: 'button', style: 'success', label: 'Evet', customId: 'oy:evet' },
          { type: 'button', style: 'danger', label: 'Hayır', customId: 'oy:hayir' },
        ] }],
      })
    }
    if (interaction.type === 'component' && interaction.data.customId.startsWith('oy:')) {
      const oy = interaction.data.customId === 'oy:evet' ? 'Evet' : 'Hayır'
      return respond(interaction, 'reply', { content: \`Oyun kaydedildi: \${oy}\`, ephemeral: true })
    }
    if (interaction.type === 'command' && interaction.data.name === 'geri-bildirim') {
      return respond(interaction, 'modal', {
        customId: 'geri-bildirim-formu', title: 'Geri bildirim',
        components: [{ customId: 'metin', label: 'Ne düşünüyorsun?', style: 'paragraph', required: true, maxLength: 1000 }],
      })
    }
    if (interaction.type === 'modal_submit') {
      const metin = interaction.data.fields.find(field => field.customId === 'metin').value
      return respond(interaction, 'reply', { content: \`Teşekkürler! "\${metin.slice(0, 100)}"\`, ephemeral: true })
    }
    if (interaction.type === 'command' && interaction.data.type === 'user') {
      const kisi = interaction.data.resolved.users[interaction.data.targetId]
      return respond(interaction, 'reply', { content: \`\${kisi.displayName} (@\${kisi.username})\`, ephemeral: true })
    }
  } catch (error) { console.error('Etkileşim yanıtlanamadı:', error.message) }
})

socket.on('message:new', async ({ kind, serverId, channelId, message }) => {
  if (kind !== 'channel' || message.author.isBot) return   // Botlar birbirine yanıt vermesin
  if (message.content === '!merhaba') {
    await api('POST', \`${V1}/servers/\${serverId}/channels/\${channelId}/messages\`, {
      content: \`Merhaba \${message.author.displayName}!\`, replyTo: { messageId: message.id },
    })
  }
})`

const pythonExample = `# pip install "python-socketio[client]" requests python-dotenv
import os, time, requests, socketio
from dotenv import load_dotenv

load_dotenv()
API = '${BASE}'
TOKEN = os.environ['DUCKIE_BOT_TOKEN']
HEADERS = {'Authorization': f'Bot {TOKEN}'}

def api(method, path, body=None):
    while True:
        response = requests.request(method, API + path, headers=HEADERS, json=body, timeout=15)
        if response.status_code == 429:
            time.sleep(response.json().get('retryAfterMs', 1000) / 1000)
            continue
        response.raise_for_status()
        return response.json() if response.status_code != 204 else None

sio = socketio.Client()

@sio.event
def connect():
    sio.emit('dm:register')
    api('PUT', '${V1}/commands', [{'name': 'zar', 'description': '1-6 arası zar atar'}])

@sio.on('interaction:create')
def on_interaction(interaction):
    if interaction['type'] == 'command' and interaction['data']['name'] == 'zar':
        import random
        api('POST', f"${V1}/interactions/{interaction['id']}/{interaction['token']}/callback",
            {'type': 'reply', 'data': {'content': f'Zar: {random.randint(1, 6)}'}})

sio.connect(API, auth={'botToken': TOKEN}, transports=['websocket'])
sio.wait()`

const messageObject = `{
  "id": "5f0c1c3e-8a4d-4f8e-9a51-2b7f6a0d9c11",
  "clientMessageId": "istege-bagli",            // gönderirken verdiysen
  "author": {
    "id": "a1b2c3...", "isBot": true, "username": "pingci-bot",
    "displayName": "Pingci", "avatar": "https://..." , "avatarColor": "#5865f2"
  },
  "content": "Pong!",
  "embeds": [ Embed ],                            // yalnızca varsa
  "components": [ Satır ],                        // yalnızca varsa
  "attachments": [ { "id", "name", "size", "type", "url" } ],
  "mentionIds": ["kullanici-kimligi"],
  "mentionEveryone": true,                        // yalnızca @everyone/@here geçerliyse
  "replyTo": { "id", "authorId", "author", "content" },
  "interaction": { "id", "type", "name", "applicationId", "user": { "id", "displayName" } },
  "webhookId": "...",                             // webhook mesajlarında
  "reactions": [ { "emoji": "👍", "userIds": ["..."] } ],
  "pinned": false,
  "edited": true, "editedAt": "2026-11-14T10:00:00.000Z",
  "ephemeral": true,                              // yalnızca geçici yanıtlarda
  "loading": true,                                // "defer" yer tutucusunda
  "flags": ["componentsV2", "suppressEmbeds", "suppressNotifications", "crossposted"],   // yalnızca varsa
  "tts": true,                                    // sesli okunan mesaj
  "stickers": [ { "id", "name", "image", "format" } ],
  "forwarded": { "serverId", "channelId", "messageId", "author", "content", "embeds", "attachments", "timestamp" },
  "voiceMessage": { "durationSecs": 12.5, "waveform": "base64" },
  "mentionRoleIds": ["rol-kimligi"],               // allowedMentions ile bildirilen roller
  "crosspostedFrom": { "serverId", "channelId", "messageId" },   // takip edilen duyuru kanalından gelen kopya
  "timestamp": "2026-11-14T09:59:00.000Z"
}`

const interactionObject = `{
  "id": "b7a1...",                 // etkileşim kimliği
  "token": "Zx9...",               // 15 dakika geçerli yanıt anahtarı
  "applicationId": "botun-kimligi",
  "type": "command",               // command | component | modal_submit | autocomplete
  "context": "server",             // server (sunucu kanalı) | bot_dm (botla DM)
  "serverId": "1794575415884677",  // bot_dm'de null
  "channelId": "1794575415884677-genel",
  "channel": { "id", "name", "type", "parentId", "nsfw" },        // bot_dm'de { id: kullanıcı, type: "dm" }
  "guild": { "id", "name", "locale" },                           // yalnızca sunucuda
  "member": {                      // yalnızca sunucuda
    "user": { "id", "username", "displayName", "avatar", "isBot" },
    "nickname": null, "roleIds": ["..."], "permissions": ["viewChannels", "..."]
  },
  "user": { "id", "username", "displayName", "avatar", "isBot" },   // her zaman: etkileşimi başlatan kişi
  "locale": "tr",                  // kullanıcının dili
  "guildLocale": "tr",             // sunucunun dili (sunucuda)
  "appPermissions": ["viewChannels", "sendMessages", "..."],        // botun BU kanaldaki kendi izinleri
  "authorizingIntegrationOwners": { "server": "…" },                // kullanıcıya kurulu uygulamada { "user": "…" }
  "entitlements": [ Hak ],         // kullanıcının uygulamandaki etkin hakları
  "message": Mesaj,                // component ve mesajdan açılan modal_submit'te: ilgili mesaj
  "data": {
    // command (chat):     { id, name, type: "chat", subcommandGroup?, subcommand?,
    //                       options: [ { name, type, value } ] veya alt komutta [ { name, type: "subcommand", options: [...] } ],
    //                       resolved: { users, channels, roles, attachments } }
    // command (user):     { id, name, type: "user", targetId, resolved: { users: { [targetId]: Kullanıcı } } }
    // command (message):  { id, name, type: "message", targetId, resolved: { messages: { [targetId]: Mesaj } } }
    // component:          { customId, componentType, values?, resolved? (kullanıcı/rol/kanal menülerinde) }
    // modal_submit:       { customId, fields: [ { customId, value } | { customId, type, values: [...] } ] }
    // autocomplete:       { id, name, type, subcommandGroup?, subcommand?, options: [ { name, value, focused } ] }
  },
  "createdAt": 1794575440804,
  "version": 2
}`

// duckie.js ile aynı bot (resmi kütüphane)
const duckieJsExample = `// npm install ${BASE}/sdk/duckie.js-1.0.0.tgz dotenv
import 'dotenv/config'
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, EmbedBuilder, Events, Intents,
  ModalBuilder, SlashCommandBuilder, TextInputBuilder, TextInputStyle,
} from 'duckie.js'

const client = new Client({
  intents: [Intents.Servers, Intents.Members, Intents.Messages, Intents.MessageContent, Intents.DirectMessages],
  presence: { status: 'online', activities: [{ type: 'watching', name: 'sunucuyu' }] },
})

client.once(Events.Ready, async () => {
  console.log(\`\${client.user.displayName} hazır: \${client.servers.size} sunucu\`)
  await client.application.commands.set([
    new SlashCommandBuilder().setName('ping').setDescription('Gecikmeyi ölçer'),
    new SlashCommandBuilder().setName('ayar').setDescription('Sunucu ayarları')
      .setDefaultMemberPermissions(['manageServer'])
      .addSubcommandGroup(group => group.setName('kanal').setDescription('Kanal ayarları')
        .addSubcommand(sub => sub.setName('kayit').setDescription('Kayıt kanalını seç')
          .addChannelOption(option => option.setName('hedef').setDescription('Kanal').setRequired(true).addChannelTypes('text')))),
    new SlashCommandBuilder().setName('oneri').setDescription('Öneri formu açar'),
  ])
})

client.on(Events.InteractionCreate, async interaction => {
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === 'ping') return interaction.reply({ content: \`Pong! \${client.ws.ping} ms\`, ephemeral: true })
    if (interaction.commandName === 'ayar' && interaction.options.getSubcommand() === 'kayit') {
      const kanal = interaction.options.getChannel('hedef', true)
      return interaction.reply({ embeds: [new EmbedBuilder().setTitle('Kaydedildi').setDescription(\`Kayıt kanalı: <#\${kanal.id}>\`).setColor('#2ecc71')] })
    }
    if (interaction.commandName === 'oneri') {
      return interaction.showModal(new ModalBuilder().setCustomId('oneri').setTitle('Öneri')
        .addComponents(new TextInputBuilder().setCustomId('metin').setLabel('Önerin').setStyle(TextInputStyle.Paragraph)))
    }
  }
  if (interaction.isModalSubmit() && interaction.customId === 'oneri') {
    const metin = interaction.fields.getTextInputValue('metin')
    const message = await interaction.reply({
      content: \`Yeni öneri: \${metin}\`,
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('evet').setLabel('Katılıyorum').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('hayir').setLabel('Katılmıyorum').setStyle(ButtonStyle.Danger),
      )],
      fetchReply: true,
    })
    // 1 dakika boyunca oyları topla
    const collector = message.createMessageComponentCollector({ time: 60_000 })
    const oylar = new Map()
    collector.on('collect', async click => { oylar.set(click.user.id, click.customId); await click.reply({ content: 'Oyun alındı.', ephemeral: true }) })
    collector.on('end', () => message.edit({ content: \`Öneri: \${metin}\\nEvet: \${[...oylar.values()].filter(v => v === 'evet').length}\`, components: [] }))
  }
})

client.on(Events.MessageCreate, async message => {
  if (message.author.bot) return
  if (message.content === '!merhaba') await message.reply(\`Merhaba \${message.member?.displayName || message.author.displayName}!\`)
})

client.on(Events.MemberAdd, member => member.send(\`\${member.server.name} sunucusuna hoş geldin!\`).catch(() => {}))

client.login(process.env.DUCKIE_BOT_TOKEN)`

const duckieJsAdvanced = `// Bileşen V2: düzenin tamamı bileşenlerden oluşur
import { AutoModerationRuleBuilder, ButtonStyle, ContainerBuilder, MessageFlags } from 'duckie.js'
await channel.send({
  flags: [MessageFlags.ComponentsV2],
  components: [new ContainerBuilder().setAccentColor('#ff8800')
    .addTextDisplayComponents(text => text.setContent('## Haftalık turnuva'))
    .addSeparatorComponents(separator => separator.setSpacing('large'))
    .addSectionComponents(section => section
      .addTextDisplayComponents(text => text.setContent('Cumartesi 20:00 · 16 takım'))
      .setButtonAccessory(button => button.setCustomId('katil').setLabel('Katıl').setStyle(ButtonStyle.Primary)))],
})

// Mesaj bekleme (collector)
const cevaplar = await channel.awaitMessages({ filter: m => m.author.id === user.id, max: 1, time: 30_000 })

// Yönetim
const server = client.servers.get(SUNUCU)
const rol = await server.roles.create({ name: 'Etkinlik', color: '#9b59b6', hoist: true, mentionable: true })
await server.members.get(KULLANICI).roles.add(rol, 'Etkinliğe katıldı')
await server.bans.create(KULLANICI, { reason: 'Spam', deleteMessageSeconds: 3600 })
await server.autoModerationRules.create(new AutoModerationRuleBuilder().setName('Küfür')
  .setKeywords('kötü*', '*argo*').blockMessage('Bu sözcük yasak.').sendAlert(MOD_KANALI))
const kayit = await server.fetchAuditLogs({ type: 'member_ban_add', limit: 10 })

// Gateway üzerinden üye isteme (members intent'i)
const uyeler = await server.members.request({ query: 'ali', limit: 50, presences: true })

// Sharding: shard.js
import { ShardingManager } from 'duckie.js/sharding'
const manager = new ShardingManager('./bot.js', { token: process.env.DUCKIE_BOT_TOKEN, totalShards: 'auto' })
manager.on('shardCreate', shard => console.log('Shard başladı:', shard.id))
await manager.spawn()
const toplam = (await manager.fetchClientValues('servers.size')).reduce((a, b) => a + b, 0)

// Ses: müzik çal (npm install werift; sistemde ffmpeg)
import { joinVoiceChannel, createAudioPlayer, createAudioResource } from 'duckie.js/voice'
const connection = await joinVoiceChannel({ client, serverId: SUNUCU, channelId: SES_KANALI })
const player = createAudioPlayer()
connection.subscribe(player)
player.play(createAudioResource('./muzik.mp3', { volume: 0.6 }))
player.on('idle', () => connection.destroy())`

const embeddedExample = `<!-- Etkinlik sayfan (portalda "Gömülü etkinlik" adresi) -->
<script type="module">
  // npm ile: import { DuckieSDK } from 'duckie.js/embedded'
  import { DuckieSDK } from './duckie-embedded.js'   // ${BASE}/sdk/duckie-embedded.js dosyasını indirip kendi sitende barındır
  const sdk = new DuckieSDK('UYGULAMA_KIMLIGI')
  const context = await sdk.ready()                  // { instanceId, serverId, channelId, user }
  const { code } = await sdk.commands.authorize()    // kendi sunucunda /api/oauth2/token ile anahtara çevir
  let katilimcilar = await sdk.commands.getParticipants()
  sdk.subscribe('participantsUpdate', list => { katilimcilar = list; ciz() })
  await sdk.commands.setActivity({ details: 'Tur 1', state: 'Çizim yapıyor' })   // profilde "Uygulama oynuyor · Tur 1"
  // sdk.commands.openExternalLink('https://...')  kullanıcı onayıyla yeni sekmede açar
</script>`

export default function DevelopersDocsPage() {
  const [active, setActive] = useState('giris')
  const signedIn = Boolean(getAuthToken())

  useEffect(() => {
    document.title = 'Duckie Geliştirici Dokümantasyonu'
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (visible) setActive(visible.target.id)
    }, { rootMargin: '-10% 0px -70% 0px' })
    for (const [id] of SECTIONS) { const element = document.getElementById(id); if (element) observer.observe(element) }
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
    return () => observer.disconnect()
  }, [])

  // Sayfa kendi kutusunda kayar; üst menü kaydırmayı buradan okur (data-site-scroll)
  return <div className={`${site.site} ${styles.page}`} data-site-scroll="true">
    <SiteHeader />
    <header className={styles.top}>
      <Link to="/developers" className={styles.brand}><img src={LOGO} alt="" width="30" height="30" /><span>Geliştirici merkezi <small>Bot API · sürüm 1</small></span></Link>
      <nav aria-label="Dokümantasyon kısayolları">
        <a href="#rest">API</a>
        <a href="#gateway">Gateway</a>
        <Link to={signedIn ? '/developer' : '/login?returnTo=%2Fdeveloper'} className={styles.portal}>{signedIn ? 'Geliştirici Portalı' : 'Giriş yap ve bot oluştur'}</Link>
      </nav>
    </header>

    <div className={styles.layout}>
      <aside className={styles.toc} aria-label="İçindekiler">
        <span>İÇİNDEKİLER</span>
        {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className={active === id ? styles.tocActive : ''} aria-current={active === id ? 'true' : undefined}>{label}</a>)}
      </aside>

      <main className={styles.doc}>
        <section id="giris">
          <p className={styles.kicker}>BOT API · SÜRÜM 1</p>
          <h1>Duckie Bot API</h1>
          <p className={styles.lead}>Duckie uygulamaları (botlar) iki parçadan oluşur: olayları canlı dinleyen bir <b>Gateway</b> bağlantısı ve işlem yapan <b>REST</b> uç noktaları. Bot, sunuculara üye olarak eklenir; mesaj okur ve yazar, slash komutları ve bağlam menüsü komutları sunar, düğme, seçim menüsü ve form içeren etkileşimli mesajlar gönderir, webhook ve sunucu yönetimi yapar. Bot, sunucudaki diğer üyelerle aynı izin kurallarına tabidir.</p>
          <Table head={['Bilgi', 'Değer']} rows={[
            ['Temel adres', BASE],
            ['REST öneki', V1],
            ['Gateway', `${BASE} (Socket.IO 4, yol: /socket.io)`],
            ['Kimlik başlığı', 'Authorization: Bot <TOKEN>'],
            ['Veri biçimi', 'JSON (UTF-8). Tarihler ISO 8601, zaman damgaları milisaniye.'],
            ['Sürüm', 'v1 (Gateway protokolü 2). Uyumu bozan değişiklikler yeni sürüm önekiyle gelir.'],
            ['Resmi kütüphane', 'duckie.js (Node.js 18+): Gateway, hız sınırı kuyruğu, önbellek, builder\'lar, collector\'lar, sharding, ses'],
          ]} />
          <p>Bu belge her uç noktayı ham HTTP ve Socket.IO olarak anlatır; herhangi bir dille kullanabilirsin. Node.js kullanıyorsan <a href="#duckie-js">duckie.js</a> bunların hepsini senin yerine yapar.</p>
        </section>

        <section id="hizli-baslangic">
          <h2>Hızlı başlangıç</h2>
          <ol className={styles.steps}>
            <li><b>Uygulama oluştur.</b> <Link to="/developer">Geliştirici Portalı</Link>'nda yeni uygulama oluştur. Hesap başına en çok 10 uygulama.</li>
            <li><b>Tokeni kopyala.</b> Token yalnızca oluşturulduğunda bir kez gösterilir. Kaybedersen <i>Bot &gt; Tokeni sıfırla</i> ile yenisini üret; eskisi ve ona bağlı tüm bağlantılar anında kapanır.</li>
            <li><b>Tokeni sakla.</b> Botunun klasöründeki <code>.env</code> dosyasına yaz; bu dosyayı paylaşma ve git'e ekleme.</li>
            <li><b>Botu çalıştır.</b> Bot bağlanıp <code>dm:register</code> gönderdiği anda çevrimiçi görünür; bağlantı kesilince çevrimdışı olur.</li>
            <li><b>Sunucuna davet et.</b> Portaldaki <i>OAuth2</i> bölümünden davet bağlantısını al. Botu sunucu sahibi, yönetici ya da <i>Bot daveti</i> izni olan bir rolün sahibi ekleyebilir.</li>
          </ol>
          <Code label=".env">{'DUCKIE_BOT_TOKEN=buraya-tokenini-yapistir'}</Code>
          <Code label=".gitignore">{'.env\nnode_modules/'}</Code>
          <p>Slash komutu, düğme, form ve mesaj yanıtı içeren tam bir örnek <a href="#ornekler">Tam örnekler</a> bölümünde.</p>
        </section>

        <section id="duckie-js">
          <h2>duckie.js kütüphanesi</h2>
          <p>duckie.js, Duckie Bot API'si için resmi Node.js kütüphanesidir. discord.js kullandıysan yapısı tanıdık gelir: <code>client.on('messageCreate')</code>, <code>interaction.reply()</code>, <code>SlashCommandBuilder</code>, <code>EmbedBuilder</code>, collector'lar ve sharding aynı mantıkla çalışır.</p>
          <Code label="Kurulum">{`npm install ${BASE}/sdk/duckie.js-1.0.0.tgz
# ses için (isteğe bağlı): npm install werift  ve sistemde ffmpeg`}</Code>
          <Table head={['Kütüphanenin yaptığı', 'Ayrıntı']} rows={[
            ['Gateway bağlantısı', 'Bağlanır, dm:register gönderir, kopunca kendiliğinden yeniden bağlanır ve sessionId + seq ile kaçan olayları geri alır (resume). invalid_session gelirse yeni oturum açıp önbelleği tazeler.'],
            ['Hız sınırı', 'İstekleri kovalara göre sıraya koyar; X-RateLimit-* başlıklarına bakıp kova dolmadan bekler; 429 gelirse retryAfterMs kadar bekleyip tekrar dener; 5xx hatalarında artan aralıkla yeniden dener.'],
            ['Önbellek', 'client.servers, client.channels, client.users; her sunucuda channels, roles, members. Olaylar önbelleği günceller.'],
            ['Yapılar', 'Server, Channel, DMChannel, Message, Member, Role, User, ClientUser ve etkileşim sınıfları; her birinde ilgili işlemler (message.reply, member.roles.add, channel.threads.create, server.bans.create …).'],
            ['Builder\'lar', 'SlashCommandBuilder (alt komut ve grup dahil), ContextMenuCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, String/User/Role/Channel/MentionableSelectMenuBuilder, ModalBuilder, TextInputBuilder, ContainerBuilder, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder, MediaGalleryBuilder, SeparatorBuilder, FileBuilder, PollBuilder, AutoModerationRuleBuilder, AttachmentBuilder'],
            ['Collector\'lar', 'MessageCollector, InteractionCollector; channel.awaitMessages, message.awaitMessageComponent, interaction.awaitModalSubmit; for await ile de kullanılır.'],
            ['Sharding', 'ShardingManager her shard\'ı ayrı süreçte çalıştırır (totalShards: "auto"), çöken shard\'ı yeniden başlatır; broadcastEval ve fetchClientValues ile shard\'lar arası veri.'],
            ['Ses', 'joinVoiceChannel, createAudioPlayer, createAudioResource: kanaldaki her üyeyle WebRTC bağlantısını kurar, ffmpeg ile dosyayı Opus olarak çalar, gelen sesi "audio" olayıyla verir.'],
            ['Gömülü etkinlik SDK\'sı', 'duckie.js/embedded: DuckieSDK (tarayıcıda) ready, authorize, getParticipants, setActivity, subscribe.'],
          ]} />
          <h3>Olay adları</h3>
          <Table head={['duckie.js olayı', 'Gateway olayı', 'Dinleyiciye gelen']} rows={[
            ['ready', 'ready', 'client'],
            ['messageCreate / messageUpdate / messageDelete / messageDeleteBulk', 'message:*', 'Message (DM mesajlarında channel bir DMChannel)'],
            ['interactionCreate', 'interaction:create', 'CommandInteraction, AutocompleteInteraction, MessageComponentInteraction veya ModalSubmitInteraction'],
            ['messageReactionAdd / Remove / RemoveAll / RemoveEmoji', 'message:reaction:*', '{ serverId, channelId, messageId, emoji, userId, server }'],
            ['serverMemberAdd / Update / Remove', 'member:*', 'Member'],
            ['serverMembersChunk', 'members:chunk', '{ serverId, members, chunkIndex, chunkCount, nonce }'],
            ['channelCreate / Update / Delete, threadCreate / Update / Delete', 'channel:*, thread:*', 'Channel'],
            ['roleCreate / Update / Delete', 'role:*', 'Role'],
            ['presenceUpdate', 'presence:updated', '{ user, status, activity, server }'],
            ['voiceStateUpdate', 'voice:state:update', '{ serverId, channelId, userId, muted, deafened, streaming, camera, kind }'],
            ['serverBanAdd / Remove, inviteCreate / Delete, webhooksUpdate, auditLogEntryCreate', 'ban:*, invite:*, webhook:update, audit-log:entry', 'olay verisi + server'],
            ['autoModerationRuleCreate / Update / Delete, autoModerationActionExecution', 'automod:*', 'olay verisi + server'],
            ['stageInstanceCreate / Update / Delete, soundboardSoundCreate / Update / Delete', 'stage-instance:*, soundboard:sound:*', 'olay verisi + server'],
            ['entitlementCreate / Update / Delete, activityStart / End, applicationAuthorized', 'entitlement:*, activity:*, application:*', 'olay verisi'],
            ['rateLimited, debug, error, disconnect, resumed', '-', 'İç olaylar'],
          ]} />
          <h3>Sık kullanılanlar</h3>
          <Table head={['İşlem', 'duckie.js']} rows={[
            ['Komut kaydı', 'client.application.commands.set([...builders]) · sunucuya özel: server.commands.set([...])'],
            ['Yanıt', 'interaction.reply({ content, embeds, components, ephemeral, files }) · deferReply() · editReply() · followUp() · deleteReply() · fetchReply()'],
            ['Form', 'interaction.showModal(new ModalBuilder()...) · interaction.fields.getTextInputValue(id) / getSelectedValues(id)'],
            ['Seçenekler', 'interaction.options.getString / getInteger / getNumber / getBoolean / getUser / getMember / getChannel / getRole / getMentionable / getAttachment / getSubcommand / getSubcommandGroup / getFocused'],
            ['Bileşen', 'interaction.update() · deferUpdate() · interaction.values · interaction.users / roles / channels'],
            ['Mesaj', 'channel.send() · message.reply() · edit() · delete() · react() · pin() · crosspost() · forward(kanal) · startThread() · suppressEmbeds()'],
            ['Geçmiş', 'channel.messages.fetch(id) · channel.messages.fetch({ limit, before, after, around }) · channel.bulkDelete(liste)'],
            ['DM', 'user.send("Merhaba") · user.createDM()'],
            ['Durum', 'client.user.setPresence({ status, activities }) · setActivity(ad, { type }) · setStatus("idle")'],
            ['Profil', 'client.user.setUsername() · setDisplayName() · setAvatar(buffer) · setBanner(buffer)'],
            ['Üyeler', 'server.members.fetch() · fetch(id) · search({ query }) · request({ query, presences }) · member.kick() · ban() · timeout(ms) · setNickname()'],
            ['Roller', 'server.roles.create({ name, color, hoist, mentionable, permissions }) · role.edit() · role.setPosition() · role.delete()'],
            ['İzin istisnası', 'channel.permissionOverwrites.edit(rol, { allow: [...], deny: [...] }) · delete(rol)'],
            ['Diğer', 'server.autoModerationRules · server.invites · server.stageInstances · server.templates · server.soundboardSounds · server.fetchAuditLogs() · server.fetchIntegrations() · server.editWelcomeScreen() · server.editOnboarding()'],
          ]} />
          <p>Hatalar <code>DuckieAPIError</code> olarak fırlatılır: <code>error.status</code>, <code>error.code</code> (metin), <code>error.errorCode</code> (sayı), <code>error.errors</code> (alan ayrıntısı). Tam örnekler <a href="#ornekler">en altta</a>.</p>
        </section>

        <section id="kimlik">
          <h2>Kimlik doğrulama</h2>
          <p>Her REST isteği <code>Authorization</code> başlığında bot tokenini taşır. Token biçimi <code>{'<bot kimliği>.<gizli kısım>'}</code>; ilk bölüm botun kimliğidir.</p>
          <Code label="HTTP">{`GET ${V1}/me HTTP/1.1
Host: ${BASE.replace(/^https?:\/\//, '')}
Authorization: Bot 4ec8db0cb471ae976b2bc093c2017c3e.XXXXXXXXXXXXXXXX`}</Code>
          <ul className={styles.list}>
            <li>Bot tokeni yalnızca <code>{V1}</code> uç noktalarında ve Gateway'de geçerlidir. Kullanıcı uç noktalarında <code>401</code> döner.</li>
            <li>Kullanıcı oturumları bot uç noktalarında çalışmaz; botlar e-posta ve parolayla giriş yapamaz.</li>
            <li>Token sunucuda yalnızca özet (hash) olarak saklanır; kimse tokenini göremez.</li>
          </ul>
        </section>

        <section id="davet">
          <h2>Botu sunucuya ekleme (OAuth2)</h2>
          <Code label="URL">{`${BASE}/oauth2/authorize?client_id=<BOT_KIMLIGI>&scope=bot%20applications.commands&permissions=manageMessages,kickMembers,banMembers`}</Code>
          <p>Bağlantıyı açan kişi giriş yapar, bir sunucu seçer ve <i>Yetkilendir</i> der. <code>permissions</code> verilmişse (virgülle ayrılmış izin adları, bkz. <a href="#izinler">İzinler</a>) sunucuda botun adını taşıyan, bota ait (<code>managed: true</code>, <code>{'tags: { botId }'}</code>) bir rol oluşturulur ve bota verilir. Ekleyen kişide olmayan izinler bu role yazılmaz. Bota ait rol, bot sunucudayken silinemez; bot atılınca veya yasaklanınca kendiliğinden silinir. <code>permissions</code> yoksa bot yalnızca <code>@everyone</code> rolüyle girer ve yöneticiler sonradan rol verir. Varsayılan izinleri portal yerine <code>{`PATCH ${V1}/applications/@me`}</code> ile <code>{'installParams: { scopes, permissions }'}</code> olarak da kaydedebilirsin. Ekleme şu koşullarla başarılı olur:</p>
          <Table head={['Koşul', 'Sağlanmazsa']} rows={[
            ['inviteBots', 'Ekleyen kişi sunucu sahibi, yönetici ya da "Bot daveti" (inviteBots) izinli bir rolün sahibi değilse 403 MISSING_INVITE_BOTS. @everyone rolüne bu izin verilemez.'],
            ['public', 'Bot herkese açık değilse yalnızca botun sahibi ekleyebilir; diğerleri için 404.'],
          ]} />
          <p>Sunucudan engellenmiş bot tekrar eklenemez. Uygulama silindiğinde bot tüm sunuculardan çıkarılır. Herkese açık botlar <a href="#dizin">Uygulama dizini</a>'nde listelenir.</p>
        </section>

        <section id="gateway">
          <h2>Gateway</h2>
          <p>Gateway, Socket.IO 4 protokolüdür; her dilde bir Socket.IO istemcisiyle bağlanılır.</p>
          <ol className={styles.steps}>
            <li>Temel adrese bağlan; el sıkışmada <code>{'auth: { botToken, intents, shard, sessionId, seq }'}</code> gönder (yalnızca botToken zorunlu). Önerilen taşıma: <code>websocket</code>.</li>
            <li>Bağlanınca <code>dm:register</code> gönder. Bot çevrimiçi olur ve <code>ready</code> olayı gelir.</li>
            <li>Her olay iki argümanla gelir: <code>(veri, {'{ seq }'})</code>. Son aldığın <code>seq</code>'i ve <code>sessionId</code>'yi sakla.</li>
            <li>Bağlantı koparsa 3 dakika içinde <code>sessionId</code> ve <code>seq</code> ile yeniden bağlan: kaçan olaylar sırayla tekrar gönderilir, ardından <code>resumed</code> gelir. Arabellek yetmezse <code>invalid_session</code> gelir; durumu REST ile tazele.</li>
          </ol>
          <Code label="JavaScript">{`let session = null, lastSeq = 0
const socket = io('${BASE}', {
  transports: ['websocket'],
  auth: cb => cb({ botToken: TOKEN, intents: ['servers', 'members', 'messages', 'messageContent'], ...(session ? { sessionId: session, seq: lastSeq } : {}) }),
})
socket.on('connect', () => socket.emit('dm:register'))
socket.on('ready', data => { session = data.sessionId; lastSeq = data.seq })
socket.on('resumed', data => console.log('Kaçan olaylar alındı:', data.replayed))
socket.on('invalid_session', () => { session = null })
socket.onAny((event, payload, meta) => { if (meta?.seq) lastSeq = meta.seq })`}</Code>
          <Code label="ready">{`{ "version": 2, "heartbeatIntervalMs": 25000, "sessionId": "…", "seq": 0, "shard": [0, 1], "intents": ["servers", "messages"],
  "user": { "id", "username", "displayName", "isBot": true }, "serverIds": ["…"] }`}</Code>
          <h3>Intent (olay grupları)</h3>
          <p><code>intents</code> verilmezse hepsi gelir. Yalnızca ihtiyacın olan grupları iste; daha az veri gelir ve bot daha hızlı çalışır:</p>
          <Table head={['Intent', 'Olaylar']} rows={[
            ['servers', 'channel:*, role:*, server:*, servers:changed, thread:* (thread:members:update dahil), emoji:*, sticker:*, stage-instance:*'],
            ['members', 'member:add / update / remove, ban:add / remove. Gateway\'den members:request için de gerekir.'],
            ['messages', 'Sunucu kanallarında message:new / update / delete / delete-bulk, poll:vote'],
            ['messageContent', 'Mesaj metni, ek ve embed alanları. Yoksa (veya portalda kapalıysa) bottan bahsedilmeyen mesajların içeriği boş gelir. (Ayrıcalıklı)'],
            ['reactions', 'Sunucu kanallarında message:reaction:add / remove / remove-all / remove-emoji'],
            ['directMessages', 'Botla DM\'de message:new / update / delete (kind: "dm")'],
            ['directMessageReactions', 'Botla DM\'de tepki olayları'],
            ['typing', 'channel:typing'],
            ['presence', 'presence:updated (Ayrıcalıklı)'],
            ['voice', 'voice:state:update (katılma, ayrılma, susturma, yayın, kamera) ve ses sinyalleşme olayları (voice-join, voice-signal, voice-leave)'],
            ['scheduledEvents', 'scheduled-event:create / update / delete / user-add / user-remove'],
            ['invites', 'invite:create / delete'],
            ['webhooks', 'webhook:update'],
            ['auditLog', 'audit-log:entry (denetim kaydına yeni girdi)'],
            ['autoModerationConfiguration', 'automod:rule:create / update / delete'],
            ['autoModerationExecution', 'automod:action (bir kural tetiklendi)'],
            ['integrations', 'integration:* (uygulama ve webhook entegrasyonları)'],
            ['expressions', 'soundboard:sound:create / update / delete'],
          ]} />
          <p><code>interaction:create</code>, <code>entitlement:*</code>, <code>activity:*</code>, <code>application:authorized / deauthorized</code>, <code>commands:changed</code> her zaman gelir.</p>
          <h3>Gateway'e gönderilen olaylar</h3>
          <Table head={['Olay', 'Gövde', 'Ne yapar']} rows={[
            ['dm:register', '-', 'Botu çevrimiçi yapar ve olayları başlatır. Bağlantı başına bir kez.'],
            ['presence:update', '{ status: "online" | "idle" | "dnd" | "invisible", activities: [ { type, name, state?, details?, url? } ] }', 'Botun durumunu ve etkinliğini değiştirir; ortak sunuculardaki herkese presence:updated gider. Onay geri çağrısı { ok, presence }. 20 saniyede en çok 5.'],
            ['members:request', '{ serverId, query?, limit?, userIds?, presences?, nonce? }', 'Üye listesini parça parça ister. Yanıt members:chunk olaylarıyla gelir (parça başına 1000 üye): { serverId, members, chunkIndex, chunkCount, notFound, presences?, nonce }. members intent\'i gerekir; dakikada 20.'],
          ]} />
          <h3>Bölümleme (sharding)</h3>
          <p>Çok sayıda sunucudaki botlar yükü birden çok bağlantıya bölebilir: <code>{'auth: { shard: [no, toplam] }'}</code> (toplam en çok 64). Bir sunucunun olayları yalnızca kendi bölümüne gider; sunucusuz olaylar (DM dahil) 0 numaralı bölüme gider. <code>ready.serverIds</code> o bölümün sunucularını listeler. Önerilen bölüm sayısı:</p>
          <Endpoint method="GET" path={`${V1}/gateway/bot`}><p><code>{'{ url, path: "/socket.io", shards, maxShards: 64, servers, sessionStartLimit }'}</code>. 1000 sunucu başına bir bölüm önerilir. duckie.js'teki <code>ShardingManager</code> bunu <code>totalShards: "auto"</code> ile kullanır.</p></Endpoint>
          <p>Kalp atışı: Socket.IO bunu kendisi yapar; sunucu 20 saniyede bir yoklar, 120 saniye yanıt alamazsa bağlantıyı düşürür.</p>
        </section>

        <section id="olaylar">
          <h2>Olay listesi</h2>
          <h3>Mesaj olayları</h3>
          <Table head={['Olay', 'Ne zaman', 'Veri']} rows={[
            ['message:new', 'Kanala mesaj yazıldığında (botun kendi mesajları ve webhook mesajları dahil)', '{ kind: "channel", serverId, channelId, message: Mesaj }'],
            ['message:update', 'Mesaj düzenlendiğinde, tepki eklenip kaldırıldığında, sabitlendiğinde', '{ kind: "channel", serverId, channelId, message: Mesaj }'],
            ['message:delete', 'Mesaj silindiğinde', '{ kind: "channel", serverId, channelId, messageId }'],
            ['message:delete-bulk', 'Toplu silmede', '{ serverId, channelId, messageIds: [] }'],
            ['message:reaction:add', 'Tepki eklendiğinde', '{ serverId, channelId, messageId, emoji, userId }'],
            ['message:reaction:remove', 'Tepki kaldırıldığında', '{ serverId, channelId, messageId, emoji, userId }'],
            ['channel:typing', 'Biri yazıyorken', '{ serverId, channelId, user: { id, username, displayName }, expiresAt }'],
          ]} />
          <h3>Etkileşim olayları</h3>
          <Table head={['Olay', 'Ne zaman', 'Veri']} rows={[
            ['interaction:create', 'Kullanıcı komut çalıştırdığında, düğmeye bastığında, menüden seçtiğinde, form gönderdiğinde, otomatik tamamlama istediğinde', 'Etkileşim nesnesi (bkz. Etkileşimler)'],
          ]} />
          <h3>Sunucu olayları</h3>
          <Table head={['Olay', 'Ne zaman', 'Veri']} rows={[
            ['member:add', 'Sunucuya üye (veya bot) katıldığında', '{ serverId, member: Üye }'],
            ['member:update', 'Üyenin rolleri, takma adı veya zaman aşımı değiştiğinde', '{ serverId, member: Üye }'],
            ['member:remove', 'Üye ayrıldığında, atıldığında veya engellendiğinde', '{ serverId, member: Üye, banned: boolean }'],
            ['ban:add / ban:remove', 'Engel eklendiğinde / kaldırıldığında', '{ serverId, userId }'],
            ['channel:create / channel:update / channel:delete', 'Kanal oluşturulduğunda, değiştiğinde, silindiğinde', '{ serverId, channel: { id, name, type, topic, position, categoryId } }'],
            ['role:create / role:update / role:delete', 'Rol oluşturulduğunda, değiştiğinde, silindiğinde', '{ serverId, role: { id, name, color, permissions, position } }'],
            ['server:update', 'Sunucu adı, açıklaması, simgesi veya ayarları değiştiğinde', '{ serverId, name, description, icon }'],
            ['servers:changed', 'Sunucuda herhangi bir değişiklikte (genel bildirim)', '{ serverId }'],
            ['presence:updated', 'Aynı sunucudaki birinin çevrimiçi durumu veya etkinliği değiştiğinde', '{ id, status, activity, customStatus, serverId, ... }'],
            ['thread:members:update', 'Alt başlığa üye eklendiğinde / çıkarıldığında', '{ serverId, threadId, memberCount, addedMemberIds, removedMemberIds }'],
            ['stage-instance:create / update / delete', 'Sahne oturumu başlatıldığında, değiştiğinde, bittiğinde', '{ serverId, stageInstance: { id, channelId, topic, privacyLevel } }'],
            ['soundboard:sound:create / update / delete', 'Ses efekti eklendiğinde, değiştiğinde, silindiğinde', '{ serverId, sound: { id, name, emoji, volume } }'],
          ]} />
          <h3>Moderasyon ve yönetim olayları</h3>
          <Table head={['Olay', 'Intent', 'Veri']} rows={[
            ['invite:create', 'invites', '{ serverId, invite: { code, channelId, maxUses, uses, expiresAt, temporary, createdBy, createdAt } }'],
            ['invite:delete', 'invites', '{ serverId, invite: { code, channelId } }'],
            ['webhook:update', 'webhooks', '{ serverId, channelId } (o kanalın webhook\'ları değişti)'],
            ['audit-log:entry', 'auditLog', '{ serverId, entry: Denetim girdisi }'],
            ['automod:rule:create / update / delete', 'autoModerationConfiguration', '{ serverId, rule: Kural }'],
            ['automod:action', 'autoModerationExecution', '{ serverId, channelId, userId, ruleId, ruleTriggerType, action, content, matchedKeyword, matchedContent }'],
          ]} />
          <h3>DM, ses ve uygulama olayları</h3>
          <Table head={['Olay', 'Intent', 'Veri']} rows={[
            ['message:new / update / delete (kind: "dm")', 'directMessages', '{ kind: "dm", userId: karşıdaki kişi, message }'],
            ['voice:state:update', 'voice', '{ serverId, channelId (ayrılınca null), previousChannelId?, userId, sessionId, muted, deafened, streaming, camera, kind: join | update | leave }'],
            ['application:authorized', '(her zaman)', '{ userId, scopes, integrationType } kullanıcı uygulamaya izin verdiğinde veya hesabına kurduğunda'],
            ['application:deauthorized', '(her zaman)', '{ userId, integrationType } kullanıcı uygulamayı hesabından kaldırdığında'],
            ['entitlement:create / update / delete', '(her zaman)', 'Hak nesnesi (satın alma, yenileme, iptal, tüketme, test hakkı)'],
            ['activity:start / end', '(her zaman)', '{ serverId, channelId, instanceId, startedBy }'],
          ]} />
          <p>Bot Gateway'e üç olay gönderebilir: <code>dm:register</code>, <code>presence:update</code>, <code>members:request</code> (bkz. <a href="#gateway">Gateway</a>). Yazıyor göstergesi için REST'teki <code>typing</code> uç noktasını kullan.</p>
        </section>

        <section id="bot-durumu">
          <h2>Bot durumu ve profili</h2>
          <p>Bot kendi durumunu (çevrimiçi, boşta, rahatsız etmeyin, görünmez) ve etkinliğini ("Oynuyor …", "İzliyor …") ayarlayabilir. Durum, ortak sunuculardaki herkese anında gider ve üye listesinde botun adının altında görünür.</p>
          <Table head={['Etkinlik türü', 'Görünüm']} rows={[
            ['playing', 'Oynuyor {name}'],
            ['streaming', 'Yayında {name} (url: https adresi)'],
            ['listening', 'Dinliyor {name}'],
            ['watching', 'İzliyor {name}'],
            ['competing', 'Yarışıyor {name}'],
            ['custom', 'Yalnızca state (veya name) metni, özel durum gibi'],
          ]} />
          <Code label="Gateway">{`socket.emit('presence:update', {
  status: 'dnd',                                         // online | idle | dnd | invisible
  activities: [{ type: 'watching', name: '3 sunucuyu', details: 'v2.1' }],
}, ack => console.log(ack))                              // { ok: true, presence }`}</Code>
          <Endpoint method="PATCH" path={`${V1}/me/presence`}><p>Aynısı REST ile: <code>{'{ status, activities }'}</code>. 20 saniyede en çok 5.</p></Endpoint>
          <Endpoint method="PATCH" path={`${V1}/me`}><p>Profil: <code>{'{ username, displayName, description, avatarColor, avatar: null, banner: null }'}</code>. Kullanıcı adı 2–32 karakter (küçük harf, rakam, _ . -), benzersiz olmalı (<code>USERNAME_TAKEN</code>). Saatte en çok 12 değişiklik.</p></Endpoint>
          <Endpoint method="PUT" path={`${V1}/me/media/avatar  ·  ${V1}/me/media/banner`}><p>Profil görseli / afiş yükler. Gövde ham görsel, <code>Content-Type</code> görselin türü, en çok 8 MB.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/me`}><p>Botun kendi bilgileri: <code>{'{ bot: { id, name, username, description, tags, avatar, banner, public, serverCount } }'}</code></p></Endpoint>
          <Endpoint method="GET / PATCH" path={`${V1}/applications/@me`}><p>Uygulama bilgisi: <code>{'{ id, name, description, tags, public, owner, approximateServerCount, approximateUserInstallCount, installParams, integrationTypesConfig, interactionsEndpointUrl, roleConnectionsVerificationUrl, messageContentIntent }'}</code>. PATCH ile <code>description, tags, installParams, integrationTypesConfig, roleConnectionsVerificationUrl</code> değişir.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/users/{kullanıcı | @me}`}><p>Herhangi bir kullanıcının herkese açık profili: <code>{'{ user: { id, username, displayName, avatar, banner, bio, isBot, badges } }'}</code></p></Endpoint>
        </section>

        <section id="komutlar">
          <h2>Uygulama komutları</h2>
          <p>Üç tür komut vardır. Hepsi aynı şekilde kaydedilir ve kullanıldığında bota <code>interaction:create</code> olayı gider.</p>
          <Table head={['type', 'Nerede görünür']} rows={[
            ['chat', 'Yazma alanında "/" ile (slash komutu). Seçenek alabilir.'],
            ['user', 'Üyeye sağ tıklayınca açılan menüde. Seçenek almaz; hedef üye targetId ile gelir.'],
            ['message', 'Mesaja sağ tıklayınca açılan menüde. Seçenek almaz; hedef mesaj targetId ile gelir.'],
          ]} />
          <h3>Kayıt</h3>
          <p>Genel komutlar botun bulunduğu tüm sunucularda, sunucuya özel komutlar yalnızca o sunucuda görünür. <code>PUT</code> listenin tamamını değiştirir (her açılışta güvenle çağrılabilir); değişiklik kullanıcıların ekranına anında yansır.</p>
          <Endpoint method="PUT" path={`${V1}/commands`}><p>Tüm genel komutları değiştirir. Gövde: komut dizisi (en çok 100).</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/commands`}><p>Kayıtlı genel komutlar: <code>{'{ commands: [...] }'}</code>. Her komutta <code>id</code> ve <code>applicationId</code> bulunur.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/commands`}><p>Tek komut ekler veya aynı ad ve türdekini değiştirir.</p></Endpoint>
          <Endpoint method="DELETE" path={`${V1}/commands/{komutKimliği veya ad}`}><p>Komutu siler. 204.</p></Endpoint>
          <Endpoint method="PUT / GET / POST / DELETE" path={`${V1}/servers/{sunucu}/commands`}><p>Aynı işlemler, yalnızca o sunucuya özel komutlar için.</p></Endpoint>
          <h3>Komut biçimi</h3>
          <Code label="JSON">{`{
  "type": "chat",                       // chat | user | message (varsayılan chat)
  "name": "oylama",                     // chat: 1–32 küçük harf, rakam, - ve _ ; user/message: 1–32 karakter, boşluk olabilir
  "description": "Oylama açar",         // chat için zorunlu, en çok 100
  "nameLocalizations": { "en-US": "poll", "de": "umfrage" },          // isteğe bağlı yerelleştirme
  "descriptionLocalizations": { "en-US": "Starts a poll" },
  "defaultMemberPermissions": ["manageMessages"],   // isteğe bağlı: varsayılan olarak yalnızca bu izinlere sahip olanlar görür
  "contexts": ["server", "bot_dm"],     // nerede kullanılır (varsayılan ["server"])
  "integrationTypes": ["server", "user"],   // sunucuya kurulumda / kullanıcı hesabına kurulumda (varsayılan ["server"])
  "nsfw": false,                        // true: yalnızca NSFW kanallarda görünür
  "options": [
    { "type": "string", "name": "soru", "description": "Soru", "required": true, "minLength": 3, "maxLength": 200 },
    { "type": "integer", "name": "sure", "description": "Dakika", "minValue": 1, "maxValue": 60 },
    { "type": "string", "name": "renk", "description": "Renk", "choices": [ { "name": "Kırmızı", "value": "red", "nameLocalizations": { "en-US": "Red" } } ] },
    { "type": "string", "name": "oyun", "description": "Oyun", "autocomplete": true },
    { "type": "channel", "name": "kanal", "description": "Kanal", "channelTypes": ["text", "announcements"] },
    { "type": "attachment", "name": "gorsel", "description": "Bir görsel ekle" },
    { "type": "user", "name": "kisi", "description": "Üye" }
  ]
}`}</Code>
          <Table head={['Seçenek türü', 'Gelen değer']} rows={[
            ['subcommand', 'Alt komut (aşağıda). Kendi options listesi vardır.'],
            ['subcommand_group', 'Alt komut grubu: içinde 1–25 subcommand. Yalnızca en üst düzeyde.'],
            ['string', 'Metin. minLength / maxLength (en çok 6000).'],
            ['integer / number', 'Tam sayı / ondalıklı sayı. minValue / maxValue.'],
            ['boolean', 'true / false'],
            ['user', 'Üye kimliği; ayrıntı resolved.users içinde'],
            ['channel', 'Kanal kimliği; ayrıntı resolved.channels içinde. channelTypes ile seçilebilecek kanal türleri sınırlanır (text, voice, announcements, forum, stage, thread).'],
            ['role', 'Rol kimliği; ayrıntı resolved.roles içinde'],
            ['mentionable', 'Üye veya rol kimliği'],
            ['attachment', 'Ek kimliği; ayrıntı resolved.attachments içinde: { id, name, size, type, url }. Kullanıcı dosyayı yazma alanına ekler.'],
          ]} />
          <h3>Alt komutlar ve gruplar</h3>
          <p><code>/ayar kanal ekle hedef:#genel</code> gibi yapılar için seçenekleri iç içe tanımla. Bir düzeyde alt komutlarla değer seçenekleri karışık kullanılamaz.</p>
          <Code label="JSON">{`{ "name": "ayar", "description": "Ayarlar", "options": [
  { "type": "subcommand_group", "name": "kanal", "description": "Kanal ayarları", "options": [
    { "type": "subcommand", "name": "ekle", "description": "Kanal ekle", "options": [
      { "type": "channel", "name": "hedef", "description": "Kanal", "required": true }
    ] },
    { "type": "subcommand", "name": "sil", "description": "Kanal sil" }
  ] },
  { "type": "subcommand", "name": "goster", "description": "Ayarları göster" }
] }`}</Code>
          <p>Etkileşimde <code>data.subcommandGroup</code> ve <code>data.subcommand</code> yolu verir; <code>data.options</code> Discord gibi iç içedir: <code>{'[ { name: "kanal", type: "subcommand_group", options: [ { name: "ekle", type: "subcommand", options: [ { name: "hedef", value } ] } ] } ]'}</code>. Kullanıcı istemcisi bunu yazılan metinden kendisi çözer.</p>
          <ul className={styles.list}>
            <li>En çok 25 seçenek; zorunlu seçenekler isteğe bağlı olanlardan önce gelir. <code>choices</code> en çok 25 ve yalnızca string/integer/number için; <code>choices</code> ile <code>autocomplete</code> birlikte kullanılamaz.</li>
            <li>En çok 5 <code>user</code> ve 5 <code>message</code> komutu.</li>
            <li>Seçenekler sunucuda doğrulanır: zorunlu alan eksikse, tür veya aralık yanlışsa, liste dışı bir seçim yapılmışsa ya da kanal türü uymuyorsa kullanıcı hata görür ve bota olay gitmez.</li>
            <li>Komutları kullanmak için üyenin <code>useApplicationCommands</code> izni olmalı.</li>
            <li>Yerelleştirme dilleri: <code>tr, en-US, en-GB, de, fr, es-ES, it, nl, pt-BR, ru, uk, pl, ja, ko, zh-CN, zh-TW, ar, az, ku</code>. Etkileşimdeki <code>locale</code> kullanıcının dilidir.</li>
          </ul>
          <p>Kullanıcılar slash komutunu şöyle yazar: <code>/oylama soru:Pizza mı? sure:5</code>, alt komutta <code>/ayar kanal ekle hedef:#genel</code>. Tek seçenekli komutlarda ad yazmadan değer verilebilir: <code>/zar 6</code>.</p>
        </section>

        <section id="komut-izinleri">
          <h2>Komut izinleri</h2>
          <p><code>defaultMemberPermissions</code> varsayılandır. Sunucu yöneticileri bunun üstüne komutu belirli rollere, üyelere veya kanallara açıp kapatabilir. Kurallar sunucu kaydında <code>commandPermissions</code> alanında tutulur ve sunucu PATCH'iyle yazılır (<code>manageServer</code> gerekir):</p>
          <Code label="JSON">{`PATCH ${V1}/servers/{sunucu}
{ "commandPermissions": {
  "KOMUT_KIMLIGI": [                                    // tek komut için
    { "type": "role", "id": "moderator-rolu", "permission": true },
    { "type": "role", "id": "{@everyone rolü}", "permission": false },
    { "type": "channel", "id": "sohbet-kanali", "permission": false }
  ],
  "UYGULAMA_KIMLIGI": [                                 // uygulamanın tüm komutları için
    { "type": "channel", "id": "{sunucu}-all", "permission": true }
  ]
} }`}</Code>
          <ol className={styles.steps}>
            <li>Önce komuta özel liste, o yoksa uygulama listesi uygulanır.</li>
            <li>Kanal kaydı <code>false</code> ise komut o kanalda kapalıdır. <code>{'{sunucu}-all'}</code> tüm kanallar demektir.</li>
            <li>Üye kaydı rol kayıtlarından önce gelir. Rollerden biri <code>true</code> ise açıktır; yalnızca <code>false</code> varsa kapalıdır; sonra <code>@everyone</code> kaydına bakılır.</li>
            <li>Hiçbir kayıt yoksa <code>defaultMemberPermissions</code> geçerlidir. Sunucu sahibi ve yöneticiler her komutu kullanır.</li>
          </ol>
        </section>

        <section id="kullanici-uygulamalari">
          <h2>Kullanıcıya kurulan uygulamalar</h2>
          <p>Uygulama bir sunucuya değil, kullanıcının hesabına da kurulabilir. Böylece kullanıcı, botun üye olmadığı sunucularda ve botla DM'de komutlarını kullanır. Portalın OAuth2 bölümünde "Kullanıcılar uygulamayı kendi hesabına kurabilsin" seçeneğini (veya <code>{`PATCH ${V1}/applications/@me`}</code> ile <code>{'integrationTypesConfig: { server: true, user: true }'}</code>) aç; komutlara <code>integrationTypes: ["user"]</code> ver.</p>
          <Endpoint method="PUT / DELETE" path="/users/@me/applications/{uygulama}"><p>(Kullanıcı oturumuyla) uygulamayı hesabına kurar / kaldırır. Bota <code>application:authorized</code> / <code>application:deauthorized</code> gider.</p></Endpoint>
          <Endpoint method="GET" path="/users/@me/applications"><p>Kullanıcının hesabına kurulu uygulamalar.</p></Endpoint>
          <ul className={styles.list}>
            <li>Kullanıcıya kurulu uygulamanın komutları, kullanıcının <code>useApplicationCommands</code> iznine sahip olduğu her kanalda görünür. Etkileşimde <code>{'authorizingIntegrationOwners: { user }'}</code> gelir.</li>
            <li>Bot o sunucuda üye değilse yanıt yine kanala düşer, ama bot kanalda başka işlem yapamaz; <code>appPermissions</code> yalnızca yanıt izinlerini içerir.</li>
            <li><code>contexts: ["bot_dm"]</code> olan komutlar botla DM'de çalışır (bkz. <a href="#dm">Botla DM</a>).</li>
          </ul>
        </section>

        <section id="etkilesimler">
          <h2>Etkileşimler</h2>
          <p>Kullanıcı bir komut çalıştırdığında, düğmeye bastığında, menüden seçtiğinde, form gönderdiğinde veya otomatik tamamlama istediğinde bota <code>interaction:create</code> gelir.</p>
          <Code label="Etkileşim nesnesi">{interactionObject}</Code>
          <h3>Yanıt verme</h3>
          <p>Her etkileşime <b>3 saniye içinde</b> bir kez yanıt verilmelidir; verilmezse kullanıcı "Uygulama yanıt vermedi." görür. Yanıt anahtarı (<code>token</code>) 15 dakika geçerlidir; bu sürede yanıtı düzenleyebilir ve ek mesaj gönderebilirsin. Etkileşim uç noktaları hız sınırına takılmaz.</p>
          <Endpoint method="POST" path={`${V1}/interactions/{id}/{token}/callback`}>
            <p>Gövde: <code>{'{ "type": "...", "data": { ... } }'}</code></p>
            <Table head={['type', 'Ne yapar', 'data']} rows={[
              ['reply', 'Kanala (DM bağlamında DM\'e) mesajla yanıt verir.', '{ content, embeds, components, flags, tts, attachments, ephemeral }'],
              ['defer', '"... düşünüyor" yer tutucusu gösterir; sonra özgün yanıtı düzenlersin. 3 saniyeden uzun sürecek işler için.', '{ ephemeral }'],
              ['update', 'Bileşenin bulunduğu mesajı değiştirir (yalnızca component ve mesajdan açılan modal_submit).', '{ content, embeds, components, flags }'],
              ['defer_update', 'Mesajı değiştirmeden etkileşimi onaylar (yalnızca component ve modal_submit).', 'yok'],
              ['modal', 'Kullanıcıya form penceresi açar (modal_submit ve autocomplete hariç).', 'Modal (aşağıda)'],
              ['autocomplete', 'Otomatik tamamlama önerileri (yalnızca autocomplete).', '{ choices: [ { name, value } ] } en çok 25'],
              ['launch_activity', 'Kullanıcının bulunduğu ses kanalında uygulamanın gömülü etkinliğini başlatır. Kullanıcı bu sunucuda bir ses kanalında olmalı ve portalda etkinlik adresi tanımlı olmalı.', 'yok'],
            ]} />
            <p><code>ephemeral: true</code> yerine <code>{'flags: ["ephemeral"]'}</code> de verilebilir. Dosya göndermek için önce kanala (DM'de <code>{`${V1}/dms/{kullanıcı}/attachments`}</code>) yükle, sonra <code>{'attachments: [ { id } ]'}</code> ver.</p>
          </Endpoint>
          <Endpoint method="GET" path={`${V1}/interactions/{id}/{token}/messages/@original`}><p>Özgün yanıtı getirir.</p></Endpoint>
          <Endpoint method="PATCH" path={`${V1}/interactions/{id}/{token}/messages/@original`}><p>Özgün yanıtı (reply veya defer) düzenler. Gövde: <code>{'{ content, embeds, components, flags }'}</code>. Defer yer tutucusu bu çağrıyla gerçek yanıta dönüşür.</p></Endpoint>
          <Endpoint method="DELETE" path={`${V1}/interactions/{id}/{token}/messages/@original`}><p>Özgün yanıtı siler.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/interactions/{id}/{token}/followups`}><p>Ek mesaj gönderir. Gövde: <code>{'{ content, embeds, components, flags, attachments, ephemeral }'}</code>. Önce reply veya defer gerekir.</p></Endpoint>
          <Endpoint method="PATCH / DELETE" path={`${V1}/interactions/{id}/{token}/followups/{mesaj}`}><p>Gönderdiğin ek mesajı (geçici olanlar dahil) düzenler / siler.</p></Endpoint>
          <h3>Bağlam ve izin bilgileri</h3>
          <Table head={['Alan', 'Anlamı']} rows={[
            ['context', 'server: sunucu kanalı · bot_dm: botla DM (serverId null, member yok, user var)'],
            ['locale / guildLocale', 'Kullanıcının ve sunucunun dili (yanıtı bu dilde verebilirsin)'],
            ['appPermissions', 'Botun bu kanaldaki kendi izinleri. Örneğin embedLinks yoksa embed gönderme.'],
            ['authorizingIntegrationOwners', 'Uygulama sunucuya kuruluysa { server }, kullanıcı hesabına kuruluysa { user }'],
            ['channel / guild', 'Kanalın ve sunucunun özeti (ad, tür, dil)'],
            ['entitlements', 'Kullanıcının uygulamandaki etkin hakları'],
          ]} />
          <h3>Geçici (ephemeral) yanıtlar</h3>
          <p><code>ephemeral: true</code> olan yanıtı yalnızca etkileşimi başlatan kişi görür; mesaj geçmişine kaydedilmez ve başka üyelere hiçbir olay gitmez. Kullanıcı ekranında "Bu mesajı yalnızca sen görebilirsin" notuyla görünür.</p>
          <h3>Form (modal)</h3>
          <Code label="JSON">{`{
  "customId": "basvuru",
  "title": "Başvuru",                       // en çok 45 karakter
  "components": [                           // 1–5 giriş alanı + bilgi metinleri (toplam en çok 10)
    { "type": "text_display", "content": "Formu doldurduktan sonra yetkililer inceleyecek." },
    { "customId": "ad", "label": "Adın", "style": "short", "required": true, "maxLength": 100 },
    { "customId": "neden", "label": "Neden katılmak istiyorsun?", "description": "En az 20 karakter", "style": "paragraph", "minLength": 20, "maxLength": 4000 },
    { "type": "select", "customId": "takim", "label": "Takım", "options": [ { "label": "Kırmızı", "value": "k" }, { "label": "Mavi", "value": "m" } ] },
    { "type": "user_select", "customId": "referans", "label": "Seni öneren", "required": false }
  ]
}`}</Code>
          <p>Alan türleri: <code>text_input</code> (varsayılan; <code>type</code> yazmasan da olur), seçim menüleri (<code>select, user_select, role_select, channel_select, mentionable_select</code>; <code>label</code> ve isteğe bağlı <code>description, required, minValues, maxValues</code>) ve <code>text_display</code> (yalnızca bilgi). Discord biçimindeki satırlar (row içinde tek alan) da kabul edilir.</p>
          <p>Kullanıcı formu gönderince bota <code>modal_submit</code> gelir: <code>{'data: { customId, fields: [ { customId, value } | { customId, type, values: [...] } ] }'}</code>. Zorunlu alanlar, en az uzunluk ve menü seçimleri sunucuda denetlenir.</p>
          <h3>Otomatik tamamlama</h3>
          <p><code>autocomplete: true</code> olan seçenekte kullanıcı yazarken bota <code>autocomplete</code> etkileşimi gelir; <code>focused: true</code> olan seçenek yazılan değerdir. 3 saniye içinde <code>autocomplete</code> türüyle en çok 25 öneri dön.</p>
        </section>

        <section id="bilesenler">
          <h2>Düğmeler ve seçim menüleri</h2>
          <p>Mesajlara <code>components</code> ile eklenir. Bileşenler satırlar halindedir: en çok 5 satır; bir satırda en çok 5 düğme <b>veya</b> 1 seçim menüsü. <code>customId</code> mesaj içinde benzersiz olmalı (en çok 100 karakter). Kullanıcı etkileşince bota <code>{'type: "component", data: { customId, componentType, values? }'}</code> gelir.</p>
          <Code label="JSON">{`"components": [
  { "type": "row", "components": [
    { "type": "button", "style": "primary", "label": "Onayla", "customId": "onay" },
    { "type": "button", "style": "danger", "label": "Sil", "customId": "sil", "emoji": "!" },
    { "type": "button", "style": "link", "label": "Site", "url": "https://duckie.com.tr" }
  ] },
  { "type": "row", "components": [
    { "type": "select", "customId": "renk", "placeholder": "Renk seç", "minValues": 1, "maxValues": 2,
      "options": [ { "label": "Kırmızı", "value": "red", "description": "Sıcak" }, { "label": "Mavi", "value": "blue", "default": true } ] }
  ] },
  { "type": "row", "components": [ { "type": "user_select", "customId": "kisi", "maxValues": 3, "defaultValues": [ { "id": "kullanici", "type": "user" } ] } ] },
  { "type": "row", "components": [ { "type": "mentionable_select", "customId": "hedef" } ] },
  { "type": "row", "components": [ { "type": "channel_select", "customId": "kanal", "channelTypes": ["text", "announcements"] } ] },
  { "type": "row", "components": [ { "type": "button", "style": "premium", "skuId": "premium-aylik" } ] }
]`}</Code>
          <Table head={['Bileşen', 'Ayrıntı']} rows={[
            ['button', 'style: primary, secondary, success, danger, link, premium. label en çok 80. link düğmesi url alır ve bota olay göndermez. disabled: true ile kapatılır.'],
            ['button (premium)', 'skuId ile uygulamanın mağaza ürününü gösterir; etiketi (ürün adı ve DuckCoin fiyatı) istemci yazar. Kullanıcı tıklayınca onay sorulur ve satın alma yapılır; bota entitlement:create gelir. Kullanıcı zaten sahipse düğme "sahipsin" olarak kapalı görünür.'],
            ['select', '1–25 seçenek (label, value en çok 100; description, emoji, default). minValues/maxValues 0–25.'],
            ['user_select / role_select / channel_select', 'Seçenekler sunucunun üyeleri, rolleri veya kanallarıdır. Gelen values kimliklerdir ve sunucuda doğrulanır; data.resolved içinde ayrıntıları gelir. defaultValues ile önceden seçili değer verilir.'],
            ['mentionable_select', 'Üyeler ve roller birlikte listelenir. resolved.users ve resolved.roles içinde ayrışır.'],
            ['channel_select + channelTypes', 'Yalnızca verilen türdeki kanallar listelenir ve kabul edilir.'],
          ]} />
        </section>

        <section id="bilesen-v2">
          <h2>Bileşen V2</h2>
          <p><code>{'flags: ["componentsV2"]'}</code> ile gönderilen mesajın tüm düzeni bileşenlerden oluşur: kapsayıcılar, metin blokları, bölümler, galeriler, ayırıcılar. Bu bayrakla <code>content</code> ve <code>embeds</code> kullanılamaz; metni <code>text_display</code> ile yaz. Etkileşimli bileşenler (düğme, menü) aynen çalışır.</p>
          <Code label="JSON">{`{
  "flags": ["componentsV2"],
  "components": [
    { "type": "container", "accentColor": "#ff8800", "components": [
      { "type": "text_display", "content": "## Haftalık turnuva\\n**Cumartesi 20:00**" },
      { "type": "separator", "divider": true, "spacing": "small" },
      { "type": "section",
        "components": [ { "type": "text_display", "content": "16 takım · Ödül: 5000 DuckCoin" } ],
        "accessory": { "type": "button", "style": "primary", "label": "Katıl", "customId": "katil" } },
      { "type": "media_gallery", "items": [ { "media": { "url": "https://.../afis.png" }, "description": "Afiş" } ] },
      { "type": "row", "components": [ { "type": "select", "customId": "takim", "options": [ { "label": "A", "value": "a" } ] } ] }
    ] },
    { "type": "file", "file": { "url": "https://.../kurallar.pdf" }, "name": "kurallar.pdf" }
  ]
}`}</Code>
          <Table head={['Bileşen', 'Ayrıntı']} rows={[
            ['container', 'Kapsayıcı kart. accentColor (sayı veya #rrggbb), spoiler. İç içe container olmaz.'],
            ['text_display', 'Metin bloğu (# başlık, **kalın**). Tüm text_display toplamı 4000 karakter.'],
            ['section', '1–3 text_display ve sağda bir accessory: button veya thumbnail.'],
            ['thumbnail', 'Küçük görsel: media.url, description, spoiler.'],
            ['media_gallery', '1–10 görsel: items[].media.url, description, spoiler.'],
            ['file', 'Dosya bağlantısı: file.url, name, spoiler.'],
            ['separator', 'Ayırıcı: divider (çizgi), spacing: small | large.'],
            ['row', 'Düğme ve menü satırı (V1 ile aynı).'],
          ]} />
          <p>Medya adresleri <code>https://</code> ya da aynı mesajın eki için <code>attachment://dosya.png</code> olmalı. Mesaj başına en çok 40 bileşen. duckie.js'te <code>ContainerBuilder, SectionBuilder, TextDisplayBuilder, MediaGalleryBuilder, SeparatorBuilder, FileBuilder, ThumbnailBuilder</code>.</p>
        </section>

        <section id="embedler">
          <h2>Embed'ler</h2>
          <p>Bot mesajlarına <code>embeds</code> ile zengin kart eklenir (en çok 10). Kanalda <code>embedLinks</code> izni gerekir.</p>
          <Code label="JSON">{`"embeds": [{
  "title": "Başlık",                       // 256
  "description": "Açıklama metni",          // 4096
  "url": "https://duckie.com.tr",
  "color": 5793266,                         // sayı veya "#5865f2"
  "timestamp": "2026-11-14T10:00:00.000Z",
  "author": { "name": "Yazar", "url": "https://...", "iconUrl": "https://..." },
  "thumbnail": { "url": "https://..." },
  "image": { "url": "https://..." },
  "fields": [ { "name": "Alan", "value": "Değer", "inline": true } ],   // en çok 25; name 256, value 1024
  "footer": { "text": "Alt bilgi", "iconUrl": "https://..." }           // 2048
}]`}</Code>
          <p>Bir mesajdaki embed'lerin toplam metni 6000 karakteri geçemez. Bağlantılar <code>https://</code> olmalı. Boş embed reddedilir.</p>
        </section>

        <section id="mesajlar">
          <h2 id="rest">Mesajlar</h2>
          <p>Tüm yollar <code>{V1}/servers/{'{sunucu}'}/channels/{'{kanal}'}</code> altındadır ve metin kanallarında, alt başlıklarda (forum gönderileri dahil) ve duyuru kanallarında çalışır. Aynı uç noktaları kullanıcı istemcisi de <code>/api</code> önekiyle kullanır. Botla DM için <a href="#dm">Botla DM</a>'ye bak.</p>
          <Endpoint method="GET" path="…/messages?limit=50&before={mesaj}&after={mesaj}&around={mesaj}">
            <p>Mesaj geçmişi, eskiden yeniye. <code>limit</code> 1–200 (varsayılan 200). <code>before</code> verilen mesajdan öncekileri, <code>after</code> sonrakileri, <code>around</code> çevresindekileri (yarısı önce, yarısı sonra) döndürür. <code>readMessageHistory</code> izni gerekir. Kanal başına en yeni 5000 mesaj saklanır; tüm geçmişi <code>before</code> ile sayfa sayfa geriye giderek çekebilirsin.</p>
            <Code label="Yanıt 200">{'{ "messages": [ Mesaj, ... ] }'}</Code>
          </Endpoint>
          <Endpoint method="GET" path="…/messages/{mesaj}"><p>Tek mesaj. <code>{'{ message: Mesaj }'}</code>; yoksa 404 <code>UNKNOWN_MESSAGE</code> (10008).</p></Endpoint>
          <Endpoint method="GET" path="…/messages/search?q=metin&authorId={kişi}"><p>Saklanan mesajlarda metin araması (en az 2 karakter, en yeni 50 sonuç).</p></Endpoint>
          <Endpoint method="POST" path="…/messages">
            <Table head={['Alan', 'Açıklama']} rows={[
              ['content', 'Metin. En çok 4.000 karakter; HTML kodu içeren mesajlarda 50.000. content, embeds, components, attachments, stickerIds veya messageReference (forward) alanlarından biri zorunlu.'],
              ['embeds', 'Embed dizisi (botlar).'],
              ['components', 'Bileşen satırları veya Bileşen V2 düzeni (botlar).'],
              ['flags', '["componentsV2"] bileşen düzeni, ["suppressEmbeds"] önizleme/embed gizle, ["suppressNotifications"] sessiz mesaj (bildirim gitmez).'],
              ['tts', 'true: mesaj alıcıların cihazında sesli okunur (botlar). Sunucu sendTtsMessages iznini tanımladıysa bu izin gerekir.'],
              ['allowedMentions', 'Kimlerin bildirim alacağı (bkz. Bahsetme denetimi).'],
              ['replyTo', '{ "messageId": "..." } aynı kanaldaki bir mesaja yanıt.'],
              ['messageReference', '{ "type": "forward", "serverId", "channelId", "messageId" } başka bir kanaldaki mesajı yönlendir (görme iznin olmalı). Mesaja forwarded anlık görüntüsü eklenir.'],
              ['stickerIds', 'Sunucunun çıkartmalarından en çok 3 kimlik.'],
              ['voiceMessage', '{ "durationSecs": 12.5, "waveform": "base64" } ile tek bir ses eki sesli mesaj olarak görünür (metin ve embed olmadan).'],
              ['poll', 'Anket (bkz. Anketler).'],
              ['mentionIds', 'Bahsedilecek üye kimlikleri. Metinde @everyone/@here geçerse ve mentionEveryone izni varsa kanalı gören herkes bildirim alır.'],
              ['attachments', '[ { "id": "..." } ] önce yüklenmiş dosyalar (aşağıda).'],
              ['clientMessageId', '8–80 karakter; yanıtta ve olayda aynen döner.'],
            ]} />
            <Code label="Yanıt 201">{'{ "message": Mesaj }'}</Code>
          </Endpoint>
          <Endpoint method="PATCH" path="…/messages/{mesaj}"><p>Kendi mesajını düzenler: <code>{'{ content, embeds, components, flags }'}</code>. Başkasının mesajında yalnızca <code>{'{ flags: ["suppressEmbeds"] }'}</code> (veya <code>[]</code>) ile embed gizleme açılıp kapatılabilir; <code>manageMessages</code> gerekir. <code>message:update</code> olayı gider.</p></Endpoint>
          <Endpoint method="DELETE" path="…/messages/{mesaj}"><p>Kendi mesajını her zaman, başkasınınkini <code>manageMessages</code> ile siler.</p></Endpoint>
          <Endpoint method="POST" path="…/messages/bulk-delete"><p><code>{'{ "messageIds": [...] }'}</code> 2–100 mesaj; <code>manageMessages</code> gerekir.</p></Endpoint>
          <h3>Tepkiler</h3>
          <Endpoint method="PUT" path="…/messages/{mesaj}/reactions/{emoji}/@me"><p>Tepki ekler (emoji URL kodlanmış olmalı). Yeni tepki için <code>addReactions</code> gerekir; mesaj başına en çok 20 farklı tepki. 204.</p></Endpoint>
          <Endpoint method="GET" path="…/messages/{mesaj}/reactions/{emoji}?after={kullanıcı}&limit=25"><p>Bu emojiye tepki verenler (sayfalı, en çok 100): <code>{'{ users: [ Kullanıcı ], count }'}</code>.</p></Endpoint>
          <Endpoint method="DELETE" path="…/messages/{mesaj}/reactions/{emoji}/{@me | kullanıcı}"><p>Kendi tepkini kaldırır; başkasınınkini <code>manageMessages</code> ile.</p></Endpoint>
          <Endpoint method="DELETE" path="…/messages/{mesaj}/reactions/{emoji}/@all"><p>Bu emojinin tüm tepkilerini siler (<code>manageMessages</code>). Olay: <code>message:reaction:remove-emoji</code>.</p></Endpoint>
          <Endpoint method="DELETE" path="…/messages/{mesaj}/reactions"><p>Mesajın tüm tepkilerini siler (<code>manageMessages</code>). Olay: <code>message:reaction:remove-all</code>.</p></Endpoint>
          <h3>Diğer</h3>
          <Endpoint method="GET / PUT / DELETE" path="…/pins  ·  …/pins/{mesaj}"><p>Sabit mesajları listeler, sabitler, kaldırır. Sabitleme <code>manageMessages</code> veya <code>pinMessages</code> ister; kanal başına en çok 50.</p></Endpoint>
          <Endpoint method="POST" path="…/attachments"><p>Dosya yükler. Gövde ham dosya, <code>Content-Type</code> dosyanın türü: görsel, video veya ses (OGG, MP3, WebM, WAV, M4A, AAC). En çok 40 MB; ses dosyaları 15 MB. İsteğe bağlı <code>X-File-Name</code> başlığı dosya adını verir. Dönen <code>id</code> mesajın <code>attachments</code> alanında kullanılır. <code>attachFiles</code> izni gerekir.</p></Endpoint>
          <Endpoint method="POST" path="…/typing"><p>Kanalda "yazıyor" göstergesini 8 saniye gösterir. 204.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/servers`}><p>Botun üye olduğu sunucular; kanalları, rolleri ve üyeleriyle.</p></Endpoint>
        </section>

        <section id="bahsetmeler">
          <h2>Bahsetme denetimi (allowedMentions)</h2>
          <p>Kullanıcı girdisini mesaja koyan botlar, istemeden <code>@everyone</code> veya bir rolü etiketleyebilir. <code>allowedMentions</code> verirsen yalnızca izin verdiklerin bildirim alır; metin yine aynen görünür.</p>
          <Code label="JSON">{`"allowedMentions": {
  "parse": ["users"],          // users | roles | everyone: bu türlerin hepsine izin ver
  "users": ["kullanici-1"],    // parse'ta "users" yoksa yalnızca bu kişiler
  "roles": ["rol-1"],          // parse'ta "roles" yoksa yalnızca bu roller (<@&rol> metinde geçmeli)
  "repliedUser": false         // yanıt verilen kişiye bildirim gitmesin
}`}</Code>
          <ul className={styles.list}>
            <li><code>{'{ parse: [] }'}</code> hiçbir bahsetmeye bildirim göndermez.</li>
            <li><code>@everyone</code> yalnızca <code>parse</code>'ta <code>everyone</code> varsa ve botun <code>mentionEveryone</code> izni varsa çalışır.</li>
            <li>Rol bahsetmesi, rol <code>mentionable</code> ise veya botun <code>mentionEveryone</code> izni varsa o roldeki herkese bildirim gönderir; mesajda <code>mentionRoleIds</code> alanı oluşur.</li>
            <li><code>{'flags: ["suppressNotifications"]'}</code> mesajı tamamen sessiz gönderir.</li>
          </ul>
        </section>

        <section id="dm">
          <h2>Botla DM</h2>
          <p>Bot, ortak bir sunucuyu paylaştığı (veya uygulamayı hesabına kurmuş) bir kullanıcıya DM atabilir; kullanıcı da bota yazabilir. Arkadaşlık veya mesaj isteği gerekmez. Kullanıcı DM'leri tamamen kapattıysa veya botu engellediyse 403 <code>CANNOT_DM_USER</code> (50007) döner.</p>
          <Endpoint method="POST" path={`${V1}/users/@me/channels`}><p>DM kanalı aç: <code>{'{ recipientId }'}</code> → <code>{'{ channel: { id: kullanıcı, type: "dm", recipient } }'}</code>. DM kanalının kimliği kullanıcının kimliğidir.</p></Endpoint>
          <Endpoint method="GET / POST" path={`${V1}/dms/{kullanıcı}/messages`}><p>Geçmiş (<code>limit</code> 1–100, <code>before</code>, <code>after</code>) / gönderme: <code>{'{ content, embeds, components, flags, tts, attachments }'}</code>. Bileşenler DM'de de çalışır.</p></Endpoint>
          <Endpoint method="GET / PATCH / DELETE" path={`${V1}/dms/{kullanıcı}/messages/{mesaj}`}><p>Tek mesaj / kendi mesajını düzenleme / kendi mesajını silme.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/dms/{kullanıcı}/attachments`}><p>DM'e dosya yükler (kanal yüklemesiyle aynı).</p></Endpoint>
          <p>Kullanıcının yazdığı mesajlar <code>directMessages</code> intent'iyle <code>{'message:new { kind: "dm", userId, message }'}</code> olarak gelir. Botun DM'de kullanılabilen komutları <code>contexts: ["bot_dm"]</code> olanlardır; kullanıcı DM yazma alanında "/" yazınca görür. Bu etkileşimlerde <code>context: "bot_dm"</code> gelir ve yanıtlar DM'e düşer.</p>
        </section>

        <section id="yonetim">
          <h2>Sunucu yönetimi</h2>
          <p>Bot, kendisine verilen rollerin izinleri ve rol sırası kadar yönetim yapabilir. Kurallar kullanıcılarla aynıdır: örneğin rolü bottan yüksek olan üyeyi atamaz.</p>
          <Endpoint method="GET / PATCH" path={`${V1}/servers/{sunucu}`}>
            <p>Sunucu bilgisi / düzenleme. PATCH gövdesi <code>{'{ "updates": { ... } }'}</code> veya alanlar doğrudan. Alanlar ve gereken izin:</p>
            <Table head={['Alan', 'İzin', 'Açıklama']} rows={[
              ['name, description, icon, banner, settings, access', 'manageServer', 'Sunucu bilgileri'],
              ['roles', 'manageRoles', 'Rol listesinin tamamı (eski yöntem). Tek rol işlemleri için Roller bölümündeki uç noktaları kullan: listede olmayan rol silindiği için toplu liste hataya açıktır.'],
              ['invites', 'createInvites', 'Davet listesinin tamamı (eski yöntem). Tek davet için Davetler bölümüne bak.'],
              ['members', 'manageNicknames', '[ { id, serverNickname } ] takma ad. Kendi takma adı için izin gerekmez.'],
              ['commandPermissions', 'manageServer', 'Komut izinleri (bkz. Komut izinleri)'],
              ['preferredLocale', 'manageServer', 'Sunucu dili (etkileşimde guildLocale)'],
              ['welcomeScreen, onboarding', 'manageServer', 'Hoş geldin ekranı ve katılım akışı (ayrı uç noktaları da var)'],
            ]} />
          </Endpoint>
          <Endpoint method="POST / PATCH / DELETE" path={`${V1}/servers/{sunucu}/channels[/{kanal}]`}><p>Kanal oluşturur (<code>{'{ name, type, categoryId, topic, nsfw, slowMode, announcement }'}</code>), düzenler, siler. <code>manageChannels</code> gerekir. Kanal türleri: <code>text, voice, announcements, forum, stage</code>.</p></Endpoint>
          <Endpoint method="PATCH" path={`${V1}/servers/{sunucu}/members/{üye}`}>
            <Table head={['operation', 'İzin', 'Gövde']} rows={[
              ['role', 'manageRoles', '{ operation: "role", roleId, enabled: true | false } rol verir / alır'],
              ['kick', 'kickMembers', '{ operation: "kick", reason? } sunucudan atar'],
              ['ban', 'banMembers', '{ operation: "ban", reason? } atar ve engeller'],
              ['timeout', 'moderateMembers', '{ operation: "timeout", durationMs, reason? } en çok 28 gün; 0 kaldırır. Zaman aşımındaki üye yazamaz ve seste konuşamaz.'],
              ['leave', '-', '{ operation: "leave" } bot sunucudan ayrılır (yalnızca kendisi için)'],
            ]} />
          </Endpoint>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/voice-states`}><p>Ses kanallarındaki kişiler: <code>{'{ voiceStates: [ { channelId, userId, muted, deafened, streaming, camera } ] }'}</code>. Canlı değişiklikler <code>voice:state:update</code> ile gelir.</p></Endpoint>
          <p>Değişiklik yapan her istekte <code>X-Audit-Log-Reason</code> başlığı (URL kodlu, en çok 512 karakter) denetim kaydına sebep olarak yazılır.</p>
        </section>

        <section id="uyeler">
          <h2>Üyeler</h2>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/members?limit=100&after={kullanıcı}&presences=true`}><p>Sayfalı üye listesi (kimliğe göre sıralı; <code>limit</code> 1–1000). <code>{'{ members: [ Üye ], total, hasMore }'}</code>. Sonraki sayfa için son üyenin kimliğini <code>after</code> ver. <code>presences=true</code> ile çevrimiçi durum ve etkinlik eklenir.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/members/search?query=ali&limit=25`}><p>Kullanıcı adı, görünen ad veya takma ada göre (başlangıç eşleşmesi) arama, en çok 1000 sonuç.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/members/{kullanıcı | @me}`}><p>Tek üye (durumuyla).</p></Endpoint>
          <Endpoint method="PUT / DELETE" path={`${V1}/servers/{sunucu}/members/{kullanıcı}/roles/{rol}`}><p>Üyeye rol ver / al. <code>manageRoles</code>; yalnızca botun en yüksek rolünden düşük roller. 204.</p></Endpoint>
          <Endpoint method="PATCH" path={`${V1}/servers/{sunucu}/members/@me`}><p>Botun kendi takma adı: <code>{'{ nickname }'}</code>.</p></Endpoint>
          <Endpoint method="DELETE" path={`${V1}/servers/{sunucu}/members/{kullanıcı}`}><p>Üyeyi atar (<code>kickMembers</code>). Sebep için <code>X-Audit-Log-Reason</code>.</p></Endpoint>
          <Endpoint method="PUT" path={`${V1}/servers/{sunucu}/members/{kullanıcı}`}><p>Kullanıcıyı sunucuya ekler (OAuth2 <code>guilds.join</code>). Gövde: <code>{'{ accessToken, nickname?, roles? }'}</code>. <code>accessToken</code>, kullanıcının bu uygulamaya <code>guilds.join</code> kapsamıyla verdiği erişim anahtarıdır. Bot sunucuda <code>createInvites</code> iznine sahip olmalı. Kullanıcı zaten üyeyse 204, eklenirse 201.</p></Endpoint>
          <p>Çok büyük sunucularda REST yerine Gateway'den <code>members:request</code> kullan (bkz. <a href="#gateway">Gateway</a>).</p>
          <Code label="Üye nesnesi">{`{ "user": { "id", "username", "displayName", "avatar", "isBot" }, "nickname": null, "roleIds": ["..."],
  "joinedAt": "ISO", "timeoutUntil": null, "pending": false, "temporary": false, "permissions": ["..."],
  "presence": { "status": "online", "activity": { "type", "name" } } }   // presence yalnızca istendiğinde`}</Code>
        </section>

        <section id="roller">
          <h2>Roller</h2>
          <p>Roller tek tek oluşturulur, düzenlenir ve silinir. Bot yalnızca kendi en yüksek rolünün altındaki rolleri yönetebilir (<code>ROLE_HIERARCHY</code>) ve kendinde olmayan bir izni role veremez. <code>manageRoles</code> gerekir.</p>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/roles[/{rol}]`}><p>Roller (sıralı) / tek rol.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/servers/{sunucu}/roles`}><p><code>{'{ name, color, permissions, hoist, mentionable, icon, unicodeEmoji }'}</code>. Yeni rol botun en yüksek rolünün hemen altına eklenir. 201 <code>{'{ role }'}</code>. Sunucu başına en çok 250 rol.</p></Endpoint>
          <Endpoint method="PATCH" path={`${V1}/servers/{sunucu}/roles/{rol}`}><p>Aynı alanlarla düzenleme.</p></Endpoint>
          <Endpoint method="DELETE" path={`${V1}/servers/{sunucu}/roles/{rol}`}><p>Rolü siler. <code>@everyone</code> ve bota ait roller (bot sunucudayken) silinemez.</p></Endpoint>
          <Endpoint method="PATCH" path={`${V1}/servers/{sunucu}/roles`}><p>Sıralama: <code>{'[ { id, position } ]'}</code>. Küçük position daha yüksek roldür. Roller yalnızca botun rolünün altına taşınabilir.</p></Endpoint>
          <Code label="Rol nesnesi">{`{ "id", "name", "color": "#9da3ae", "position": 2, "permissions": ["..."],
  "hoist": true,            // üye listesinde ayrı bölüm olarak göster
  "mentionable": true,      // herkes @rol ile bahsedebilir
  "icon": null, "unicodeEmoji": null, "style": "solid",
  "managed": false, "tags": null,     // bota ait rolde managed: true, tags: { botId }
  "everyone": false }`}</Code>
        </section>

        <section id="yasaklar">
          <h2>Yasaklar ve budama</h2>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/bans`}><p>Yasak listesi: <code>{'{ bans: [ { id, reason, bannedAt, username, displayName, avatar } ] }'}</code>.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/bans/{kullanıcı}`}><p>Tek yasak: <code>{'{ ban: { user, reason, bannedAt, bannedBy } }'}</code>.</p></Endpoint>
          <Endpoint method="PUT" path={`${V1}/servers/{sunucu}/bans/{kullanıcı}`}><p>Yasaklar: <code>{'{ reason, deleteMessageSeconds }'}</code>. <code>deleteMessageSeconds</code> (0–604800, yani 7 güne kadar) kişinin son mesajlarını tüm kanallardan siler. Sunucuda olmayan kullanıcı da yasaklanabilir. <code>banMembers</code>; rol hiyerarşisi geçerlidir.</p></Endpoint>
          <Endpoint method="DELETE" path={`${V1}/servers/{sunucu}/bans/{kullanıcı}`}><p>Yasağı kaldırır.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/servers/{sunucu}/bulk-ban`}><p>Toplu yasak: <code>{'{ userIds: [...] (1–200), deleteMessageSeconds, reason }'}</code> → <code>{'{ bannedUsers, failedUsers }'}</code>. Hiçbiri yasaklanamazsa 500 <code>BULK_BAN_FAILED</code>.</p></Endpoint>
          <h3>Üye budama (prune)</h3>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/prune?days=7&includeRoles=rol1,rol2`}><p>Kaç kişinin çıkarılacağını söyler: <code>{'{ pruned }'}</code>.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/servers/{sunucu}/prune`}><p><code>{'{ days (1–30), includeRoles?, computePruneCount? }'}</code>. Çevrimdışı olan, <code>@everyone</code> dışında rolü olmayan (<code>includeRoles</code> verilen roller hariç), belirtilen gün sayısından önce katılmış ve bu sürede sunucuda hiç yazmamış üyeleri çıkarır. Botlar ve sahip çıkarılmaz. <code>kickMembers</code>.</p></Endpoint>
        </section>

        <section id="istisnalar">
          <h2>Kanal izin istisnaları</h2>
          <p>Bir kanalda belirli bir rol veya üye için izin ver / reddet. Sıra: <code>@everyone</code> istisnası, sonra rol istisnaları, en son üye istisnası. Yönetici izinliler istisnalardan etkilenmez.</p>
          <Endpoint method="PUT" path={`${V1}/servers/{sunucu}/channels/{kanal}/permissions/{rol | üye}`}><p><code>{'{ type: "role" | "member", allow: ["sendMessages"], deny: ["viewChannels"] }'}</code>. Bot kendinde olmayan bir izni <code>allow</code> ile veremez. <code>manageRoles</code> veya <code>manageChannels</code>. 204.</p></Endpoint>
          <Endpoint method="DELETE" path={`${V1}/servers/{sunucu}/channels/{kanal}/permissions/{rol | üye}`}><p>İstisnayı kaldırır. 204.</p></Endpoint>
          <p>Kanalın mevcut istisnaları sunucu nesnesindeki kanalın <code>overwrites</code> alanındadır: <code>{'[ { targetType, targetId, allow, deny } ]'}</code>.</p>
        </section>

        <section id="denetim">
          <h2>Denetim kaydı</h2>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/audit-log?userId=&actionType=&targetId=&before=&after=&limit=50`}><p>Süzgeçler: <code>userId</code> (işlemi yapan), <code>actionType</code>, <code>targetId</code>, <code>before / after</code> (girdi kimliği), <code>limit</code> 1–100. Yanıt: <code>{'{ entries, actionTypes }'}</code>. <code>viewAuditLog</code> gerekir. Sunucu başına en yeni 500 girdi saklanır.</p></Endpoint>
          <Code label="Girdi">{`{ "id", "action": "Moderatör rolü oluşturuldu", "actionType": "role_create",
  "actor": "Ek Bot", "actorId": "…", "actorIsBot": true,
  "targetId": "…", "targetType": "role",
  "changes": [ { "key": "name", "old": "Mod", "new": "Moderatör" }, { "key": "roles", "added": ["Mod"], "removed": [], "updated": [] } ],
  "reason": "Yeni ekip",            // X-Audit-Log-Reason başlığından
  "timestamp": 1794575440804 }`}</Code>
          <Table head={['actionType', 'Ne zaman']} rows={[
            ['server_update', 'Sunucu ayarları değişti'],
            ['channel_create / channel_update / channel_delete', 'Kanal işlemleri'],
            ['role_create / role_update / role_delete', 'Rol işlemleri'],
            ['member_kick / member_ban_add / member_ban_remove / member_timeout / member_role_update / member_prune / member_add', 'Üye işlemleri'],
            ['bot_add', 'Bot sunucuya eklendi (izinleriyle)'],
            ['invite_create / invite_delete / invite_update / vanity_url_update', 'Davet işlemleri'],
            ['webhook_create / webhook_update / webhook_delete', "Webhook'lar"],
            ['thread_create / thread_update / thread_delete', 'Alt başlıklar ve forum gönderileri'],
            ['automod_rule_create / automod_rule_update / automod_rule_delete / automod_timeout', 'AutoMod'],
            ['stage_instance_create / stage_instance_update / stage_instance_delete', 'Sahne'],
            ['template_create / template_update / template_delete, onboarding_update, integration_delete', 'Diğer'],
            ['soundboard_sound_create / soundboard_sound_update / soundboard_sound_delete, expression_update, scheduled_event_update', 'İfade ve etkinlikler'],
          ]} />
          <p>Yeni girdiler <code>auditLog</code> intent'iyle <code>audit-log:entry</code> olarak canlı gelir.</p>
        </section>

        <section id="automod">
          <h2>AutoMod</h2>
          <p>Sunucuya otomatik moderasyon kuralları tanımla. Kurallar her mesajda sunucu tarafında çalışır; takılan mesaj kaydedilmeden reddedilir. <code>manageServer</code> gerekir. Sunucu sahibi ve yöneticiler kurallardan etkilenmez.</p>
          <Endpoint method="GET / POST" path={`${V1}/servers/{sunucu}/automod/rules`}><p>Liste / oluşturma.</p></Endpoint>
          <Endpoint method="GET / PATCH / DELETE" path={`${V1}/servers/{sunucu}/automod/rules/{kural}`}><p>Tek kural / düzenleme (<code>triggerType</code> değiştirilemez) / silme.</p></Endpoint>
          <Code label="Kural">{`{
  "name": "Küfür engeli",
  "triggerType": "keyword",                   // keyword | spam | keyword_preset | mention_spam
  "triggerMetadata": {
    "keywordFilter": ["kötü", "argo*", "*yasak*"],   // "kelime" tam kelime, "kelime*" ile başlayan, "*kelime" ile biten, "*kelime*" içeren
    "regexPatterns": ["(?:hile|bedava)\\\\s*coin"],   // en çok 10, her biri 260 karakter
    "allowList": ["argonot"]                    // bunlar eşleşmez
  },
  "actions": [
    { "type": "block_message", "metadata": { "customMessage": "Bu sözcük bu sunucuda yasak." } },
    { "type": "send_alert_message", "metadata": { "channelId": "mod-kanali" } },
    { "type": "timeout", "metadata": { "durationSeconds": 600 } }
  ],
  "enabled": true,
  "exemptRoles": ["moderator-rolu"],          // en çok 20
  "exemptChannels": ["sohbet-dışı"]           // en çok 50
}`}</Code>
          <Table head={['triggerType', 'Ne yakalar', 'Sunucu başına']} rows={[
            ['keyword', 'keywordFilter ve regexPatterns', '6'],
            ['keyword_preset', 'Hazır listeler: presets: ["profanity", "sexual_content", "slurs"]', '1'],
            ['spam', 'Aynı metni 30 saniyede 3 kez veya 8 mesaj art arda', '1'],
            ['mention_spam', 'mentionTotalLimit (1–50, varsayılan 5) farklı bahsetmeden fazlası', '1'],
          ]} />
          <Table head={['Eylem', 'Ne yapar']} rows={[
            ['block_message', 'Mesajı engeller; kullanıcı 403 AUTOMOD_BLOCKED ve customMessage (en çok 150) görür.'],
            ['send_alert_message', 'Belirtilen metin kanalına AutoMod uyarı kartı gönderir (kural, kanal, üye, eşleşen metin).'],
            ['timeout', 'Üyeye zaman aşımı verir (1 sn – 28 gün). Yalnızca keyword ve mention_spam.'],
          ]} />
          <p>Olaylar: <code>automod:rule:create / update / delete</code> (<code>autoModerationConfiguration</code>), tetiklenince <code>automod:action</code> (<code>autoModerationExecution</code>; yalnızca <code>manageServer</code> izinli botlara).</p>
        </section>

        <section id="davetler">
          <h2>Davetler</h2>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/invites`}><p>Sunucunun tüm davetleri (kullanım sayısı, süre, oluşturan kişiyle). <code>manageServer</code> veya <code>createInvites</code>.</p></Endpoint>
          <Endpoint method="GET / POST" path={`${V1}/servers/{sunucu}/channels/{kanal}/invites`}><p>Kanalın davetleri / yeni davet: <code>{'{ maxAge (sn, 0 = süresiz, varsayılan 86400, en çok 604800), maxUses (0–100, 0 = sınırsız), temporary, unique }'}</code>. <code>unique</code> false ise aynı ayarlarla açılmış geçerli davetin varsa o döner. <code>createInvites</code>.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/invites/{kod}?withCounts=true`}><p>Davet bilgisi; <code>withCounts</code> ile <code>approximateMemberCount</code> ve <code>approximatePresenceCount</code>.</p></Endpoint>
          <Endpoint method="DELETE" path={`${V1}/servers/{sunucu}/invites/{kod}`}><p>Daveti siler. <code>manageServer</code> veya <code>manageChannels</code>.</p></Endpoint>
          <Endpoint method="GET / PATCH" path={`${V1}/servers/{sunucu}/vanity-url`}><p>Özel davet bağlantısı (ör. duckie.com.tr/oyuncular): <code>{'{ code, uses }'}</code> / <code>{'{ code }'}</code>. <code>manageServer</code>.</p></Endpoint>
          <Code label="Davet nesnesi">{`{ "code": "ab12cd34", "serverId", "channelId", "channel": { "id", "name", "type" },
  "server": { "id", "name", "icon", "description", "verified" },
  "uses": 3, "maxUses": 10, "maxAge": 86400, "temporary": false,
  "createdAt": "ISO", "expiresAt": "ISO", "inviter": Kullanıcı }`}</Code>
          <p><b>Geçici üyelik:</b> <code>temporary: true</code> davetle gelen ve sonradan rol almayan üye, tüm bağlantıları kapanınca sunucudan otomatik çıkar. Olaylar: <code>invite:create / delete</code> (<code>invites</code>).</p>
        </section>

        <section id="webhooklar">
          <h2>Webhook'lar</h2>
          <p>Webhook, dış servislerin (GitHub, Twitch bildirimi, kendi sunucun) bir kanala bot gerekmeden mesaj göndermesini sağlar. Oluşturmak için <code>manageWebhooks</code> gerekir. Sunucu Ayarları &gt; Entegrasyonlar'dan da yönetilir.</p>
          <Endpoint method="GET / POST" path={`${V1}/servers/{sunucu}/webhooks`}><p>Liste / oluşturma: <code>{'{ name, channelId, avatar }'}</code>. Yanıttaki <code>token</code> ve <code>url</code> yalnızca oluşturulunca bir kez döner. Sunucu başına en çok 15.</p></Endpoint>
          <Endpoint method="PATCH / DELETE" path={`${V1}/servers/{sunucu}/webhooks/{webhook}`}><p>Ad, kanal veya görsel değiştirme / silme.</p></Endpoint>
          <Endpoint method="POST" path="/api/webhooks/{webhook}/{token}?wait=true&threadId={altBaşlık}">
            <p>Kimlik doğrulama gerekmez; anahtar URL'dedir. Gövde: <code>{'{ content, embeds, username, avatarUrl, flags, tts }'}</code>. <code>username</code> ve <code>avatarUrl</code> bu mesaj için adı ve görseli değiştirir. <code>flags</code>: <code>suppressEmbeds</code>, <code>suppressNotifications</code>. <code>threadId</code> ile webhook kanalının bir alt başlığına (forum gönderisine) gönderir. <code>wait=true</code> ile oluşan mesaj döner (200), yoksa 204. Webhook başına 2 saniyede 5 istek.</p>
            <Code label="curl">{`curl -X POST -H "Content-Type: application/json" \\
  -d '{"content":"Yeni sürüm yayında","username":"Sürüm Botu"}' \\
  ${BASE}/api/webhooks/WEBHOOK_KIMLIGI/WEBHOOK_ANAHTARI`}</Code>
          </Endpoint>
          <Endpoint method="GET" path="/api/webhooks/{webhook}/{token}"><p>Webhook bilgisi (anahtarla, kimlik doğrulamasız).</p></Endpoint>
          <Endpoint method="GET / PATCH / DELETE" path="/api/webhooks/{webhook}/{token}/messages/{mesaj}?threadId="><p>Bu webhook'un gönderdiği bir mesajı getirir, düzenler (<code>{'{ content, embeds, flags }'}</code>) veya siler. Başka mesajlarda 404.</p></Endpoint>
          <p>Webhook'lar değişince <code>webhooks</code> intent'iyle <code>{'webhook:update { serverId, channelId }'}</code> gelir. Uygulama, kullanıcının izniyle de webhook alabilir (OAuth2 <code>webhook.incoming</code>).</p>
        </section>

        <section id="duyuru">
          <h2>Duyuru kanalları</h2>
          <p>Bir metin kanalını <code>announcement: true</code> ile (kanal oluştururken veya düzenlerken) duyuru kanalı yapabilirsin; <code>announcements</code> türündeki kanallar da duyuru kanalıdır. Başka sunucular bu kanalı takip eder; yayınladığın mesajlar onların kanalına kopyalanır.</p>
          <Endpoint method="POST" path={`${V1}/servers/{sunucu}/channels/{kanal}/followers`}><p>Kanalı takip et: <code>{'{ targetServerId, webhookChannelId }'}</code>. Hedef sunucuda <code>manageWebhooks</code> gerekir; hedef kanala <code>channel_follower</code> türünde bir webhook kurulur. Yanıt <code>{'{ channelId, webhookId }'}</code>.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/servers/{sunucu}/channels/{kanal}/messages/{mesaj}/crosspost`}><p>Mesajı takipçilere yayınla. Kendi mesajın veya <code>manageMessages</code>. Mesaja <code>crossposted</code> bayrağı eklenir; kopyalarda <code>crosspostedFrom</code> bulunur. Bir mesaj bir kez yayınlanır (<code>ALREADY_CROSSPOSTED</code>). Yanıt <code>{'{ message, delivered }'}</code>.</p></Endpoint>
        </section>

        <section id="forum">
          <h2>Forum gönderileri</h2>
          <p><code>forum</code> türündeki kanallarda her konu bir gönderidir: başlık, etiketler ve ilk mesajla açılan bir alt başlık. Gönderinin içindeki mesajlar normal mesaj uç noktalarıyla (gönderinin kimliğini kanal kimliği olarak vererek) okunur ve yazılır.</p>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/channels/{forum}/posts?archived=true`}><p>Gönderiler: <code>{'{ posts: [ { id, name, ownerId, appliedTags, archived, locked, messageCount, createdAt } ], availableTags }'}</code>.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/servers/{sunucu}/channels/{forum}/posts`}><p><code>{'{ name, message: { content, embeds, components, flags }, appliedTags: ["etiket"], autoArchiveDuration }'}</code>. <code>sendMessages</code> gerekir. Etiket zorunlu forumlarda en az bir etiket. 201 <code>{'{ post, message }'}</code>.</p></Endpoint>
          <Endpoint method="PUT" path={`${V1}/servers/{sunucu}/channels/{forum}/tags`}><p>Forum etiketleri: <code>{'{ tags: [ { id?, name (20), emoji?, moderated? } ] (en çok 20), requireTag }'}</code>. <code>manageChannels</code>.</p></Endpoint>
          <p>Gönderinin etiketleri <code>{'PATCH …/threads/{gönderi} { appliedTags }'}</code> ile değişir. Webhook'lar <code>?threadId=</code> ile gönderiye yazar.</p>
        </section>

        <section id="nesneler">
          <h2>Nesneler</h2>
          <h3>Mesaj</h3>
          <Code label="JSON">{messageObject}</Code>
          <h3>Üye (sunucu üye listesinde)</h3>
          <Table head={['Alan', 'Açıklama']} rows={[
            ['id, username, displayName, avatar', 'Kimlik ve profil'],
            ['status', 'online, idle, dnd veya offline. Görünmez hesaplar offline görünür.'],
            ['roleIds', 'Rol kimlikleri'],
            ['isBot', 'Yalnızca bot üyelerde true'],
            ['serverNickname, timeoutUntil', 'Sunucudaki takma ad ve zaman aşımı bitişi (ms)'],
          ]} />
          <h3>Kanal türleri</h3>
          <p><code>text, voice, announcements, forum, stage, thread</code> (resmi Duckie sunucusunda ayrıca <code>suggestions, changelog</code>). Mesaj API'si <code>text</code>, <code>thread</code> (forum gönderileri dahil) ve <code>announcements</code> kanallarında çalışır; forumlara gönderi <a href="#forum">posts</a> ile açılır.</p>
        </section>

        <section id="izinler">
          <h2>İzinler</h2>
          <p>İzinler rollere verilir; üyenin izinleri sahip olduğu rollerin birleşimidir. Kanal izin istisnaları (rol ve üye bazında izin ver / reddet) bunun üstüne uygulanır. <code>administrator</code> tüm izinleri verir; sunucu sahibinin her izni vardır.</p>
          <Table head={['İzin', 'Ne sağlar']} rows={[
            ['administrator', 'Tüm izinler, kanal istisnaları dahil'],
            ['manageServer', 'Sunucu ayarları; davet, kanal ve rol yönetimini de kapsar'],
            ['manageRoles', 'Rol oluşturma, düzenleme, üyeye rol verme (yalnızca kendi rolünden düşük roller)'],
            ['manageChannels', 'Kanal oluşturma, düzenleme, silme'],
            ['kickMembers / banMembers', 'Üye atma / engelleme'],
            ['moderateMembers', 'Zaman aşımı verme'],
            ['manageNicknames / changeNickname', 'Başkalarının / kendi takma adını değiştirme'],
            ['viewAuditLog', 'Denetim kaydını görme'],
            ['manageWebhooks', "Webhook'ları yönetme"],
            ['createInvites', 'Davet bağlantısı oluşturma'],
            ['viewChannels', 'Kanalı görme ve olaylarını alma'],
            ['sendMessages', 'Mesaj gönderme (salt okunur kanallarda yalnızca yöneticiler)'],
            ['readMessageHistory', 'Geçmiş mesajları okuma'],
            ['embedLinks', "Embed'li mesaj gönderme"],
            ['attachFiles', 'Dosya ekleme'],
            ['addReactions', 'Yeni tepki ekleme'],
            ['mentionEveryone', '@everyone ve @here ile herkese bildirim'],
            ['manageMessages', 'Başkasının mesajını silme, toplu silme, tepki kaldırma, sabitleme'],
            ['pinMessages', 'Mesaj sabitleme'],
            ['useApplicationCommands', 'Uygulama komutlarını kullanma'],
            ['connect / speak / video', 'Ses kanalına bağlanma / konuşma / görüntü ve ekran paylaşımı'],
            ['muteMembers / deafenMembers / moveMembers / prioritySpeaker', 'Ses moderasyonu izinleri (rol ayarlarında saklanır)'],
            ['createPublicThreads / createPrivateThreads / sendMessagesInThreads / manageThreads', 'Alt başlık açma (herkese açık / özel), alt başlıkta yazma, alt başlıkları yönetme (kilitleme, üye, arşiv)'],
            ['createPolls', 'Anket oluşturma'],
            ['manageExpressions', 'Emoji, çıkartma ve ses efektlerini yönetme'],
            ['manageEvents', 'Zamanlanmış etkinlikler ve sahne oturumları'],
            ['sendTtsMessages', 'Sesli okunan (tts) mesaj gönderme'],
            ['sendVoiceMessages', 'Sesli mesaj gönderme'],
            ['useExternalApps', 'Kullanıcıya kurulu uygulamaların komutlarını bu sunucuda kullanma'],
            ['useExternalEmojis', 'Başka sunucuların ve uygulamaların emojilerini kullanma'],
            ['useSoundboard', 'Ses efekti çalma'],
            ['useEmbeddedActivities', 'Gömülü etkinlik başlatma'],
            ['requestToSpeak', 'Sahnede konuşma isteği'],
          ]} />
          <p>Sonradan eklenen <code>addReactions, readMessageHistory, embedLinks, useApplicationCommands, changeNickname, video, createPolls, createPublicThreads, sendMessagesInThreads, useExternalApps, useExternalEmojis, sendVoiceMessages, useSoundboard, useEmbeddedActivities, requestToSpeak</code> izinleri, hiçbir rolde tanımlanmamış eski sunucularda herkese açık sayılır. Etkileşimdeki <code>appPermissions</code> botun o kanaldaki izinlerini verir.</p>
        </section>

        <section id="sinirlar">
          <h2>Sınırlar</h2>
          <h3>Hız sınırı</h3>
          <p>Her istek bir <b>kova</b>ya düşer. Kova, yöntem + uç nokta + ana parametrelerdir (sunucu ve kanal kimliği); yani bir kanaldaki yoğunluk başka kanalları etkilemez. Ayrıca bot başına <b>saniyede 50 istek</b> genel sınır vardır. Etkileşim yanıtları (callback, @original, followups) hiçbir sınıra takılmaz.</p>
          <Table head={['Uç nokta', 'Sınır (kova başına)']} rows={[
            ['POST …/channels/{kanal}/messages', '5 istek / 5 sn'],
            ['PATCH …/messages/{mesaj}', '5 / 5 sn'],
            ['DELETE …/messages/{mesaj}', '5 / 1 sn'],
            ['POST …/messages/bulk-delete', '1 / 1 sn'],
            ['PUT / DELETE …/reactions/…', '4 / 1 sn'],
            ['POST …/typing', '5 / 5 sn'],
            ['PUT …/commands', '2 / 10 sn'],
            ['POST …/commands', '5 / 20 sn'],
            ['PATCH …/members/…', '10 / 10 sn'],
            ['PUT …/bans/… · POST …/bulk-ban', '10 / 10 sn · 1 / 10 sn'],
            ['PATCH …/servers/{sunucu} · POST …/channels', '5 / 10 sn'],
            ['POST …/dms/{kullanıcı}/messages', '5 / 5 sn'],
            ['PATCH /me · PATCH /me/presence', '12 / saat · 5 / 20 sn'],
            ['Diğer tüm uç noktalar', '20 / 5 sn'],
          ]} />
          <Table head={['Yanıt başlığı', 'Anlamı']} rows={[
            ['X-RateLimit-Limit', 'Bu kovanın penceredeki istek hakkı'],
            ['X-RateLimit-Remaining', 'Kalan hak'],
            ['X-RateLimit-Reset', 'Kovanın sıfırlanacağı an (unix saniye, ondalıklı)'],
            ['X-RateLimit-Reset-After', 'Sıfırlanmaya kalan süre (saniye, ondalıklı)'],
            ['X-RateLimit-Bucket', 'Kova kimliği (aynı kimlikli uç noktalar aynı sınırı paylaşır)'],
            ['X-RateLimit-Global', '429 genel sınırdan geldiyse true'],
            ['X-RateLimit-Scope', '429\'da user (kova) veya global'],
            ['Retry-After', '429\'da beklenecek saniye (yuvarlanmış)'],
          ]} />
          <Code label="429 gövdesi">{`{ "message": "Bu uç nokta için hız sınırı aşıldı.", "code": "RATE_LIMITED", "errorCode": 20028,
  "retryAfterMs": 3200, "retryAfter": 3.2, "global": false }`}</Code>
          <p>Doğru davranış: <code>Remaining</code> 0 olunca <code>Reset-After</code> kadar bekle; 429 alırsan <code>retryAfterMs</code> bekleyip tekrar dene. duckie.js bunu kendisi yapar.</p>
          <h3>Diğer sınırlar</h3>
          <Table head={['Sınır', 'Değer']} rows={[
            ['Etkileşim', 'İlk yanıt 3 saniye içinde; token 15 dakika geçerli.'],
            ['Mesaj', '4.000 karakter (HTML kodu içerenlerde 50.000). Kanal başına en yeni 5.000 mesaj saklanır; DM\'de bot konuşması başına 5.000.'],
            ['Dosya', '40 MB (görsel/video, büyükse sıkıştırılır); ses 15 MB.'],
            ['Embed', 'Mesaj başına 10; toplam metin 6000; 25 alan.'],
            ['Bileşen', 'V1: 5 satır; satır başına 5 düğme veya 1 menü; menüde 25 seçenek. V2: mesaj başına 40 bileşen, 4000 karakter metin, galeride 10 öğe.'],
            ['Komut', '100 komut; 25 seçenek; 25 hazır seçim; 25 alt komut; 5 user + 5 message komutu.'],
            ['Form', '5 giriş alanı (+ bilgi metinleri, toplam 10).'],
            ['Tepki / sabit', 'Mesaj başına 20 farklı tepki; kanal başına 50 sabit mesaj.'],
            ['Webhook', 'Sunucu başına 15; webhook başına 2 saniyede 5 istek.'],
            ['Rol / AutoMod', 'Sunucu başına 250 rol; 6 keyword + 1 spam + 1 preset + 1 mention_spam kuralı.'],
            ['Üye isteme (Gateway)', 'Dakikada 20 istek, parça başına 1000 üye.'],
            ['Uygulama', 'Hesap başına 10. Ad 2–32, açıklama 400, en çok 5 etiket; 2000 uygulama emojisi.'],
          ]} />
        </section>

        <section id="hatalar">
          <h2>Hatalar</h2>
          <p>Bot API'sinde (<code>{V1}</code>, <code>/api/webhooks</code>, <code>/api/oauth2</code>) her hata aynı biçimdedir. <code>code</code> metin, <code>errorCode</code> sayısal koddur (Discord'daki kodlarla aynı aralıklar); kodunda <code>errorCode</code>'a göre dallan. Biçim hatalarında <code>errors</code> hatalı alanı gösterir.</p>
          <Code label="Hata gövdesi">{`{ "message": "commands[0].options[1].name geçersiz veya tekrarlı.",
  "code": "INVALID_FORM_BODY", "errorCode": 50035, "status": 400,
  "errors": { "commands[0].options[1].name": { "message": "…" } } }`}</Code>
          <Table head={['errorCode', 'code', 'Anlamı']} rows={[
            ['0', 'INTERNAL_ERROR / NOT_FOUND', 'Genel sunucu hatası veya bilinmeyen yol'],
            ['10002', 'UNKNOWN_APPLICATION', 'Uygulama yok'],
            ['10003', 'UNKNOWN_CHANNEL', 'Kanal / alt başlık yok'],
            ['10004', 'UNKNOWN_SERVER', 'Sunucu yok veya bot üye değil'],
            ['10005', 'UNKNOWN_INTEGRATION', 'Entegrasyon yok'],
            ['10006', 'UNKNOWN_INVITE', 'Davet yok veya süresi doldu'],
            ['10007', 'UNKNOWN_MEMBER', 'Üye yok'],
            ['10008', 'UNKNOWN_MESSAGE', 'Mesaj yok'],
            ['10011', 'UNKNOWN_ROLE', 'Rol yok'],
            ['10013', 'UNKNOWN_USER', 'Kullanıcı yok'],
            ['10014', 'UNKNOWN_EMOJI', 'Emoji yok'],
            ['10015', 'UNKNOWN_WEBHOOK', 'Webhook yok veya anahtar yanlış'],
            ['10026', 'UNKNOWN_BAN', 'Yasak yok'],
            ['10027', 'UNKNOWN_SKU', 'Ürün yok'],
            ['10057', 'UNKNOWN_TEMPLATE', 'Şablon yok'],
            ['10062', 'UNKNOWN_INTERACTION', 'Etkileşim yok veya 15 dakikası doldu'],
            ['10063', 'UNKNOWN_COMMAND', 'Komut yok'],
            ['10066', 'UNKNOWN_AUTOMOD_RULE', 'AutoMod kuralı yok'],
            ['10067', 'UNKNOWN_STAGE_INSTANCE', 'Sahne oturumu yok'],
            ['10069', 'UNKNOWN_ENTITLEMENT', 'Hak yok'],
            ['10097', 'UNKNOWN_SOUND', 'Ses efekti yok'],
            ['20028', 'RATE_LIMITED', 'Hız sınırı; retryAfterMs bekle'],
            ['30035', 'AUTOMOD_RULE_LIMIT', 'Bu türde en çok kural sayısına ulaşıldı'],
            ['40001', 'BOT_TOKEN_INVALID / UNAUTHORIZED', 'Token geçersiz, sıfırlanmış veya eksik'],
            ['40007', 'USER_BANNED', 'Kullanıcı bu sunucudan yasaklı'],
            ['40033', 'ALREADY_CROSSPOSTED', 'Mesaj zaten yayınlandı'],
            ['40060', 'INTERACTION_ALREADY_ACKNOWLEDGED', 'Etkileşime zaten yanıt verildi; followups kullan'],
            ['50001', 'MISSING_ACCESS / MISSING_INVITE_BOTS / NOT_IN_VOICE', 'Erişim yok (bot daveti izni yok, ses kanalında değil …)'],
            ['50004', 'WIDGET_DISABLED', 'Widget kapalı'],
            ['50007', 'CANNOT_DM_USER', 'Kullanıcıya DM gönderilemiyor'],
            ['50013', 'MISSING_PERMISSIONS / ROLE_HIERARCHY', 'İzin yok veya hedef rolün botunkine eşit/yüksek'],
            ['50024', 'NOT_ANNOUNCEMENT_CHANNEL', 'Bu işlem yalnızca duyuru kanalında yapılır'],
            ['50025 / 50026', 'INVALID_ACCESS_TOKEN / MISSING_SCOPE', 'OAuth2 anahtarı geçersiz / kapsam eksik'],
            ['50035', 'INVALID_FORM_BODY / USERNAME_TAKEN', 'Gövde biçimi hatalı (errors alanına bak) / kullanıcı adı alınmış'],
            ['50083', 'THREAD_ARCHIVED', 'Alt başlık arşivlenmiş'],
            ['130000', 'APPLICATION_OFFLINE / APPLICATION_ERROR', '(Kullanıcıya) bot bağlı değil veya etkileşim adresi yanıt vermedi'],
            ['160005', 'THREAD_LOCKED', 'Alt başlık kilitli'],
            ['200000', 'AUTOMOD_BLOCKED', 'Mesaj AutoMod kuralına takıldı'],
          ]} />
          <p>HTTP durumları: 400 biçim, 401 kimlik, 403 izin, 404 bulunamadı, 409 çakışma, 410 süresi dolmuş davet, 413 çok büyük, 415 desteklenmeyen dosya, 429 hız sınırı, 5xx sunucu (kısa süre sonra tekrar dene).</p>
        </section>

        <section id="guvenlik">
          <h2>Güvenlik</h2>
          <ul className={styles.list}>
            <li>Tokeni ve webhook adreslerini yalnızca <code>.env</code> dosyasında veya barındırma hizmetinin gizli değişkenlerinde sakla.</li>
            <li>Token sızdıysa portaldan sıfırla; webhook adresi sızdıysa webhook'u sil ve yenisini oluştur.</li>
            <li>Etkileşimdeki <code>member.permissions</code> bilgisini kullanarak komutunu yetkisiz kişilere kapat; yine de her yönetim işleminde sunucu izni ayrıca denetlenir.</li>
            <li>Kullanıcı girdisini komut olarak çalıştırma; botlara (author.isBot) yanıt verme.</li>
          </ul>
        </section>

        <section id="dizin">
          <h2>Uygulama dizini</h2>
          <p>Portalda <i>Herkese açık bot</i> açık olan uygulamalar Sunucu Ayarları &gt; Uygulama Dizini'nde listelenir; sunucu yöneticileri oradan tek tıkla ekler. Liste ad, açıklama ve etiketlere göre aranır ve sunucu sayısına göre sıralanır.</p>
          <Endpoint method="GET" path="/api/applications/directory?q=arama"><p>(Kullanıcı oturumuyla) <code>{'{ applications: [ { id, name, description, tags, avatar, serverCount } ] }'}</code></p></Endpoint>
        </section>

        <section id="alt-baslik">
          <h2>Alt başlıklar</h2>
          <p>Alt başlık (thread), bir metin kanalının altında açılan küçük bir sohbettir. Bir mesajdan veya bağımsız açılabilir; mesaj uç noktaları alt başlığın kimliğiyle aynen çalışır (alt başlık bir kanal gibi kullanılır). Kanal izinleri üst kanaldan kopyalanır.</p>
          <Endpoint method="GET" path="…/servers/{sunucu}/channels/{kanal}/threads?archived=true"><p>Kanalın alt başlıkları (arşivliler için <code>archived=true</code>).</p></Endpoint>
          <Endpoint method="POST" path="…/servers/{sunucu}/channels/{kanal}/threads"><p><code>{'{ name, type: "public" | "private", messageId?, autoArchiveDuration?, invitable? }'}</code>. Herkese açık için <code>createPublicThreads</code>, özel için <code>createPrivateThreads</code> izni gerekir; kanal başına en çok 50 açık alt başlık. Özel alt başlık mesajdan açılamaz.</p></Endpoint>
          <Endpoint method="PATCH / DELETE" path="…/servers/{sunucu}/threads/{altBaşlık}"><p><code>{'{ name, archived, locked, invitable, autoArchiveDuration, appliedTags }'}</code>. Açan kişi veya <code>manageThreads</code> (kilitlemek için <code>manageThreads</code>). Arşivdeki alt başlığa yazılamaz (<code>THREAD_ARCHIVED</code>), kilitli olana yalnızca yöneticiler yazar (<code>THREAD_LOCKED</code>). Silmek için <code>manageThreads</code>.</p></Endpoint>
          <h3>Özel alt başlıklar ve üyeler</h3>
          <p>Özel alt başlığı yalnızca üyeleri, açan kişi ve <code>manageThreads</code> izinliler görür. <code>invitable</code> açıksa üyeler başkalarını ekleyebilir.</p>
          <Endpoint method="GET" path="…/servers/{sunucu}/threads/{altBaşlık}/members"><p>Üyeler: <code>{'{ members: [ { userId, threadId, user } ] }'}</code>.</p></Endpoint>
          <Endpoint method="PUT / DELETE" path="…/servers/{sunucu}/threads/{altBaşlık}/members/{kullanıcı | @me}"><p>Üye ekle / çıkar (kendini her zaman). Olay: <code>thread:members:update</code>.</p></Endpoint>
          <h3>Otomatik arşiv</h3>
          <p><code>autoArchiveDuration</code> dakika: <code>60, 1440, 4320 (varsayılan), 10080</code>. Bu süre boyunca hiç mesaj yazılmayan alt başlık arşivlenir (5 dakikada bir denetlenir).</p>
          <p>Olaylar: <code>thread:create / update / delete</code> → <code>{'{ serverId, thread: { id, name, parentId, archived, private, invitable, locked, autoArchiveDuration, memberCount, appliedTags, ownerId, starterMessageId } }'}</code></p>
        </section>

        <section id="sahne">
          <h2>Sahne oturumları</h2>
          <p>Bir ses veya sahne kanalında konuşmacıların bir konu etrafında toplandığı canlı oturum. Yönetmek için <code>manageChannels</code>, <code>manageEvents</code> veya <code>muteMembers</code> gerekir.</p>
          <Endpoint method="GET / POST" path={`${V1}/servers/{sunucu}/stage-instances`}><p>Liste / başlat: <code>{'{ channelId, topic (120), privacyLevel: "server_only" | "public", scheduledEventId? }'}</code>. Kanal başına bir oturum.</p></Endpoint>
          <Endpoint method="GET / PATCH / DELETE" path={`${V1}/servers/{sunucu}/stage-instances/{kanal}`}><p>Oturum bilgisi / konu ve gizlilik değiştir / bitir.</p></Endpoint>
          <p>Olaylar: <code>stage-instance:create / update / delete</code>.</p>
        </section>

        <section id="sunucu-ozellikleri">
          <h2>Hoş geldin ekranı, katılım akışı, widget</h2>
          <h3>Hoş geldin ekranı</h3>
          <Endpoint method="GET / PATCH" path={`${V1}/servers/{sunucu}/welcome-screen`}><p><code>{'{ enabled, description (140), welcomeChannels: [ { channelId, description (50), emoji } ] (en çok 5) }'}</code>. PATCH için <code>manageServer</code>.</p></Endpoint>
          <h3>Katılım akışı (onboarding)</h3>
          <p>Yeni üyelere sorular sorup yanıtlarına göre rol ve kanal atar.</p>
          <Endpoint method="GET / PUT" path={`${V1}/servers/{sunucu}/onboarding`}><p><code>{'{ enabled, mode: "default" | "advanced", defaultChannelIds, prompts: [ { id, type: "multiple_choice" | "dropdown", title, singleSelect, required, inOnboarding, options: [ { id, title, description, emoji, channelIds, roleIds } ] } ] }'}</code>. En çok 15 soru, soru başına 50 seçenek. Açmak için en az bir varsayılan kanal. Seçeneklere yalnızca botun rolünün altındaki roller verilebilir. <code>manageServer</code> veya <code>manageRoles</code>.</p></Endpoint>
          <Endpoint method="GET / PUT" path="/api/servers/{sunucu}/onboarding  ·  /api/servers/{sunucu}/onboarding/responses"><p>(Kullanıcı oturumuyla) akışı ve kendi yanıtlarını oku / yanıt ver: <code>{'{ optionIds }'}</code>. Seçilen seçeneklerin rolleri verilir, bırakılanların rolleri alınır.</p></Endpoint>
          <h3>Widget</h3>
          <Endpoint method="GET / PATCH" path={`${V1}/servers/{sunucu}/widget`}><p>Widget ayarı: <code>{'{ enabled, channelId }'}</code> (davetin oluşturulacağı kanal). <code>manageServer</code>.</p></Endpoint>
          <Endpoint method="GET" path="/api/servers/{sunucu}/widget.json"><p>Kimlik doğrulamasız, herkese açık özet (kendi siten için): <code>{'{ id, name, instantInvite, presenceCount, channels, members: [ { id, username, status, avatarUrl, activity } ] }'}</code>. Widget kapalıysa 404 <code>WIDGET_DISABLED</code>. 60 saniye önbelleklenir.</p></Endpoint>
        </section>

        <section id="sablonlar">
          <h2>Sunucu şablonları</h2>
          <p>Şablon, sunucunun rollerinin, kategorilerinin, kanallarının (izin istisnalarıyla) ve ayarlarının anlık görüntüsüdür; üyeler ve mesajlar dahil değildir. Herkes şablondan aynı yapıda yeni sunucu kurabilir.</p>
          <Endpoint method="GET / POST" path={`${V1}/servers/{sunucu}/templates`}><p>Şablonlar / oluştur: <code>{'{ name, description }'}</code>. Sunucu başına bir şablon. <code>manageServer</code>.</p></Endpoint>
          <Endpoint method="PUT / PATCH / DELETE" path={`${V1}/servers/{sunucu}/templates/{kod}`}><p>Eşitle (sunucunun güncel hâlini al) / adı ve açıklamayı değiştir / sil. <code>isDirty</code> şablonun eskidiğini gösterir.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/templates/{kod}  ·  /api/templates/{kod}`}><p>Şablon bilgisi ve <code>serializedSourceServer</code>.</p></Endpoint>
          <Endpoint method="POST" path="/api/templates/{kod}"><p>(Kullanıcı oturumuyla) şablondan sunucu kur: <code>{'{ name, icon? }'}</code>. Rol, kanal ve kategori kimlikleri yeniden üretilir; izin istisnaları yeni rollere bağlanır.</p></Endpoint>
        </section>

        <section id="entegrasyonlar">
          <h2>Entegrasyonlar</h2>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/integrations`}><p>Sunucuya kurulu uygulamalar ve webhook'lar: <code>{'[ { id, type: "bot" | "webhook" | "channel_follower", name, application, scopes, user (ekleyen), roleId (bota ait rol), joinedAt } ]'}</code>. <code>manageServer</code>.</p></Endpoint>
          <Endpoint method="DELETE" path={`${V1}/servers/{sunucu}/integrations/{entegrasyon}`}><p>Bir botu sunucudan çıkarır veya bir webhook'u siler.</p></Endpoint>
        </section>

        <section id="ses-efektleri">
          <h2>Ses efektleri (soundboard)</h2>
          <p>Sunucunun "Ses Paneli" sesleri. Ses kanalındaki biri (kullanıcı veya bot) bir sesi çalınca kanaldaki herkesin cihazında çalar.</p>
          <Endpoint method="GET" path={`${V1}/servers/{sunucu}/soundboard-sounds`}><p><code>{'{ sounds: [ { id, name, emoji, volume, type, url } ] }'}</code>.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/servers/{sunucu}/soundboard-sounds`}><p><code>{'{ name (2–32), sound: "data:audio/mpeg;base64,…" (en çok 512 KB; MP3, OGG, WAV, WebM, M4A), emoji, volume (0–1) }'}</code>. Sunucu başına 48. <code>manageExpressions</code>.</p></Endpoint>
          <Endpoint method="PATCH / DELETE" path={`${V1}/servers/{sunucu}/soundboard-sounds/{ses}`}><p>Ad, emoji, ses düzeyi / silme.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/servers/{sunucu}/channels/{sesKanalı}/soundboard`}><p>Sesi çal: <code>{'{ soundId }'}</code>. Bot o ses kanalında olmalı (<code>NOT_IN_VOICE</code>); <code>useSoundboard</code> ve <code>speak</code> izinleri gerekir. Kanaldakilere <code>soundboard:play</code> gider.</p></Endpoint>
          <p>Olaylar (<code>expressions</code>): <code>soundboard:sound:create / update / delete</code>.</p>
        </section>

        <section id="uygulama-emojileri">
          <h2>Uygulama emojileri</h2>
          <p>Uygulamanın kendine ait emojileri; botun bulunduğu her yerde mesajlarda <code>{'<:ad:kimlik>'}</code> biçiminde kullanılır. Görsel herkese açık adresten sunulur.</p>
          <Endpoint method="GET / POST" path={`${V1}/applications/@me/emojis`}><p>Liste / ekleme: <code>{'{ name (2–32; harf, rakam, _), image: "data:image/png;base64,…" (en çok 256 KB; PNG, GIF, WebP, JPEG) }'}</code>. Uygulama başına 2000.</p></Endpoint>
          <Endpoint method="PATCH / DELETE" path={`${V1}/applications/@me/emojis/{emoji}`}><p>Yeniden adlandırma / silme.</p></Endpoint>
          <Endpoint method="GET" path="/api/application-emojis/{emoji}"><p>Emoji görseli (kimlik doğrulamasız, 1 gün önbelleklenir).</p></Endpoint>
        </section>

        <section id="anket">
          <h2>Anketler</h2>
          <p>Mesaj gönderirken <code>poll</code> alanı eklenir (kullanıcılar ve botlar). <code>createPolls</code> izni gerekir.</p>
          <Code label="JSON">{`"poll": { "question": "Akşam ne oynayalım?", "answers": ["Roblox", "Valorant", "Fortnite"], "allowMultiselect": false, "durationHours": 24 }`}</Code>
          <p>2–10 seçenek (her biri 55 karakter), süre 1–168 saat. Mesajdaki biçim: <code>{'poll: { question, answers: [ { id, text, voterIds } ], allowMultiselect, expiresAt, closed }'}</code>.</p>
          <Endpoint method="PUT" path="…/channels/{kanal}/messages/{mesaj}/poll"><p>Oy ver: <code>{'{ answerIds: [1] }'}</code>. Boş dizi oyu geri alır. Süresi dolan ankette <code>POLL_CLOSED</code>.</p></Endpoint>
          <Endpoint method="POST" path="…/channels/{kanal}/messages/{mesaj}/poll/end"><p>Anketi erken bitirir (yazarı veya <code>manageMessages</code>).</p></Endpoint>
          <p>Olay: <code>poll:vote</code> → <code>{'{ serverId, channelId, messageId, userId, answerIds }'}</code> ve güncel mesaj için <code>message:update</code>.</p>
        </section>

        <section id="etkinlik-takvim">
          <h2>Zamanlanmış etkinlikler</h2>
          <Endpoint method="GET / POST" path="…/servers/{sunucu}/scheduled-events"><p>Liste / oluşturma. Gövde: <code>{'{ name, description, startAt, endAt?, channelId? (ses kanalı) | location?, image? }'}</code>. <code>manageEvents</code> gerekir; en çok 100 etkin etkinlik.</p></Endpoint>
          <Endpoint method="PATCH / DELETE" path="…/servers/{sunucu}/scheduled-events/{etkinlik}"><p>Düzenleme (<code>{'status: scheduled | active | completed | canceled'}</code>) ve silme. Oluşturan kişi veya <code>manageEvents</code>.</p></Endpoint>
          <Endpoint method="PUT / DELETE" path="/api/servers/{sunucu}/scheduled-events/{etkinlik}/interested"><p>(Kullanıcılar) ilgileniyorum işareti.</p></Endpoint>
          <p>Olaylar (<code>scheduledEvents</code> intent): <code>scheduled-event:create / update / delete / user-add / user-remove</code>.</p>
        </section>

        <section id="ifade">
          <h2>Emoji ve çıkartma yönetimi</h2>
          <Endpoint method="GET / POST" path="…/servers/{sunucu}/emojis  ·  …/stickers"><p>Liste / ekleme: <code>{'{ name, image }'}</code>. <code>image</code> bir https adresi veya PNG/GIF/WEBP/JPEG data URL'si (emoji 256 KB, çıkartma 512 KB). Emoji adı 2–32 harf, rakam veya _. Sunucu başına 100 emoji, 30 çıkartma. <code>manageExpressions</code> gerekir.</p></Endpoint>
          <Endpoint method="PATCH / DELETE" path="…/emojis/{kimlik}  ·  …/stickers/{kimlik}"><p>Yeniden adlandırma / silme.</p></Endpoint>
          <p>Olaylar: <code>emoji:create / delete</code>, <code>sticker:create / delete</code>.</p>
        </section>

        <section id="http">
          <h2>HTTP etkileşimleri</h2>
          <p>Portalda <i>Etkileşimler</i> bölümünden bir adres tanımlarsan etkileşimler Gateway yerine bu adrese <code>POST</code> ile gelir; bot çevrimdışıyken de çalışır. Yanıtın gövdesi geri çağrı gibi uygulanır (<code>{'{ type: "reply" | "defer" | "update" | "defer_update" | "modal" | "autocomplete", data }'}</code>); ek mesaj ve düzenleme REST ile yapılır.</p>
          <ul className={styles.list}>
            <li>Kaydederken adrese <code>{'{ "type": "ping" }'}</code> gönderilir; <code>{'{ "type": "pong" }'}</code> dönmelisin.</li>
            <li>Adres herkese açık bir <code>https://</code> adresi olmalı; yerel ağ adresleri kabul edilmez.</li>
            <li>Yanıt 3 saniye içinde gelmeli.</li>
            <li>Her istek imzalıdır. İmzayı doğrulamayan uç noktalar başkalarının sahte istekleriyle kandırılabilir.</li>
          </ul>
          <Code label="Node.js: imza doğrulama">{`import { createPublicKey, verify } from 'node:crypto'
const PUBLIC_KEY = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(process.env.DUCKIE_PUBLIC_KEY, 'hex')]), format: 'der', type: 'spki' })

app.post('/interactions', express.raw({ type: 'application/json' }), (req, res) => {
  const signature = req.get('X-Signature-Ed25519'), timestamp = req.get('X-Signature-Timestamp')
  const valid = verify(null, Buffer.concat([Buffer.from(timestamp), req.body]), PUBLIC_KEY, Buffer.from(signature, 'hex'))
  if (!valid) return res.status(401).end()
  const interaction = JSON.parse(req.body)
  if (interaction.type === 'ping') return res.json({ type: 'pong' })
  if (interaction.data?.name === 'ping') return res.json({ type: 'reply', data: { content: 'Pong!' } })
  res.json({ type: 'reply', data: { content: 'Bilinmeyen komut', ephemeral: true } })
})`}</Code>
        </section>

        <section id="oauth2">
          <h2>Duckie ile giriş (OAuth2)</h2>
          <p>Kendi web siten veya uygulaman, kullanıcının izniyle Duckie kimliğini ve seçtiği bilgileri alabilir (Yetkilendirme Kodu akışı, isteğe bağlı PKCE). Portalda <i>OAuth2</i> bölümünden gizli anahtar oluştur ve yönlendirme adreslerini ekle.</p>
          <Table head={['Kapsam', 'Erişim']} rows={[
            ['identify', 'GET /api/oauth2/@me: kimlik, kullanıcı adı, görünen ad, avatar'],
            ['email', '@me yanıtına e-posta ve doğrulama durumu eklenir'],
            ['guilds', 'GET /api/oauth2/@me/guilds: üyesi olduğu sunucular ve oradaki izinleri'],
            ['guilds.members.read', 'GET /api/oauth2/@me/guilds/{sunucu}/member: o sunucudaki takma adı, rolleri, katılma tarihi, zaman aşımı'],
            ['guilds.join', 'Botun, kullanıcıyı kendi sunucularına eklemesi: PUT /api/bot/v1/servers/{sunucu}/members/{kullanıcı} { accessToken }'],
            ['connections', 'GET /api/oauth2/@me/connections: profilinde görünen bağlı hesaplar'],
            ['webhook.incoming', 'Kullanıcı izin ekranında bir sunucu ve kanal seçer; o kanala bir webhook kurulur ve token yanıtında webhook: { id, token, url, channelId, serverId } döner'],
            ['applications.commands', 'Uygulamanın komutlarını kullanabilmek için (bot ile birlikte istenir; yönlendirme adresi gerekmez)'],
            ['role_connections.write', 'Bağlantılı roller için kullanıcının verisini yazma (bkz. Bağlantılı roller)'],
            ['bot', 'Botu sunucuya ekleme (permissions= ile birlikte)'],
          ]} />
          <ol className={styles.steps}>
            <li>Kullanıcıyı yönlendir: <code>{`${BASE}/oauth2/authorize?client_id=ID&response_type=code&scope=identify%20guilds&redirect_uri=ADRES&state=RASTGELE`}</code> (PKCE için <code>code_challenge</code> S256).</li>
            <li>Kullanıcı izin verince <code>redirect_uri?code=…&state=…</code> adresine döner (reddederse <code>error=access_denied</code>). Kod 10 dakika geçerli.</li>
            <li>Kodu sunucundan anahtara çevir: <code>POST /api/oauth2/token</code> (form: <code>grant_type=authorization_code, code, redirect_uri, client_id, client_secret</code>, PKCE'de <code>code_verifier</code>).</li>
            <li>Yanıt: <code>{'{ access_token, token_type: "Bearer", expires_in: 604800, refresh_token, scope }'}</code>. Süre dolunca <code>grant_type=refresh_token</code> ile yenile; eski anahtar geçersiz olur.</li>
            <li>İstekler: <code>Authorization: Bearer ERİŞİM_ANAHTARI</code>. İptal: <code>POST /api/oauth2/token/revoke</code> (form: <code>token, client_id, client_secret</code>).</li>
          </ol>
          <p>Kullanıcı izni Ayarlar &gt; Gizlilik ve Güvenlik &gt; Yetki verdiğin uygulamalar'dan istediği an geri alabilir; o anda tüm anahtarlar geçersiz olur. Kullanıcı izin verdiğinde bota <code>application:authorized</code> gelir.</p>
          <h3>client_credentials (uygulama sahibinin anahtarı)</h3>
          <p>Sunucudan sunucuya çağrılar ve testler için, kullanıcı yönlendirmesi olmadan uygulama sahibinin hesabı adına bir anahtar alınır:</p>
          <Code label="curl">{`curl -X POST ${BASE}/api/oauth2/token \\
  -u "CLIENT_ID:CLIENT_SECRET" \\
  -d "grant_type=client_credentials&scope=identify%20guilds"`}</Code>
          <p>Yanıtta <code>refresh_token</code> yoktur; süre dolunca yeniden iste. Kullanılabilen kapsamlar: <code>identify, email, guilds, connections, applications.commands, role_connections.write</code>.</p>
        </section>

        <section id="bagli-roller">
          <h2>Bağlantılı roller (linked roles)</h2>
          <p>Uygulaman, kullanıcının kendi platformundaki verisini (seviye, abonelik süresi, doğrulanmış mı …) Duckie'ye yazar; sunucu yöneticileri bir rolü bu verilere bağlar ve şartı sağlayan üyeler rolü kendileri alır.</p>
          <ol className={styles.steps}>
            <li>Ölçütleri tanımla: <code>{`PUT ${V1}/applications/@me/role-connections/metadata`}</code> gövde <code>{'[ { key, name, description, type } ]'}</code> (en çok 5). Türler: <code>integer_lte, integer_gte, integer_eq, integer_neq, datetime_lte, datetime_gte, boolean_eq, boolean_neq</code>.</li>
            <li>Kullanıcı <code>role_connections.write</code> kapsamıyla izin verir. Verisini yaz: <code>PUT /api/oauth2/@me/role-connection</code> (Bearer) <code>{'{ platformName, platformUsername, metadata: { seviye: 12, uye_tarihi: "2024-01-01" } }'}</code>. Okumak için GET.</li>
            <li>Sunucu yöneticisi rolü bağlar: <code>PUT /api/servers/{'{sunucu}'}/roles/{'{rol}'}/connection-requirements</code> <code>{'{ requirements: [ { applicationId, key, value } ] }'}</code>. <code>datetime</code> türlerinde <code>value</code> gün sayısıdır (ör. 30 gün önce veya daha eski).</li>
            <li>Üye rolü alır: <code>POST /api/servers/{'{sunucu}'}/roles/{'{rol}'}/claim</code>. Şartlar sağlanmıyorsa 403 <code>ROLE_REQUIREMENTS_NOT_MET</code>.</li>
          </ol>
          <p><code>{`PATCH ${V1}/applications/@me`}</code> ile <code>roleConnectionsVerificationUrl</code> (kullanıcının bağlanmaya başlayacağı https sayfası) ayarlanır.</p>
        </section>

        <section id="magaza">
          <h2>Mağaza ve abonelik</h2>
          <p>Uygulaman içinde ürün satabilirsin; kullanıcılar DuckCoin ile öder ve tutar senin hesabına eklenir. Ürünler portalın <i>Mağaza</i> bölümünden tanımlanır (en çok 50); kullanıcılar Sunucu Ayarları &gt; Uygulama Dizini &gt; Mağaza'dan satın alır.</p>
          <Table head={['Tür', 'Davranış']} rows={[
            ['durable', 'Kalıcı: bir kez alınır, hep sahip olunur.'],
            ['consumable', 'Tüketilebilir: tekrar alınabilir; bot kullanınca consume ile düşer.'],
            ['subscription', 'Abonelik: süre sonunda DuckCoin yeterliyse otomatik yenilenir; kullanıcı iptal edebilir.'],
          ]} />
          <Endpoint method="GET" path={`${V1}/entitlements?userId={kişi}&activeOnly=false`}><p>Kullanıcıların uygulamandaki hakları: <code>{'{ entitlements: [ { id, skuId, userId, type, startsAt, endsAt, consumed, canceledAt, active } ] }'}</code>.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/entitlements/{hak}`}><p>Tek hak.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/entitlements/{hak}/consume`}><p>Tüketilebilir ürünü kullanılmış say. <code>entitlement:update</code> gider.</p></Endpoint>
          <Endpoint method="GET" path={`${V1}/skus`}><p>Uygulamanın ürünleri: <code>{'{ skus: [ { id, name, description, type, price, periodDays, applicationId } ] }'}</code>.</p></Endpoint>
          <Endpoint method="POST" path={`${V1}/entitlements`}><p>Test hakkı: <code>{'{ skuId, ownerId: kullanıcı, ownerType: "user" }'}</code>. DuckCoin alınmaz; hak <code>test: true</code> işaretlidir. Premium özelliklerini satın almadan denemek için.</p></Endpoint>
          <Endpoint method="DELETE" path={`${V1}/entitlements/{hak}`}><p>Test hakkını siler (gerçek haklar silinemez). <code>entitlement:delete</code> gider.</p></Endpoint>
          <p>Mesajda <code>{'{ type: "button", style: "premium", skuId }'}</code> düğmesi kullanıcıya ürünü gösterir ve tek tıkla satın aldırır (bkz. <a href="#bilesenler">Düğmeler</a>). Olaylar: <code>entitlement:create / update / delete</code>. Etkileşim nesnesinde <code>entitlements</code> alanı, kullanıcının uygulamandaki etkin haklarını içerir; premium komutları buna göre aç.</p>
          <p>Ödemeler Duckie'nin sanal parası DuckCoin ile yapılır; gerçek para ile ödeme yoktur.</p>
        </section>

        <section id="gomulu">
          <h2>Gömülü etkinlikler</h2>
          <p>Ses kanalında herkesin birlikte kullandığı bir web uygulaması (oyun, çizim tahtası, izleme odası). Portalın <i>Etkinlik</i> bölümüne https adresini yaz; botun bulunduğu sunuculardaki ses görünümünde "Etkinlik" düğmesinden başlatılır ve kanaldaki herkeste aynı anda açılır.</p>
          <ul className={styles.list}>
            <li>Sayfan şu parametrelerle açılır: <code>instance_id</code> (bu oturumun kimliği; aynı oturumdaki kişileri eşleştirmek için), <code>channel_id</code>, <code>server_id</code>.</li>
            <li><code>{"window.parent.postMessage({ cmd: 'ready', nonce: 1 }, '*')"}</code> → <code>{'{ cmd: "context", instanceId, applicationId, serverId, channelId, user }'}</code> döner.</li>
            <li><code>{"{ cmd: 'authorize', nonce: 2 }"}</code> → <code>{'{ cmd: "authorize", code }'}</code>. Kodu sunucunda <code>/api/oauth2/token</code> ile anahtara çevir (<code>redirect_uri=activity</code>, kapsam <code>identify</code>); böylece kullanıcıyı güvenle tanırsın.</li>
            <li>Bota <code>activity:start</code> ve <code>activity:end</code> olayları gelir.</li>
            <li>Etkinlik bir komut yanıtıyla da başlatılabilir: <code>{'callback { type: "launch_activity" }'}</code>.</li>
          </ul>
          <h3>Duckie Embedded SDK</h3>
          <p>postMessage ayrıntılarıyla uğraşmadan <code>DuckieSDK</code> kullan. npm ile <code>duckie.js/embedded</code>; düz sayfada <a href={`${BASE}/sdk/duckie-embedded.js`}>duckie-embedded.js</a> dosyasını indirip kendi sitende barındır.</p>
          <Code label="index.html">{embeddedExample}</Code>
          <Table head={['Komut', 'Yanıt', 'Ne yapar']} rows={[
            ['sdk.ready()', '{ instanceId, applicationId, serverId, channelId, user }', 'Bağlamı alır'],
            ['sdk.commands.authorize()', '{ code }', 'Kullanıcıyı tanımak için kısa ömürlü identify kodu (sunucunda anahtara çevir)'],
            ['sdk.commands.getParticipants()', '[ { id, username, displayName, avatar, isBot } ]', 'Ses kanalındaki herkes'],
            ['sdk.commands.setActivity({ details, state })', '{ activity }', 'Kullanıcının profilinde "Uygulama oynuyor · ayrıntı" durumu; null ile temizler'],
            ['sdk.commands.getChannel() / getUser()', 'Kanal / kullanıcı', 'Bilgi'],
            ['sdk.commands.openExternalLink(url)', '{ opened }', 'https bağlantısını kullanıcı onayıyla yeni sekmede açar'],
            ['sdk.commands.close()', '-', 'Etkinliği kapatır'],
            ['sdk.subscribe("participantsUpdate", fn)', '-', 'Biri katılınca / ayrılınca güncel katılımcı listesi'],
          ]} />
          <p>Ham postMessage ile de aynı komutlar çalışır: <code>{"window.parent.postMessage({ cmd: 'getParticipants', nonce: 'x' }, '*')"}</code>; yanıt aynı <code>nonce</code> ile gelir, olaylar <code>{"{ cmd: 'event', event, data }"}</code> biçimindedir.</p>
        </section>

        <section id="ses">
          <h2>Ses kanalı (botlar)</h2>
          <p>Botlar, kullanıcılarla aynı ses protokolüyle ses kanalına katılır. Duckie'de ses doğrudan katılımcılar arasında (WebRTC) akar; bu yüzden bot bir WebRTC istemcisi çalıştırır. Node.js'te saf JavaScript <code>werift</code> kütüphanesi önerilir. Müzik botu, ses kaydı ve ses efektleri bu yolla yapılır.</p>
          <Table head={['Adım', 'Uç nokta / olay']} rows={[
            ['1. ICE sunucuları', 'GET /api/voice/ice-servers (Authorization: Bot …)'],
            ['2. Katıl', 'POST /api/voice/servers/{sunucu}/channels/{kanal}/join → { sessionId, members, canSpeak }'],
            ['3. Bağlantı', 'Kanaldaki her üyeyle bir RTCPeerConnection kur. Teklif/yanıt: POST …/signal { targetId, description: { type, sdp } }; ICE adayı: { targetId, candidate: { candidate, sdpMid, sdpMLineIndex } }. Karşıdan gelenler "voice-signal" olayıyla gelir: { channelId, fromId, signal } (voice intent).'],
            ['4. Canlı tut', 'POST …/heartbeat en geç 20 saniyede bir (45 saniye sessiz kalan katılımcı düşer); durum (mute/deafen) için POST …/state'],
            ['5. Ayrıl', 'POST …/leave'],
            ['Kimler seste', 'GET /api/bot/v1/servers/{sunucu}/voice-states'],
          ]} />
          <p>Bot ses kanalında <code>connect</code> ve konuşmak için <code>speak</code> izinlerine tabidir. Bir ses akışını (ör. müzik) Opus olarak WebRTC ses izine verir; kullanıcı sesini almak (kayıt) için karşı tarafların izlerini dinler. Ses kaydı yapan botlar kanaldakilere bunu açıkça bildirmelidir.</p>
          <p><b>Kim teklif başlatır:</b> Kimliği (metin olarak karşılaştırınca) küçük olan taraf teklif (<code>offer</code>) gönderir, diğeri yanıtlar (<code>answer</code>). Katılınca yanıttaki <code>members</code> listesindeki, kimliği seninkinden büyük olanlara teklif gönder; sonradan gelen biri için <code>voice-join</code> olayı gelir. Ayrılan kişi <code>voice-leave</code> ile bildirilir.</p>
          <p>Canlı ses durumu <code>voice:state:update</code> ile gelir (kim katıldı, ayrıldı, sustu, yayın açtı).</p>
          <h3>duckie.js ile</h3>
          <Code label="müzik botu">{`import { joinVoiceChannel, createAudioPlayer, createAudioResource } from 'duckie.js/voice'
// npm install werift  ve sistemde ffmpeg

const connection = await joinVoiceChannel({ client, serverId, channelId })
const player = createAudioPlayer()
connection.subscribe(player)
player.play(createAudioResource('https://ornek.com/sarki.mp3', { volume: 0.5 }))
player.on('idle', () => connection.destroy())
connection.on('audio', (userId, rtp) => { /* gelen Opus RTP paketleri (kayıt) */ })`}</Code>
          <p>Ses doğrudan katılımcılar arasında aktığı için bot kanaldaki her üyeyle ayrı bir bağlantı kurar; çok kalabalık kanallarda bant genişliği ve işlemci kullanımı artar. Duckie'de ses sunucusu (SFU) yoktur.</p>
        </section>

        <section id="artilar">
          <h2>Duckie'ye özgü olanlar</h2>
          <ul className={styles.list}>
            <li>Botlar kanallarda mesaj araması yapabilir (<code>…/messages/search</code>).</li>
            <li>Mesaj sınırı 4.000 karakter; HTML kodu içeren mesajlarda 50.000.</li>
            <li>Dosya yükleme sınırı 40 MB; büyük görsel ve videolar sunucuda sıkıştırılır.</li>
            <li>Etkileşim yanıtları hiçbir hız sınırına takılmaz.</li>
            <li>Herhangi bir Socket.IO istemcisiyle bağlanılır; opcode protokolü öğrenmek gerekmez.</li>
            <li>Hata mesajları Türkçedir ve her hatada hem metin hem sayısal kod bulunur.</li>
            <li>Tek seçenekli komutlarda kısa yazım: <code>/zar 6</code>.</li>
            <li>Uygulama mağazası DuckCoin ile çalışır; satışın tamamı uygulama sahibine geçer.</li>
          </ul>
        </section>

        <section id="ornekler">
          <h2>Tam örnekler</h2>
          <Code label="bot.js (duckie.js): komutlar, alt komut, form, düğme toplayıcı, mesaj, karşılama DM'i">{duckieJsExample}</Code>
          <Code label="duckie.js: Bileşen V2, collector, yönetim, AutoMod, üye isteme, sharding, ses">{duckieJsAdvanced}</Code>
          <Code label="bot.js (kütüphanesiz, Node.js 18+): slash komutu, düğme, form, bağlam menüsü, yanıt">{nodeExample}</Code>
          <Code label="bot.py (Python 3.9+)">{pythonExample}</Code>
          <Code label="curl">{`# Kimliği doğrula
curl -H "Authorization: Bot $DUCKIE_BOT_TOKEN" ${BASE}${V1}/me

# Embed'li mesaj gönder
curl -X POST \\
  -H "Authorization: Bot $DUCKIE_BOT_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"content":"Duyuru","embeds":[{"title":"Bakım","description":"Bu gece 02:00","color":"#f0b232"}]}' \\
  ${BASE}${V1}/servers/SUNUCU/channels/KANAL/messages`}</Code>
        </section>
      </main>
    </div>
    <SiteFooter />
  </div>
}
