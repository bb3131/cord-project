// Sabitler: Gateway intent'leri, olay adları, izinler, bileşen ve stil adları

export const Intents = Object.freeze({
  Servers: 'servers', Members: 'members', Messages: 'messages', MessageContent: 'messageContent', Reactions: 'reactions', Typing: 'typing',
  Presence: 'presence', Voice: 'voice', ScheduledEvents: 'scheduledEvents', DirectMessages: 'directMessages', DirectMessageReactions: 'directMessageReactions',
  Invites: 'invites', Webhooks: 'webhooks', AuditLog: 'auditLog', AutoModerationConfiguration: 'autoModerationConfiguration',
  AutoModerationExecution: 'autoModerationExecution', Integrations: 'integrations', Expressions: 'expressions',
})
export const AllIntents = Object.values(Intents)
// Mesaj içeriği hariç her şey (Portal'da mesaj içeriği izni kapalıysa bunu kullan)
export const DefaultIntents = AllIntents.filter(intent => intent !== Intents.MessageContent)

// duckie.js olay adları → Duckie Gateway olay adları
export const Events = Object.freeze({
  Ready: 'ready', Resumed: 'resumed', Error: 'error', Debug: 'debug', Disconnect: 'disconnect', RateLimited: 'rateLimited',
  MessageCreate: 'messageCreate', MessageUpdate: 'messageUpdate', MessageDelete: 'messageDelete', MessageBulkDelete: 'messageDeleteBulk',
  MessageReactionAdd: 'messageReactionAdd', MessageReactionRemove: 'messageReactionRemove', MessageReactionRemoveAll: 'messageReactionRemoveAll', MessageReactionRemoveEmoji: 'messageReactionRemoveEmoji',
  InteractionCreate: 'interactionCreate', TypingStart: 'typingStart', PresenceUpdate: 'presenceUpdate', VoiceStateUpdate: 'voiceStateUpdate', VoiceSignal: 'voiceSignal',
  ServerCreate: 'serverCreate', ServerUpdate: 'serverUpdate', ServerDelete: 'serverDelete',
  ChannelCreate: 'channelCreate', ChannelUpdate: 'channelUpdate', ChannelDelete: 'channelDelete',
  ThreadCreate: 'threadCreate', ThreadUpdate: 'threadUpdate', ThreadDelete: 'threadDelete', ThreadMembersUpdate: 'threadMembersUpdate',
  RoleCreate: 'roleCreate', RoleUpdate: 'roleUpdate', RoleDelete: 'roleDelete',
  MemberAdd: 'serverMemberAdd', MemberUpdate: 'serverMemberUpdate', MemberRemove: 'serverMemberRemove', MembersChunk: 'serverMembersChunk',
  BanAdd: 'serverBanAdd', BanRemove: 'serverBanRemove',
  InviteCreate: 'inviteCreate', InviteDelete: 'inviteDelete', WebhooksUpdate: 'webhooksUpdate', AuditLogEntryCreate: 'auditLogEntryCreate',
  AutoModerationRuleCreate: 'autoModerationRuleCreate', AutoModerationRuleUpdate: 'autoModerationRuleUpdate', AutoModerationRuleDelete: 'autoModerationRuleDelete', AutoModerationActionExecution: 'autoModerationActionExecution',
  StageInstanceCreate: 'stageInstanceCreate', StageInstanceUpdate: 'stageInstanceUpdate', StageInstanceDelete: 'stageInstanceDelete',
  EmojiCreate: 'emojiCreate', EmojiUpdate: 'emojiUpdate', EmojiDelete: 'emojiDelete', StickerCreate: 'stickerCreate', StickerUpdate: 'stickerUpdate', StickerDelete: 'stickerDelete',
  SoundboardSoundCreate: 'soundboardSoundCreate', SoundboardSoundUpdate: 'soundboardSoundUpdate', SoundboardSoundDelete: 'soundboardSoundDelete',
  ScheduledEventCreate: 'scheduledEventCreate', ScheduledEventUpdate: 'scheduledEventUpdate', ScheduledEventDelete: 'scheduledEventDelete',
  PollVote: 'pollVote', EntitlementCreate: 'entitlementCreate', EntitlementUpdate: 'entitlementUpdate', EntitlementDelete: 'entitlementDelete',
  ActivityStart: 'activityStart', ActivityEnd: 'activityEnd', ApplicationAuthorized: 'applicationAuthorized', ApplicationDeauthorized: 'applicationDeauthorized',
  CommandsChanged: 'commandsChanged',
})

