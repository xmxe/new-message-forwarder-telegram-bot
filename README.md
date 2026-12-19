# 🔄 New Message Forwarder Telegram Bot (NMFTB)

A powerful Telegram bot built on Cloudflare Workers that automatically forwards new messages between channels with advanced filtering capabilities. [Source Code](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot/) \| [Blog Post](https://fr0stb1rd.gitlab.io/posts/New-Message-Forwarder-Telegram-Bot/) \| [Türkçe](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot/-/blob/main/README.TR.md)

## ✨ Features

- 🔁 Forward messages between multiple Telegram channels or groups
- 🎯 Filter messages by type (text, photos, videos, documents, audio, albums)
- 🔐 Secure permission management and admin controls (webhook secret + admin allowlist)
- 📊 Track forwarding statistics and history
- 💾 Import/Export forwarding rules as JSON
- ⚡ High performance with Cloudflare Workers
- 🆓 Runs within Cloudflare's free tier limits

## 🛠️ Technology Stack

- **TypeScript**
- **Cloudflare Workers**
- **Cloudflare D1** (SQLite database)
- **Telegram Bot API**
- **Vitest** for testing

# Screenshots

| Image 1 | Image 2 | Image 3 | Image 4 | Image 5 |
|---------|---------|---------|---------|---------|
| ![01](https://i.ibb.co/FmyFgTN/01.png) | ![02](https://i.ibb.co/1Z3v1JS/02.png) | ![03](https://i.ibb.co/hC3Y1xf/03.png) | ![04](https://i.ibb.co/7pBHQ6N/04.png) | ![05](https://i.ibb.co/PMNTD7H/05.png) |

| Image 6 | Image 7 | Image 8 | Image 9 | Image 10 |
|---------|---------|---------|---------|----------|
| ![06](https://i.ibb.co/PDHw1pZ/06.png) | ![07](https://i.ibb.co/THQsPHn/07.png) | ![08](https://i.ibb.co/gWV0vvH/08.png) | ![09](https://i.ibb.co/1rS6Fj5/09.png) | ![10](https://i.ibb.co/PgHBBW5/10.png) |

## 🚀 Getting Started

### Prerequisites

- Node.js 16 or higher
- npm/yarn
- Cloudflare Workers account
- Telegram Bot Token (get it from [@BotFather](https://t.me/botfather))

### Installation

1. Clone the repository:
   ```bash
   git clone https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot.git
   cd new-message-forwarder-telegram-bot
   npm install
   ```

2. Rename `sample.wrangler.toml` to `wrangler.toml` and configure it:
   ```toml
   name = "new-message-forwarder-telegram-bot"
   main = "src/index.ts"
   compatibility_date = "2024-12-18"
   compatibility_flags = ["nodejs_compat"]

   [observability]
   enabled = true

   [vars]
   TELEGRAM_BOT_USERNAME = "your_bot_username"
   SERVER_URL = "https://your-worker.workers.dev"
   MASTER_WEBHOOK_PATH = "your-secret-path"
   LOG_CHAT = "your-log-chat-id"

   [[d1_databases]]
   binding = "DB"
   database_name = "forwarder"
   database_id = "your-database-id"
   ```

   > Do not put `TELEGRAM_BOT_TOKEN` or `TELEGRAM_WEBHOOK_SECRET` in `wrangler.toml` — configure them as secrets in the next step so they never end up in git.

3. Set up secrets:
   ```bash
   wrangler secret put TELEGRAM_BOT_TOKEN
   wrangler secret put TELEGRAM_WEBHOOK_SECRET  # REQUIRED: verifies Telegram requests and protects /init
   wrangler secret put ADMINS                  # Comma-separated list of admin Telegram IDs
   ```
   `TELEGRAM_WEBHOOK_SECRET` is mandatory. Without it the worker rejects every webhook with `403` (sending a bot token there would be unsafe).
   Telegram only accepts `A-Z a-z 0-9 _ -` and up to 256 characters for this value.

4. Deploy the worker:
   ```bash
   npm run deploy
   ```

5. Initialize the bot (creates the tables and registers the webhook):
   ```bash
   curl "https://your-worker.workers.dev/init?secret=YOUR_WEBHOOK_SECRET"
   ```
   Expected response: `OK`. If you see `ERR: ...` and a non-2xx status, the message tells you what is missing.

   > **Upgrading from an older version?** Run `/init` again after deploying. New tables
   > (`pending_clear`, `failure_alerts`, `processed_updates`) are created by `/init`, and the
   > webhook must be re-registered with the secret token.

## 📝 Usage

### Bot Commands

| Command   | Description                                                        |
|-----------|--------------------------------------------------------------------|
| `/help`   | Show help message                                                  |
| `/set`    | Set forwarding rules (`/set <sourceID> <destIDs> <types>`)         |
| `/unset`  | Remove forwarding rules                                            |
| `/list`   | Show active rules                                                  |
| `/check`  | Check channel details                                              |
| `/export` | Export rules as a `.json` file                                     |
| `/import` | Import rules (reply to the exported `.json` file with `/import`)   |
| `/clear`  | Request clearing ALL rules (starts a 10-minute confirmation window)|
| `/confirm`| Confirm the pending `/clear` within 10 minutes                     |
| `/stats`  | View statistics                                                    |
| `/id`     | Get the current chat/user ID (available to everyone)               |

### Ready Command Texts for BotFather

To easily set up your bot, you can use the following command texts to copy and paste into BotFather:

1. **Create a new bot:**
   ```
   /newbot
   ```

2. **Set your bot's username:**
   ```
   YourBotUsername
   ```

3. **Set your bot's display name:**
   ```
   Your Bot Display Name
   ```

4. **Set commands for your bot:**
   ```
   help - Show help message
   set - Set forwarding rules
   unset - Remove forwarding rules
   list - Show active rules
   check - Check channel details
   export - Export rules as JSON
   import - Import rules from JSON
   clear - Clear all forwarding rules (needs confirmation)
   confirm - Confirm the pending clear
   stats - View statistics
   id - Get the current chat/user ID
   ```

### Message Type Filters

The bot supports filtering messages by type using these codes:

- `v` - Videos
- `p` - Photos
- `a` - Audio files
- `d` - Documents
- `t` - Text messages
- `m` - Albums (media groups)

How album forwarding works: Telegram delivers every item of an album as a separate
update sharing the same `media_group_id`. The bot forwards each item, so an album shows
up in the destination as individual messages (Telegram bots cannot re-group copied
messages). An album photo also matches `p`, and an album video also matches `v` — you
only need `m` if you want to target album items specifically.

### Examples

- **Forward all media types from one channel to another:**
  ```
  /set -100123456789 -100987654321 vpadt
  ```

- **Forward photos and videos from one channel to multiple channels:**
  ```
  /set -100123456789 -100987654321,-100111222333 vp
  ```

- **Forward only text messages from one channel to another:**
  ```
  /set -100123456789 -100987654321 t
  ```

- **Forward videos, photos, and audio files from one channel to multiple channels:**
  ```
  /set -100123456789 -100987654321,-100111222333,-100333444555 vpad
  ```

- **Forward everything including albums (multiple destinations are comma-separated, no spaces):**
  ```
  /set -100123456789 -100987654321,-100111222333 vpadtm
  ```

## 🏗️ Project Structure

```plaintext
src/
├── index.ts          # Entry point and request handler
├── constants.ts      # Constants and message templates
├── types.ts          # TypeScript type definitions
├── database.ts       # Database operations
├── telegram.ts       # Telegram API integration
├── utils.ts          # Utility functions
└── handlers/         # Command and webhook handlers
    ├── index.ts     # Main handler for commands
    ├── channelHandler.ts # Handles channel-related commands
    └── commandHandler.ts  # Handles command processing
```

## 🧪 Development

### Setting up local environment

1. Clone the repository
2. Install dependencies: `npm install`
3. Create a test bot with [@BotFather](https://t.me/botfather)
4. Copy `sample.wrangler.toml` to `wrangler.toml` and fill in your D1 database ID and public URL
5. Copy `.dev.vars.example` to `.dev.vars` and fill in your test bot details
   (`.dev.vars` overrides `[vars]` for `wrangler dev`; it is git-ignored — never commit it)
6. Start development server: `npm run dev`

`vitest.config.mts` reads `wrangler.toml`, so tests need that file to exist as well.

### Running tests and type checks

```bash
npm test                          # vitest (watch mode)
npx vitest run                    # vitest, single run
npx tsc --noEmit                  # type check
npx vitest run test/index.spec.ts # single test file
```

## 📚 API Documentation

### Database Schema

#### Forwarding Rules Table

```sql
CREATE TABLE forwarding (
   source_id INTEGER PRIMARY KEY,
   destination_ids TEXT,
   message_types TEXT
);
```

#### Statistics Table

```sql
CREATE TABLE stats (
   source_id INTEGER PRIMARY KEY,
   total_forwards INTEGER DEFAULT 0,
   last_forward TEXT
);
```

#### Bot Table (Cloudflare request counter)

```sql
CREATE TABLE bot (
   id INTEGER PRIMARY KEY DEFAULT 0,
   cloudflare_requests INTEGER DEFAULT 0,
   cloudflare_last_reset_date INTEGER DEFAULT 0
);
```

#### Pending Clear Table (`/clear` → `/confirm` window)

```sql
CREATE TABLE pending_clear (
   id INTEGER PRIMARY KEY DEFAULT 0,
   created_at INTEGER DEFAULT 0
);
```

#### Failure Alerts Table (throttles forward-failure warnings)

```sql
CREATE TABLE failure_alerts (
   source_id INTEGER NOT NULL,
   destination_id TEXT NOT NULL,
   alerted_at INTEGER NOT NULL,
   PRIMARY KEY (source_id, destination_id)
);
```

#### Processed Updates Table (deduplicates Telegram retries)

```sql
CREATE TABLE processed_updates (
   update_id INTEGER PRIMARY KEY,
   created_at INTEGER NOT NULL
);
```


### Environment Variables

| Variable                    | Description                                                              |
|-----------------------------|--------------------------------------------------------------------------|
| `TELEGRAM_BOT_TOKEN`        | Your bot's API token (configure with `wrangler secret put`)              |
| `TELEGRAM_BOT_USERNAME`     | Bot's username (without `@`)                                             |
| `ADMINS`                    | Admin user IDs — array in `wrangler.toml` or comma-separated secret      |
| `SERVER_URL`                | Your worker's public URL                                                  |
| `MASTER_WEBHOOK_PATH`       | Secret path for the webhook                                               |
| `TELEGRAM_WEBHOOK_SECRET`   | **Required.** Webhook source verification + `/init` password             |
| `LOG_CHAT`                  | Chat ID for logs and failure alerts                                       |

## 🔒 Security

- `TELEGRAM_WEBHOOK_SECRET` is required: every webhook request must carry the matching
  `X-Telegram-Bot-Api-Secret-Token` header. Without it the worker answers `403` to everything.
- `/init` must be called as `/init?secret=<TELEGRAM_WEBHOOK_SECRET>`; it is refused otherwise.
- Only authorized admins (the `ADMINS` allowlist) can manage forwarding rules.
- Bot must be an admin in source chats. Channel destinations additionally need the
  "Post Messages" permission; group destinations only need the bot to be an admin;
  private chat destinations work as soon as that user has started the bot.
- All database operations are parameterized to prevent SQL injection.

## 🐛 Troubleshooting

Common issues and solutions:

1. **Bot not responding at all (silently ignores everything)**
   - `TELEGRAM_WEBHOOK_SECRET` is not configured or `/init` was not re-run after deploying:
     the worker returns `403` to every webhook update.
   - Run `curl "https://your-worker/init?secret=YOUR_WEBHOOK_SECRET"` and check it answers `OK`.
   - Check that `SERVER_URL` and `MASTER_WEBHOOK_PATH` are set correctly.

2. **`/init` answers `403`**
   - The `secret` query parameter is missing or does not match `TELEGRAM_WEBHOOK_SECRET`.

3. **`/set` says the bot cannot post to a group**
   - Update to the current version: `can_post_messages` only exists for channels, and older
     versions incorrectly required it for groups too.

4. **Albums arrive as separate messages**
   - This is a Telegram limitation: bots cannot re-group copied messages. Each album item is
     forwarded individually (in order).

5. **Forwarding fails**
   - Verify bot is admin in all involved chats
   - Check if message type is allowed in rules
   - Look for errors in worker logs (forward failures are also reported to `LOG_CHAT`,
     throttled to one alert per source→destination pair per 15 minutes)

6. **`/export` / `/import`**
   - `/export` sends a `.json` file because long rule lists exceed Telegram's 4096-character
     message limit. Reply to that file with `/import`. Replying to a plain JSON message still works.
   - `/import` replaces **all** existing rules; an empty `[]` clears everything.

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## ⚠️ Disclaimer

This bot is not affiliated with Telegram. Use at your own risk and responsibility. 

I am not responsible for any issues, damages, or consequences that may arise from using this bot. By using this bot, you agree to do so at your own discretion.

## 📧 Contact

Made with ❤️ by [@fr0stb1rd](https://t.me/fr0stb1rd)

Project Link: [https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot)

## ⚖️ License

![](https://www.gnu.org/graphics/gplv3-127x51.png)

You can use, study share and improve it at your will. Specifically you can redistribute and/or modify it under the terms of the [GNU General Public License](https://www.gnu.org/licenses/gpl-3.0.html) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

# PS

This project is forked from [https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot). I have used AI to add some features based on my own needs.

Credit to the original author