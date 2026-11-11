# Duckie Voice Protocol v4 (current)

> **Status:** This section describes the voice system that is implemented today (checked against `server/src/voiceRooms.js`, `server/src/index.js` and `client/src/components/Voice/voiceEngine.js`). The v3 contract further down is kept for history only; it is **not** implemented. LiveKit is not used. See [LIVEKIT-VOICE.md](LIVEKIT-VOICE.md) for the archived LiveKit plan.

The voice system was ported from Aven. Media is a WebRTC **mesh**: each pair of participants has its own `RTCPeerConnection`, and audio/video flows between browsers. The server never relays media. It keeps room membership, checks permissions, validates and forwards SDP/ICE signals, and hands out STUN/TURN settings.

`GET /api/health` reports `voiceProtocolVersion: 4`, `voiceBackend: "duckie-webrtc"` and a boolean `turnAvailable`.

## Rooms and membership

- Server voice channel room key: `voice:<serverId>:<channelId>`.
- Direct call room key: `voice:dm:<pair>`, where `<pair>` is the two user IDs sorted and joined with `-`.
- A user can be in only one room at a time. Joining a room removes the user from any other room and ends their active DM call.
- Each join creates a new random `sessionId`. Each room change increments the room `revision`.
- Membership lives in process memory (`VoiceRooms` class). It assumes one server process; several API instances would need shared storage and Socket.IO coordination first.

## REST endpoints (all require authentication)

Client → server traffic for voice goes over REST, not Socket.IO.

Server voice channel, under `/api/voice/servers/:serverId/channels/:channelId`:

| Method and path | Purpose |
|---|---|
| `POST …/join` | Body: `muted`, `deafened`, `streamPreviewEnabled`. Returns `channelId` (the room key), `sessionId`, `canSpeak`, `peers` and `self`. |
| `POST …/heartbeat` | Keeps membership alive. Returns 409 `VOICE_MEMBERSHIP_REQUIRED` when the user is no longer in the room. |
| `POST …/state` | Body: `speaking` and `streaming` (booleans, required), `streamId` (required while streaming, max 128 chars), optional `muted`, `deafened`, `cameraOn`, `streamPreviewEnabled`. |
| `POST …/signal` | Body: `targetId` plus either `description` (`offer`/`answer`, SDP up to 100,000 chars) or `candidate` (up to 4096 chars). Sending both is rejected; an empty candidate is ignored. |
| `POST …/leave` | Optional body `sessionId`. Only the matching session is removed, so a late leave cannot drop a newer session. |
| `GET …/members` | Current public member list. |

Other endpoints:

| Method and path | Purpose |
|---|---|
| `POST /api/voice/leave` | Leaves whatever room the user is in and ends their DM call. |
| `POST /api/dm-calls` | Body `targetId`. Starts a ringing call. |
| `POST /api/dm-calls/:id/{accept,reject,end,heartbeat,state,signal}` | Call lifecycle; `state` and `signal` use the same bodies as the channel endpoints. |
| `GET /api/rtc-config` | Returns `{ iceServers, turnAvailable }`. The client uses this one. |
| `GET /api/voice/ice-servers` | Same response as `/api/rtc-config`. |

Errors return the HTTP status with `{ code, message }`, for example `VOICE_CHANNEL_NOT_FOUND`, `VOICE_PERMISSION_DENIED`, `VOICE_PEER_NOT_FOUND`, `DM_CALL_BUSY`, `DM_CALL_NOT_FRIENDS`, `DM_CALL_OFFLINE`.

## Permissions

- Join, heartbeat, state, signal and members require that the user is a member of the server, the channel exists with type `voice`, and the user can view it.
- Joining requires the `connect` permission; the server owner always passes.
- `canSpeak` is true for the owner or when the user has `speak`. Without it, `state` with `speaking: true` and any SDP that sends audio are rejected with 403.
- DM calls need both users to be friends, neither to block the other, and the target to be online. Users already in a call get `DM_CALL_BUSY`.

## Server → client events (Socket.IO)

Per-user events go to the `user:<userId>` Socket.IO room and use Aven's dash-style names:

| Event | Payload |
|---|---|
| `voice-join` | `{ channelId, participant }`, sent to existing members when someone joins. |
| `voice-state` | `{ channelId, userId, speaking, streaming, streamId, muted, deafened, cameraOn, streamPreviewEnabled }`. |
| `voice-signal` | `{ channelId, fromId, signal }`. |
| `voice-leave` | `{ channelId, userId }`. Extra fields: `rejoin: true` when the user rejoined, `self: true` with `reason` and `sessionId` for the leaving user, `closed: true` when the room is closed. |
| `dm-call-incoming` | `{ callId, channelId, from }`. |
| `dm-call-accepted` | `{ callId, channelId, peer }`. |
| `dm-call-rejected` / `dm-call-ended` | `{ callId, channelId, reason, by }`. |
| `dm-call-signal` | `{ callId, fromId, signal }`. |
| `dm-call-state` | `{ callId, userId, speaking, streaming, streamId, cameraOn, muted, deafened }`. |

