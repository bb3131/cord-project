// Mesaj uzunluk sınırı: normal mesajlar 4000, HTML kodu içeren mesajlar 50.000 karakter.
// HTML algılama istemcideki kod bloğu algılamasıyla aynıdır (client/src/utils/messageLimits.js).
export const MESSAGE_MAX_LENGTH = 4_000
export const HTML_MESSAGE_MAX_LENGTH = 50_000

const HTML_FENCE = /```(?:html?|htm)\b[\s\S]*?```/i
const HTML_TAG = /<(html|head|body|div|span|style|script|p|h[1-6]|button|section|main|canvas|svg|table|ul|img|a|form|input)\b[^>]*>/i

export function isHtmlMessage(content) {
  const text = String(content || '').trim()
  if (HTML_FENCE.test(text)) return true
  if (!text.startsWith('<')) return false
  return /^<!doctype html/i.test(text) || (HTML_TAG.test(text) && /<\/[a-z][\w-]*>|\/>/i.test(text))
}

export function messageLengthLimit(content) {
  return isHtmlMessage(content) ? HTML_MESSAGE_MAX_LENGTH : MESSAGE_MAX_LENGTH
}

// Hata varsa Türkçe açıklama döndürür, yoksa null
export function messageLengthError(content) {
  const limit = messageLengthLimit(content)
  if (String(content || '').length <= limit) return null
  return limit === HTML_MESSAGE_MAX_LENGTH
    ? `HTML kodu içeren mesaj ${HTML_MESSAGE_MAX_LENGTH.toLocaleString('tr-TR')} karakterden uzun olamaz.`
    : `Mesaj ${MESSAGE_MAX_LENGTH.toLocaleString('tr-TR')} karakterden uzun olamaz. HTML kodu için sınır ${HTML_MESSAGE_MAX_LENGTH.toLocaleString('tr-TR')} karakterdir.`
}
