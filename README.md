<img align="right" src="public/press/edition.svg" alt="" width="112">

# Nervos Lens

[**nervoslens.top**](https://nervoslens.top) · [Discussions](https://nervoslens.top/?view=feed) · [Analysis](https://nervoslens.top/?view=analysis) · [Archive](https://nervoslens.top/?view=digest) · [Methodology](https://nervoslens.top/?view=methodology)

Nervos Lens is an independent English-language publication about the Nervos CKB ecosystem. Read the day's lead story, follow a proposal back to the forum, or see what developers and community members are discussing.

## Read the newspaper

- **[Nervos Today](https://nervoslens.top)** opens with the top story and an illustrated front page. **[Community Sentiment](docs/community-sentiment.md)** compares hot topics and community mood for the issue date and the past seven days. The **Ecosystem Digest** groups updates by topic and links to the original posts. The homepage labels the newest **Telegram Summary** as **Latest available** and shows its own date. Archived issues and downloads include only a matching summary.
- Select a **Hot Topic** marked › to see coverage from Today or the past seven days. Below Telegram Summary, **What to Watch** follows questions, events and milestones. Open a headline to see its timeline, sources, responses and outcomes. These interactive features appear on the web only.
- **[Discussions](https://nervoslens.top/?view=feed)** opens on **All sources**, with X posts, new Nervos Talk topics and Reddit threads in order of publication, newest first. The default window is seven days. Choose the past 24 hours, 7 days, 30 days or 60 days. The total above the results reflects the selected range and any search. The four source cards keep their 24-hour, 7-day and 30-day counts. The feeds retain up to 60 days of public posts and replies for Analysis. Telegram has a separate summary page.
- **[Analysis](https://nervoslens.top/?view=analysis)** compares 60 UTC days of discussion activity, Telegram participation, editorial coverage, forum follow-ups, project mentions and price alongside sentiment. Select a day on a chart to see its figures. Open a project or category to inspect the evidence. Daily topic ranks and mood use the three-group series starting Dec 18, 2026. The trend expands from 30 to 60 days and marks gaps. Each briefing saves daily counts before the underlying records expire.
- **Full reports** open from the top of Analysis or below each preview. Search [Project Spotlight](https://nervoslens.top/?view=analysis&report=projects) by name or alias, [Forum Follow-ups](https://nervoslens.top/?view=analysis&report=forum) by date, topic, author or available reply text, and [What to Watch](https://nervoslens.top/?view=analysis&report=watch) across 60 days of updates. [Daily Figures](https://nervoslens.top/?view=analysis&report=daily) compares daily totals, participation, editorial coverage, price and mood. Copy the URL to share the current search, filters and sort order.
- **What to Watch** tracks open questions, decisions and milestones. **Developer Momentum** uses the [CKB Pulse monthly digest](https://pulse.lusocryptolabs.com/digest?p=month&lang=en) for live rolling 30-day GitHub rankings. Read the [methodology](https://nervoslens.top/?view=methodology#analysis) for definitions and limitations.
- The **[Daily Briefing Archive](https://nervoslens.top/?view=digest)** lists the latest 17 issues by UTC reporting date. **View more** opens the [permanent GitHub archive](https://github.com/JackyLHH/nervos-lens-archive), with a PDF, Markdown, briefing JSON and daily Analysis JSON for each issue. A [weekly sync](docs/operations.md#preserve-public-editions) adds the previous UTC week each Monday and checks for missing dates. Open a cover to read the issue in a new tab or download a single-page A4 PDF, a high-resolution JPG or the Markdown text.

Use **Share** to save a JPG or start a post on X. The draft includes the issue link. Attach the downloaded image before posting.

### Read the latest briefing as JSON

Agents can fetch [latest.json](https://nervoslens.top/editions/latest.json) directly without authentication. Each build exports the newest available Daily Briefing. Check `reportingDate` and `generatedAt` for freshness, and use `url` for the dated edition. The lead appears once in `topStory`. The remaining `highlights` include original source links.

The file includes numeric market figures, daily and weekly sentiment, the reporting day's public Telegram summary and download links. Missing data is `null`. If no issue is available, the entire file contains `null`.

## Explore the sources

| Source | What you can read | Update schedule (UTC) |
| --- | --- | --- |
| [X](https://nervoslens.top/?view=feed&source=x) | English summaries in List view and original-language X embeds in Cards view. Sort by views, replies, likes, reposts or date. | 00:00 and 12:00 |
| [Nervos Talk](https://nervoslens.top/?view=feed&source=nervos-talk) | **Active Topics** opens in order of **Last Activity**. Switch to **New Topics** for threads opened in the selected period, ranked by views by default. | Hourly |
| [Reddit](https://nervoslens.top/?view=feed&source=reddit) | Threads from r/NervosNetwork and across Reddit, ranked by score by default. Dates can be estimates and some engagement counts are unavailable. | 00:00 and 12:00 while free Tavily credits are available |
| [Telegram](https://nervoslens.top/?view=feed&source=telegram) | Daily summaries with message counts and distinct senders across the groups covered. | Local bot export at 00:00, supplemented by Telegram Desktop exports |

The daily editorial task starts at 00:30 UTC for the previous UTC day. Publication follows source checks, illustration and layout review. The newspaper uses UTC for reporting dates and generation times. The discussion feed shows timestamps in your local time zone. Original posts and forum titles retain their own language.

### Follow a forum thread

The Nervos Talk card counts each thread once if it opened or received a reply during the window. **Replies** counts every public reply posted in that window. Three replies today on a month-old thread add one active topic and three replies to the 24-hour figures. The metrics beside the thread show lifetime totals. Older threads stay out of **All sources** when only their replies fall inside the window.

The latest reply appears under the topic. Expand earlier replies from the same period, look for **Author reply** to spot a follow-up from the original poster, or use **Read reply** to open the exact post. Each preview is a short passage selected automatically from English text or the forum’s English translation when available. The link remains available if there is no English preview. The [briefing and sentiment analysis](docs/operations.md#nervos-talk) use replies by their own UTC publication dates.

### Telegram coverage

New summaries and sentiment analysis use only authorized messages from [CKB CN](https://t.me/CKBCNCommunity), [Nervos Nation](https://t.me/NervosNation) and [Nervos Network](https://t.me/NervosNetwork). The [local collection workflow](docs/operations.md#telegram) combines bot exports with manual Telegram Desktop supplements and counts each message once. Missing groups reduce coverage. Readers see anonymous summaries and aggregate counts. Earlier editions retain their original coverage.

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

This option works on loopback addresses only. It reads public X, Nervos Talk and Reddit feeds from the live site. The local server can also request public activity and reply previews directly from Nervos Talk. It does not run scheduled searches or forward admin credentials.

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
