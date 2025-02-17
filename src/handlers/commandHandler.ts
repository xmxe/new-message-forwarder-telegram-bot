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

import { BotRow, Env, ForwardingRule, StatsRow, TelegramChatResponse, TelegramMemberResponse } from '../types';
import { sendMessage } from '../telegram';
import { checkBotPermissions } from '../utils';
import { HELP_MESSAGE } from '../constants';

export async function handleCommand(text: string, message: any, env: Env): Promise<Response> {
    const chatId = message.chat.id;
    const userId = message.from?.id;
    const replied_message = message.reply_to_message;

    // Diğer komutlar için yetki kontrolü
    if (!env.ADMINS.includes(userId)) {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ You're not authorized to use this bot.`, env, 'HTML');
        return new Response('OK');
    }
    
    // /id komutu için özel işlem
    if (text === '/id') {
        let response = `📝 <b>Chat Information</b>\n\n`;
        
        // Chat ID
        response += `• Chat ID: <code>${chatId}</code>\n`;
        response += `• Type: <code>${message.chat.type}</code>\n`;
        
        // Kullanıcı bilgisi
        if (userId) {
            response += `• User ID: <code>${userId}</code>\n`;
        }

        // Kanal/Grup başlığı
        if (message.chat.title) {
            response += `• Title: <code>${message.chat.title}</code>\n`;
        }

        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, response, env, 'HTML');
        return new Response('OK');
    }

    if (text === '/start' || text === '/help') {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, HELP_MESSAGE, env, 'HTML');
        return new Response('OK');
    }

    if (text.startsWith('/set ')) {
        const query = text.substring(5).trim();
        const [sourceId, destinationsStr, types] = query.split(' ');
        
        const result = await setForward(parseInt(sourceId), destinationsStr, types, env);
        if (result.ok) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '✅ Forwarding rules have been set successfully.', env, 'HTML');
        } else {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error: ${result.error}`, env, 'HTML');
        }
        return new Response('OK');
    }

    if (text.startsWith('/unset ')) {
        const query = text.substring(7).trim();
        const sourceId = parseInt(query);
        const result = await unsetForward(sourceId, env);
        if (result.ok) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '✅ Forwarding rule has been removed successfully.', env, 'HTML');
        } else {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error: ${result.error}`, env, 'HTML');
        }
        return new Response('OK');
    }

    if (text === '/list') {
        return listForwardingRules(env, chatId);
    }

    if (text.startsWith('/check ')) {
        const channelId = parseInt(text.substring(7).trim());
        await checkChannel(channelId, env, chatId);
        return new Response('OK');
    }

    if (text.startsWith('/import')) {
        if(!replied_message){
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '❌ Reply to a JSON message.', env);
            return new Response('OK');
        }
        try {
            const jsonData = replied_message.text;
            const result = await importRules(jsonData, env);
            if (result.ok) {
                await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '✅ Rules imported successfully', env, 'HTML');
            } else {
                await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error: ${result.error}`, env, 'HTML');
            }
        } catch (error) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '❌ Invalid JSON data', env);
        }
        return new Response('OK');
    }

    if (text === '/export') {
        return exportRules(env, chatId);
    }

    if (text === '/stats') {
        return getStats(env, chatId);
    }

    return new Response('OK');
}

async function setForward(sourceId: number, destinationIds: string, types: string, env: Env): Promise<{
    ok: boolean;
    error?: string;
}> {
    try {
        // Source ve destination kontrolleri paralel olarak yap
        const desIDS = destinationIds.split(',').map(id => id.trim());
        const [sourceCheck, destCheck] = await Promise.all([
            checkBotPermissions([sourceId], env, true),
            checkBotPermissions(desIDS, env)
        ]);

        if (!sourceCheck.ok) {
            return { ok: false, error: sourceCheck.error };
        }

        if (!destCheck.ok) {
            return { ok: false, error: destCheck.error };
        }

        // Tüm kontroller başarılıysa kuralları ekle
        await env.DB.prepare('DELETE FROM forwarding WHERE source_id = ?')
            .bind(sourceId)
            .run();

        await env.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)')
            .bind(sourceId, destinationIds, types)
            .run();

        return { ok: true };
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        return { ok: false, error: `Failed to set forward rules: ${errorMessage}` };
    }
}

async function unsetForward(sourceId: number, env: Env): Promise<{
    ok: boolean;
    error?: string;
}> {
    try {
        // Önce kuralın var olup olmadığını kontrol et
        const existingRule = await env.DB.prepare('SELECT COUNT(*) as count FROM forwarding WHERE source_id = ?')
            .bind(sourceId)
            .first();

        if (!existingRule || existingRule.count === 0) {
            return { ok: false, error: `No forwarding rule found for Source ID ${sourceId}` };
        }

        await env.DB.prepare('DELETE FROM forwarding WHERE source_id = ?')
            .bind(sourceId)
            .run();

        return { ok: true };
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        return { ok: false, error: `Failed to remove forwarding rule: ${errorMessage}` };
    }
}

async function listForwardingRules(env: Env, chatId: number): Promise<Response> {
    try {
        const rules = await env.DB.prepare('SELECT * FROM forwarding ORDER BY source_id').all<ForwardingRule>();
        
        if (!rules.results?.length) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '📝 No rules found', env, 'HTML');
            return new Response('OK');
        }

        // Kuralları grupla
        const grouped: Record<number, { destinations: string[], types: string }> = {};

        for (const rule of rules.results) {
            const sid = Number(rule.source_id);
            if (!grouped[sid]) {
                grouped[sid] = { destinations: [], types: rule.message_types as string };
            }

            const destinationIds = rule.destination_ids.split(',').map(id => id.trim());
            grouped[sid].destinations.push(...destinationIds); // Tek tek ekleme
        }


        // Kanal başlıklarını al
        const getTitleForChat = async (chatId: number|string): Promise<string> => {
            try {
                const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getChat`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ chat_id: chatId })
                });
                const result = await response.json() as TelegramChatResponse;
                return result.ok && result.result ? result.result.title : 'Unknown';
            } catch {
                return 'Unknown';
            }
        };

        // Tüm başlıkları paralel olarak al
        const messagePromises = Object.entries(grouped).map(async ([sid, rule]) => {
            const sourceTitle = await getTitleForChat(Number(sid));
            const destTitles = await Promise.all(rule.destinations.map(async destId => {
                const title = await getTitleForChat(destId);
                return `<code>${destId}</code> (${title})`;
            }));

            return `📡 From: <code>${sid}</code> (${sourceTitle})\n` +
                   `└ To: ${destTitles.join(', ')}\n` +
                   `└ Types: <code>${rule.types}</code>`;
        });

        const messages = await Promise.all(messagePromises);
        const message = messages.join('\n\n');

        await sendMessage(
            env.TELEGRAM_BOT_TOKEN,
            chatId,
            `<b>📋 Active Rules:</b>\n\n${message}`,
            env,
            'HTML'
        );
        return new Response('OK');
    } catch (error) {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '❌ Error listing rules', env);
        return new Response('OK');
    }
}

