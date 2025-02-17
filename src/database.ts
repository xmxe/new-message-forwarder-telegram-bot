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

import { Env, StatsRow } from './types';
import { setWebhook } from './telegram';

export async function initializeDatabase(env: Env): Promise<Response> {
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

    await env.DB.batch([
        env.DB.prepare(forwardingTable),
        env.DB.prepare(statsTable),
        env.DB.prepare(botTable)
    ]);

    const webhookResult = await setWebhook(env.TELEGRAM_BOT_TOKEN, `${env.SERVER_URL}/${env.MASTER_WEBHOOK_PATH}`);
    return new Response(webhookResult.ok ? 'OK' : 'ERR');
}

export async function updateStats(sourceId: number, env: Env): Promise<void> {
    const now = new Date().toISOString();
    await env.DB.prepare(`
        INSERT INTO stats (source_id, total_forwards, last_forward)
        VALUES (?, 1, ?)
        ON CONFLICT(source_id) DO UPDATE SET
        total_forwards = total_forwards + 1,
        last_forward = ?
    `).bind(sourceId, now, now).run();
}

export async function updateCloudflareRequests(env: Env): Promise<void> {
    const currentTimestamp = Math.floor(Date.now() / 1000); // Unix zaman damgası
    const startOfDayTimestamp = Math.floor(new Date().setHours(0, 0, 0, 0) / 1000); // Günün başlangıcı (Unix zaman damgası)

    // Tek sorguda güncelleme veya ekleme işlemini gerçekleştir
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
}
