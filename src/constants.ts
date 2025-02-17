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
    TEXT = 't'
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

<b>3️⃣ Backup & Stats</b>
• /export - Export rules as JSON
• /import [json] - Import rules from JSON
• /stats - View forwarding statistics

<b>📝 Examples</b>
1. Forward all media:
<code>/set -100123 -100456 vpadt</code>

2. Multiple destinations:
<code>/set -100123 -100456,-100789 vp</code>

<b>💡 Tips</b>
• Use /id to get channel IDs
• Use commas to separate multiple channels
• Bot must be admin in all channels
• Channel IDs start with -100

<b>⚠️ Important</b>
• Be mindful of the number of rules you create. Too many rules may hit the Cloudflare Workers' limit, causing issues with forwarding.
`;
