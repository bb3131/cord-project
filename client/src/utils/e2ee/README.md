# client/src/utils/e2ee

End-to-end encryption for direct messages, built on WebCrypto only (no extra dependency).
Server side: `server/src/e2ee.js`. Tests: `node --test client/src/utils/e2ee/` (Node 20+).

## Files

- `core.js` – pure crypto (no DOM, IndexedDB or network). Safe to import from Node.
- `index.js` – account identity, public key directory with TOFU pins, sign/verify, seal/open. Stateful.
- `dm.js` – DM message payload format and encrypted attachments, used by the store.

## Account keys

Each account has one identity, shared by all of its devices:

- ECDH P-256 key pair (`dh`) for key agreement,
- ECDSA P-256 key pair (`sign`) for signatures,
- a key `version` (starts at 1, +1 on every reset).

The private keys are wrapped on the client and stored on the server twice:

- `passwordWrap`: PBKDF2-SHA256 (600k iterations, random per-user salt) -> AES-GCM `wrapKey`,
- `recoveryWrap`: 128-bit recovery key -> HKDF-SHA256 -> AES-GCM `wrapKey`.

The AAD binds each blob to `userId`, `version` and `sign`/`dh`. The server never receives an
unwrapped key or a wrapping key. After login the keys are kept in IndexedDB
(`duckie-e2ee-identity`) as non-extractable `CryptoKey`s and cleared on logout.

## API (`import * as e2ee from '../utils/e2ee'`)

| Function | Result |
| --- | --- |
| `getIdentity()` | `Promise<{ userId, keyVersion, signPrivate, dhPrivate, publicBundle: { sign, dh, version } } \| null>`; null while locked |
| `fetchPublicBundle(userId, { force })` | `Promise<{ userId, version, sign, dh, history, changed, verified, pinned } \| null>`; cached 60 s, TOFU-pinned in IndexedDB (`duckie-e2ee-pins`). `changed` is true when the server key differs from the pin |
| `acceptKeyChange(userId)` / `markVerified(userId, bool)` | update the pin |
| `sign(data)` | base64url ECDSA P-256/SHA-256 signature (IEEE P1363) with the account signing key |
| `verify(userId, data, sig, { version })` | `Promise<boolean>` against that user's published key (or a historic version) |
| `sealFor(recipientIds, bytes)` | v1 envelope; the caller's own account is always added as a recipient |
| `open(envelope)` | `{ plaintext, senderId, verified: true }`, or throws `E2eeError` with `code` `LOCKED`, `OLD_KEY`, `NOT_RECIPIENT`, `BAD_SIGNATURE`, `DECRYPT_FAILED` |
| `safetyNumber(userIdA, userIdB)` | 60-digit string, the same for both sides |
| `onKeysChange(callback)` | subscribe; detail `{ type: 'unlocked' \| 'locked' \| 'reset' \| 'pin-changed' \| 'recovery-key', userId }`. Returns an unsubscribe function |
| `unlockWithPassword(password)` | unwraps (or creates on first use) and stores the keys on this device |
| `restoreWithRecoveryKey(text, password)` | after a password reset: unwrap with the recovery key, re-wrap with the password |
| `resetIdentity(password)` | new keys, `version + 1`; old messages become unreadable |
| `changePassword(current, next)` | re-wraps and changes the password in one server call |
| `revealRecoveryKey()` / `regenerateRecoveryKey(password)` | Settings > Şifreli Mesajlar |
| `forgetIdentity(userId)` | logout: deletes this device's keys |

For other features (for example signing DTLS fingerprints in voice calls), use `sign` and
`verify`. The signing key never leaves the `CryptoKey`.

## Envelope v1

```json
{ "v": 1, "sender": "<userId>", "skv": 1, "iv": "<b64url 12B>", "ct": "<b64url>",
  "keys": [{ "to": "<userId>", "kv": 1, "epk": { "kty": "EC", "crv": "P-256", "x": "…", "y": "…" }, "iv": "…", "wk": "<b64url 48B>" }],
  "sig": "<b64url 64B>" }
```

- Each message gets a random 256-bit content key. `ct` is AES-GCM of the payload with
  AAD `duckie-e2ee-msg:v1:<sender>`.
- Each recipient gets an ephemeral ECDH, then HKDF-SHA256 (salt = epk, info = `to:kv`), then an
  AES-GCM wrap of the content key.
- `sig` is ECDSA over the canonical JSON of every other field (see `envelopeSigningBytes`). The
  signature is checked before decryption, so a forged or tampered message is never shown.
- DM payload (`dm.js`): `{ t, g?, a?: [{ id, name, type, size, key, iv }], r?, m? }`. Text, GIF,
  reply preview, mentions and attachment keys all stay inside the envelope.

## Not covered

- Pins are TOFU. Historic keys (`history`) are trusted from the server, except for the pinned version.
- The server can still replay an older, validly signed envelope as an edit of the same message.