// Gateway olayı → [duckie.js olayı, yük dönüştürücü anahtarı]
export const GATEWAY_EVENTS = {
  'message:new': Events.MessageCreate, 'message:update': Events.MessageUpdate, 'message:delete': Events.MessageDelete, 'message:delete-bulk': Events.MessageBulkDelete,
  'message:reaction:add': Events.MessageReactionAdd, 'message:reaction:remove': Events.MessageReactionRemove, 'message:reaction:remove-all': Events.MessageReactionRemoveAll, 'message:reaction:remove-emoji': Events.MessageReactionRemoveEmoji,
  'interaction:create': Events.InteractionCreate, 'channel:typing': Events.TypingStart, 'presence:updated': Events.PresenceUpdate, 'voice:state:update': Events.VoiceStateUpdate, 'voice-signal': Events.VoiceSignal,
  'server:create': Events.ServerCreate, 'server:update': Events.ServerUpdate, 'server:delete': Events.ServerDelete,
  'channel:create': Events.ChannelCreate, 'channel:update': Events.ChannelUpdate, 'channel:delete': Events.ChannelDelete,
  'thread:create': Events.ThreadCreate, 'thread:update': Events.ThreadUpdate, 'thread:delete': Events.ThreadDelete, 'thread:members:update': Events.ThreadMembersUpdate,
  'role:create': Events.RoleCreate, 'role:update': Events.RoleUpdate, 'role:delete': Events.RoleDelete,
  'member:add': Events.MemberAdd, 'member:update': Events.MemberUpdate, 'member:remove': Events.MemberRemove, 'members:chunk': Events.MembersChunk,
  'ban:add': Events.BanAdd, 'ban:remove': Events.BanRemove,
  'invite:create': Events.InviteCreate, 'invite:delete': Events.InviteDelete, 'webhook:update': Events.WebhooksUpdate, 'audit-log:entry': Events.AuditLogEntryCreate,
  'automod:rule:create': Events.AutoModerationRuleCreate, 'automod:rule:update': Events.AutoModerationRuleUpdate, 'automod:rule:delete': Events.AutoModerationRuleDelete, 'automod:action': Events.AutoModerationActionExecution,
  'stage-instance:create': Events.StageInstanceCreate, 'stage-instance:update': Events.StageInstanceUpdate, 'stage-instance:delete': Events.StageInstanceDelete,
  'emoji:create': Events.EmojiCreate, 'emoji:update': Events.EmojiUpdate, 'emoji:delete': Events.EmojiDelete,
  'sticker:create': Events.StickerCreate, 'sticker:update': Events.StickerUpdate, 'sticker:delete': Events.StickerDelete,
  'soundboard:sound:create': Events.SoundboardSoundCreate, 'soundboard:sound:update': Events.SoundboardSoundUpdate, 'soundboard:sound:delete': Events.SoundboardSoundDelete,
  'scheduled-event:create': Events.ScheduledEventCreate, 'scheduled-event:update': Events.ScheduledEventUpdate, 'scheduled-event:delete': Events.ScheduledEventDelete,
  'poll:vote': Events.PollVote, 'entitlement:create': Events.EntitlementCreate, 'entitlement:update': Events.EntitlementUpdate, 'entitlement:delete': Events.EntitlementDelete,
  'activity:start': Events.ActivityStart, 'activity:end': Events.ActivityEnd, 'application:authorized': Events.ApplicationAuthorized, 'application:deauthorized': Events.ApplicationDeauthorized,
  'commands:changed': Events.CommandsChanged,
}

