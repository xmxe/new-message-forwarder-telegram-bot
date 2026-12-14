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

import { Env, ForwardingRule, StatsRow, TelegramChatResponse, TelegramMemberResponse } from '../types';
import { sendMessage, sendDocument } from '../telegram';
import {
    checkBotPermissions,
    isAuthorized,
    escapeHtml,
    createTitleResolver,
    splitLongMessage,
    downloadTelegramFile,
    ParsedCommand
} from '../utils';
import { HELP_MESSAGE, MessageType } from '../constants';

// 合法的类型代码(来自 MessageType 枚举值: d/a/v/p/t/m)
const VALID_TYPE_CODES: string[] = Object.values(MessageType);

const USAGE_SET = 'Usage: /set <sourceID> <destID[,destID...]> <types (v=video, p=photo, a=audio, d=document, t=text, m=album)>\n(multiple destinations: comma-separated, no spaces)';
const USAGE_UNSET = 'Usage: /unset <sourceID>\n(e.g. /unset -100123456)';
const USAGE_CHECK = 'Usage: /check <chatID>\n(e.g. /check -100123456)';

// 管理类命令: 这些命令会取消已等待的清空确认(查询类 /id /help /start 不取消)
const CLEAR_CANCELING_COMMANDS = ['set', 'unset', 'list', 'check', 'import', 'export', 'stats'];

/** 规范化目标列表: 逗号拆分、去空格、丢弃空项 */
function normalizeDestinationIds(raw: string|number|undefined|null): string[] {
    return String(raw ?? '').split(',').map(id => id.trim()).filter(id => id !== '');
}

/** 严格校验 Telegram 数字 ID: 只接受可选的负号和数字, 拒绝 "1abc" 这类输入 */
function isChatId(value: string): boolean {
    return /^-?\d+$/.test(value) && Number.isSafeInteger(Number(value));
}

/** 解析数字 ID, 不合法返回 null */
function parseId(value: string | undefined): number | null {
    if (!value || !isChatId(value)) return null;
    return Number(value);
}

/** 校验规则字段(/set 与 /import 同一套规则), 返回错误信息; 通过返回 null */
function validateRuleFields(sourceId: number, des: string[], types: string): string | null {
    if (!Number.isSafeInteger(sourceId)) {
        return `Invalid source ID. ${USAGE_SET}`;
    }
    if (des.length === 0 || des.some(id => !isChatId(id))) {
        return `Invalid or missing destination ID(s). ${USAGE_SET}`;
    }
    const typeStr = String(types || '');
    if (typeStr.length === 0) {
        return `No message types given. ${USAGE_SET}`;
    }
    const invalid = Array.from(new Set(typeStr.split('').filter(ch => !VALID_TYPE_CODES.includes(ch))));
    if (invalid.length > 0) {
        return `Invalid type code(s): ${invalid.join(', ')}. ${USAGE_SET}`;
    }
    // 拒绝目标列表包含源 ID: 否则会形成无限自我转发循环
    if (des.some(id => Number(id) === sourceId)) {
        return `Destination list contains the source ID (${sourceId}); forwarding a channel to itself would loop infinitely.`;
    }
    return null;
}

/** 从一行规则里取出目标 ID 列表 */
function destinationIdsOf(rule: ForwardingRule): number[] {
    return String(rule.destination_ids || '')
        .split(',')
        .map(id => id.trim())
        .filter(id => id !== '')
        .map(id => Number(id))
        .filter(id => Number.isSafeInteger(id));
}

/** 从数据库读出转发图: 源 ID → 目标 ID 列表 */
async function loadForwardingGraph(env: Env): Promise<Map<number, number[]>> {
    const rules = await env.DB.prepare('SELECT * FROM forwarding').all<ForwardingRule>();
    const graph = new Map<number, number[]>();
    for (const rule of rules.results ?? []) {
        graph.set(Number(rule.source_id), destinationIdsOf(rule));
    }
    return graph;
}

