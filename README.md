# Nervos 舆情监测 · Sites 版

本站提供 Nervos Talk 公开主题、经审核的 X 讨论、事件简报和按日期查阅的收录记录。Reddit、Telegram、定时日报、AI 分析和告警的状态由页面说明。

## 本地运行

需要 Node.js 22.13 或更新版本。从仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

在开发服务日志中查看地址。构建 Cloudflare Worker 和静态资源时运行 `npm run build`。`.openai/hosting.json` 保留本地 D1、R2 绑定名。配置新 Sites 部署时使用该部署自己的项目标识，按环境配置运行凭证并应用 `drizzle/` 中的数据库迁移。

## 采集和审核

`/api/nervos-talk` 读取论坛公开主题，R2 保存最近快照与有限历史。也可以用 `node scripts/collect-monitor.mjs` 在本地生成 `public/monitor-data.json`。添加 `--watch` 参数可重复采集。

配置 `lib/grok-x-settings.json` 的 `trackedAccounts` 后，运行 `node scripts/collect-monitor.mjs --grok-x-prompt` 生成 X 搜索指令。`/api/grok-x/mcp` 接收报告，将待审核草稿存入私有 R2。配置 `GROK_INTAKE_KEY` 和 `GROK_RECEIPT_KEY` 后可使用接收及回执端点。使用 Sites 授权身份和 `X_REVIEWER_EMAIL` 进入审核。获准帖子与审核决定写入 D1，讨论流读取已发布记录。

需要本地导入已核对的示例时运行 `node scripts/collect-monitor.mjs --import-grok-x <报告文件>`。`public/grok-x-data.json` 随源码提供空样例，`lib/editorial-briefing.ts` 预留人工简报入口。跟踪名单、日报存档、采集数据及运行凭证可在各部署环境独立管理。

## 许可证通知

保留随源码提供的 shadcn CSS 和 OpenAI Sites Vite 插件的 MIT 许可及版权通知。可用自主选择的许可分发项目原创代码。平台内容的收集、留存、展示与分析取决于相应使用许可。
