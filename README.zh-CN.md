# 🔄 New Message Forwarder Telegram Bot (NMFTB)

一个基于 Cloudflare Workers 构建的强大 Telegram 机器人，可以自动在频道之间转发新消息，并支持高级筛选功能。[源代码](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot/) \| [博客文章](https://fr0stb1rd.gitlab.io/posts/New-Message-Forwarder-Telegram-Bot/)

## ✨ 功能特性

- 🔁 在多个 Telegram 频道或群组之间转发消息
- 🎯 按消息类型筛选（文本、图片、视频、文档、音频、相册）
- 🔐 安全的权限管理与管理员控制（webhook 密钥 + 管理员白名单）
- 📊 统计并记录转发历史
- 💾 以 JSON 格式导入/导出转发规则
- ⚡ 基于 Cloudflare Workers，性能出色
- 🆓 运行在 Cloudflare 免费套餐限额内

## 🛠️ 技术栈

- **TypeScript**
- **Cloudflare Workers**
- **Cloudflare D1**（SQLite 数据库）
- **Telegram Bot API**
- 使用 **Vitest** 进行测试

# 截图

| 图 1 | 图 2 | 图 3 | 图 4 | 图 5 |
|---------|---------|---------|---------|---------|
| ![01](https://i.ibb.co/FmyFgTN/01.png) | ![02](https://i.ibb.co/1Z3v1JS/02.png) | ![03](https://i.ibb.co/hC3Y1xf/03.png) | ![04](https://i.ibb.co/7pBHQ6N/04.png) | ![05](https://i.ibb.co/PMNTD7H/05.png) |

| 图 6 | 图 7 | 图 8 | 图 9 | 图 10 |
|---------|---------|---------|---------|----------|
| ![06](https://i.ibb.co/PDHw1pZ/06.png) | ![07](https://i.ibb.co/THQsPHn/07.png) | ![08](https://i.ibb.co/gWV0vvH/08.png) | ![09](https://i.ibb.co/1rS6Fj5/09.png) | ![10](https://i.ibb.co/PgHBBW5/10.png) |

## 🚀 快速开始

### 前置条件

- Node.js 16 或更高版本
- npm/yarn
- Cloudflare Workers 账号
- Telegram Bot Token（从 [@BotFather](https://t.me/botfather) 获取）

### 安装步骤

1. 克隆仓库：
   ```bash
   git clone https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot.git
   cd new-message-forwarder-telegram-bot
   npm install
   ```

2. 将 `sample.wrangler.toml` 重命名为 `wrangler.toml` 并配置：
   ```toml
   name = "new-message-forwarder-telegram-bot"
   main = "src/index.ts"
   compatibility_date = "2024-12-18"
   compatibility_flags = ["nodejs_compat"]

   [observability]
   enabled = true

   [vars]
   TELEGRAM_BOT_USERNAME = "your_bot_username"
   SERVER_URL = "https://your-worker.workers.dev"
   MASTER_WEBHOOK_PATH = "your-secret-path"
   LOG_CHAT = "your-log-chat-id"

   [[d1_databases]]
   binding = "DB"
   database_name = "forwarder"
   database_id = "your-database-id"
   ```

   > 不要把 `TELEGRAM_BOT_TOKEN` 或 `TELEGRAM_WEBHOOK_SECRET` 写进 `wrangler.toml` —— 请在下一步中把它们配置为 secret，这样它们就不会被提交到 git。

3. 设置 secrets：
   ```bash
   wrangler secret put TELEGRAM_BOT_TOKEN
   wrangler secret put TELEGRAM_WEBHOOK_SECRET  # 必需：用于校验 Telegram 请求并保护 /init
   wrangler secret put ADMINS                  # 逗号分隔的管理员 Telegram ID 列表
   ```
   `TELEGRAM_WEBHOOK_SECRET` 是必填项。缺少它，worker 会以 `403` 拒绝所有 webhook 请求（把 bot token 直接放在那里并不安全）。
   Telegram 对该值只接受 `A-Z a-z 0-9 _ -` 字符，且最长 256 个字符。

4. 部署 worker：
   ```bash
   npm run deploy
   ```

5. 初始化机器人（创建数据表并注册 webhook）：
   ```bash
   curl "https://your-worker.workers.dev/init?secret=YOUR_WEBHOOK_SECRET"
   ```
   预期响应：`OK`。如果看到 `ERR: ...` 且状态码非 2xx，返回信息会说明缺少什么。

   > **从旧版本升级？** 部署后请重新运行一次 `/init`。新数据表
   > （`pending_clear`、`failure_alerts`、`processed_updates`）由 `/init` 创建，且
   > webhook 必须带着 secret token 重新注册。

## 📝 使用说明

### 机器人命令

| 命令       | 说明                                                            |
|------------|-----------------------------------------------------------------|
| `/help`    | 显示帮助信息                                                    |
| `/set`     | 设置转发规则（`/set <sourceID> <destIDs> <types>`）            |
| `/unset`   | 删除转发规则                                                    |
| `/list`    | 查看当前生效的规则                                              |
| `/check`   | 检查频道详情                                                    |
| `/export`  | 以 `.json` 文件导出规则                                        |
| `/import`  | 导入规则（对导出的 `.json` 文件回复 `/import`）                |
| `/clear`   | 申请清空所有规则（开启 10 分钟确认窗口）                       |
| `/confirm` | 在 10 分钟内确认待执行的 `/clear`                                |
| `/stats`   | 查看统计信息                                                    |
| `/id`      | 获取当前聊天/用户 ID（所有用户均可使用）                        |

### 可直接粘贴到 BotFather 的命令文本

为了方便设置机器人，你可以把以下命令文本直接复制粘贴到 BotFather：

1. **创建新机器人：**
   ```
   /newbot
   ```

2. **设置机器人的用户名：**
   ```
   YourBotUsername
   ```

3. **设置机器人的显示名称：**
   ```
   Your Bot Display Name
   ```

4. **为机器人设置命令列表：**
   ```
   help - 显示帮助信息
   set - 设置转发规则
   unset - 删除转发规则
   list - 查看生效规则
   check - 检查频道详情
   export - 导出规则为 JSON
   import - 从 JSON 导入规则
   clear - 清空所有转发规则（需要确认）
   confirm - 确认待执行的清空操作
   stats - 查看统计信息
   id - 获取当前聊天/用户 ID
   ```

### 消息类型筛选

机器人支持用以下代码按消息类型筛选：

- `v` - 视频
- `p` - 图片
- `a` - 音频文件
- `d` - 文档
- `t` - 文本消息
- `m` - 相册（媒体组）

相册转发的实现方式：Telegram 会把相册中的每一项作为单独的 update 推送，且它们共享同一个 `media_group_id`。机器人逐项转发，因此相册在目标端会显示为若干条独立消息（Telegram 机器人无法把已复制的消息重新组合成相册）。相册中的图片也会匹配 `p`，相册中的视频也会匹配 `v` —— 只有当你想专门针对相册项时，才需要加上 `m`。

### 使用示例

- **把一个频道的所有媒体类型转发到另一个频道：**
  ```
  /set -100123456789 -100987654321 vpadt
  ```

- **把一个频道的图片和视频转发到多个频道：**
  ```
  /set -100123456789 -100987654321,-100111222333 vp
  ```

- **只把一个频道的文本消息转发到另一个频道：**
  ```
  /set -100123456789 -100987654321 t
  ```

- **把一个频道的视频、图片和音频文件转发到多个频道：**
  ```
  /set -100123456789 -100987654321,-100111222333,-100333444555 vpad
  ```

- **转发所有内容（含相册）（多个目标之间用逗号分隔，中间不留空格）：**
  ```
  /set -100123456789 -100987654321,-100111222333 vpadtm
  ```

## 🏗️ 项目结构

```plaintext
src/
├── index.ts          # 入口与请求处理
├── constants.ts      # 常量与消息模板
├── types.ts          # TypeScript 类型定义
├── database.ts       # 数据库操作
├── telegram.ts       # Telegram API 集成
├── utils.ts          # 工具函数
└── handlers/         # 命令与 webhook 处理器
    ├── index.ts      # 命令处理的主入口
    ├── channelHandler.ts # 处理频道相关命令
    └── commandHandler.ts  # 处理命令解析与执行
```

## 🧪 开发指南

### 搭建本地开发环境

1. 克隆仓库
2. 安装依赖：`npm install`
3. 用 [@BotFather](https://t.me/botfather) 创建一个测试机器人
4. 把 `sample.wrangler.toml` 复制为 `wrangler.toml`，填入你的 D1 数据库 ID 和公网 URL
5. 把 `.dev.vars.example` 复制为 `.dev.vars`，填入你的测试机器人信息
   （`.dev.vars` 会覆盖 `wrangler dev` 的 `[vars]` 配置；它被 git 忽略 —— 切勿提交）
6. 启动开发服务器：`npm run dev`

`vitest.config.mts` 会读取 `wrangler.toml`，因此测试也要求该文件存在。

### 运行测试与类型检查

```bash
npm test                          # vitest（watch 模式）
npx vitest run                    # vitest，单次运行
npx tsc --noEmit                  # 类型检查
npx vitest run test/index.spec.ts # 运行单个测试文件
```

## 📚 API 文档

### 数据库结构

#### 转发规则表

```sql
CREATE TABLE forwarding (
   source_id INTEGER PRIMARY KEY,
   destination_ids TEXT,
   message_types TEXT
);
```

#### 统计表

```sql
CREATE TABLE stats (
   source_id INTEGER PRIMARY KEY,
   total_forwards INTEGER DEFAULT 0,
   last_forward TEXT
);
```

#### Bot 表（Cloudflare 请求计数器）

```sql
CREATE TABLE bot (
   id INTEGER PRIMARY KEY DEFAULT 0,
   cloudflare_requests INTEGER DEFAULT 0,
   cloudflare_last_reset_date INTEGER DEFAULT 0
);
```

#### 待确认清空表（`/clear` → `/confirm` 窗口）

```sql
CREATE TABLE pending_clear (
   id INTEGER PRIMARY KEY DEFAULT 0,
   created_at INTEGER DEFAULT 0
);
```

#### 转发失败告警表（对告警做限流）

```sql
CREATE TABLE failure_alerts (
   source_id INTEGER NOT NULL,
   destination_id TEXT NOT NULL,
   alerted_at INTEGER NOT NULL,
   PRIMARY KEY (source_id, destination_id)
);
```

#### 已处理 update 表（去重 Telegram 重试推送）

```sql
CREATE TABLE processed_updates (
   update_id INTEGER PRIMARY KEY,
   created_at INTEGER NOT NULL
);
```

### 环境变量

| 变量                        | 说明                                                              |
|-----------------------------|-------------------------------------------------------------------|
| `TELEGRAM_BOT_TOKEN`        | 你的机器人 API token（用 `wrangler secret put` 配置）            |
| `TELEGRAM_BOT_USERNAME`     | 机器人用户名（不带 `@`）                                          |
| `ADMINS`                    | 管理员用户 ID —— 可以是 `wrangler.toml` 中的数组，或逗号分隔的 secret |
| `SERVER_URL`                | 你 worker 的公网 URL                                              |
| `MASTER_WEBHOOK_PATH`       | webhook 使用的密钥路径                                            |
| `TELEGRAM_WEBHOOK_SECRET`   | **必填。** 用于校验 webhook 来源，同时作为 `/init` 的密码        |
| `LOG_CHAT`                  | 接收日志和失败告警的聊天 ID                                       |

## 🔒 安全说明

- `TELEGRAM_WEBHOOK_SECRET` 是必需的：每个 webhook 请求都必须携带匹配的
  `X-Telegram-Bot-Api-Secret-Token` 请求头。缺少它时 worker 会对所有请求返回 `403`。
- `/init` 必须以 `/init?secret=<TELEGRAM_WEBHOOK_SECRET>` 的形式调用，否则会被拒绝。
- 只有被授权的管理员（`ADMINS` 白名单）才能管理转发规则。
- 机器人必须是源聊天的管理员。目标为频道时还需"发布消息（Post Messages）"权限；
  目标为群组时只要求机器人是管理员；目标为私聊时，对应用户只要已启动机器人即可。
- 所有数据库操作均使用参数化查询，防止 SQL 注入。

## 🐛 常见问题排查

常见问题的解决办法：

1. **机器人完全不响应（静默忽略所有消息）**
   - `TELEGRAM_WEBHOOK_SECRET` 未配置，或部署后没有重新运行 `/init`：
     worker 会对所有 webhook update 返回 `403`。
   - 运行 `curl "https://your-worker/init?secret=YOUR_WEBHOOK_SECRET"`，确认它返回 `OK`。
   - 检查 `SERVER_URL` 和 `MASTER_WEBHOOK_PATH` 是否配置正确。

2. **`/init` 返回 `403`**
   - `secret` 查询参数缺失，或与 `TELEGRAM_WEBHOOK_SECRET` 不匹配。

3. **`/set` 提示机器人无法向群组发消息**
   - 请更新到当前版本：`can_post_messages` 只存在于频道，旧版本错误地要求群组也有该权限。

4. **相册到达目标端时分成了多条消息**
   - 这是 Telegram 的限制：机器人无法把已复制的消息重新组合成相册。相册每一项都会被
     单独（按顺序）转发。

5. **转发失败**
   - 确认机器人在所有相关聊天中均为管理员
   - 检查消息类型是否在规则的允许范围内
   - 查看 worker 日志中的错误（转发失败也会上报到 `LOG_CHAT`，
     每个"源→目标"每 15 分钟最多告警一次）

6. **`/export` / `/import`**
   - `/export` 发送 `.json` 文件，是因为较长的规则列表会超过 Telegram 4096 字符的消息上限。
     对该文件回复 `/import` 即可。回复纯 JSON 文本消息同样有效。
   - `/import` 会替换**所有**现有规则；传空的 `[]` 则清空全部规则。

## 🤝 贡献

欢迎贡献！请随时提交 Pull Request。

1. Fork 本仓库
2. 创建你的功能分支（`git checkout -b feature/AmazingFeature`）
3. 提交你的改动（`git commit -m 'Add some AmazingFeature'`）
4. 推送到该分支（`git push origin feature/AmazingFeature`）
5. 发起 Pull Request

## ⚠️ 免责声明

本机器人与 Telegram 官方没有隶属关系。使用本机器人须自行承担风险与责任。

对于因使用本机器人而引起的任何问题、损失或后果，作者概不负责。使用本机器人即表示你理解并自愿按自身判断行事。

## 📧 联系

本作品由 [@fr0stb1rd](https://t.me/fr0stb1rd) 用 ❤️ 制作

项目链接：[https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot)

## ⚖️ 许可证

![](https://www.gnu.org/graphics/gplv3-127x51.png)

你可以自由地使用、学习、分享和改进本项目。具体而言，你可以在自由软件基金会发布的
[GNU 通用公共许可证](https://www.gnu.org/licenses/gpl-3.0.html) 第 3 版（或在你选择下任何更高版本）的条款下重新分发和/或修改它。

# 附注

本项目 fork 自 [https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot)，作者基于自身需求使用 AI 添加了一些功能。

感谢原作者。
