// Kozmetik medyası (dekorasyon, efekt, isim plakası) tarayıcıya düz dosya olarak verilmez:
// istemci her istekte rastgele bir anahtar gönderir, sunucu içeriği bu anahtarla XOR'layıp
// application/octet-stream olarak döner. Ağ sekmesindeki yanıt doğrudan açılamaz ve adres
// yeni sekmede ya da başka sitede kullanılamaz. Uygulama içeriği çözüp tuvale (canvas) çizer.
// shortcut: XOR şifreleme değil gizlemedir; kararlı biri istemci kodunu okuyarak çözebilir.
export function sendProtectedMedia(req, res, content) {
  const key = String(req.headers['x-duckie-key'] || '')
  if (!/^[a-f0-9]{64}$/.test(key)) return res.status(404).end()
  const keyBytes = Buffer.from(key, 'hex')
  const output = Buffer.allocUnsafe(content.length)
  for (let index = 0; index < content.length; index++) output[index] = content[index] ^ keyBytes[index & 31]
  res.set('Content-Type', 'application/octet-stream')
  res.set('Cache-Control', 'no-store')
  res.set('X-Content-Type-Options', 'nosniff')
  res.send(output)
}
