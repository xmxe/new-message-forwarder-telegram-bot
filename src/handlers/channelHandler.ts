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
import { detectMessageTypes, getChatTitle, escapeHtml, isAuthorized, parseCommand } from '../utils';
import { updateStats, markUpdateProcessed } from '../database';

/** 转发失败告警的冷却时长: 同一 (源, 目标) 对 N 分钟内最多一条 LOG_CHAT 告警, 防止目标失效时每条消息都刷屏 */
const FORWARD_ALERT_COOLDOWN_MS = 15 * 60 * 1000;

/** 记录一条转发失败告警: 同一 (源, 目标) 对在冷却期内只告警一次, 防止目标持续失效时刷爆 LOG_CHAT 和 API 配额 */
async function logFailedForwardAlert(
    botToken: string,
    sourceId: number,
    destId: string,
    messageId: string | number,
    env: Env
): Promise<void> {
    console.error(`Forward failed: chat=${sourceId} msg=${messageId} dest=${destId}`);
    try {
        // 冷却期内: 已有该 (源, 目标) 的近期告警 → 只留日志, 不发群
        const last = await env.DB.prepare(
            'SELECT alerted_at FROM failure_alerts WHERE source_id = ? AND destination_id = ?'
        ).bind(sourceId, destId).first<{ alerted_at: number }>();
        if (last && Date.now() - Number(last.alerted_at) < FORWARD_ALERT_COOLDOWN_MS) {
            return;
        }

        const [sourceTitle, destTitle] = await Promise.all([
            getChatTitle(sourceId, env),
            getChatTitle(Number(destId), env),
        ]);
        await env.DB.prepare(
            'INSERT INTO failure_alerts (source_id, destination_id, alerted_at) VALUES (?, ?, ?) ' +
            'ON CONFLICT(source_id, destination_id) DO UPDATE SET alerted_at = ?'
        ).bind(sourceId, destId, Date.now(), Date.now()).run();
        await sendMessage(
            botToken,
            env.LOG_CHAT,
            `⚠️ Forward failed\n` +
             `• Source: <code>${sourceId}</code> (${escapeHtml(sourceTitle)})\n` +
             `• Message: <code>${messageId}</code>\n` +
             `• Destination: <code>${destId}</code> (${escapeHtml(destTitle)})\n` +
             `• (Alerts for this source→destination pair are throttled to one per 15 minutes)`,
            env,
            'HTML'
        );
    } catch (error) {
        // 告警路径本身不能拖垮 webhook
        console.error('Failed to send forward-failure alert:', error);
    }
}

/**
 * 执行转发。放在 ctx.waitUntil 里跑, 单个源/目标失败不影响其它目标, 也不会抛到 webhook 外层。
 */
async function forwardMessage(chatId: number, message: any, messageTypes: string[], env: Env): Promise<void> {
    try {
        const rules = await env.DB.prepare('SELECT * FROM forwarding WHERE source_id = ?')
            .bind(chatId)
            .all<ForwardingRule>();

        if (!rules.results?.length) return;

        let successCount = 0;

        for (const rule of rules.results) {
            const ruleTypes = String(rule.message_types || '');
            // 命中规则里任意一个类型码即转发(相册里的照片同时算 p 和 m)
            if (!messageTypes.some(type => ruleTypes.includes(type))) continue;

            const destinationIds = String(rule.destination_ids || '')
                .split(',')
                .map(id => id.trim())
                .filter(id => id !== '');

            for (const destinationId of destinationIds) {
                const copiedMessageId = await copyMessage(
                    env.TELEGRAM_BOT_TOKEN,
                    env,
                    chatId,
                    message.message_id,
                    destinationId
                );

                if (copiedMessageId) {
                    successCount++;
                } else {
                    // Başarısız forward: LOG_CHAT'e uyarı gönder (15dk soğutma içinde), sessizce kaybolmasın
                    await logFailedForwardAlert(env.TELEGRAM_BOT_TOKEN, chatId, destinationId, message.message_id, env);
                }
            }
        }

        // 一条消息只写一次统计(按成功目标数累加), 减少 D1 写入
        if (successCount > 0) {
            await updateStats(chatId, env, successCount);
        }
    } catch (error) {
        // waitUntil 里的异常没人接, 记日志避免 unhandled rejection
        console.error('forwardMessage failed:', error);
    }
}

