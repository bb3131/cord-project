import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

// Testler için "cihaz": anahtar çifti üretir ve istekleri istemciyle aynı biçimde imzalar.
export function createTestDevice() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' })
  const publicJwk = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }
  const proof = (method, path, token) => {
    const time = Date.now()
    const nonce = randomBytes(18).toString('base64url')
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const data = Buffer.from(`${method.toUpperCase()}\n${path}\n${time}\n${nonce}\n${tokenHash}`)
    const signature = sign('sha256', data, { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
    return { time: String(time), nonce, signature }
  }
  return {
    publicJwk,
    proof,
    headers(method, path, token) {
      const value = proof(method, path, token)
      return { Authorization: `Bearer ${token}`, 'x-duckie-proof': value.signature, 'x-duckie-proof-time': value.time, 'x-duckie-proof-nonce': value.nonce }
    },
    socketAuth(token) {
      const value = proof('SOCKET', '/socket.io', token)
      return { token, proofTime: value.time, proofNonce: value.nonce, proof: value.signature }
    },
  }
}