/**
 * 在转发图里 BFS 找 from → to 的路径, 找不到返回 null。
 * 找到路径说明消息最终会被送回来, 构成死循环。
 */
function findPathInGraph(graph: Map<number, number[]>, from: number, to: number): number[] | null {
    if (from === to) return [from];

    const previous = new Map<number, number>();
    const visited = new Set<number>([from]);
    const queue: number[] = [from];

    while (queue.length > 0) {
        const current = queue.shift() as number;
        for (const next of graph.get(current) ?? []) {
            if (visited.has(next)) continue;
            visited.add(next);
            previous.set(next, current);

            if (next === to) {
                const path = [to];
                let node = to;
                while (node !== from) {
                    node = previous.get(node) as number;
                    path.unshift(node);
                }
                return path;
            }
            queue.push(next);
        }
    }
    return null;
}

/** 新规则 sourceId → destIds 是否会形成环: 任一目标能沿现有规则绕回 sourceId 即是死循环 */
function findForwardingLoop(graph: Map<number, number[]>, sourceId: number, destIds: number[]): number[] | null {
    for (const destId of destIds) {
        const path = findPathInGraph(graph, destId, sourceId);
        if (path) return [sourceId, ...path];
    }
    return null;
}

/** 把长文本按 4096 上限拆成多条消息发送, 发送失败只记日志(发不出去时也没法在同一个聊天里提示) */
async function sendChunked(env: Env, chatId: number, text: string, continuationHeader: string): Promise<void> {
    for (const chunk of splitLongMessage(text, continuationHeader)) {
        const result = await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, chunk, env, 'HTML');
        if (!result?.ok) {
            console.error('Failed to send message chunk:', result?.description);
        }
    }
}

