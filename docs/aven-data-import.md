# Aven → Duckie data import

`npm run data:import-aven -- --source <path-to-aven.db>` performs a read-only preview. The script does not contact the VDS and does not modify Duckie unless `--apply` is supplied.

## Imported data

- Eligible non-bot, non-guest accounts and compatible password hashes. Existing Duckie accounts are matched by normalized email; local Duckie values win when a field is already set.
- Friendship requests, accepted friendships, blocks, DM history, non-friend DM requests, compatible DM/channel attachments, profile media, servers, roles, members, bans, tags, channel categories, channel permission overrides, valid server invite links and their expiry/use limits, server messages, supported built-in badges, and supported account preferences.
- DM requests keep their pending/accepted/declined state in Duckie's encrypted request store. Declined request text is discarded, matching Duckie's runtime behavior. Requests between users who block one another are skipped; accepted grants remain subject to Duckie's block checks.
- Aven's `showGameActivityInProfile` preference maps to Duckie's activity-sharing settings. Aven's dark/night theme names map to the closest fixed Duckie palettes where a mapping exists. The built-in Aven Turkish, German, Canadian, and Cyprus flag extensions map to Duckie-owned nameplates; Duckie's existing Turkish flag remains unchanged. Valid movie and music onboarding choices are retained on the Duckie account and displayed in Duckie profile previews; invalid or unknown IDs are reported as unsupported.
- Custom badge images (`.png` and `.webp`, at most 2 MiB each) are copied into Duckie's `custom-badges` data folder and registered in `custom-badges.json`. Badge claims are mapped to Duckie's built-in equivalents when known; otherwise a matching imported badge asset is used. Unsupported/missing claims and invalid or oversized images are counted in the preview report. The admin badge page can assign imported badges and upload/remove Duckie catalog badges; assigned badges cannot be removed until their assignments are cleared.
- Aven custom themes are converted into Duckie user palettes only when their CSS is a single `:root` block containing supported color properties with hex values. Arbitrary CSS is never executed. Imported palettes are stored with the owning account; public palettes are shown to other users and private palettes only to their owner. Unsupported CSS is counted in `customThemesUnsupported`.
- Aven announcements are imported into Duckie's announcements feed using stable `aven-<id>` identifiers, preserving the title/body translations for Turkish, English, and German. The feed renders the account's selected language. Existing Duckie announcements are preserved and duplicate imports are skipped; the combined feed is capped at 200 entries.

## Data not imported

- Invalid or reserved Aven invite codes are skipped. Invite codes that collide with an existing Duckie code are replaced with a new Duckie code and reported; expiry and use limits are retained.
- Aven custom CSS that is not representable as a safe Duckie color palette. Duckie does not execute user-authored CSS; importing arbitrary CSS into a desktop/web client could let a profile theme imitate sensitive UI or break the layout. The preview report lists unsupported theme counts without exposing theme contents. Unknown or unsupported profile extensions are omitted because their catalog assets and identifiers are source-specific.
- Sessions, device sessions, API/OAuth tokens, admin privileges, guest accounts, and bot accounts are deliberately excluded. Create Duckie administrator access through Duckie's own protected account controls; never migrate Aven session credentials or stored integration secrets.
- Aven-only email verification/change challenges, notification history, OAuth linkage state, announcement read receipts, support tickets/messages, email campaign data, warnings, and game-install discovery records do not have equivalent Duckie account stores and are not imported. Announcement content itself is imported; the preview reports the number of read receipts that could not be carried over.
- The dry-run includes row counts for deliberately excluded source tables under `excludedSourceRows`; it never prints their tokens, message contents, support text, or admin records.
- Unsupported Aven theme values, badge claims without a supported built-in mapping or available image, and media that cannot be safely decoded or represented.

Personal notes/nicknames and hidden-DM settings are imported into private Duckie account settings. They are not shared in public profiles. The preview reports imported counts separately. Unsupported preference keys and custom-theme row counts remain visible; do not treat the import as complete if those counts include data that must be preserved.

## Voice/runtime compatibility

Duckie's voice runtime is now the Aven flow ported into `server/src/voiceRooms.js` and `client/src/components/Voice/voiceEngine.js`: HTTP join/heartbeat/state/signal/leave plus Socket.IO events, with WebRTC mesh media. LiveKit was removed. See [voice-protocol.md](voice-protocol.md) (v4). Voice sessions are in memory only, so the importer does not copy live voice sessions; imported users simply join rooms on the Duckie server. Voice behavior must be validated against the deployed Duckie server with two separate accounts/devices, including microphone, remote audio, camera, screen share, reconnect, and disconnect cleanup. A successful local build is not proof of that runtime validation.

## Apply safely

1. Stop the Duckie server and back up the full Aven `data` directory, Duckie persistent data directory, and relevant encryption keys.
2. Copy the Aven SQLite database and media folders to the same VDS, preserving the directory relationship expected by the importer (`uploads` and `profile-media` beside the database). If badge images are in a different location, pass `--badge-assets <path-to-rozetler>`.
3. Run the preview and inspect the JSON counts, including DM request states, skipped blocked/invalid requests, unsupported preferences, and media skips. Confirm target data paths and encryption keys are correct. The badge artwork source defaults to the `public/rozetler` directory beside the database's parent directory; override it with `--badge-assets` if needed.
4. Only then run with `--apply`. The script writes a timestamped backup and an import marker; a repeated apply is blocked. Keep the backup until users and message history have been checked.

No VDS import is performed by local builds. The Aven database is not present in this repository checkout. The runtime merge and voice parity are also not certified by the importer; keep the Aven source and backup until those are checked separately.
