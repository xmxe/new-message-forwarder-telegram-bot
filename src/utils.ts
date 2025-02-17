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

import { MessageType } from './constants';
import { Env, TelegramMemberResponse } from './types';

export function detectMessageType(message: any): MessageType | null {
    if (message.video) return MessageType.VIDEO;
    if (message.photo) return MessageType.PHOTO;
    if (message.audio) return MessageType.AUDIO;
    if (message.document) return MessageType.DOCUMENT;
    if (message.text) return MessageType.TEXT;
    return null;
}

export async function handleTelegramRequest(request: Request): Promise<Response> {
    try {
        const url = new URL(request.url);
        return new Response('OK');
    } catch (error) {
        return new Response('Error', { status: 500 });
    }
}

export async function checkBotPermissions(channelIds: number[]| string[], env: Env, isSource: boolean = false): Promise<{
    ok: boolean;
    error?: string;
}> {
    try {
        // Tüm kanalları paralel olarak kontrol et
        const checks = await Promise.all(channelIds.map(async channelId => {
            const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getChatMember`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    chat_id: channelId,
                    user_id: env.TELEGRAM_BOT_TOKEN.split(':')[0]
                })
            });
            const result = await response.json() as TelegramMemberResponse;
            
            if (!result.ok || !result.result) {
                return { ok: false, error: `Could not get bot permissions for channel ${channelId}` };
            }

            const isAdmin = result.result.status === 'administrator';
            if (!isAdmin) {
                return { ok: false, error: `Bot is not admin in channel ${channelId}` };
            }

            // Source kanal için sadece admin kontrolü yeterli
            if (isSource) {
                return { ok: true };
            }

            // Hedef kanal için post yetkisi kontrolü
            if (!result.result.can_post_messages) {
                return { ok: false, error: `Bot cannot post messages in channel ${channelId}` };
            }

            return { ok: true };
        }));

        // Herhangi bir hata var mı kontrol et
        const error = checks.find(check => !check.ok);
        if (error) {
            return { ok: false, error: error.error };
        }

        return { ok: true };
    } catch (error) {
        return { ok: false, error: `Failed to check permissions: ${error}` };
    }
} 