export async function handleCommand(command: ParsedCommand, message: any, env: Env): Promise<Response> {
    const chatId = message.chat.id;
    const userId = message.from?.id;

    // /id, /help, /start tüm kullanıcılara açık (ID öğrenme ve yardım)
    if (command.name === 'id') {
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
            response += `• Title: <code>${escapeHtml(message.chat.title)}</code>\n`;
        }

        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, response, env, 'HTML');
        return new Response('OK');
    }

    if (command.name === 'start' || command.name === 'help') {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, HELP_MESSAGE, env, 'HTML');
        return new Response('OK');
    }

    // Diğer komutlar için yetki kontrolü
    if (!isAuthorized(userId, env)) {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId,
            `❌ You're not authorized to use this bot.\n` +
            `Ask an admin to add your user ID to the allowlist.\n` +
            `(Send /id in this chat to see your ID)`, env, 'HTML');
        return new Response('OK');
    }

    // 管理员执行管理类命令(如 /list、/set)时取消待确认的清空, 需重新 /clear;
    // 放在权限检查之后, 被拒绝的命令不产生副作用
    if (CLEAR_CANCELING_COMMANDS.includes(command.name)) {
        await cancelPendingClear(env);
    }

    switch (command.name) {
        case 'set': {
            const [sourceStr, destinationsStr, types] = command.args;
            const sourceId = parseId(sourceStr);

            if (command.args.length !== 3 || sourceId === null) {
                await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Invalid arguments.\n${USAGE_SET}`, env, 'HTML');
                return new Response('OK');
            }

            const result = await setForward(sourceId, normalizeDestinationIds(destinationsStr), types || '', env);
            if (result.ok) {
                await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '✅ Forwarding rules have been set successfully.', env, 'HTML');
            } else {
                await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error: ${result.error}`, env, 'HTML');
            }
            return new Response('OK');
        }

        case 'unset': {
            const sourceId = parseId(command.args[0]);
            if (command.args.length !== 1 || sourceId === null) {
                await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Invalid source ID.\n${USAGE_UNSET}`, env, 'HTML');
                return new Response('OK');
            }

            const result = await unsetForward(sourceId, env);
            if (result.ok) {
                await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '✅ Forwarding rule has been removed successfully.', env, 'HTML');
            } else {
                await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error: ${result.error}`, env, 'HTML');
            }
            return new Response('OK');
        }

        case 'list':
            return listForwardingRules(env, chatId);

        case 'check': {
            const channelId = parseId(command.args[0]);
            if (command.args.length !== 1 || channelId === null) {
                await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Invalid chat ID.\n${USAGE_CHECK}`, env, 'HTML');
                return new Response('OK');
            }
            await checkChannel(channelId, env, chatId);
            return new Response('OK');
        }

        case 'import':
            return importRulesFromReply(message, env, chatId);

        case 'export':
            return exportRules(env, chatId);

        case 'clear':
            return clearAllForwardingRules(env, chatId);

        case 'confirm':
            return confirmClearAllForwardingRules(env, chatId);

        case 'stats':
            return getStats(env, chatId);

        default:
            return new Response('OK');
    }
}

/** 取消待确认的清空(发其它命令时调用); 表尚未创建(老部署未重新 /init)时静默跳过 */
async function cancelPendingClear(env: Env): Promise<void> {
    try {
        await env.DB.prepare('DELETE FROM pending_clear').run();
    } catch (error) {
        console.error('cancelPendingClear skipped (has /init been run?):', error);
    }
}

/** 开始 10 分钟待确认窗口: 记录待确认时间戳 */
async function clearAllForwardingRules(env: Env, chatId: number): Promise<Response> {
    try {
        const count = await env.DB.prepare('SELECT COUNT(*) as c FROM forwarding').first<any>();
        const ruleCount = Number(count?.c || 0);

        if (ruleCount === 0) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '📝 No forwarding rules to clear.', env, 'HTML');
            return new Response('OK');
        }

        await env.DB.prepare('INSERT INTO pending_clear (id, created_at) VALUES (0, ?) ' +
            'ON CONFLICT(id) DO UPDATE SET created_at = ?')
            .bind(Date.now(), Date.now())
            .run();

        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId,
            `⚠️ <b>Clear pending</b>\n` +
            `This will delete <b>${ruleCount}</b> forwarding rule(s).\n` +
            `Reply with <code>/confirm</code> within <b>10 minutes</b> to proceed.\n` +
            `Sending any other command cancels this — run /clear again to restart.`,
            env, 'HTML');
        return new Response('OK');
    } catch (error) {
        console.error('Error clearing rules:', error);
        const reason = error instanceof Error ? error.message : 'unknown error';
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error: ${reason}`, env, 'HTML');
        return new Response('OK');
    }
}

