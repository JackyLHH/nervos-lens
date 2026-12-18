<img align="right" src="public/press/edition.svg" alt="" width="112">

# Nervos Lens

[**nervoslens.top**](https://nervoslens.top) · [Discussions](https://nervoslens.top/?view=feed) · [Archive](https://nervoslens.top/?view=digest) · [Methodology](https://nervoslens.top/?view=methodology)

Nervos Lens is an independent English-language publication about the Nervos CKB ecosystem. Read the day's lead story, follow a proposal back to the forum, or see what developers and community members are discussing.

## Read the newspaper

- **[Nervos Today](https://nervoslens.top)** opens with the top story and an illustrated front page. **[Community Sentiment](docs/community-sentiment.md)** compares hot topics and community mood for the issue date and the past seven days. The **Ecosystem Digest** groups updates by topic and links to the original posts. The homepage labels the newest **Telegram Summary** as **Latest available** and shows its own date. Archived issues and downloads include only a matching summary.
- **[Discussions](https://nervoslens.top/?view=feed)** opens with the past seven days of posts from X, Nervos Talk and Reddit, newest first. Search the feed or switch to the past 24 hours or 30 days. Telegram has a separate summary page.
- The **[Daily Briefing Archive](https://nervoslens.top/?view=digest)** keeps 100 days of issues, newest first. Each title uses the UTC reporting date, such as **Dec 17, 2026 Daily Briefing**. Open a cover to read the issue in a new tab or download a single-page A4 PDF, a high-resolution JPG or the Markdown text.

Use **Share** to save a JPG or start a post on X. The draft includes the issue link. Attach the downloaded image before posting.

### Read the latest briefing as JSON

Agents can fetch [latest.json](https://nervoslens.top/editions/latest.json) directly without authentication. Each build exports the newest available Daily Briefing. Check `reportingDate` and `generatedAt` for freshness, and use `url` for the dated edition. The lead appears once in `topStory`. The remaining `highlights` include original source links.

The file includes numeric market figures, daily and weekly sentiment, the reporting day's public Telegram summary and download links. Missing data is `null`. If no issue is available, the entire file contains `null`.

## Explore the sources

| Source | What you can read | Update schedule (UTC) |
| --- | --- | --- |
| [X](https://nervoslens.top/?view=feed&source=x) | English summaries in List view and original-language X embeds in Cards view. Sort by views, replies, likes, reposts or date. | 00:00 and 12:00 |
| [Nervos Talk](https://nervoslens.top/?view=feed&source=nervos-talk) | Discussions lists topics and engagement. The [briefing and sentiment analysis](docs/operations.md#nervos-talk) also use public replies by their own UTC publication date, including replies to older threads. | Hourly |
| [Reddit](https://nervoslens.top/?view=feed&source=reddit) | Threads from r/NervosNetwork and across Reddit, ranked by score by default. Dates can be estimates and some engagement counts are unavailable. | 00:00 and 12:00 while free Tavily credits are available |
| [Telegram](https://nervoslens.top/?view=feed&source=telegram) | Daily summaries with message counts and distinct senders across the groups covered. | Local bot export at 00:00, supplemented by Telegram Desktop exports |

The daily editorial task starts at 00:30 UTC for the previous UTC day. Publication follows source checks, illustration and layout review. The newspaper uses UTC for reporting dates and generation times. The discussion feed shows timestamps in your local time zone. Original posts and forum titles retain their own language.

Only authorized Telegram messages contribute to AI summaries and sentiment analysis. The [local collection workflow](docs/operations.md#telegram) merges overlapping exports and counts each message once. Missing groups reduce coverage. The public site receives summaries and aggregate counts. The operator keeps raw bot exports off GitHub and Vercel.

## Run locally

Use Node.js 24 and npm. Linux builds use bundled Chromium. On macOS or Windows, install Chrome or set `CHROME_PATH` to a compatible browser executable.

```sh
git clone https://github.com/JackyLHH/nervos-lens.git
cd nervos-lens
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000) to read the editions included in the repository. To preview the public feeds without production credentials, start the development server with the following command instead.

```sh
NERVOS_LENS_LIVE_PREVIEW=1 npm run dev
```

This option works on loopback addresses only. It reads public X, Nervos Talk and Reddit data from the live site. It does not run scheduled searches or forward admin credentials.

## Contribute

Run these checks before opening a pull request against `main`.

```sh
npm run lint
npm run typecheck
node --test scripts/edition-markets.test.mjs
node scripts/validate-discussion-summary.mjs
npm run build
```

Both development and production builds generate newspaper files. See the [maintainer guide](docs/operations.md) for deployment, scheduled collection, editorial checks, illustrations and Telegram exports. Keep credentials, private exports and unpublished drafts out of the repository.

## License

The source code is available under the [MIT License](LICENSE). The [Chomsky](public/press/chomsky-LICENSE.txt) and [Newsreader](public/press/newsreader-LICENSE.txt) fonts have their own licenses. Linked posts and third-party content remain subject to their respective terms.
