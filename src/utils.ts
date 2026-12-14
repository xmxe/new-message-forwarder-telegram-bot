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
import { Env, TelegramChatResponse, TelegramMemberResponse } from './types';

/** Telegram 单条消息的字符上限 */
export const TELEGRAM_MESSAGE_LIMIT = 4096;

/** 一次命令里最多查多少次频道标题, 控制在 Workers 免费版单次调用 50 个子请求以内 */
const MAX_TITLE_LOOKUPS = 40;

/** 解析后的命令: 命令名(不含 / 和 @bot) + 以空白分隔的参数 */
export interface ParsedCommand {
    name: string;
    args: string[];
}

// 支持 /cmd、/cmd@BotName、/cmd args; 参数原样放在第 3 组
const COMMAND_PATTERN = /^\/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/;

/**
 * 转义 HTML 特殊字符, 避免频道标题里的 < > & 破坏 Telegram HTML 解析
 */
export function escapeHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * 通过 getChat API 获取频道/群组标题, 查不到(机器人不在其中等)时返回 Unknown
 */
export async function getChatTitle(chatId: number, env: Env): Promise<string> {
    try {
        const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getChat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId })
        });
        const result = await response.json() as TelegramChatResponse;
        return result.ok && result.result?.title ? result.result.title : 'Unknown';
    } catch {
        return 'Unknown';
    }
}

/**
 * 返回一条消息命中的所有类型码。
 * 相册里每条媒体在 Telegram 中是独立的一条 update, 共用 media_group_id,
 * 因此它既算自身媒体类型(如 p / v), 也算相册类型 m。
 */
export function detectMessageTypes(message: any): MessageType[] {
    const types: MessageType[] = [];
    if (message.video) types.push(MessageType.VIDEO);
    if (message.photo) types.push(MessageType.PHOTO);
    if (message.audio) types.push(MessageType.AUDIO);
    if (message.document) types.push(MessageType.DOCUMENT);
    if (message.text) types.push(MessageType.TEXT);
    if (message.media_group_id) types.push(MessageType.MEDIA_GROUP);
    return types;
}

export async function handleTelegramRequest(request: Request): Promise<Response> {
    try {
        const url = new URL(request.url);
        return new Response('OK');
    } catch (error) {
        return new Response('Error', { status: 500 });
    }
}

export function isAuthorized(userId: number|string|undefined, env: Env): boolean {
    if (userId === undefined || userId === null) return false;
    // ADMINS 可能是数组(在 wrangler.toml [vars] 中配置),也可能是逗号分隔的字符串(通过 wrangler secret 配置)
    const admins: string[] = Array.isArray(env.ADMINS)
        ? env.ADMINS.map(id => String(id))
        : String(env.ADMINS).split(',').map(id => id.trim());
    return admins.includes(String(userId));
}

/**
 * 标题解析器: 同一次命令里同一个 ID 只查一次, 并且限制最多查询次数,
 * 避免频道很多时超出 Workers 免费版单次调用 50 个子请求的上限。
 * 超出上限的 ID 直接显示 Unknown, 不影响命令本身执行。
 */
export function createTitleResolver(env: Env, maxLookups: number = MAX_TITLE_LOOKUPS): (chatId: number) => Promise<string> {
    const cache = new Map<number, Promise<string>>();
    return (chatId: number): Promise<string> => {
        let pending = cache.get(chatId);
        if (!pending) {
            pending = cache.size < maxLookups ? getChatTitle(chatId, env) : Promise.resolve('Unknown');
            cache.set(chatId, pending);
        }
        return pending;
    };
}

/**
 * 把长文本按行切成多条消息, 每条不超过 Telegram 4096 字符上限。
 * 本项目所有输出的 HTML 标签都在单行内闭合, 因此按行切不会把标签切坏。
 */
export function splitLongMessage(
    text: string,
    continuationHeader: string = '',
    maxLength: number = TELEGRAM_MESSAGE_LIMIT
): string[] {
    if (text.length <= maxLength) return [text];

    const chunks: string[] = [];
    let current = '';

    const pushLine = (line: string) => {
        const candidate = current === '' ? line : `${current}\n${line}`;
        if (current !== '' && candidate.length > maxLength) {
            chunks.push(current);
            current = `${continuationHeader}${line}`;
        } else {
            current = candidate;
        }
    };

    for (const line of text.split('\n')) {
        if (line.length <= maxLength) {
            pushLine(line);
            continue;
        }
        // 极端情况: 单行本身超长, 只能硬切(这一行的 HTML 标签可能被切断)
        if (current !== '') {
            chunks.push(current);
            current = '';
        }
        for (let i = 0; i < line.length; i += maxLength) {
            chunks.push(line.slice(i, i + maxLength));
        }
    }

    if (current !== '') chunks.push(current);
    return chunks;
}

/**
 * 解析命令文本。发给别的机器人(/cmd@OtherBot)的命令返回 null, 由调用方忽略。
 */
export function parseCommand(text: string, botUsername?: string): ParsedCommand | null {
    const match = COMMAND_PATTERN.exec(text.trim());
    if (!match) return null;

    const [, name, target, rawArgs] = match;
    if (target && botUsername && target.toLowerCase() !== botUsername.toLowerCase()) {
        return null;
    }

    return {
        name: name.toLowerCase(),
        args: (rawArgs ?? '').trim().split(/\s+/).filter(arg => arg !== '')
    };
}

/**
 * 下载 Telegram 文件内容(用于 /import 读取导出的 JSON 文件), 失败返回 null
 */
export async function downloadTelegramFile(env: Env, fileId: string): Promise<string | null> {
    try {
        const fileResponse = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getFile`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ file_id: fileId })
        });
        const fileResult = await fileResponse.json() as { ok: boolean; result?: { file_path?: string } };
        if (!fileResult.ok || !fileResult.result?.file_path) return null;

        const contentResponse = await fetch(
            `https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${fileResult.result.file_path}`
        );
        if (!contentResponse.ok) return null;
        return await contentResponse.text();
    } catch (error) {
        console.error('Error downloading Telegram file:', error);
        return null;
    }
}

export async function checkBotPermissions(channelIds: number[]| string[], env: Env, isSource: boolean = false): Promise<{
    ok: boolean;
    error?: string;
}> {
    try {
        // Tüm kanalları paralel olarak kontrol et
        const checks = await Promise.all(channelIds.map(async channelId => {
            // can_post_messages 只有"频道"管理员对象才有; 先确认聊天类型,
            // 否则群组/私聊目标会因为缺少这个字段被误判为"不能发消息"
            let chatType = 'channel';
            if (!isSource) {
                const chatResponse = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getChat`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ chat_id: channelId })
                });
                const chatResult = await chatResponse.json() as TelegramChatResponse;
                if (!chatResult.ok || !chatResult.result) {
                    return { ok: false, error: `Could not get chat info for channel ${channelId}. Is the bot a member?` };
                }
                chatType = chatResult.result.type;

                // 私聊目标: getChat 成功说明用户和机器人有过对话, 不需要(也没有)管理员身份
                if (chatType === 'private') {
                    return { ok: true };
                }
            }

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

            // 频道目标额外要求发帖权限; 群组/私聊管理员本身就能发言, 没有 can_post_messages 字段
            if (chatType === 'channel' && !result.result.can_post_messages) {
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