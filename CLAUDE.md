# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev        # wrangler dev — local dev server with workerd
npm run deploy     # wrangler deploy
npm test           # vitest (uses @cloudflare/vitest-pool-workers)
npm run cf-typegen # wrangler types — regenerates worker-configuration.d.ts
```

Run a single test file: `npx vitest run test/index.spec.ts`

Before `dev`/`deploy`/`test`, you must have a `wrangler.toml` (copied from `sample.wrangler.toml`
and configured). `vitest.config.mts` hard-codes `configPath: './wrangler.toml'`, so `npm test`
fails without it. Local dev vars go in a `.dev.vars` file (wrangler convention).

## Architecture

Cloudflare Worker + D1 (SQLite) + Telegram Bot API. No framework; plain TypeScript.

**Request flow** (`src/index.ts`):
1. `GET /init?secret=<TELEGRAM_WEBHOOK_SECRET>` → creates the 6 D1 tables and calls Telegram
   `setWebhook` with `SERVER_URL/MASTER_WEBHOOK_PATH` plus `secret_token`. Returns non-2xx with
   a reason on failure. Must be called (again) after deploy and after upgrades.
2. Every other request first calls `updateCloudflareRequests` (tracks daily request count in
   the `bot` table against the free-tier 100k limit).
3. `POST /${MASTER_WEBHOOK_PATH}` → `handleWebhook`; anything else → 400.

**Webhook handling** (`src/handlers/channelHandler.ts` `handleWebhook`), in order:
- Requires `TELEGRAM_WEBHOOK_SECRET` and the matching `X-Telegram-Bot-Api-Secret-Token`
  header; otherwise 403.
- Drops duplicate deliveries by recording `update_id` in `processed_updates`.
- `my_chat_member`: if bot is demoted from admin in a chat, its rules are cleaned up
  (source rule deleted, or the chat removed from destination lists); events are logged to
  `LOG_CHAT`.
- `message.text` starting with `/` → `parseCommand` (handles `/cmd@BotName`), then
  `handleCommand` (`commandHandler.ts`). `/id`, `/help`, `/start` are open to everyone;
  other commands are admin-only and silently ignored for non-admins.
- `channel_post` or `message`: `detectMessageTypes` returns every matching type code
  (albums use `media_group_id` and match both the media type and `m`), looks up `forwarding`
  rules for that source chat, and calls `copyMessage` to each destination inside
  `ctx.waitUntil` (webhook returns 200 immediately). `updateStats` is written once per
  message with the number of successful copies.

**Key DB tables** (D1 binding `DB`):
- `forwarding`: `source_id` (PK), `destination_ids` (comma-separated string), `message_types`
  (e.g. `"vpad"` — a bag of single-char type codes; matching uses `String.includes`).
- `stats`: per-source forward count + last forward timestamp.
- `bot`: Cloudflare daily request counter.
- `failure_alerts`: per (source, destination) pair last-alert timestamp, throttles
  forward-failure warnings to one per 15 minutes.
- `pending_clear`: single-row timestamp for the `/clear` → `/confirm` 10-minute window.
- `processed_updates`: last-seen `update_id`s, used to drop Telegram retries.

**Authorization**: `env.ADMINS` is an array of Telegram user IDs (or a comma-separated
string); only those users can run `/set`, `/unset`, etc. `/id`, `/help`, `/start` are open to
everyone. The bot itself must be an admin of source and destination chats (checked via
`getChat` + `getChatMember`; only **channel** destinations additionally need
`can_post_messages` — groups do not have that field).

**Telegram API calls** (`src/telegram.ts`): `sendMessage`, `sendDocument`, `setWebhook`,
`copyMessage` — all plain `fetch` to `api.telegram.org`. Note `utils.ts`
`checkBotPermissions` derives the bot's own user ID from `TELEGRAM_BOT_TOKEN.split(':')[0]`.
`/export` sends a `.json` file (long rule lists exceed the 4096-char message limit) and
`/import` reads a replied file via `getFile`/`file/bot…` or a replied JSON text message.

**Message types** (`src/constants.ts` `MessageType`): one-character codes — `v` video,
`p` photo, `a` audio, `d` document, `t` text, `m` album item. `detectMessageTypes` returns an
array because an album photo matches both `p` and `m`. A rule's `message_types` field stores
any combination, e.g. `"vpadtm"` means forward all media + text + album items.

**Cycle prevention**: `commandHandler.ts` builds a forwarding graph and refuses `/set` or
`/import` rules that would create a loop (any path from a destination back to the source).
`/import` is a full replacement, so its check uses only the imported rule set.

## Test file note

`test/index.spec.ts` is the wrangler scaffold "Hello World" template and does not match the
actual worker (it asserts `"Hello World!"` which will fail). Replace it with real tests when
adding test coverage.

## Code style

All source files carry a GPL-3.0 header comment — preserve it when adding new files.
Formatting uses `.prettierrc` (tabs, single quotes, semicolons).
