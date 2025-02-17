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

import { Env, ForwardingRule } from '../types';
import { sendMessage, copyMessage } from '../telegram';
import { handleCommand } from './commandHandler';
import { detectMessageType } from '../utils';
import { updateStats } from '../database';

export async function handleWebhook(botToken: string, botUsername: string, env: Env, request: Request): Promise<Response> {
    const json = await request.json() as any;
    
    // Bot'un kanala eklenme/çıkarılma durumlarını kontrol et
    if (json.my_chat_member) {
        const update = json.my_chat_member;
        const chat = update.chat;
        const oldStatus = update.old_chat_member?.status || 'unknown';
        const newStatus = update.new_chat_member?.status || 'unknown';
        
        let message = '';
        if (oldStatus !== 'administrator' && newStatus === 'administrator') {
            message = `✅ Bot was added to channel:\n` +
                     `• Title: <code>${chat.title}</code>\n` +
                     `• ID: <code>${chat.id}</code>\n` +
                     `• Type: ${chat.type}`;
        } else if (oldStatus === 'administrator' && newStatus !== 'administrator') {
            // Bot çıkarıldığında veritabanından sil
            await env.DB.prepare('DELETE FROM forwarding WHERE source_id = ?')
                .bind(chat.id)
                .run();
            
            message = `❌ Bot was removed from channel:\n` +
                     `• Title: <code>${chat.title}</code>\n` +
                     `• ID: <code>${chat.id}</code>\n` +
                     `• Type: ${chat.type}`;
        }

        if (message) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, env.LOG_CHAT, message, env, 'HTML');
        }
        return new Response('OK');
    }

    // Komut işleme (özel mesaj veya grup)
    if (json.message?.text?.startsWith('/')) {
        return handleCommand(json.message.text, json.message, env);
    }

    // Mesaj işleme
    const message = json.channel_post || json.message;
    if (!message) {
        return new Response('OK');
    }

    const chatId = message.chat.id;
    const messageType = detectMessageType(message);
    
    if (messageType) {
        // Kaynak kanal için kuralları bul
        const rules = await env.DB.prepare('SELECT * FROM forwarding WHERE source_id = ?')
        .bind(chatId)
        .all();

        if (rules.results?.length) {
            // Tüm forward işlemlerini paralel yap
            const forwardPromises = (rules.results as unknown as ForwardingRule[])
                .filter(rule => rule.message_types.includes(messageType))
                .map(async rule => {
                    // destination_ids değerini virgül ile ayırıp bir diziye dönüştür
                    const destinationIds = rule.destination_ids.split(',').map(id => id.trim());

                    // Her bir destination için copyMessage çağrısı yap
                    for (const destinationId of destinationIds) {
                        const messageId = await copyMessage(
                            env.TELEGRAM_BOT_TOKEN,
                            env,
                            chatId,
                            message.message_id,
                            destinationId
                        );

                        if (messageId) {
                            await updateStats(chatId, env);
                        }
                    }
                });

            // Tüm forward işlemlerini bekle
            await Promise.all(forwardPromises);
        }

    }

    return new Response('OK');
} 