import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import worker from '../src/index';
import { splitLongMessage } from '../src/utils';
import type { Env } from '../src/types';

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

// 测试用环境: 覆盖掉 [vars] 里缺失的敏感配置
const testEnv = {
    ...env,
    TELEGRAM_BOT_TOKEN: '123456:TEST',
    TELEGRAM_BOT_USERNAME: 'TestForwardBot',
    ADMINS: [999],
    LOG_CHAT: 1,
    TELEGRAM_WEBHOOK_SECRET: 'test-webhook-secret',
    SERVER_URL: 'https://forwarder.example.workers.dev',
    MASTER_WEBHOOK_PATH: 'test-webhook-path',
} as unknown as Env;

const WEBHOOK_PATH = `/${testEnv.MASTER_WEBHOOK_PATH}`;
const INIT_URL = `http://localhost/init?secret=${testEnv.TELEGRAM_WEBHOOK_SECRET}`;
const WEBHOOK_HEADERS = {
    'Content-Type': 'application/json',
    'X-Telegram-Bot-Api-Secret-Token': 'test-webhook-secret',
};

// mock 掉 Telegram API 请求, 避免测试访问真实网络
let getChatType = 'channel';
let canPostMessages: boolean | undefined = true;
let exportedFileContent = '[]';

const telegramCalls: Array<{ method: string; body: any; isFormData: boolean }> = [];

const fakeFetch = vi.fn(async (url: string, init?: RequestInit) => {
    const rawBody = init?.body;
    let body: any = {};
    let isFormData = false;

    if (typeof rawBody === 'string') {
        try {
            body = JSON.parse(rawBody);
        } catch {
            body = rawBody;
        }
    } else if (rawBody instanceof FormData) {
        isFormData = true;
        body = { fields: Array.from(rawBody.keys()) };
    }

    const path = String(url)
        .replace('https://api.telegram.org/bot123456:TEST/', '')
        .replace('https://api.telegram.org/file/bot123456:TEST/', 'file/');
    telegramCalls.push({ method: path, body, isFormData });

    // downloadTelegramFile 的第二步: 直接返回文件内容
    if (path.startsWith('file/')) {
        return new Response(exportedFileContent);
    }

    let payload: any = { ok: true, result: {} };
    if (path === 'getChatMember') {
        payload = {
            ok: true,
            result: {
                status: 'administrator',
                ...(canPostMessages === undefined ? {} : { can_post_messages: canPostMessages }),
            },
        };
    }
    if (path === 'getChat') payload = { ok: true, result: { title: 'TestChannel', type: getChatType } };
    if (path === 'copyMessage') payload = { ok: true, result: { message_id: 777 } };
    if (path === 'sendDocument') payload = { ok: true, result: { message_id: 888 } };
    if (path === 'getFile') payload = { ok: true, result: { file_path: 'files/rules.json' } };
    return new Response(JSON.stringify(payload));
});

beforeAll(() => { vi.stubGlobal('fetch', fakeFetch); });
afterAll(() => { vi.unstubAllGlobals(); });

// vitest-pool-workers 的 D1 是持久化的内存库, 这里保证每个测试开始时各表都存在
beforeEach(async () => {
    telegramCalls.length = 0;
    getChatType = 'channel';
    canPostMessages = true;
    exportedFileContent = '[]';

    await testEnv.DB.batch([
        testEnv.DB.prepare(`CREATE TABLE IF NOT EXISTS forwarding (
            source_id INTEGER PRIMARY KEY,
            destination_ids TEXT,
            message_types TEXT
        )`),
        testEnv.DB.prepare(`CREATE TABLE IF NOT EXISTS stats (
            source_id INTEGER PRIMARY KEY,
            total_forwards INTEGER DEFAULT 0,
            last_forward TEXT
        )`),
        testEnv.DB.prepare(`CREATE TABLE IF NOT EXISTS bot (
            id INTEGER PRIMARY KEY DEFAULT 0,
            cloudflare_requests INTEGER DEFAULT 0,
            cloudflare_last_reset_date INTEGER DEFAULT 0
        )`),
        testEnv.DB.prepare(`CREATE TABLE IF NOT EXISTS pending_clear (
            id INTEGER PRIMARY KEY DEFAULT 0,
            created_at INTEGER DEFAULT 0
        )`),
        testEnv.DB.prepare(`CREATE TABLE IF NOT EXISTS failure_alerts (
            source_id INTEGER NOT NULL,
            destination_id TEXT NOT NULL,
            alerted_at INTEGER NOT NULL,
            PRIMARY KEY (source_id, destination_id)
        )`),
        testEnv.DB.prepare(`CREATE TABLE IF NOT EXISTS processed_updates (
            update_id INTEGER PRIMARY KEY,
            created_at INTEGER NOT NULL
        )`),
    ]);
});

