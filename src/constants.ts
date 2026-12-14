/*
 * Copyright (C) 2024 fr0stb1rd
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

export enum MessageType {
    DOCUMENT = 'd',
    AUDIO = 'a',
    VIDEO = 'v',
    PHOTO = 'p',
    TEXT = 't',
    MEDIA_GROUP = 'm'
}

export const HELP_MESSAGE = `<b>🔄 [NMFTB] New Message Forwarder Telegram Bot</b>
<i>Automatically forward new messages between channels & groups & users</i>

<b>📚 Commands</b>

<b>1️⃣ Channel Management</b>
• /set [from] [to] [types] - Set forwarding rules
• /unset [from] - Remove forwarding rules
• /list - Show all active rules
• /check [id] - Check channel details
• /id - Get current chat/channel ID

<b>2️⃣ Message Types</b>
• <code>v</code> Videos
• <code>p</code> Photos
• <code>a</code> Audio files
• <code>d</code> Documents
• <code>t</code> Text messages
• <code>m</code> Albums (each item of a media group; photos/videos in an album also match p/v)

<b>3️⃣ Backup & Stats</b>
• /export - Export rules as a .json file
• /import - Import rules (reply to the exported .json file)
• /clear - Request clearing ALL rules (starts a 10-minute window)
• /confirm - Confirm the pending /clear (within 10 minutes)
• /stats - View forwarding statistics

<b>📝 Examples</b>
1. Forward all media:
<code>/set -100123 -100456 vpadt</code>

2. Multiple destinations:
<code>/set -100123 -100456,-100789 vp</code>

<b>💡 Tips</b>
• Use /id to get channel IDs
• Use commas to separate multiple channels (no spaces)
• Bot must be admin in all channels, and admin with "Post Messages" in channel destinations
• Group destinations only need the bot to be an admin
• Private chat destinations work if that user has started the bot
• Channel IDs start with -100
• Albums are forwarded item by item (Telegram bots cannot re-group copied messages)
`;
