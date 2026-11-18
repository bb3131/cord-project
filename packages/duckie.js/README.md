# duckie.js

Duckie Bot API için resmi Node.js kütüphanesi. Gateway bağlantısı (yeniden bağlanma ve kaçan olayları geri alma), hız sınırı kuyruğu, önbellek, builder'lar, collector'lar, sharding ve ses bağlantısı hazır gelir.

Tam belge: https://duckie.com.tr/developers#duckie-js

## Kurulum

```bash
npm install https://duckie.com.tr/sdk/duckie.js-1.0.0.tgz
```

Node.js 18 veya üstü gerekir. Ses için ayrıca `npm install werift` ve sistemde `ffmpeg` gerekir.

## İlk bot

```js
import { Client, Events, Intents, SlashCommandBuilder } from 'duckie.js'

const client = new Client({ intents: [Intents.Servers, Intents.Messages, Intents.MessageContent] })

client.once(Events.Ready, async () => {
  console.log(`${client.user.displayName} hazır, ${client.servers.size} sunucuda`)
  await client.application.commands.set([
    new SlashCommandBuilder().setName('ping').setDescription('Gecikmeyi ölçer'),
  ])
  await client.user.setActivity('Duckie', { type: 'playing' })
})

client.on(Events.InteractionCreate, async interaction => {
  if (interaction.isChatInputCommand() && interaction.commandName === 'ping') {
    await interaction.reply({ content: 'Pong!', ephemeral: true })
  }
})

client.on(Events.MessageCreate, message => {
  if (!message.author.bot && message.content === '!merhaba') message.reply(`Merhaba ${message.author.displayName}!`)
})

client.login(process.env.DUCKIE_BOT_TOKEN)
```

## İçindekiler

- `Client`: Gateway, önbellek (`client.servers`, `client.channels`, `client.users`), olaylar
- `REST`: doğrudan API çağrıları, kova bazlı hız sınırı, `DuckieAPIError`
- Builder'lar: `SlashCommandBuilder`, `ContextMenuCommandBuilder`, `EmbedBuilder`, `ActionRowBuilder`, `ButtonBuilder`, seçim menüleri, `ModalBuilder`, `TextInputBuilder`, Bileşen V2 (`ContainerBuilder`, `SectionBuilder`, `TextDisplayBuilder`, `MediaGalleryBuilder`, `SeparatorBuilder`, `FileBuilder`, `ThumbnailBuilder`), `PollBuilder`, `AutoModerationRuleBuilder`, `AttachmentBuilder`
- Collector'lar: `channel.createMessageCollector`, `channel.awaitMessages`, `message.createMessageComponentCollector`, `message.awaitMessageComponent`, `interaction.awaitModalSubmit`
- `ShardingManager` ve `ShardClientUtil` (`duckie.js/sharding`)
- Ses: `joinVoiceChannel`, `createAudioPlayer`, `createAudioResource` (`duckie.js/voice`)
- Gömülü etkinlik SDK'sı: `DuckieSDK` (`duckie.js/embedded`, tarayıcıda)

## Lisans

MIT
