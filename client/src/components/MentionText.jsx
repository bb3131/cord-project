export default function MentionText({ content, users = [], mentionIds = [] }) {
  const ids = new Set(mentionIds)
  const byUsername = new Map(users.filter(user => user?.username).map(user => [user.username.toLocaleLowerCase(), user.id]))
  const parts = []
  const pattern = /@([\p{L}\p{N}_.-]+)/gu
  let cursor = 0
  for (const match of String(content || '').matchAll(pattern)) {
    if (match.index > cursor) parts.push(content.slice(cursor, match.index))
    const userId = byUsername.get(match[1].toLocaleLowerCase())
    parts.push(userId && ids.has(userId)
      ? <span key={`${match.index}-${userId}`} style={{ padding: '0 2px', borderRadius: 3, background: 'rgba(116,126,255,.22)', color: '#c7c9ff', fontWeight: 650 }}>{match[0]}</span>
      : match[0])
    cursor = match.index + match[0].length
  }
  if (cursor < content.length) parts.push(content.slice(cursor))
  return parts
}
