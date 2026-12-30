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

export enum MessageType {
    DOCUMENT = 'd',
    AUDIO = 'a',
    VIDEO = 'v',
    PHOTO = 'p',
    TEXT = 't',
    MEDIA_GROUP = 'm'
}

export const HELP_MESSAGE = `<b>🔄 [NMFTB] 新消息转发机器人</b>
<i>自动在频道 / 群组 / 用户之间转发新消息</i>

<b>📚 命令列表</b>

<b>1️⃣ 频道管理</b>
• /set [来源] [目标] [类型] - 设置转发规则
• /unset [来源] - 删除转发规则
• /list - 查看所有生效的规则
• /check [id] - 查看频道详情
• /id - 获取当前聊天/频道 ID

<b>2️⃣ 消息类型代码</b>
• <code>v</code> 视频
• <code>p</code> 图片
• <code>a</code> 音频文件
• <code>d</code> 文档
• <code>t</code> 文本消息
• <code>m</code> 相册（媒体组中的每一项；相册里的图片/视频也会同时匹配 p/v）

<b>3️⃣ 备份与统计</b>
• /export - 将规则导出为 .json 文件
• /import - 导入规则（对导出的 .json 文件回复该命令）
• /clear - 申请清空全部规则（开启 10 分钟确认窗口）
• /confirm - 确认待执行的 /clear（须在 10 分钟内）
• /stats - 查看转发统计

<b>📝 示例</b>
1. 转发所有媒体：
<code>/set -100123 -100456 vpadt</code>

2. 多个目标：
<code>/set -100123 -100456,-100789 vp</code>

<b>💡 提示</b>
• 用 /id 获取频道 ID
• 多个频道之间用逗号分隔（不要留空格）
• 机器人必须是所有相关聊天中的管理员；频道目标还需拥有“发布消息”权限
• 群组目标只需机器人是管理员即可
• 私聊目标：只要该用户已启动过机器人即可
• 频道 ID 以 -100 开头
• 相册按条目逐项转发（Telegram 机器人无法把已复制的消息重新组合成相册）
`;
