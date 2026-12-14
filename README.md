# Nervos Lens · Nervos 观察

An independent bilingual dashboard for public discussion across the Nervos and CKB ecosystem.

一个独立的中英双语社区观察站。浏览 Nervos 和 CKB 生态的公开讨论、近期简报与原帖出处。

## Run locally · 本地启动

Use Node.js 24, then run:

```sh
npm ci
npm run dev
```

中文入口是 `/zh`，英文入口是 `/en`。切换语言时保留当前分区和日期。原帖标题保留原语言。

The Chinese and English editions are at `/zh` and `/en`. Switching languages keeps the current section and date. Forum titles and source links stay in their original form.

## Data and deployment · 数据与部署

The preview reads public topic metadata from the Nervos Talk forum. Daily Briefing groups recently fetched topics by publication date in Asia/Shanghai. X intake and review, Reddit, Telegram, persistent briefing history, and alert delivery are pending migration or connection.

预览读取 Nervos Talk 公开主题元数据。日报页以北京时间按发帖日期展示近期收录。X 接收与审核、Reddit、Telegram、日报持久归档及告警送达仍待迁移或接入。

Use the Next.js framework preset and the repository root on Vercel. Link the GitHub repository and select `main` as the Production Branch. Review changes in a PR preview, then merge to `main` for production deployment. The project owner controls preview access in Vercel.

在 Vercel 中使用 Next.js 框架预设及仓库根目录，关联 GitHub 仓库并将生产分支设为 `main`。在 PR 预览中核对更新，合并后部署生产环境。预览访问权限由项目所有者在 Vercel 中管理。

The MIT license applies to this project's source code. Linked third-party content remains subject to its respective terms.

MIT 许可证适用于本项目源码。原帖及链接所指内容适用各来源的条款。
