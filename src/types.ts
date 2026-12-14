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

export interface Env {
    DB: D1Database;
    TELEGRAM_BOT_TOKEN: string;
    TELEGRAM_BOT_USERNAME: string;
    ADMINS: number[] | string;
    SERVER_URL: string;
    MASTER_WEBHOOK_PATH: string;
    LOG_CHAT: number;
    /** 必填: webhook 校验请求头 X-Telegram-Bot-Api-Secret-Token, 同时作为 /init?secret=... 的调用口令 */
    TELEGRAM_WEBHOOK_SECRET: string;
}

export interface WebhookResponse {
    ok: boolean;
    result?: any;
    description?: string;
    error_description?: string;
}

export interface TelegramChatResponse {
    ok: boolean;
    result?: {
        id: number;
        title: string;
        type: string;
        permissions?: any;
        invite_link?: string;
        has_visible_history?: boolean;
        can_send_paid_media?: boolean;
        available_reactions?: string[];
        max_reaction_count?: number;
        accent_color_id?: number;
    };
    description?: string;
}

export interface TelegramMemberResponse {
    ok: boolean;
    result?: {
        status: string;
        user?: {
            id: number;
            is_bot: boolean;
            first_name: string;
        };
        can_post_messages?: boolean;
        can_edit_messages?: boolean;
        can_delete_messages?: boolean;
        can_invite_users?: boolean;
        can_restrict_members?: boolean;
        can_promote_members?: boolean;
        can_manage_chat?: boolean;
        can_manage_video_chats?: boolean;
        can_change_info?: boolean;
        can_post_stories?: boolean;
        can_edit_stories?: boolean;
        can_delete_stories?: boolean;
        can_manage_voice_chats?: boolean;
        is_anonymous?: boolean;
        can_be_edited?: boolean;
    };
    description?: string;
} 


export interface StatsRow {
    source_id: string;
    destination_ids: string;
    total_forwards: number | null;
    last_forward: string | null;
}

export interface BotRow {
    cloudflare_requests: number | null;
    cloudflare_last_reset_date: string | null;
}

export interface ForwardingRule {
    source_id: number;
    destination_ids: string;
    message_types: string;
}