/** 确认清空: 10 分钟内且未取消 → 执行; 否则提示重新 /clear */
async function confirmClearAllForwardingRules(env: Env, chatId: number): Promise<Response> {
    try {
        const pending = await env.DB.prepare('SELECT created_at FROM pending_clear WHERE id = 0').first<any>();

        if (!pending) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId,
                `❌ No pending /clear to confirm.\nSend /clear first to start the 10-minute window.`, env, 'HTML');
            return new Response('OK');
        }

        const ageMs = Date.now() - Number(pending.created_at);
        if (ageMs > 10 * 60 * 1000) {
            await env.DB.prepare('DELETE FROM pending_clear').run();
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId,
                `⌛ The 10-minute window has expired.\nSend /clear to start a new one.`, env, 'HTML');
            return new Response('OK');
        }

        // 执行清空 (stats 同步清空, 避免残留数据只增不删)
        await env.DB.batch([
            env.DB.prepare('DELETE FROM forwarding'),
            env.DB.prepare('DELETE FROM stats')
        ]);
        await env.DB.prepare('DELETE FROM pending_clear').run();

        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '✅ All forwarding rules have been cleared.', env, 'HTML');
        return new Response('OK');
    } catch (error) {
        console.error('Error confirming clear:', error);
        const reason = error instanceof Error ? error.message : 'unknown error';
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error: ${reason}`, env, 'HTML');
        return new Response('OK');
    }
}

async function setForward(sourceId: number, destinationIds: string[], types: string, env: Env): Promise<{
    ok: boolean;
    error?: string;
}> {
    const typeStr = String(types || '');

    // 参数校验(与 /import 共用同一套规则)
    const fieldError = validateRuleFields(sourceId, destinationIds, typeStr);
    if (fieldError) {
        return { ok: false, error: fieldError };
    }

    try {
        // Source ve destination kontrolleri paralel olarak yap
        const [sourceCheck, destCheck] = await Promise.all([
            checkBotPermissions([sourceId], env, true),
            checkBotPermissions(destinationIds, env)
        ]);

        if (!sourceCheck.ok) {
            return { ok: false, error: sourceCheck.error };
        }

        if (!destCheck.ok) {
            return { ok: false, error: destCheck.error };
        }

        // 环检测: 在"应用本次修改后"的转发图上检查, 任一目标能绕回源就拒绝。
        // 直接建图而不是只查反向规则, 这样 A→B→C→A 这种多跳环也能拦住;
        // 先替换源的出边, 避免把"本次会被覆盖的旧规则"误算进去。
        const graph = await loadForwardingGraph(env);
        const numericDestIds = destinationIds.map(id => Number(id));
        graph.set(sourceId, numericDestIds);

        const loop = findForwardingLoop(graph, sourceId, numericDestIds);
        if (loop) {
            return { ok: false, error: `Refusing to create a forwarding loop: ${loop.join(' → ')}` };
        }

        // 删除旧规则与写入新规则放在同一批里, 避免中途失败出现"旧规则已删、新规则没写"的空档
        await env.DB.batch([
            env.DB.prepare('DELETE FROM forwarding WHERE source_id = ?').bind(sourceId),
            env.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)')
                .bind(sourceId, destinationIds.join(','), typeStr)
        ]);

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

        await env.DB.batch([
            env.DB.prepare('DELETE FROM forwarding WHERE source_id = ?').bind(sourceId),
            env.DB.prepare('DELETE FROM stats WHERE source_id = ?').bind(sourceId)
        ]);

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

        const parsed = rules.results.map(rule => ({
            sourceId: Number(rule.source_id),
            destinations: String(rule.destination_ids || '').split(',').map(id => id.trim()).filter(id => id !== ''),
            types: String(rule.message_types || '')
        }));

        // 先并行查标题(解析器自动去重并限制查询次数, 防止超出子请求上限)
        const resolveTitle = createTitleResolver(env);
        const allIds = new Set<number>();
        parsed.forEach(rule => {
            allIds.add(rule.sourceId);
            rule.destinations.forEach(id => allIds.add(Number(id)));
        });
        const titles = new Map<number, string>();
        await Promise.all(Array.from(allIds).map(async id => {
            titles.set(id, await resolveTitle(id));
        }));
        const titleOf = (id: number) => escapeHtml(titles.get(id) ?? 'Unknown');

        // 每行都是自闭合的 HTML, 方便超长时按行拆成多条消息
        const lines: string[] = [];
        for (const rule of parsed) {
            lines.push(`📡 From: <code>${rule.sourceId}</code> (${titleOf(rule.sourceId)})`);
            for (const destId of rule.destinations) {
                lines.push(`├ To: <code>${destId}</code> (${titleOf(Number(destId))})`);
            }
            lines.push(`└ Types: <code>${escapeHtml(rule.types)}</code>`);
            lines.push('');
        }

        await sendChunked(
            env,
            chatId,
            `<b>📋 Active Rules:</b>\n\n${lines.join('\n')}`,
            `<b>📋 Active Rules</b> (continued)\n\n`
        );
        return new Response('OK');
    } catch (error) {
        console.error('Error listing rules:', error);
        const reason = error instanceof Error ? error.message : 'unknown error';
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error listing rules: ${reason}`, env);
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
                `├ Title: <code>${escapeHtml(chat.title ?? '')}</code>\n` +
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
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId,
                `❌ Couldn't get information for chat ${channelId}.\n` +
                `Most likely the bot is not a member of that chat (or the ID is wrong).`, env);
        }
    } catch (error) {
        console.error('Error checking channel:', error);
        const reason = error instanceof Error ? error.message : 'unknown error';
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error checking channel: ${reason}`, env);
    }
}

/** 处理 /import: 优先读被回复消息的文本, 其次读被回复的 .json 文件 */
async function importRulesFromReply(message: any, env: Env, chatId: number): Promise<Response> {
    const repliedMessage = message.reply_to_message;

    let jsonData: string | undefined;
    if (typeof repliedMessage?.text === 'string') {
        jsonData = repliedMessage.text;
    } else if (repliedMessage?.document?.file_id) {
        jsonData = await downloadTelegramFile(env, repliedMessage.document.file_id) ?? undefined;
    }

    if (!jsonData) {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId,
            `❌ /import needs the exported JSON.\n` +
            `How to import:\n` +
            `1. Send /export to get the current rules as a .json file\n` +
            `2. Reply to that file with /import`, env);
        return new Response('OK');
    }

    const result = await importRules(jsonData, env);
    if (result.ok) {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '✅ Rules imported successfully (all previous rules were replaced)', env, 'HTML');
    } else {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error: ${result.error}`, env, 'HTML');
    }
    return new Response('OK');
}

