# Archived: Duckie voice with LiveKit

> **Status: no longer used.** LiveKit was removed from Duckie. The `livekit-client` and `livekit-server-sdk` dependencies, `liveKitRoom.js`, `voiceSessions.js` and `voiceRealtime.js` are gone, and `/api/health` no longer reports `livekitAvailable`. Voice now runs on the WebRTC mesh ported from Aven (`voiceBackend: "duckie-webrtc"`). The current protocol is in [voice-protocol.md](voice-protocol.md). Do not follow the setup steps below; `LIVEKIT_*` environment variables have no effect. The text is kept for history.
>
> One leftover outside the docs: `client/src-tauri/tauri.conf.json` still allows `https://*.livekit.cloud` and `wss://*.livekit.cloud` in its CSP. It is harmless and was not changed here.

Duckie used Socket.IO as the authoritative voice-presence layer and LiveKit as the audio/video SFU. The LiveKit room name is deterministic:

- Server voice channel: `voice:<serverId>:<channelId>`
- Direct call: `voice:dm:<channelId>`

The category ID is a UI hierarchy detail; the server and channel IDs uniquely identify a voice room. The API issues a short-lived token only after it verifies Duckie authentication, server membership, channel access, and active Duckie voice membership.

## Recommended first deployment: LiveKit Cloud

This avoids opening a large UDP port range on the current Windows VDS and avoids sharing its existing HTTPS listener with a self-hosted SFU.

1. Create a LiveKit Cloud project and create an API key in that project.
2. Copy the project's WebSocket URL, API key, and API secret. Treat the secret like a password. Do not put it in `client/.env`, the frontend, source control, or chat.
3. Add these values to the **root server environment file** on the VDS, `C:\duckie\.env`:

   ```dotenv
   LIVEKIT_URL=wss://YOUR-PROJECT.livekit.cloud
   LIVEKIT_API_KEY=your_api_key
   LIVEKIT_API_SECRET=your_api_secret
   ```

   Keep the URL exactly as LiveKit Cloud gives it. Do not use the REST API URL in `LIVEKIT_URL`.
4. Deploy the updated project files and install the updated server workspace dependencies from `C:\duckie`:

   ```powershell
   npm.cmd install --workspace server
   ```

5. Restart the Node server process so it reads the new environment variables. Do not delete or replace the VDS `.env` file; add only the three LiveKit settings.
6. Confirm the health response reports `livekitAvailable : true`:

   ```powershell
   Invoke-RestMethod https://duckie.com.tr/api/health | Format-List
   ```

7. Publish the web client build so browsers receive the new LiveKit client. Desktop clients need a signed Duckie app update that contains the same frontend and Tauri CSP changes. Existing installed apps do not gain frontend changes merely because the API server restarted.
8. Test with two different Duckie accounts in the same channel. Confirm both appear in the same channel roster, both LiveKit connections report connected, and audio works in both directions. Keep the existing TURN configuration available during rollout; it remains useful to the legacy fallback and may be needed for other peer connections.

The source has a compatibility fallback: when `livekitAvailable` is false, it uses the current WebRTC path. Once Cloud credentials are loaded by the server, voice joins use LiveKit media while Duckie's server session registry continues to publish presence.

## Self-hosting instead

LiveKit's production self-hosting guide targets a Linux server/container deployment. A production deployment needs public TLS/signaling plus media networking, including a UDP ICE range; TURN/TLS can also require additional ports. The current Windows VDS has Nginx already using TCP 443, so self-hosting LiveKit there requires a separately designed TLS endpoint, port allocation, firewall/provider approval, and capacity monitoring. Do not simply open random ports or run LiveKit's development mode as a public production service.

Official references:

- [LiveKit Cloud](https://cloud.livekit.io/)
- [Server SDK and access tokens](https://docs.livekit.io/reference/server-sdk-js/)
- [JavaScript client SDK](https://docs.livekit.io/reference/client-sdk-js/)
- [Self-hosted deployment](https://docs.livekit.io/transport/self-hosting/deployment/)
- [Ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/)
- [Cloud pricing](https://livekit.com/pricing/)

The Duckie voice-session registry is currently in-memory in one Node process; if Duckie later runs multiple API instances, add shared presence/session storage and a Socket.IO Redis adapter before load balancing voice-presence events.

Cloud plan limits and pricing can change; check the project billing page before inviting users at scale. Never expose the LiveKit API secret to clients. If it has been pasted publicly, rotate it in LiveKit Cloud and update the VDS environment.
