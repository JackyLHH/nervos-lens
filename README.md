# Nervos Lens

An independent dashboard for public discussion across the Nervos and CKB ecosystem.

## Run locally

Use Node.js 24, then run:

```sh
npm ci
npm run dev
```

Open `/` for the English site. Old `/zh` and `/en` links redirect to `/` with their query parameters. The X list uses English summaries. Official X embeds and forum titles display their original text.

## Data and deployment

Nervos Lens reads public topic metadata from Nervos Talk. Daily Briefing lists published issues for 100 days, newest first. Each issue opens in a new tab and can be downloaded as Markdown. The X feed receives published posts from the scheduled Grok collector. The Reddit feed uses a seven-day Tavily pilot.

The Grok collection windows use Beijing time and exclude the ending timestamp. The 08:00 run covers the previous day at 20:00 through 08:00. The 20:00 run covers 08:00 through 20:00 on the same day.

All sources shows posts from X, Nervos Talk, and Reddit, newest first, and defaults to the past seven days. Vercel Schedules collects the Nervos Talk combined snapshot once per hour. Each collection reads the current views, likes, and replies for topics created within the past 30 days. The source card shows rolling creation counts and the nominal time of the next scheduled run in the browser's time zone.

### Reddit pilot

Run `REDDIT_PILOT_PREVIEW=1 npm run dev` and open `/?view=feed&source=reddit` for the verified public Reddit posts collected since December 1, 2026 UTC. The production feed starts with this collection. Titles, post dates, scores, and reply counts were checked against Reddit's public listing and search results.

Set `TAVILY_API_KEY` as a Secret for Production in the Vercel project and redeploy. The collector uses the project's existing private Vercel Blob connection and `CRON_SECRET`. Collections are scheduled daily at 00:00 and 12:00 UTC, with up to four basic searches per slot. The first configured run starts a seven-day pilot for tracking progress. Collection continues after the pilot. The first successful batch looks back seven days and subsequent batches overlap three days to pick up late indexing.

The search covers `r/NervosNetwork` and ecosystem-related posts across Reddit. Broad Fiber searches require the full phrase `Fiber Network` and CKB or Nervos context. Results are deduplicated by Reddit post ID and display the original link. Tavily-only rows use estimated UTC calendar dates and show unavailable engagement fields. Each scheduled run checks available free Tavily credits, pauses searches when the account or key reaches its limit, and resumes once credits reset. Keep Tavily Pay-As-You-Go disabled to enforce the provider's free-credit stop across other uses of the account. Scheduled runs expire post metadata older than 30 calendar days, including while searches are paused.

### Homepage Ecosystem Digest

The desktop Codex task starts at 00:30 UTC. It prepares inputs for the 24-hour window ending at 00:00 UTC, checks the two X batch receipts and the Nervos Talk collection, reads the Reddit collector's published snapshot, and writes an English summary with original links. Draft the new issue outside the repository, then use `node scripts/validate-discussion-summary.mjs --append <current-archive> <new-issue> <evidence>` to create the updated archive. This retains the most recent 100 reporting dates and removes expired issues. Submit only `data/discussion-summary.json` on a `codex/discussion-summary-YYYY-MM-DD` branch. The discussion summary check verifies the edited file and preserves the retained history. Once validation and the Vercel preview pass, merge the PR into `main` to deploy.

The homepage and archive show the UTC date on which the summary window starts and the generation time in UTC. If the required X or Nervos Talk inputs are delayed, keep the last published summary within the retention window. Use `--prune <current-archive>` to publish expired-date removals even when today's issue cannot be prepared.

Reddit topics are filtered by their reported posting date in the same UTC window, including the 12:00 and next 00:00 UTC collection results when available. Read the prepared `reddit` status to distinguish a verified snapshot with zero matches from unavailable coverage. Use retained posts if coverage is partial, and omit Reddit from the source list only when its input is unavailable. A Reddit outage or quota pause can still produce an issue from X and Nervos Talk. Reddit snapshot titles are evidence of the topic of a post. Check the original post or corroborating sources before attributing details and treat Tavily-only dates as estimates.

Start the summary with the first populated category and omit the introductory `overview` field in new issues. Each highlight includes a `category`, a self-contained `detail`, and original `urls`. Links follow the sentence inline. The homepage, archive, and Markdown download display only categories with highlights, in the following order.

