# Aven → Duckie Findings

## Requirements
- Duckie remains the only product identity; preserve Duckie's existing UI and nameplate behavior.
- Port compatible Aven features into Duckie; do not overlay Aven's separate app or rename Duckie.
- Import Aven accounts/content without sessions, credentials, or admin privileges.
- Retain Aven sources and data until code/data parity is verified.

## Repository facts
- Duckie is a React/Vite client with an Express/Socket.IO server, Tauri desktop shell, and file-based JSON/media persistence.
- Aven is a separate vanilla-JS/Express application with SQLite persistence and its own `aven/android` Kotlin wrapper.
- The root `android/` project is already Duckie-branded and targets Duckie's website. It is distinct from `aven/android`.
- Duckie already has its own discovery, profile, server, nameplate, and official-bot implementations. Aven's similarly named systems are not yet merged merely because both projects have them. Voice and DM calls are the exception: Duckie now runs Aven's voice system (see below).
- The separate Aven linking/page stubs were not part of Duckie's route graph. They were removed from the Duckie runtime; account settings now describe a unified Duckie identity and legacy data import instead of a live account-link flow.
- Aven's voice code is a mesh `RTCPeerConnection` system with its own signaling/state APIs. It has since replaced Duckie's LiveKit voice: `server/src/voiceRooms.js` and `client/src/components/Voice/voiceEngine.js` carry the ported Aven flow (REST join/heartbeat/state/signal/leave plus dash-style Socket.IO events). Current contract: [docs/voice-protocol.md](docs/voice-protocol.md) (v4).
- Duckie now supports both built-in badges and an admin-managed custom badge catalog. The importer reads Aven badge artwork from `aven/public/rozetler` by default, creates Duckie-owned catalog entries for Aven-specific artwork, and maps each user's compatible badge assignment. New custom badges can be uploaded/removed in Duckie's admin panel; assigned badges are protected from removal.
- Imported Aven server verification state is preserved and displayed in Duckie's server list/discovery. Admins can manage the verification mark from the server management view.
- Aven channel permission overrides now map to Duckie's channel overwrite format. Duckie's server text-send, channel-visibility, voice-connect, and voice-speak authorization use the resulting effective permissions. (An earlier LiveKit publish check was removed together with LiveKit.)
- The importer maps Aven's `dark`, `night`, and `light` account themes to Duckie's closest fixed palettes, maps `showGameActivityInProfile` to Duckie's activity sharing preference, and converts Aven custom CSS into Duckie user palettes only when all declarations are supported hex color tokens. Imported palette CSS is never executed. It also transfers validated movie/music onboarding choices and portable private contact settings (notes, nicknames, and hidden DMs). Existing Duckie values on email-matched accounts take precedence. Unsupported arbitrary CSS and extension assets remain reported rather than applied.
- `aven/data/aven.db` is not present in this checkout. No real account/content import can be run or verified here.

## Implemented data migration
`server/scripts/import-aven-data.mjs` is a dry-run-first, VDS-runnable importer. It maps account IDs by email, generates new IDs when needed, imports compatible scrypt hashes for password upgrade on login, social graph, DMs, server/channel/role/member records, text and voice categories, discoverability, server/member tags, bans, compatible messages, and compatible encrypted profile/message media. It excludes sessions, tokens, and admin privileges. It creates a backup before writes, stages media, rolls back changed targets on write failure, and blocks repeat application using an import marker.

It also imports valid Aven server invite codes with expiry and use limits. Conflicting codes are re-keyed; invalid or reserved codes are counted as skipped in the dry-run report.

The dry-run report counts imported/skipped channel overwrites and badge assignments, plus account preferences that remain unmapped. Built-in Aven badge IDs map to Duckie's catalog; arbitrary custom badge artwork/catalog entries are not imported.

Aven announcement content is also imported into Duckie's public feed with stable `aven-<id>` identifiers, safe HTTPS links, and retained Turkish/English/German translations. Existing Duckie announcements are preserved, duplicate imports are skipped, and the feed is capped at 200 entries. Announcement read receipts remain excluded and counted because Duckie has no equivalent persistent per-user inbox state.

## Not complete
- Full Aven feature parity is not complete. Aven-only live lounge rooms, persistent notification/read-state workflows, support ticket history, and email campaigns are not equivalent Duckie runtime systems and have not been ported. Voice was ported: Duckie now uses Aven's mesh WebRTC flow and LiveKit was removed. A live two-device voice test on the deployed server has not been done yet.
- Actual VDS data migration has not been run, because this checkout contains no Aven SQLite database. The importer can only be considered complete after its dry-run/apply report is reviewed against a backed-up database.
- Arbitrary user-authored CSS and machine-specific game-install discovery are intentionally not imported. CSS is restricted to safe palettes; local installation detection must run on each user's device.
- Do not delete `aven/` yet. Keep its source and data backups until migration and production parity are verified.
