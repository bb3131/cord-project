export function normalizeVoiceServerIds(serverIds) {
  if (!Array.isArray(serverIds)) return []
  return [...new Set(serverIds
    .filter(id => (typeof id === 'string' && id.trim()) || (typeof id === 'number' && Number.isSafeInteger(id)))
    .map(id => String(id).trim())
    .filter(Boolean))]
}