async function importRules(jsonData: string, env: Env): Promise<{
    ok: boolean;
    error?: string;
}> {
    let rules: any;
    try {
        rules = JSON.parse(jsonData);
    } catch {
        return { ok: false, error: 'The exported file/message is not valid JSON' };
    }

    if (!Array.isArray(rules)) {
        return { ok: false, error: 'Expected a JSON array of rules, e.g. [{...}, ...]' };
    }

    try {
        // 逐条做字段校验(与 /set 同一套规则): 类型代码、目标含源 ID 自环等
        const normalized: Array<{ source_id: number; destination_ids: string; message_types: string }> = [];
        for (let i = 0; i < rules.length; i++) {
            const rule = rules[i];
            const sourceId = Number(rule?.source_id);
            const desIds = normalizeDestinationIds(rule?.destination_ids);
            const typeStr = String(rule?.message_types || '');

            const fieldError = validateRuleFields(sourceId, desIds, typeStr);
            if (fieldError) {
                return { ok: false, error: `Rule #${i + 1}: ${fieldError}` };
            }
            normalized.push({ source_id: sourceId, destination_ids: desIds.join(','), message_types: typeStr });
        }

        // 用"导入后的规则集合"建图做环检测。/import 是全量替换, 只检查新规则本身,
        // 因此把 A→B 改成 B→A 这种合法换向不会被误判为冲突。
        const graph = new Map<number, number[]>();
        for (const rule of normalized) {
            if (graph.has(rule.source_id)) {
                return { ok: false, error: `Duplicate rule for source ID ${rule.source_id} in the imported JSON` };
            }
            graph.set(rule.source_id, rule.destination_ids.split(',').map(id => Number(id.trim())));
        }
        for (const [sourceId, destIds] of graph) {
            const loop = findForwardingLoop(graph, sourceId, destIds);
            if (loop) {
                return {
                    ok: false,
                    error: `Import would create a forwarding loop: ${loop.join(' → ')}. No rules were changed.`
                };
            }
        }

        // 全部字段合法后再做权限检查
        const sourceIds = new Set<number>();
        const destIds = new Set<string>();
        normalized.forEach(rule => {
            sourceIds.add(rule.source_id);
            rule.destination_ids.split(',').forEach(id => destIds.add(id));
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

        // Tüm kontroller başarılıysa kuralları TEK atomik işlemle ekle:
        // batch 失败则整体回滚, 不会出现"旧规则已清、新规则写了一半"
        const newSourceIds = Array.from(new Set(normalized.map(rule => rule.source_id)));
        const statements = [
            env.DB.prepare('DELETE FROM forwarding'),
            ...normalized.map(rule =>
                env.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)')
                    .bind(rule.source_id, rule.destination_ids, rule.message_types)
            )
        ];

        // stats 孤儿清理: 没有规则指向的源, 其统计一并删除(防止 stats 只增不删)
        if (newSourceIds.length > 0) {
            statements.push(
                env.DB.prepare(
                    `DELETE FROM stats WHERE source_id NOT IN (${newSourceIds.map(() => '?').join(', ')})`
                ).bind(...newSourceIds)
            );
        } else {
            statements.push(env.DB.prepare('DELETE FROM stats'));
        }

        await env.DB.batch(statements);

        return { ok: true };
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        return { ok: false, error: `Failed to import rules: ${errorMessage}` };
    }
}

async function exportRules(env: Env, chatId: number): Promise<Response> {
    try {
        const rules = await env.DB.prepare('SELECT * FROM forwarding ORDER BY source_id').all();
        const count = rules.results?.length || 0;

        if (count === 0) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, '📝 No rules to export.', env, 'HTML');
            return new Response('OK');
        }

        // 规则多时 JSON 会超过单条消息 4096 字符的上限, 所以直接发 .json 文件
        const jsonData = JSON.stringify(rules.results, null, 2);
        const filename = `forwarding-rules-${new Date().toISOString().slice(0, 10)}.json`;
        const result = await sendDocument(
            env.TELEGRAM_BOT_TOKEN,
            chatId,
            filename,
            jsonData,
            `📦 Exported ${count} rule(s). Reply to this file with /import.`
        );

        if (!result.ok) {
            await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId,
                `❌ Export failed: ${result.description ?? 'unknown error'}`, env);
        }
        return new Response('OK');
    } catch (error) {
        console.error('Error exporting rules:', error);
        const reason = error instanceof Error ? error.message : 'unknown error';
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error exporting rules: ${reason}`, env);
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

        // 先并行拉取所有相关 ID 的频道/群组名称(解析器负责去重和限制次数)
        const resolveTitle = createTitleResolver(env);
        const parsed = stats.results.map(row => ({
            sourceId: Number(row.source_id),
            destinations: String(row.destination_ids || '').split(',').map(id => id.trim()).filter(id => id !== ''),
            totalForwards: Number(row.total_forwards) || 0,
            lastForward: String(row.last_forward || 'Never')
        }));

        const allIds = new Set<number>();
        parsed.forEach(row => {
            allIds.add(row.sourceId);
            row.destinations.forEach(id => allIds.add(Number(id)));
        });
        const titles = new Map<number, string>();
        await Promise.all(Array.from(allIds).map(async id => {
            titles.set(id, await resolveTitle(id));
        }));
        const titleOf = (id: number) => escapeHtml(titles.get(id) ?? 'Unknown');

        const lines: string[] = [];
        for (const row of parsed) {
            lines.push(`📊 Source: <code>${row.sourceId}</code> (${titleOf(row.sourceId)})`);
            for (const destId of row.destinations) {
                lines.push(`├ Destination: <code>${destId}</code> (${titleOf(Number(destId))})`);
            }
            lines.push(`├ Total Forwards: ${row.totalForwards}`);
            lines.push(`└ Last Forward: ${escapeHtml(row.lastForward)}`);
            lines.push('');
        }

        await sendChunked(
            env,
            chatId,
            `<b>📊 Forwarding Statistics</b>\n\n${lines.join('\n')}`,
            `<b>📊 Forwarding Statistics</b> (continued)\n\n`
        );
        return new Response('OK');
    } catch (error) {
        console.error('Error fetching stats:', error);
        const reason = error instanceof Error ? error.message : 'unknown error';
        await sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, `❌ Error getting statistics: ${reason}`, env);
        return new Response('OK');
    }
}