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

import { Env, WebhookResponse } from './types';

export async function sendMessage(
    botToken: string,
    chatId: number | string,
    text: string,
    env: Env,
    parse_mode?: string
): Promise<any> {
    try {
        const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: chatId,
                text: text,
                parse_mode: parse_mode
            })
        });
        return await response.json();
    } catch (error) {
        console.error('Error sending message:', error);
        return { ok: false, error: 'Failed to send message' };
    }
}

export async function setWebhook(botToken: string, url: string): Promise<WebhookResponse> {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
    });
    return await response.json();
}

export async function copyMessage(botToken: string, env: Env, fromID: string|number, messageID: string|number, toID: number|string): Promise<number> {
    try {
        const response = await fetch(`https://api.telegram.org/bot${botToken}/copyMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: toID,
                from_chat_id: fromID,
                message_id: messageID
            })
        });
        const result = await response.json() as WebhookResponse;
        return result.ok ? (result.result?.message_id || 0) : 0;
    } catch (error) {
        console.error('Error copying message:', error);
        return 0;
    }
} 