Presence events for sidebars and friend lists:

- `voice:server-state`: room snapshot `{ room, revision, members }` sent to the `server:<serverId>` room and to other online members of that server.
- `voice:presence:joined`, `voice:presence:updated`, `voice:presence:left`, and `voice:presence:sync` (reply to the client's `voice:presence:request`).

## Timers and cleanup

- The client sends a heartbeat every 15 seconds.
- The server sweeps every 15 seconds. A user whose Socket.IO connection is closed is removed after 45 seconds without a heartbeat. A user whose socket is still open is removed only after 150 seconds without a heartbeat or signal, so background tabs with slowed timers are not dropped.
- A DM call that rings for 45 seconds ends as `missed`. An active call ends as `connection-lost` when either side is silent for 45 seconds.

## Media (client)

- One `RTCPeerConnection` per remote participant, using perfect negotiation; the `polite` side is chosen by comparing user IDs.
- On a disconnected connection the client tries `restartIce()`, then recreates the peer after a delay.
- Screen share and camera are carried on the same peer connections.

## ICE, STUN and TURN

- STUN defaults: `stun.l.google.com:19302`, `stun.cloudflare.com:3478`, `stun1.l.google.com:19302`; override with `STUN_SERVERS`.
- TURN is added when `TURN_URLS` is set together with either `TURN_SECRET` (coturn `use-auth-secret`: per-user HMAC-SHA1 credentials valid for 6 hours) or `TURN_USERNAME` + `TURN_CREDENTIAL`.
- Without TURN, the server logs a warning at startup. Users behind different NATs or CGNAT may then not hear each other.

## Known limits

- Mesh media is only suitable for small rooms; bandwidth and CPU grow with every extra participant.
- Single-process, in-memory membership.
- Passing tests and builds do not replace a real two-device audio test across separate networks.

---

# Archived: Duckie Voice Protocol v3 (not implemented)

> Kept for history. None of the Socket.IO events below (`voice:join`, `voice:state`, `voice:sync`, `voice:leave`, `voice:update`, `voice:peer-updated`, `voice:signal`) exist in the current code, there is no LiveKit backend, and the 180-second reconnect grace window was replaced by the heartbeat rules above. Only the `voice:presence:*` events and the `/api/voice/ice-servers` endpoint survived, with the behaviour described in v4.

This document records the Socket.IO and WebRTC voice contract implemented by the client and server. Voice membership is owned by the server process; peer connections describe media transport only.

## State model

- Membership: `joining`, `joined`, `reconnecting`, `failed`, or `idle` in the client. The server stores one session per user and a room revision.
- `joining` is an optimistic, local-only intent shown immediately on the initiating client. It is not broadcast as membership; only the server ACK/snapshot confirms membership. A rejection or failed attempt rolls the pending row back.
- Media: `idle`, `connecting`, `connected`, `disconnected`, or `failed`; microphone permission and track availability are separate from membership.
- A `joined` membership is visible even while ICE is checking or microphone permission is denied.
- Each new logical membership gets a `voiceSessionId` and increasing process-local `voiceGeneration`. A resumed transport keeps both identifiers. Each room mutation increments its `revision`.
- Voice rooms are `voice:<serverId>:<channelId>` or `voice:dm:<pairId>`.

## Events

### `voice:join` (authenticated client → server, ACK)

Payload:

```json
{
  "serverId": "server-id",
  "channelId": "voice-channel-id",
  "joinRequestId": "client-generated-request-id",
  "resumeSessionId": "optional-previous-voiceSessionId",
  "voiceState": { "muted": false, "deafened": false, "cameraOn": false, "streaming": false }
}
```

The server validates authentication, membership, channel type, and connect permission; signs LiveKit credentials when configured; atomically replaces or resumes the user's membership; then ACKs with `ok`, `voiceProtocolVersion`, `joinRequestId`, `room`, `channelId`, `voiceSessionId`, `revision`, `resumed`, `livekitAvailable`, `livekit`, fallback `iceServers`, and the authoritative `snapshot`. The client uses this ACK as the only source for media backend selection. It must not infer P2P from an earlier room snapshot, and it does not make a separate ICE REST request on the join critical path. Rejections contain `ok: false`, a stable `code`, a localized `message`, protocol version, and request ID. ACK is membership confirmation; it does not claim that WebRTC media is connected.

### `voice:state` (server → room)

Authoritative full snapshot:

```json
{ "room": "voice:server-id:channel-id", "revision": 8, "members": ["public session records"] }
```

Sent on join, leave, suspension/reconnect, session replacement, and expiry. Clients reject older revisions and reconcile the desired peer set from the snapshot.

### `voice:sync` (authenticated client → server, ACK)

Payload: `{ "voiceSessionId": "current-session" }`. Returns the current `room`, `channelId`, `voiceSessionId`, protocol version, and full authoritative `snapshot`; stale sessions receive `VOICE_SESSION_STALE`. The legacy `voice:state:request` request name remains supported during rollout.

### `voice:leave` (authenticated client → server)

Payload: `{ "voiceSessionId": "current-session", "joinRequestId": "optional-pending-join" }`. The server removes only the authenticated user's exact current session (or cancels that user's exact pending/detached session); stale cleanup cannot remove a replacement session. It broadcasts a new full snapshot immediately. WebRTC cleanup is independent.