function post(url: string, body: unknown) {
    return new IncomingRequest(url, {
        method: 'POST',
        headers: { ...WEBHOOK_HEADERS },
        body: JSON.stringify(body),
    });
}

async function sendUpdate(body: unknown) {
    const ctx = createExecutionContext();
    const response = await worker.fetch(post(`http://localhost${WEBHOOK_PATH}`, body), testEnv, ctx);
    await waitOnExecutionContext(ctx);
    return response;
}

const lastReply = () => telegramCalls.filter(call => call.method === 'sendMessage').at(-1)!;

describe('forwarder worker', () => {
    it('POST /init?secret=... creates tables and sets the webhook', async () => {
        const request = new IncomingRequest(INIT_URL);
        const ctx = createExecutionContext();
        const response = await worker.fetch(request, testEnv, ctx);
        await waitOnExecutionContext(ctx);

        expect(response.status).toBe(200);
        expect(await response.text()).toBe('OK');

        const tables = await testEnv.DB.prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('forwarding','stats','bot','pending_clear','failure_alerts','processed_updates')"
        ).all<string>();
        expect(tables.results?.length).toBe(6);
        expect(telegramCalls.some(call => call.method === 'setWebhook')).toBe(true);
    });

    it('/init without the secret is rejected and does not touch the webhook', async () => {
        const ctx = createExecutionContext();
        const response = await worker.fetch(new IncomingRequest('http://localhost/init'), testEnv, ctx);
        await waitOnExecutionContext(ctx);

        expect(response.status).toBe(403);
        expect(telegramCalls.some(call => call.method === 'setWebhook')).toBe(false);
    });

    it('unknown paths respond with 400', async () => {
        const request = new IncomingRequest('http://localhost/definitely-not-the-webhook');
        const ctx = createExecutionContext();
        const response = await worker.fetch(request, testEnv, ctx);
        await waitOnExecutionContext(ctx);

        expect(response.status).toBe(400);
    });

    it('rejects webhook updates without the secret token header', async () => {
        const update = {
            message: {
                text: '/set 1 2 t',
                from: { id: 999 },
                chat: { id: 999 },
            },
        };
        const ctx = createExecutionContext();
        // 故意不带 X-Telegram-Bot-Api-Secret-Token 头
        const response = await worker.fetch(
            new IncomingRequest(`http://localhost${WEBHOOK_PATH}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(update),
            }),
            testEnv,
            ctx
        );
        await waitOnExecutionContext(ctx);
        expect(response.status).toBe(403);
    });

    it('rejects all webhook updates when TELEGRAM_WEBHOOK_SECRET is not configured', async () => {
        const envNoSecret = { ...testEnv, TELEGRAM_WEBHOOK_SECRET: undefined } as unknown as Env;
        const update = {
            channel_post: {
                message_id: 5,
                chat: { id: 1 },
                photo: [{ file_id: 'x' }],
            },
        };
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'vp').run();
        const ctx = createExecutionContext();
        const response = await worker.fetch(post(`http://localhost${WEBHOOK_PATH}`, update), envNoSecret, ctx);
        await waitOnExecutionContext(ctx);

        expect(response.status).toBe(403);
        // 未处理, 不应产生任何 copyMessage
        expect(telegramCalls.filter(call => call.method === 'copyMessage')).toHaveLength(0);
    });

    it('ignores /-prefixed messages from non-admins (no reply, no command side effects)', async () => {
        await sendUpdate({
            message: { text: '/list', from: { id: 888 }, chat: { id: 888, type: 'private' } },
        });

        // 非管理员: 不回复、不查询规则 — 完全静默
        expect(telegramCalls.filter(call => call.method === 'sendMessage')).toHaveLength(0);
    });

    it('/id works for non-admins', async () => {
        await sendUpdate({
            message: { text: '/id', from: { id: 888 }, chat: { id: 888, type: 'private' } },
        });

        expect(lastReply().body.text).toContain('Chat ID');
    });

    it('accepts /command@ThisBot but ignores /command@OtherBot', async () => {
        await sendUpdate({
            message: { text: '/list@TestForwardBot', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });
        expect(lastReply().body.text).toContain('No rules found');

        telegramCalls.length = 0;
        // 发给别的机器人的命令不应被当成普通文本转发出去
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(888, '2', 't').run();
        await sendUpdate({
            message: { text: '/list@OtherBot', from: { id: 888 }, chat: { id: 888, type: 'private' } },
        });
        expect(telegramCalls.filter(call => call.method === 'copyMessage')).toHaveLength(0);
    });

    it('forwards album items (media_group_id) when the rule includes type m', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'm').run();
        await sendUpdate({
            channel_post: {
                message_id: 9,
                chat: { id: 1 },
                photo: [{ file_id: 'a' }],
                media_group_id: 'album-1',
            },
        });

        const copies = telegramCalls.filter(call => call.method === 'copyMessage');
        expect(copies).toHaveLength(1);
        expect(copies[0].body).toMatchObject({ chat_id: '2', from_chat_id: 1, message_id: 9 });
    });

    it('album items also match the base media type', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'p').run();
        await sendUpdate({
            channel_post: {
                message_id: 10,
                chat: { id: 1 },
                photo: [{ file_id: 'b' }],
                media_group_id: 'album-2',
            },
        });

        expect(telegramCalls.filter(call => call.method === 'copyMessage')).toHaveLength(1);
    });

    it('/set rejects rules that would create a forwarding loop', async () => {
        // 现有规则: 2 → 1 (B 转发回 A)
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(2, '1', 'vp').run();
        await sendUpdate({
            message: { text: '/set 1 2 vp', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        expect(lastReply().body.text).toContain('forwarding loop');
        // 新规则未写入
        const rule = await testEnv.DB.prepare('SELECT * FROM forwarding WHERE source_id = 1').first<any>();
        expect(rule).toBeNull();
    });

    it('/set also rejects multi-hop loops', async () => {
        // 2 → 3, 3 → 1: 再加 1 → 2 就形成 1 → 2 → 3 → 1
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(2, '3', 't').run();
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(3, '1', 't').run();
        await sendUpdate({
            message: { text: '/set 1 2 t', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        expect(lastReply().body.text).toContain('forwarding loop');
        const rule = await testEnv.DB.prepare('SELECT * FROM forwarding WHERE source_id = 1').first<any>();
        expect(rule).toBeNull();
    });

    it('/set rejects partially numeric IDs', async () => {
        await sendUpdate({
            message: { text: '/set 1abc 2 vp', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        expect(lastReply().body.text).toContain('Invalid arguments');
        const rule = await testEnv.DB.prepare('SELECT * FROM forwarding WHERE source_id = 1').first<any>();
        expect(rule).toBeNull();
    });

    it('admins can set forwarding rules', async () => {
        await sendUpdate({
            message: { text: '/set 1 2 vp', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        const rule = await testEnv.DB.prepare('SELECT * FROM forwarding WHERE source_id = 1').first<any>();
        expect(rule).toMatchObject({ source_id: 1, destination_ids: '2', message_types: 'vp' });
    });

    it('allows a group destination where can_post_messages is absent', async () => {
        getChatType = 'group';
        canPostMessages = undefined;

        await sendUpdate({
            message: { text: '/set 1 2 t', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        const rule = await testEnv.DB.prepare('SELECT * FROM forwarding WHERE source_id = 1').first<any>();
        expect(rule).toMatchObject({ source_id: 1, destination_ids: '2', message_types: 't' });
    });

    it('allows a private chat destination without admin status', async () => {
        getChatType = 'private';
        canPostMessages = undefined;

        await sendUpdate({
            message: { text: '/set 1 2 t', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        const rule = await testEnv.DB.prepare('SELECT * FROM forwarding WHERE source_id = 1').first<any>();
        expect(rule).toMatchObject({ source_id: 1, destination_ids: '2', message_types: 't' });
        // 私聊目标不需要再查成员身份(也不应该因为不是管理员被拒)
        const memberChecks = telegramCalls.filter(call => call.method === 'getChatMember' && call.body.chat_id === '2');
        expect(memberChecks).toHaveLength(0);
    });

    it('forwards matching channel posts to destinations', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'vp').run();
        await sendUpdate({
            channel_post: {
                message_id: 5,
                chat: { id: 1 },
                photo: [{ file_id: 'x' }], // 图片 → 类型 'p', 命中规则 'vp'
            },
        });

        const copies = telegramCalls.filter(call => call.method === 'copyMessage');
        expect(copies).toHaveLength(1);
        expect(copies[0].body).toMatchObject({ chat_id: '2', from_chat_id: 1, message_id: 5 });

        const stats = await testEnv.DB.prepare('SELECT * FROM stats WHERE source_id = 1').first<any>();
        expect(stats.total_forwards).toBe(1);
    });

    it('skips duplicate update_id deliveries', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'p').run();
        const update = {
            update_id: 12345,
            channel_post: {
                message_id: 6,
                chat: { id: 1 },
                photo: [{ file_id: 'y' }],
            },
        };

        await sendUpdate(update);
        await sendUpdate(update);

        expect(telegramCalls.filter(call => call.method === 'copyMessage')).toHaveLength(1);
    });

    it('/clear starts a pending window, /confirm deletes all rules and stats', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'vp').run();
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(3, '4', 't').run();
        await testEnv.DB.prepare('INSERT INTO stats VALUES (?, 5, ?)').bind(1, '2026-01-01T00:00:00Z').run();

        // /clear: 记录待确认状态
        await sendUpdate({
            message: { text: '/clear', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        const pending = await testEnv.DB.prepare('SELECT * FROM pending_clear WHERE id = 0').first<any>();
        expect(pending).toBeTruthy();

        // /confirm: 10 分钟内 → 清空规则、清空 stats、取消待确认
        await sendUpdate({
            message: { text: '/confirm', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        const rules = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM forwarding').first<any>();
        expect(rules.c).toBe(0);
        const statRows = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM stats').first<any>();
        expect(statRows.c).toBe(0);
        const pendingAfter = await testEnv.DB.prepare('SELECT * FROM pending_clear WHERE id = 0').first<any>();
        expect(pendingAfter).toBeNull();
    });

    it('/confirm without a pending /clear is rejected', async () => {
        await sendUpdate({
            message: { text: '/confirm', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        expect(lastReply().body.text).toContain('No pending /clear');
    });

    it('/import rejects a self-loop rule (source == destination)', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'vp').run();
        await sendUpdate({
            message: {
                text: '/import', from: { id: 999 }, chat: { id: 999, type: 'private' },
                reply_to_message: { message_id: 42, text: '[{"source_id":5,"destination_ids":"5","message_types":"t"}]' },
            },
        });

        expect(lastReply().body.text).toContain('contains the source ID');
        // 规则未被改动
        const rules = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM forwarding').first<any>();
        expect(rules.c).toBe(1);
    });

    it('/import rejects an invalid type code', async () => {
        await sendUpdate({
            message: {
                text: '/import', from: { id: 999 }, chat: { id: 999, type: 'private' },
                reply_to_message: { message_id: 43, text: '[{"source_id":5,"destination_ids":"6","message_types":"zz"}]' },
            },
        });

        expect(lastReply().body.text).toContain('Invalid type code');
    });

    it('/import rejects a loop inside the same import batch', async () => {
        await sendUpdate({
            message: {
                text: '/import', from: { id: 999 }, chat: { id: 999, type: 'private' },
                reply_to_message: {
                    message_id: 46,
                    text: '[{"source_id":1,"destination_ids":"2","message_types":"t"},{"source_id":2,"destination_ids":"1","message_types":"t"}]',
                },
            },
        });

        expect(lastReply().body.text).toContain('forwarding loop');
        const rules = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM forwarding').first<any>();
        expect(rules.c).toBe(0);
    });

    it('/import can reverse an existing rule (full replacement, no false conflict)', async () => {
        // 旧规则 1 → 2, 导入 2 → 1 是合法的换向
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'vp').run();
        await sendUpdate({
            message: {
                text: '/import', from: { id: 999 }, chat: { id: 999, type: 'private' },
                reply_to_message: {
                    message_id: 47,
                    text: '[{"source_id":2,"destination_ids":"1","message_types":"vp"}]',
                },
            },
        });

        expect(lastReply().body.text).toContain('imported successfully');
        const rules = await testEnv.DB.prepare('SELECT * FROM forwarding').all<any>();
        expect(rules.results).toHaveLength(1);
        expect(rules.results![0]).toMatchObject({ source_id: 2, destination_ids: '1' });
    });

    it('/import with an empty array clears all rules and orphan stats', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'vp').run();
        await testEnv.DB.prepare('INSERT INTO stats VALUES (?, 9, ?)').bind(1, '2026-01-01T00:00:00Z').run();
        await sendUpdate({
            message: {
                text: '/import', from: { id: 999 }, chat: { id: 999, type: 'private' },
                reply_to_message: { message_id: 44, text: '[]' },
            },
        });

        const rules = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM forwarding').first<any>();
        expect(rules.c).toBe(0);
        const stats = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM stats').first<any>();
        expect(stats.c).toBe(0);
    });

    it('/unset also removes the source stats', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'vp').run();
        await testEnv.DB.prepare('INSERT INTO stats VALUES (?, 9, ?)').bind(1, '2026-01-01T00:00:00Z').run();

        await sendUpdate({
            message: { text: '/unset 1', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        const rules = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM forwarding').first<any>();
        expect(rules.c).toBe(0);
        const stats = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM stats').first<any>();
        expect(stats.c).toBe(0);
    });

    it('/import writes rules atomically (single batch) and cleans orphan stats', async () => {
        // 旧规则 + 旧统计
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(9, '10', 't').run();
        await testEnv.DB.prepare('INSERT INTO stats VALUES (?, 3, ?)').bind(9, '2026-01-01T00:00:00Z').run();

        await sendUpdate({
            message: {
                text: '/import', from: { id: 999 }, chat: { id: 999, type: 'private' },
                reply_to_message: {
                    message_id: 45,
                    text: '[{"source_id":1,"destination_ids":"2","message_types":"vp"}]',
                },
            },
        });

        const rules = await testEnv.DB.prepare('SELECT * FROM forwarding').all<any>();
        expect(rules.results).toHaveLength(1);
        expect(rules.results![0]).toMatchObject({ source_id: 1, destination_ids: '2', message_types: 'vp' });
        // 源 9 的旧统计被清理(新导入不再包含该源)
        const stats = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM stats WHERE source_id = 9').first<any>();
        expect(stats.c).toBe(0);
    });

    it('/export sends the rules as a .json document', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'vp').run();
        await sendUpdate({
            message: { text: '/export', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        const document = telegramCalls.find(call => call.method === 'sendDocument');
        expect(document).toBeTruthy();
        expect(document!.isFormData).toBe(true);
        expect(document!.body.fields).toContain('document');
        expect(document!.body.fields).toContain('chat_id');
    });

    it('/import reads rules from a replied .json file', async () => {
        exportedFileContent = '[{"source_id":1,"destination_ids":"2","message_types":"vp"}]';
        await sendUpdate({
            message: {
                text: '/import', from: { id: 999 }, chat: { id: 999, type: 'private' },
                reply_to_message: {
                    message_id: 60,
                    document: { file_id: 'file-1', file_name: 'rules.json' },
                },
            },
        });

        expect(lastReply().body.text).toContain('imported successfully');
        const rule = await testEnv.DB.prepare('SELECT * FROM forwarding WHERE source_id = 1').first<any>();
        expect(rule).toMatchObject({ source_id: 1, destination_ids: '2', message_types: 'vp' });
        expect(telegramCalls.some(call => call.method === 'getFile')).toBe(true);
    });

    it('/clear window survives query commands but is cancelled by admin commands', async () => {
        await testEnv.DB.prepare('INSERT INTO forwarding VALUES (?, ?, ?)').bind(1, '2', 'vp').run();

        // 开启 /clear 窗口
        await sendUpdate({
            message: { text: '/clear', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        // 查询类命令 /id 不应取消窗口
        await sendUpdate({
            message: { text: '/id', from: { id: 888 }, chat: { id: 888, type: 'private' } },
        });

        let pending = await testEnv.DB.prepare('SELECT * FROM pending_clear WHERE id = 0').first<any>();
        expect(pending).toBeTruthy(); // 仍在等待

        // 管理类命令 /list 应取消窗口
        await sendUpdate({
            message: { text: '/list', from: { id: 999 }, chat: { id: 999, type: 'private' } },
        });

        pending = await testEnv.DB.prepare('SELECT * FROM pending_clear WHERE id = 0').first<any>();
        expect(pending).toBeNull(); // 已被取消
        const rules = await testEnv.DB.prepare('SELECT COUNT(*) as c FROM forwarding').first<any>();
        expect(rules.c).toBe(1); // 规则未被清空
    });

    it('splitLongMessage keeps every chunk under the Telegram limit', () => {
        const text = Array.from({ length: 2000 }, (_, i) => `<code>line-${i}</code>`).join('\n');
        const chunks = splitLongMessage(text);

        expect(chunks.length).toBeGreaterThan(1);
        chunks.forEach(chunk => expect(chunk.length).toBeLessThanOrEqual(4096));
        // 按行切分时内容不应丢失
        expect(chunks.join('\n')).toBe(text);
    });
});