export const Permissions = Object.freeze({
  ViewChannels: 'viewChannels', SendMessages: 'sendMessages', ManageChannels: 'manageChannels', ManageRoles: 'manageRoles', ManageMessages: 'manageMessages',
  Connect: 'connect', Speak: 'speak', ManageServer: 'manageServer', CreateInvites: 'createInvites', AttachFiles: 'attachFiles', Administrator: 'administrator',
  KickMembers: 'kickMembers', BanMembers: 'banMembers', ModerateMembers: 'moderateMembers', MentionEveryone: 'mentionEveryone', AddReactions: 'addReactions',
  ReadMessageHistory: 'readMessageHistory', EmbedLinks: 'embedLinks', UseApplicationCommands: 'useApplicationCommands', ManageWebhooks: 'manageWebhooks',
  ViewAuditLog: 'viewAuditLog', ManageNicknames: 'manageNicknames', ChangeNickname: 'changeNickname', PinMessages: 'pinMessages', ManageExpressions: 'manageExpressions',
  MuteMembers: 'muteMembers', DeafenMembers: 'deafenMembers', MoveMembers: 'moveMembers', Video: 'video', PrioritySpeaker: 'prioritySpeaker', CreatePolls: 'createPolls',
  CreatePublicThreads: 'createPublicThreads', CreatePrivateThreads: 'createPrivateThreads', SendMessagesInThreads: 'sendMessagesInThreads', ManageThreads: 'manageThreads',
  ManageEvents: 'manageEvents', SendTtsMessages: 'sendTtsMessages', SendVoiceMessages: 'sendVoiceMessages', UseExternalApps: 'useExternalApps', UseExternalEmojis: 'useExternalEmojis',
  UseSoundboard: 'useSoundboard', UseEmbeddedActivities: 'useEmbeddedActivities', RequestToSpeak: 'requestToSpeak',
})

export const ActivityType = Object.freeze({ Playing: 'playing', Streaming: 'streaming', Listening: 'listening', Watching: 'watching', Competing: 'competing', Custom: 'custom' })
export const PresenceStatus = Object.freeze({ Online: 'online', Idle: 'idle', DoNotDisturb: 'dnd', Invisible: 'invisible' })
export const ButtonStyle = Object.freeze({ Primary: 'primary', Secondary: 'secondary', Success: 'success', Danger: 'danger', Link: 'link', Premium: 'premium' })
export const TextInputStyle = Object.freeze({ Short: 'short', Paragraph: 'paragraph' })
export const ComponentType = Object.freeze({
  ActionRow: 'row', Button: 'button', StringSelect: 'select', UserSelect: 'user_select', RoleSelect: 'role_select', ChannelSelect: 'channel_select', MentionableSelect: 'mentionable_select',
  TextInput: 'text_input', Container: 'container', Section: 'section', TextDisplay: 'text_display', Thumbnail: 'thumbnail', MediaGallery: 'media_gallery', File: 'file', Separator: 'separator',
})
export const ApplicationCommandType = Object.freeze({ ChatInput: 'chat', User: 'user', Message: 'message' })
export const ApplicationCommandOptionType = Object.freeze({
  Subcommand: 'subcommand', SubcommandGroup: 'subcommand_group', String: 'string', Integer: 'integer', Number: 'number', Boolean: 'boolean',
  User: 'user', Channel: 'channel', Role: 'role', Mentionable: 'mentionable', Attachment: 'attachment',
})
export const InteractionContextType = Object.freeze({ Server: 'server', BotDM: 'bot_dm', PrivateChannel: 'private_channel' })
export const ApplicationIntegrationType = Object.freeze({ Server: 'server', User: 'user' })
export const ChannelType = Object.freeze({ Text: 'text', Voice: 'voice', Announcements: 'announcements', Forum: 'forum', Stage: 'stage', Thread: 'thread', DM: 'dm' })
export const MessageFlags = Object.freeze({ ComponentsV2: 'componentsV2', SuppressEmbeds: 'suppressEmbeds', SuppressNotifications: 'suppressNotifications', Ephemeral: 'ephemeral' })
export const AutoModerationTriggerType = Object.freeze({ Keyword: 'keyword', Spam: 'spam', KeywordPreset: 'keyword_preset', MentionSpam: 'mention_spam' })
export const AutoModerationActionType = Object.freeze({ BlockMessage: 'block_message', SendAlertMessage: 'send_alert_message', Timeout: 'timeout' })
