export function resolveMentionIds(content, users = []) {
  const byUsername = new Map(users.filter(user => user?.username && user?.id).map(user => [user.username.toLocaleLowerCase(), user.id]))
  const ids = new Set()
  for (const match of String(content || '').matchAll(/@([\p{L}\p{N}_.-]+)/gu)) {
    const id = byUsername.get(match[1].toLocaleLowerCase())
    if (id) ids.add(id)
  }
  return [...ids]
}

export function unreadMentionCount(messages = [], userId, readAt = 0) {
  if (!userId) return 0
  return messages.filter(message => message.author?.id !== userId && (message.mentionIds || []).includes(userId) && (new Date(message.timestamp).getTime() || 0) > readAt).length
}

export function unreadDirectMessageCount(messages = [], userId, readAt = 0) {
  if (!userId) return 0
  return messages.filter(message => message.author?.id !== userId && (new Date(message.timestamp).getTime() || 0) > readAt).length
}
