# Aven → Duckie Consolidation

## Goal
Bring compatible Aven behavior and data into Duckie while preserving Duckie's product name, current UI/nameplate behavior, and production data. Keep Aven source until feature parity and migration are verified.

## Status
- [x] Inventory both applications, runtimes, Android shell, and data stores.
- [x] Add a dry-run-first SQLite-to-Duckie data importer with backup/rollback safeguards.
- [x] Map accounts, friendships, blocks, DMs, servers, roles, memberships, categories, discovery, tags, bans, compatible badges, channel permission overrides, server invites, channel messages, compatible profile/message media, private notes/nicknames, hidden DMs, activity sharing, compatible themes/nameplates, and valid movie/music onboarding choices.
- [x] Display imported Aven movie/music choices in Duckie profile previews with Duckie-owned static assets.
- [x] Import Aven DM requests into Duckie's encrypted request store with their decision state; discard declined text, skip blocked pairs, and preserve idempotency.
- [x] Add Duckie-owned nameplate assets/catalog entries for compatible Aven flag extensions while preserving Duckie's existing Turkish flag.
- [x] Update migration docs to distinguish imported data from excluded credentials and unsupported legacy workflows.
- [x] Remove unreferenced Aven account-link and standalone page stubs from the Duckie runtime; keep the Aven reference source until actual data and feature parity are verified.
- [x] Add compatible Aven custom badge catalog/assets and safe user color palettes; reject arbitrary CSS and keep private palettes owner-only.
- [x] Import Aven announcement content and tr/en/de translations into Duckie's public feed with stable IDs, de-duplication, and language selection; report unportable read receipts.
- [ ] Port and integrate remaining Aven-only runtime features. Voice protocols are different; feature parity still needs code-level comparison and real two-client validation.
- [ ] Run the importer against an actual backed-up Aven database and review its report; source SQLite DB is missing from this checkout.
- [ ] Verify end-to-end feature parity and data integrity before removing Aven source.

## Constraints
- VDS deployment and live voice/browser tests are the user's responsibility; do not deploy or claim live verification.
- The Aven database is absent from this local checkout, so data migration cannot be executed here.
- The Aven database and its custom badge/theme source files must be supplied before imported counts or data integrity can be confirmed.
- Never copy `.env`, sessions, API tokens, or administrator privileges.
- Do not delete `aven/` before migration and integration are verified.
