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

import { Env } from './types';
import { setWebhook } from './telegram';

export async function initializeDatabase(env: Env): Promise<Response> {
    // 没有 webhook 密钥就无法校验请求来源, 部署视为未完成: 直接报错而不是"假成功"
    if (!env.TELEGRAM_WEBHOOK_SECRET) {
        return new Response('ERR: TELEGRAM_WEBHOOK_SECRET is not configured', { status: 500 });
    }
    if (!env.SERVER_URL || !env.MASTER_WEBHOOK_PATH) {
        return new Response('ERR: SERVER_URL and MASTER_WEBHOOK_PATH must be configured', { status: 500 });
    }

    const forwardingTable = `CREATE TABLE IF NOT EXISTS forwarding (
        source_id INTEGER PRIMARY KEY,
        destination_ids TEXT,
        message_types TEXT
    )`;

    const statsTable = `CREATE TABLE IF NOT EXISTS stats (
        source_id INTEGER PRIMARY KEY,
        total_forwards INTEGER DEFAULT 0,
        last_forward TEXT
    )`;

    const botTable = `CREATE TABLE IF NOT EXISTS bot (
        id INTEGER PRIMARY KEY DEFAULT 0,
        cloudflare_requests INTEGER DEFAULT 0,
        cloudflare_last_reset_date INTEGER DEFAULT 0
    )`;

    const pendingClearTable = `CREATE TABLE IF NOT EXISTS pending_clear (
        id INTEGER PRIMARY KEY DEFAULT 0,
        created_at INTEGER DEFAULT 0
    )`;

    const failureAlertsTable = `CREATE TABLE IF NOT EXISTS failure_alerts (
        source_id INTEGER NOT NULL,
        destination_id TEXT NOT NULL,
        alerted_at INTEGER NOT NULL,
        PRIMARY KEY (source_id, destination_id)
    )`;

    // 已处理过的 update_id, 用于丢弃 Telegram 超时重发的同一条更新(避免重复转发)
    const processedUpdatesTable = `CREATE TABLE IF NOT EXISTS processed_updates (
        update_id INTEGER PRIMARY KEY,
        created_at INTEGER NOT NULL
    )`;

    await env.DB.batch([
        env.DB.prepare(forwardingTable),
        env.DB.prepare(statsTable),
        env.DB.prepare(botTable),
        env.DB.prepare(pendingClearTable),
        env.DB.prepare(failureAlertsTable),
        env.DB.prepare(processedUpdatesTable)
    ]);

    const webhookResult = await setWebhook(env.TELEGRAM_BOT_TOKEN, `${env.SERVER_URL}/${env.MASTER_WEBHOOK_PATH}`, env.TELEGRAM_WEBHOOK_SECRET);
    if (!webhookResult.ok) {
        return new Response(`ERR: setWebhook failed: ${webhookResult.description ?? 'unknown error'}`, { status: 502 });
    }
    return new Response('OK');
}

/**
 * 更新转发统计。increment 为本次成功转发的目标数量, 一条消息只写一次数据库。
 */
export async function updateStats(sourceId: number, env: Env, increment: number = 1): Promise<void> {
    if (increment <= 0) return;
    const now = new Date().toISOString();
    await env.DB.prepare(`
        INSERT INTO stats (source_id, total_forwards, last_forward)
        VALUES (?, ?, ?)
        ON CONFLICT(source_id) DO UPDATE SET
        total_forwards = total_forwards + ?,
        last_forward = ?
    `).bind(sourceId, increment, now, increment, now).run();
}

export async function updateCloudflareRequests(env: Env): Promise<void> {
    const currentTimestamp = Math.floor(Date.now() / 1000); // Unix zaman damgası
    const startOfDayTimestamp = Math.floor(new Date().setHours(0, 0, 0, 0) / 1000); // Günün başlangıcı (Unix zaman damgası)

    // Tek sorguda güncelleme veya ekleme işlemini gerçekleştir
    // bot tablosu henüz oluşturulmamışsa (/init çağrılmamışsa) sayaç güncellemesini sessizce atla,
    // yoksa webhook isteği tamamen çöker
    try {
        const result = await env.DB.prepare(`
            INSERT INTO bot (id, cloudflare_requests, cloudflare_last_reset_date)
            VALUES (0, 1, ?)
            ON CONFLICT(id) DO UPDATE SET
                cloudflare_requests = CASE
                    WHEN cloudflare_last_reset_date < ? THEN 1
                    ELSE cloudflare_requests + 1
                END,
                cloudflare_last_reset_date = CASE
                    WHEN cloudflare_last_reset_date < ? THEN ?
                    ELSE cloudflare_last_reset_date
                END
        `).bind(currentTimestamp, startOfDayTimestamp, startOfDayTimestamp, currentTimestamp).run();

        if (!result) {
            throw new Error("Bot tablosunda güncelleme başarısız oldu.");
        }
    } catch (error) {
        console.error('updateCloudflareRequests failed (is /init run?):', error);
    }
}

/**
 * 记录 update_id 实现幂等。返回 false 表示这是 Telegram 重发的同一条更新, 应跳过。
 * 表/写入异常时不阻断转发(返回 true), 只记日志。
 */
export async function markUpdateProcessed(updateId: number | undefined, env: Env): Promise<boolean> {
    if (typeof updateId !== 'number') return true;

    try {
        const result = await env.DB.prepare(
            'INSERT INTO processed_updates (update_id, created_at) VALUES (?, ?) ON CONFLICT(update_id) DO NOTHING'
        ).bind(updateId, Date.now()).run();
        const changes = result.meta?.changes ?? 0;

        // 偶尔清理一天前的记录(1% 概率), 避免表无限增长
        if (Math.random() < 0.01) {
            await env.DB.prepare('DELETE FROM processed_updates WHERE created_at < ?')
                .bind(Date.now() - 24 * 60 * 60 * 1000)
                .run();
        }

        return changes > 0;
    } catch (error) {
        console.error('markUpdateProcessed skipped (has /init been run?):', error);
        return true;
    }
}