async function checkChannel(channelId: number, env: Env, chatId: number): Promise<void> {
    try {
        const chatResponse = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getChat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: channelId })
        });
        const chatResult = await chatResponse.json() as TelegramChatResponse;
        
        const memberResponse = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getChatMember`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: channelId,
                user_id: env.TELEGRAM_BOT_TOKEN.split(':')[0]
            })
        });
        const memberResult = await memberResponse.json() as TelegramMemberResponse;

        if (chatResult.ok && chatResult.result) {
            const chat = chatResult.result;
            const message = `<b>📊 Channel Information</b>\n\n` +
                `<b>Basic Info:</b>\n` +
                `├ Title: <code>${chat.title}</code>\n` +
                `├ ID: <code>${chat.id}</code>\n` +
                `├ Type: <code>${chat.type}</code>\n` +
                `└ Link: ${chat.invite_link || 'N/A'}\n\n` +
                
                `<b>Settings:</b>\n` +
                `├ Visible History: ${chat.has_visible_history ? '✅' : '❌'}\n` +
                `├ Paid Media: ${chat.can_send_paid_media ? '✅' : '❌'}\n` +
                `├ Reactions: ${chat.available_reactions?.length ? '✅' : '❌'}\n` +
                `└ Max Reactions: ${chat.max_reaction_count || '0'}\n\n` +
                
                `<b>Bot Permissions:</b>\n` +
                `├ Status: <code>${memberResult.ok ? memberResult.result?.status || 'N/A' : 'Error'}</code>\n` +
                `├ Post Messages: ${memberResult.result?.can_post_messages ? '✅' : '❌'}\n` +
                `├ Edit Messages: ${memberResult.result?.can_edit_messages ? '✅' : '❌'}\n` +
                `├ Delete Messages: ${memberResult.result?.can_delete_messages ? '✅' : '❌'}\n` +
                `├ Invite Users: ${memberResult.result?.can_invite_users ? '✅' : '❌'}\n` +
                `├ Manage Chat: ${memberResult.result?.can_manage_chat ? '✅' : '❌'}\n` +
                `└ Change Info: ${memberResult.result?.can_change_info ? '✅' : '❌'}`;

            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, message, env, 'HTML');
        } else {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '❌ Could not get channel information', env);
        }
    } catch (error) {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '❌ Error checking channel', env);
    }
}

async function importRules(jsonData: string, env: Env): Promise<{
    ok: boolean;
    error?: string;
}> {
    try {
        const rules = JSON.parse(jsonData);
        
        // Önce tüm kanalları topla
        const sourceIds = new Set<number>();
        const destIds = new Set<string>();
        
        rules.forEach((rule: any) => {
            sourceIds.add(Number(rule.source_id));
            destIds.add(String(rule.destination_ids));
        });

        // Source kanalları kontrol et
        const sourceCheck = await checkBotPermissions(Array.from(sourceIds), env, true);
        if (!sourceCheck.ok) {
            return { ok: false, error: sourceCheck.error };
        }

        // Hedef kanalları kontrol et
        const destCheck = await checkBotPermissions(Array.from(destIds), env);
        if (!destCheck.ok) {
            return { ok: false, error: destCheck.error };
        }

        // Tüm kontroller başarılıysa kuralları ekle
        await env.DB.prepare('DELETE FROM forwarding').run();
        for (const rule of rules) {
            await env.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)')
                .bind(rule.source_id, rule.destination_ids, rule.message_types)
                .run();
        }

        return { ok: true };
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        return { ok: false, error: `Failed to import rules: ${errorMessage}` };
    }
}

async function exportRules(env: Env, chatId: number): Promise<Response> {
    try {
        const rules = await env.DB.prepare('SELECT * FROM forwarding').all();
        const jsonData = JSON.stringify(rules.results, null, 2);
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `<pre>${jsonData}</pre>`, env, 'HTML');
        return new Response('OK');
    } catch (error) {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '❌ Error exporting rules', env);
        return new Response('OK');
    }
}

async function getStats(env: Env, chatId: number): Promise<Response> {
    try {
        const stats = await env.DB.prepare(`
            SELECT f.source_id, f.destination_ids, s.total_forwards, s.last_forward
            FROM forwarding f
            LEFT JOIN stats s ON f.source_id = s.source_id
            ORDER BY f.source_id
        `).all<StatsRow>();

        if (!stats.results?.length) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '📊 No statistics available', env, 'HTML');
            return new Response('OK');
        }

        const bot = await env.DB.prepare(`
            SELECT *
            FROM bot
        `).first<BotRow>();

        if (!bot) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '❌ Bot information not found', env, 'HTML');
            return new Response('OK');
        }

        const totalRequests = 100000; // Ücretsiz kısımda toplam istek sayısı

        const sources = stats.results.map(row => {
            return (
                `📊 Source: <code>${row.source_id}</code>\n` +
                `├ Destination: <code>${row.destination_ids}</code>\n` +
                `├ Total Forwards: ${row.total_forwards || 0}\n` +
                `└ Last Forward: ${row.last_forward || 'Never'}`
            );
        }).join('\n\n');

        const cloudflareRequests = stats.results.reduce((sum, row) => sum + (bot.cloudflare_requests || 0), 0);
        const remainingRequests = totalRequests - cloudflareRequests;
        const percentageUsed = (cloudflareRequests / totalRequests) * 100;
        const filledBars = Math.floor(percentageUsed / 10);
        const emptyBars = 10 - filledBars;
        const barRepresentation = '■'.repeat(filledBars) + '□'.repeat(emptyBars);

        const cloudflareStats = `📡 Cloudflare Requests: ${cloudflareRequests}\n` +
            `├ Remaining Requests: ${remainingRequests}\n` +
            `└ Usage: [${barRepresentation}] (${percentageUsed.toFixed(2)}%)`;

        const message = `${sources}\n\n${cloudflareStats}`;

        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, message, env, 'HTML');
        return new Response('OK');
    } catch (error) {
        console.error('Error fetching stats:', error);
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error getting statistics.`, env);
        return new Response('OK');
    }
}
