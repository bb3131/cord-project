// Passkey (WebAuthn) yardımcıları: sunucunun base64url seçeneklerini tarayıcı API'sine çevirir
// ve sonucu JSON olarak geri paketler. Sunucu tarafı: server/src/webauthn.js, auth.js
const toBytes = value => Uint8Array.from(atob(String(value).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(value).length / 4) * 4, '=')), character => character.charCodeAt(0))
const toBase64Url = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export const passkeysSupported = () => typeof window !== 'undefined' && Boolean(window.PublicKeyCredential && navigator.credentials?.create)

export async function createPasskey(publicKey) {
  const credential = await navigator.credentials.create({ publicKey: {
    ...publicKey,
    challenge: toBytes(publicKey.challenge),
    user: { ...publicKey.user, id: toBytes(publicKey.user.id) },
    excludeCredentials: (publicKey.excludeCredentials || []).map(item => ({ ...item, id: toBytes(item.id) })),
  } })
  return { id: credential.id, rawId: toBase64Url(credential.rawId), type: credential.type, response: { clientDataJSON: toBase64Url(credential.response.clientDataJSON), attestationObject: toBase64Url(credential.response.attestationObject) } }
}

export async function getPasskey(publicKey) {
  const credential = await navigator.credentials.get({ publicKey: {
    ...publicKey,
    challenge: toBytes(publicKey.challenge),
    allowCredentials: (publicKey.allowCredentials || []).map(item => ({ ...item, id: toBytes(item.id) })),
  } })
  return { id: credential.id, rawId: toBase64Url(credential.rawId), type: credential.type, response: { clientDataJSON: toBase64Url(credential.response.clientDataJSON), authenticatorData: toBase64Url(credential.response.authenticatorData), signature: toBase64Url(credential.response.signature) } }
}

export const passkeyErrorMessage = error => error?.name === 'NotAllowedError' ? 'Passkey işlemi iptal edildi veya süresi doldu.' : error?.name === 'InvalidStateError' ? 'Bu cihazdaki passkey zaten kayıtlı.' : error?.message || 'Passkey işlemi tamamlanamadı.'