| Category | What goes here |
| --- | --- |
| Protocol & Infrastructure | CKB and Fiber protocol progress, script design, tooling, and technical research. |
| Apps & Ecosystem Projects | Releases, demos, test invitations, and product progress from ecosystem projects. |
| DAOs & Funding | DAO proposals, endorsements, votes, and funding decisions, including Spark Program proposals and decisions. |
| Community & Events | Hackathons, community meetings, education, and public calls for participation. |
| Security & Incidents | Security advisories, vulnerability disclosures, outages, and recovery updates. |
| Others | Relevant developments that do not fit the other headings. |

Classify each highlight by what the update reports. For example, PagePay's Spark Program reply about testing printer payments belongs under Apps & Ecosystem Projects. A Spark funding decision belongs under DAOs & Funding. Group coverage of the same event into a single highlight and keep the relevant original links. When Telegram is authorized and connected, ordinary group discussion generally fits Community & Events, and substantive updates use the corresponding category.

Nervos Today and each dated briefing share the same newspaper layout. The top story leads into the Ecosystem Digest and the available public Telegram summary. Nervos Today shows the latest Telegram card, and a dated briefing uses the card for its UTC reporting day. Markdown includes the daily figures and the full digest. New issues leave `featuredDiscussions` empty. Existing curated selections remain in the archive for previously shared discussion links.

`npm run editions` runs before development and production builds. It creates a single-page A4 PDF and a high-resolution JPG for each retained issue in `public/editions`. Linux uses bundled Chromium. Other platforms use Chrome, or set `CHROME_PATH` to a compatible executable. Run the command again if you edit a briefing while the development server is running.

Local builds also prepare `output/illustration-prompts.md` from the [daily illustration prompt](scripts/illustration-prompt.txt) and each issue’s lead. Use an existing plate from `public/press` as the style reference, preserving the fine crosshatching and reserving vermilion for one working part. Generate the image separately and check the result at thumbnail size. The local build prepares text only for this step. The summary job continues to publish only the validated archive.

The renderer fills missing dates in `data/edition-markets.json`. [CoinGecko](https://www.coingecko.com/en/coins/nervos-network/historical_data) supplies the closing price at the following UTC midnight and market cap at the start of the reporting day. [CKB Explorer](https://explorer.nervos.org/charts/hash-rate) supplies the daily average for the same calendar date in UTC+8. Missing values show a dash and are retried on the next build. Run `node scripts/edition-markets.mjs` to refresh cached dates. Run `node --test scripts/edition-markets.test.mjs` to check date matching offline.

When the desktop sandbox restricts direct network requests, fetch the public snapshots through the Vercel connection and pass their JSON bodies to `node scripts/prepare-discussion-summary.mjs --x-receipts <path> --x-snapshot <path> --forum-snapshot <path> --reddit-snapshot <path>`. Use `/api/reddit` for the read-only Reddit snapshot. If that snapshot is unavailable, omit `--reddit-snapshot` and let the script try the public endpoint before falling back to the other sources. The same input checks apply.

In production, configure the connected private Vercel Blob store and the dedicated `NERVOS_X_EXPORT_SECRET` for the snapshot receiver. The sender uses the same dedicated key and transmits only posts selected for public display.

### Telegram imports

Open `/admin` to sign in and upload a Telegram Desktop single-chat `result.json`. The file limit is 4 MiB. The admin dashboard shows the upload time, message count, and dates that actually appear in the file. Telegram Desktop exports of public groups and channels may contain only the exporting account's own messages. [Telegram export schema](https://core.telegram.org/import-export#chat)

Set `NERVOS_LENS_ADMIN_KEY` as a server-side sensitive production environment variable. Generate a random 32-byte key, encoded as 64 lowercase hex characters, and store it in your password manager. Changing it invalidates existing admin sessions. If using a custom production domain, set `NERVOS_LENS_ADMIN_ORIGIN` to its full HTTPS origin. Configure a private Blob store for imports. Leave the admin key unset in previews, or use a separate key and private store for testing.

Use the Next.js framework preset and the repository root on Vercel. Link the GitHub repository and select `main` as the Production Branch. Review changes in a PR preview, then merge to `main` for production deployment. The project owner controls preview access in Vercel.

The MIT license applies to this project's source code. Linked third-party content remains subject to its respective terms.