### `voice:update` (authenticated client → server)

Payload includes the current `voiceSessionId` and supported boolean media flags (`muted`, `deafened`, `cameraOn`, `streaming`, `isSpeaking`, `streamPreviewEnabled`). State updates are validated, idempotent, room-revisioned, and broadcast as a small `voice:peer-updated` event. Preview frames are size/rate limited and excluded from room snapshots.

### `voice:peer-updated` (server → room)

Small metadata update with `room`, `revision`, `socketId`, `voiceSessionId`, and public `user`. A revision gap triggers `voice:sync`. This event never creates membership; only `voice:state` does.

### `voice:signal` (authenticated client → server → target client)

Payload: `{ "to": "target-socket-id", "room": "expected-room", "voiceSessionId": "sender-session", "toVoiceSessionId": "target-session", "signal": { "description": {"type":"offer|answer","sdp":"..."} } }` or a bounded ICE candidate. The server derives the route from the sender's authenticated current membership, requires the target to be joined in that same room with the exact target session, bounds and sanitizes SDP/candidate fields, and attaches sender identity. Invalid/stale routing produces `voice:signal:error`; the client drops signals that do not match its current room and peer session.

### Presence and preview

- `voice:presence:sync` replaces the current user's server-authoritative cross-room voice presence after socket subscription.
- `voice:presence:joined`, `voice:presence:updated`, and `voice:presence:left` synchronize friends and shared server members. Session IDs and generations prevent late old-session events from replacing current state.
- `voice:preview:updated` is sent only to friends and is separate from membership snapshots.
- `voice:session:replaced` tells an old client that the account joined from a newer session.

## Reconnect and media lifecycle

Socket.IO uses WebSocket with polling fallback and automatic retries. A network disconnect marks the membership `reconnecting` for a 180-second server grace window; reconnect attempts `voice:join` with the same session ID. Every in-flight join intent has a monotonically increasing server-side generation per user. Delayed token signing, room joins, ACKs, and cleanup from an older intent cannot replace or remove the latest session. A successful resume keeps the logical identity; an expired or replaced session cannot be resurrected by stale cleanup. A user-initiated leave removes membership immediately.

For a browser reload, the client stores only the desired server/channel per account in local storage. After the authenticated server list loads, it validates the channel and rejoins; direct-message calls are not restored automatically. The server still decides membership.

Each remote socket/session pair has at most one `RTCPeerConnection`. Perfect negotiation handles simultaneous offers. ICE uses trickle signaling; candidates that arrive before the remote description are bounded and queued. Disconnected peers receive a recovery window, ICE restart, and then peer recreation. Failure of one peer does not remove other room members. The microphone capture is reused across voice-channel switches for the same signed-in account and stopped on leave/account change. Remote tracks and peer listeners are cleaned up on replacement, leave, and component teardown.

Join diagnostics share one client trace ID and measure elapsed time from the channel click: `voice-effect-start`, `join-emit`, `join-ack-received`, `membership-confirmed`, `membership-visible`, microphone readiness, LiveKit connect/publication/subscription or P2P offer/answer/ICE/peer connection. The server logs request receipt, validation, token signing, room join, and ACK duration. These report actual observations; no timings are hard-coded.

`/api/voice/ice-servers` returns public STUN entries and, when configured, short-lived TURN credentials; it never returns the TURN shared secret. `/api/health` exposes `voiceProtocolVersion` and a boolean `turnAvailable`, not credentials.

## Deployment requirements

- Deploy the matching server source and built web client together. Server protocol version is currently `3`.
- Keep Socket.IO WebSocket upgrade enabled at `/socket.io/`; the provided Nginx snippet has buffering disabled and 120-second read/write timeouts. Caddy's `reverse_proxy` supports WebSocket upgrades.
- Set TURN URLs and credentials only in the server environment. Keep UDP/TCP/TLS relay access allowed by the TURN provider and network firewall.
- The current registry is in process memory and assumes one active signaling server process. Multiple API instances require shared membership/revision storage and Socket.IO room coordination (for example Redis adapter) before horizontal scaling.
- Current peer media is a WebRTC mesh. It is suitable only for small rooms; bandwidth/CPU grow roughly quadratically. Large rooms require a real SFU. Network policy, browser/device permissions, TURN availability, and NAT/firewall behavior can still prevent media even when membership succeeds.

## Verification boundary

Server tests cover authoritative membership, simultaneous multi-user snapshots, leave/reconnect/expiry, stale sessions, room isolation, signal bounds, and preview privacy. A successful production build and server tests do not replace a real browser-to-browser and desktop-to-browser audio test across separate networks.