export async function handleWebhook(
    botToken: string,
    botUsername: string,
    env: Env,
    request: Request,
    ctx?: ExecutionContext
): Promise<Response> {
    // 强制校验 Telegram 每次更新附带的 secret token 头, 拒绝未知来源。
    // 未配置 TELEGRAM_WEBHOOK_SECRET 时拒绝处理: 没有来源校验的 webhook 允许任何人伪造
    // 管理员消息(篡改/清空转发规则)或伪造频道消息, 因此视为部署未完成。
    // 配置后需重新调用一次 /init (setWebhook 会带上 secret_token)。
    if (!env.TELEGRAM_WEBHOOK_SECRET) {
        console.error('TELEGRAM_WEBHOOK_SECRET is not configured; refusing to process webhook updates.');
        return new Response('Forbidden', { status: 403 });
    }
    const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
    if (secret !== env.TELEGRAM_WEBHOOK_SECRET) {
        return new Response('Forbidden', { status: 403 });
    }

    let json: any;
    try {
        json = await request.json();
    } catch {
        return new Response('Bad Request', { status: 400 });
    }

    // 幂等: Telegram 超时/收到 5xx 时会重发同一条 update, 跳过已处理过的 update_id 避免重复转发
    if (!(await markUpdateProcessed(typeof json.update_id === 'number' ? json.update_id : undefined, env))) {
        return new Response('OK');
    }

    // 防御性校验: 消息类型字段必须是字符串, 否则后续 startsWith 等操作会抛 500
    const commandText: string | undefined =
        typeof json.message?.text === 'string' ? json.message.text : undefined;

    // Bot'un kanala eklenme/çıkarılma durumlarını kontrol et
    if (json.my_chat_member) {
        const update = json.my_chat_member;
        const chat = update.chat;
        const oldStatus = update.old_chat_member?.status || 'unknown';
        const newStatus = update.new_chat_member?.status || 'unknown';

        let message = '';
        if (oldStatus !== 'administrator' && newStatus === 'administrator') {
            message = `✅ Bot was added to channel:\n` +
                     `• Title: <code>${escapeHtml(chat.title ?? '')}</code>\n` +
                     `• ID: <code>${chat.id}</code>\n` +
                     `• Type: ${chat.type}`;
        } else if (oldStatus === 'administrator' && newStatus !== 'administrator') {
            // Bot çıkarıldığında ilgili kuralları temizle:
            // - Kaynak kanal ise: kuralı tamamen sil
            // - Sadece hedef kanal ise: listeden çıkar, tüm hedefler kalkarsa kuralı sil
            await cleanupRulesForRemovedChannel(chat.id, env);

            message = `❌ Bot was removed from channel:\n` +
                     `• Title: <code>${escapeHtml(chat.title ?? '')}</code>\n` +
                     `• ID: <code>${chat.id}</code>\n` +
                     `• Type: ${chat.type}\n` +
                     `• Related forwarding rules have been cleaned up`;
        }

        if (message) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, env.LOG_CHAT, message, env, 'HTML');
        }
        return new Response('OK');
    }

    // Komut işleme (özel mesaj veya grup)
    // /id /help /start 对所有人开放(查 ID、看帮助); 其它命令只有 authorized 管理员可用。
    // 普通用户在被监控的群里发 /xxx 不应收到机器人回复(会刷噪音), 且他们不是操作者, 命令对其无效。
    if (commandText?.startsWith('/')) {
        const command = parseCommand(commandText, botUsername);
        // 发给其它机器人的命令(/cmd@OtherBot)直接忽略, 也不要当成文本转发出去
        if (!command) return new Response('OK');

        if (isAuthorized(json.message?.from?.id, env) || ['id', 'help', 'start'].includes(command.name)) {
            return handleCommand(command, json.message, env);
        }
        return new Response('OK');
    }

    // Mesaj işleme
    const message = json.channel_post || json.message;
    if (!message) {
        return new Response('OK');
    }

    const chatId = message.chat?.id;
    const messageTypes = detectMessageTypes(message);

    if (chatId !== undefined && messageTypes.length > 0) {
        // 先回 200, 转发放到 waitUntil 里异步做: Telegram 等太久会超时重发, 那样会重复转发
        const task = forwardMessage(chatId, message, messageTypes, env);
        if (ctx) {
            ctx.waitUntil(task);
        } else {
            await task;
        }
    }

    return new Response('OK');
}

/**
 * 机器人被移出某频道后清理转发规则:
 * - 该频道是"源"时: 整条规则失效, 删除
 * - 该频道只是"目标"之一时: 从目标列表移除; 若目标列表为空, 删除整条规则
 */
async function cleanupRulesForRemovedChannel(chatId: number, env: Env): Promise<void> {
    const rules = await env.DB.prepare('SELECT * FROM forwarding').all<ForwardingRule>();
    if (!rules.results?.length) return;

    for (const rule of rules.results) {
        const sourceId = Number(rule.source_id);
        const destinationIds = String(rule.destination_ids).split(',').map(id => id.trim()).filter(id => id !== '');

        if (sourceId === chatId) {
            await env.DB.batch([
                env.DB.prepare('DELETE FROM forwarding WHERE source_id = ?').bind(sourceId),
                env.DB.prepare('DELETE FROM stats WHERE source_id = ?').bind(sourceId)
            ]);
            continue;
        }

        const remaining = destinationIds.filter(id => Number(id) !== chatId);
        if (destinationIds.some(id => Number(id) === chatId)) {
            if (remaining.length > 0) {
                await env.DB.prepare('UPDATE forwarding SET destination_ids = ? WHERE source_id = ?')
                    .bind(remaining.join(','), sourceId)
                    .run();
            } else {
                await env.DB.batch([
                    env.DB.prepare('DELETE FROM forwarding WHERE source_id = ?').bind(sourceId),
                    env.DB.prepare('DELETE FROM stats WHERE source_id = ?').bind(sourceId)
                ]);
            }
        }
    }
}