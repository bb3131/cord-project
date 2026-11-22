# client/src/utils/e2ee

End-to-end encryption for direct messages, built on WebCrypto only (no extra dependency).
Server side: `server/src/e2ee.js`. Tests: `node --test "client/src/utils/e2ee/*.test.mjs"` (Node 20+).

## Files

- `core.js` – pure crypto (no DOM, IndexedDB or network). Safe to import from Node.
- `index.js` – account identity, public key directory with TOFU pins, sign/verify, seal/open. Stateful.
- `dm.js` – DM message payload format and encrypted attachments, used by the store.
- `rtcAuth.js`, `frame.js` – pure: signed DTLS fingerprints and media frame encryption (see "Voice and video").
- `media.js`, `mediaWorker.js` – voice/video glue used by `components/Voice/voiceEngine.js`, and the frame worker.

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

## DM policy and pending recipients

- If EITHER participant has keys, every new DM must be an envelope. The server rejects plaintext with
  `409 E2EE_REQUIRED` (also third-party OAuth `POST /v1/dms/:id/messages`: `409 e2ee_required`). Bot DMs stay plaintext.
  Plaintext is accepted only when neither side has ever created keys.
- The sender must have keys (`E2EE_NO_KEYS` otherwise). A locked client never sends plaintext: `shouldEncryptFor`
  throws `LOCKED` and the DM screen shows the inline unlock card.
- Peer without keys: the envelope is sealed to the sender only and stored with `pendingRecipients: [peerId]`.
  The recipient sees "Bu şifreli mesaj, gönderen tekrar çevrimiçi olduğunda açılacak" once it has keys.
- First key setup (`PUT /users/@me/e2ee` with no previous keys) emits `e2ee:keys-ready { userId }` to the
  user's DM partners. The sender's client (`resealPendingDirectMessages` in `dm.js`, run on `keys-ready`, on
  unlock and on app start while unlocked) verifies its own signature, unwraps the content key from its own
  entry, wraps it for the new recipient (`core.addEnvelopeRecipients`) and re-signs.
- `POST /users/@me/dms/:userId/messages/:messageId/recipients { e2ee }`: only the message author; `v`, `skv`,
  `iv`, `ct` and every existing `keys` entry must be unchanged; added entries only for users in
  `pendingRecipients` who now have keys, at their current version; `skv` must be the sender's current version;
  the new `sig` is verified on the server against the sender's published signing key. Not marked as edited.

| Function | Result |
| --- | --- |
| `sealFor(ids, bytes, { allowPending: true })` | skips recipients without keys instead of throwing `NO_KEYS` |
| `addRecipients(envelope, ids)` | re-sealed envelope for ids that now have (TOFU-unchanged) keys, or null |
| `refreshPeer(userId)` / `isKnownBot(userId)` | drop cached bundles after `keys-ready` / the server said this id is a bot |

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

## Voice and video (`media.js`)

Voice, camera and screen share are a P2P mesh, so DTLS-SRTP already encrypts media between peers. Two layers
are added on top:

1. **Signed DTLS.** Every offer/answer carries `auth = { v: 1, fp, ts, nonce, fe, kv, sig }`. `sig` is the
   sender's account ECDSA signature over `["duckie-rtc-auth", 1, type, from, to, room, fp, ts, nonce, fe, kv]`,
   where `fp` is the sorted list of `a=fingerprint` lines in the SDP and `room` is the voice room key or
   `dm:<callId>`. The receiver checks the signature against the TOFU-pinned key (`verifyPinned`), the
   fingerprints in the SDP it applies, a 10 minute clock window and nonce reuse. On failure (or an unconfirmed
   key change, or a peer that signed earlier in the call and stops signing) it does not connect to that peer.
   A peer that never signs (old client, locked keys) is connected and shown as "Doğrulanmadı".
2. **Frame encryption** (`fe` both sides, signed, so the server cannot strip it alone). Each sender has an
   AES-GCM-128 key with an epoch, sealed with `sealFor` to each verified peer and sent as signal
   `{ mediaKey: envelope }`. The key rotates when someone joins or leaves a server voice channel and is used
   1 s later; receivers keep the previous key for 10 s. Frames are transformed in one worker
   (`RTCRtpScriptTransform`, else `createEncodedStreams`). Formats are documented at the top of `frame.js`:
   Opus fully encrypted; VP8 keeps 10/3 header bytes clear; H.264 keeps start codes, NAL headers, the slice
   header up to `pic_parameter_set_id` and SPS/PPS clear, escapes the ciphertext with emulation prevention
   bytes and ends every encrypted NAL with 0x80. VP9/AV1 are not offered while frame encryption is on.

States per peer (`mediaSecurity()`): `verified` (signed + safety number marked), `encrypted` (signed, TOFU),
`plain` (no signature), `mitm` (refused), `pending`. Debug: `localStorage['duckie:debug-e2ee']` exposes
`window.__duckieMediaE2ee`; `duckie:frame-e2ee = off` disables frame encryption, `duckie:e2ee-transform =
legacy` forces `createEncodedStreams`. e2e: `node e2e/run.mjs --media-e2ee`.

## Not covered

- Pins are TOFU. Historic keys (`history`) are trusted from the server, except for the pinned version.
- The server can still replay an older, validly signed envelope as an edit of the same message.
- Voice: the server sees who talks to whom and when (signaling metadata), and can block calls or strip
  signatures from never-signing peers (they show as "Doğrulanmadı"). TURN relays see only SRTP packets.
  Group keys are per-sender keys sealed with account keys, not MLS: no group-wide transcript agreement.
