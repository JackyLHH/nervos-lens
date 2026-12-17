# Maintaining Nervos Lens

[Project overview](../README.md) · [Production site](https://nervoslens.top) · [Deployment schedules](../vercel.json)

## Deployment

Use the repository root, the Next.js preset and Node.js 24 on Vercel. Run `npm run build` so the `prebuild` step renders the newspaper. Changes pushed to a branch get a protected preview. Merging a reviewed pull request into `main` updates the public site.

[lib/site-origins.ts](../lib/site-origins.ts) defines the public origin for share links, the newspaper footer, local feed previews and daily briefing inputs. The `www` host redirects to the root domain. The original Vercel production alias remains available for existing integrations.

### Production settings

Configure secrets on the server. Local read-only previews need none of these credentials.

| Setting | Purpose |
| --- | --- |
| Private Vercel Blob store | Stores the published X and Reddit snapshots and private Telegram imports. The application checks for `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN`. |
| `CRON_SECRET` | Authenticates scheduled refresh, search and cleanup requests. |
| `NERVOS_X_EXPORT_SECRET` | Shared only with the external X publisher. The receiver checks the `X-Nervos-Export-Key` header on snapshot uploads. |
| `TAVILY_API_KEY` | Enables scheduled Reddit searches. The collector checks for the Researcher plan, available account and key credits, and disabled pay-as-you-go usage. |
| `NERVOS_LENS_ADMIN_KEY` | Enables the private import page. Use 32 random bytes encoded as 64 lowercase hexadecimal characters. Rotation invalidates current sessions. |
| `NERVOS_LENS_ADMIN_ORIGIN` | Optional single-origin override. By default, each production hostname accepts admin requests only from its own HTTPS origin. |

Leave the admin key unset in previews or use a separate test key and private test store. Redeploy after changing production settings.

## Audience analytics

Open [Site analytics](https://nervoslens.top/admin?view=analytics) with the existing admin sign-in. The private report uses UTC days. The CSV includes daily totals and a breakdown by section. Empty days have no row. The current day is incomplete.

- A page view starts when a public page becomes visible. Changing sections or opening a briefing counts as a view. Searching, sorting, changing a time filter and refreshing data in place do not.
- Estimated visitors use a daily bitmap. On Vercel, a keyed hash of the UTC date, incoming network address and user agent selects one of 65,536 positions. Only the bit position reaches the database. The count is adjusted for collisions. Shared networks can combine readers, and network or device changes can count someone twice. Never add daily numbers to estimate distinct people across days.
- Active time counts focused, visible reading until 60 seconds without input. The client reports elapsed increments on blur, hide, navigation, idle and periodic checkpoints. Time per page divides by views with a received timing sample. Time per visitor divides total measured time by estimated daily visitors. Lost requests, script blockers and tabs closed early can affect both.
- Download, original-link and X share counts record clicks. The site cannot confirm that a file was saved or a post was published. Clicks inside third-party embeds are outside this measurement.

Daily aggregates remain available for 365 UTC dates including today. A database job removes old rows and clears the bitmap after the following day. Neither the admin workspace nor preview builds send analytics. The tracker skips browsers signalling Do Not Track or Global Privacy Control.

[Vercel Web Analytics](https://vercel.com/jackylhh/nervos-lens/analytics) separately reports traffic sources, countries, devices, browsers and bounce rate. Use the production environment and the public domain. Logical page paths include `/discussions/x` and `/daily-briefing/YYYY-MM-DD`. The two systems count independently and may differ.

### Configure a separate deployment

Use a dedicated Supabase project. Keep `lens_stats` out of the exposed schemas. Generate a random 32-byte hex string and replace the single placeholder in [the SQL setup](audience.sql) with the SHA-256 hex digest of that string. Run the SQL in the new project. Keep the key and configured SQL out of source control. Set these server-only production variables before deploying.

| Variable | Value |
| --- | --- |
| `LENS_STATS_URL` | Supabase project origin |
| `LENS_STATS_PUBLISHABLE_KEY` | Project publishable key |
| `LENS_STATS_SECRET` | Original random string used for the access digest |

Enable Vercel Web Analytics on the project, use the production domains in `lib/site-origins.ts` and enable Vercel's system environment variables. Run `node --test scripts/audience.test.mjs scripts/reading-timer.test.mjs`. Confirm the private report rejects unauthenticated requests and the public site can submit measurements.

## Collection

The [Vercel schedule](../vercel.json) covers the forum refresh, Reddit searches and X cleanup. The Grok collector and daily editorial task run separately. All times below use UTC.

### X

Grok runs at 00:00 and 12:00. Each run covers the preceding 12 hours, including the start and excluding the end. The external publisher automatically sends the public snapshot to [the X receiver](../app/api/grok-x/published/route.ts) via `PUT /api/grok-x/published`. The receiver accepts up to 2,000 posts and 4 MiB per snapshot. The 18:00 job removes expired posts. It does not collect a third batch.

### Nervos Talk

[The forum route](../app/api/nervos-talk/route.ts) pages through public topics created in the last 30 days. The hourly refresh updates views, likes and replies. The combined snapshot includes topic metadata and latest activity times. Use the original thread to check the substance of replies.

### Reddit

[The Reddit collector](../lib/reddit-collection.ts) searches r/NervosNetwork and relevant threads elsewhere on Reddit at 00:00 and 12:00. It runs up to four basic searches per slot. The Fiber search requires the phrase “Fiber Network” and relevant CKB or Nervos context. Results are deduplicated by Reddit post ID.

The first successful search covers seven days. Later searches overlap three days to catch late indexing. The first-week counter tracks progress only. Searches continue after that week, pause when free credits run out and resume on a scheduled run once credits return. Scheduled runs still expire old posts during a quota pause.

Tavily-only dates are estimates in UTC. A missing score or reply count is unknown. The [initial snapshot](../data/reddit-backfill.ts) ages out of the 30-day feed. For current data, use the [live preview option](../README.md#run-locally).

### Telegram

#### Collect new messages

The optional bot receives new group messages, channel posts and edits at `/api/telegram/webhook`. Manual imports and the public site work without any bot configuration.

1. Add the bot to each approved group with [privacy mode disabled](https://core.telegram.org/bots/features#privacy-mode), or as an admin. Add it to each approved channel and separately to any linked discussion group you want to cover.
2. On the deployment, configure private Blob storage and set `TELEGRAM_CHAT_IDS` to comma-separated negative Bot API chat IDs (including the full `-100` prefix where applicable). Set `TELEGRAM_WEBHOOK_SECRET` to a random secret such as the output of `openssl rand -hex 32`. Keep it stable because it also keys the sender pseudonyms.
3. After deploying, set the same `TELEGRAM_WEBHOOK_SECRET` in the registration environment along with `TELEGRAM_BOT_USERNAME` (with or without @) and `TELEGRAM_BOT_TOKEN` from BotFather. Run `node scripts/register-telegram.mjs` once. This verifies the username and replaces that bot's [webhook](https://core.telegram.org/bots/api#setwebhook) with the production site URL in `lib/site-origins.ts`. The receiver does not need the bot token. Keep all values in server-side environment variables.
4. Check delivery with a normal message from each chat. The private store uses one object per original UTC day, chat and message under `telegram-messages/v1/`. A retry or edit updates the same record. The bot cannot retrieve earlier history or track ordinary message deletions.

#### Prepare a private day for Codex

In the desktop job, set `BLOB_READ_WRITE_TOKEN` for the private store and `TELEGRAM_CHAT_IDS` for the subset approved for this use. Set `REPORT_DAY` to the completed UTC date (YYYY-MM-DD) and `WORK` to a private folder outside the checkout. Run the following before preparing the issue.

```sh
node scripts/prepare-telegram.mjs --end "$REPORT_DAY" --out "$WORK/telegram-$REPORT_DAY.json"
```

Review the private file for coverage and use its `messageCount`, `participantCount` and messages to prepare the daily summary. The count includes media without downloading attachments. Only identifiable user accounts contribute to the distinct count. Bot senders, service events, automatic channel mirrors and common verification prompts are excluded. Check missing chats before interpreting a quiet day. For sentiment, pass approved days to [the existing workflow](community-sentiment.md). Remove temporary files after review. Publication remains a separate editorial step.

#### Backfill from Telegram Desktop

Sign in at `/admin` and upload one Telegram Desktop single-chat `result.json` at a time, up to 4 MiB. Check the import receipt against the expected message count and date range. Some exports contain only the exporting account's messages. See the [Telegram export schema](https://core.telegram.org/import-export#chat).

Imports stay in private storage. Uploading a file does not publish a summary. The public site reads [daily summaries](../data/telegram-daily-summaries.ts) prepared separately from authorized material. Exclude bots and service messages. Count each sender once per completed UTC day across all included groups. The private import format omits sender IDs, so the receipt alone cannot establish distinct users.

Publish only the summary and aggregate counts. The homepage uses the latest available summary. An archived issue includes the summary for its own reporting date when available. The Telegram source card counts messages over 1, 7 and 30 days ending on the latest summarized day.

## Publish a Daily Briefing

The maintainer's Codex desktop task starts at 00:30 UTC and covers the previous UTC calendar day. The visible title and downloaded filenames use that day's date. The preparation script's `--date` option and the website's `day` query parameter use the **exclusive end date**, one day later.

### Prepare the evidence

Run the commands below from the repository root. Point `WORK` to a private directory outside the checkout that contains the two verified X publication receipts in `receipts.json`. Run the preparation script with `--help` for the required fields.

```sh
node scripts/prepare-discussion-summary.mjs --x-receipts "${WORK:?Set WORK to a private directory}/receipts.json" > "$WORK/evidence.json"
```

The script checks both X batches and a complete Nervos Talk snapshot after the cutoff. It also looks for Reddit topics posted during the same reporting day. Inspect `reddit.status` to distinguish missing coverage from zero matching posts. Use retained posts for partial coverage. If Reddit is unavailable, an issue can still use X and Nervos Talk. If required inputs are late, keep the last valid issue and retry.

If direct requests are unavailable, supply `--x-snapshot` and `--forum-snapshot` together, plus `--reddit-snapshot` when available. Save the JSON responses from the read-only [X](https://nervoslens.top/api/grok-x/published), [Nervos Talk](https://nervoslens.top/api/nervos-talk?scope=combined) and [Reddit](https://nervoslens.top/api/reddit) endpoints outside the repository. The same checks apply.

### Include Community Sentiment

Follow [the sentiment workflow](community-sentiment.md) before appending the issue. Use the full set of available discussions, including X price calls and complaints. Keep the analysis separate from editorial selection. Grok may attach private stance labels at collection time. The X feed only exposes the original public fields. The desktop job reads approved Telegram files separately from private admin imports.

### Write the issue

Use the [archive](../data/discussion-summary.json) for the issue structure. Write the new issue as a single object in `$WORK/issue.json`. Include up to eight highlights, each with a `category`, a self-contained English `detail` and one to four original links in `urls`. Omit `overview` and leave `featuredDiscussions` empty for new issues.

Combine reports of the same event and cite the relevant original posts. Classify the update by what changed. A payment app test belongs under Apps & Ecosystem Projects. A funding decision for that app belongs under DAOs & Funding. Check original posts before attributing more than a headline or metadata establishes.

| Category | What goes here |
| --- | --- |
| Protocol & Infrastructure | CKB and Fiber protocol progress, script design, tooling, and technical research. |
| Apps & Ecosystem Projects | Releases, demos, test invitations, and product progress from ecosystem projects. |
| DAOs & Funding | DAO proposals, endorsements, votes, and funding decisions, including Spark Program proposals and decisions. |
| Community & Events | Hackathons, community meetings, education, and public calls for participation. |
| Security & Incidents | Security advisories, vulnerability disclosures, outages, and recovery updates. |
| Others | Relevant developments that do not fit the other headings. |

### Illustrate the Top Story

Put the verified Top Story first in `highlights`. Set `cover.headline` to a concise English headline (up to 100 characters). The local Codex task uses this command before the first render, so it can prepare the brief while the artwork is still missing.

```sh
node scripts/edition-artwork.mjs --prompt "$WORK/issue.json" > "$WORK/illustration.txt"
```

Generate a fresh **Nervos Today** illustration with the built-in image tool. The [template](../scripts/illustration-prompt.txt) receives just the headline and first highlight's text. Inspect an existing [engraving](../public/press/ckb-full-nodes.png) for style. Show the specific event or mechanism with dense crosshatching on white and one working part in vermilion. Check the image at full size and thumbnail size. Write `cover.alt` in English to describe the finished illustration (up to 240 characters).

Save the approved 1536 × 1024 PNG (up to 8 MiB) outside the checkout until validation. Use the **UTC reporting date** from `windowStart` for the final filename, such as `public/press/lead-2026-12-17.png`. Never overwrite an earlier issue's art. If generation fails, keep the draft private and retry the same issue. For a verified day without any highlights, omit `cover` and skip image generation.

### Validate and publish

```sh
archive=data/discussion-summary.json
node scripts/validate-discussion-summary.mjs --append "$archive" "$WORK/issue.json" "$WORK/evidence.json" > "$WORK/candidate.json" &&
node scripts/validate-discussion-summary.mjs --compare-base "$archive" "$WORK/candidate.json" "$WORK/evidence.json" &&
node scripts/edition-artwork.mjs --plan "$archive" "$WORK/candidate.json"
```

After validation, review the candidate and replace the archive with it. Both `--append` and `--prune` write to standard output. Always write to a separate file to avoid truncating the input. To remove expired dates without publishing a new issue, run `node scripts/validate-discussion-summary.mjs --prune data/discussion-summary.json` and review the result. The archive retains 100 reporting days.

Use one `codex/discussion-summary-YYYY-MM-DD` branch for the issue and its illustration. Stage the archive and exactly the PNG changes listed by `--plan`. Copy the new file to the `add` path. Delete only the dated files in `remove` when their issues expire. A retention-only change uses the same plan with the pruned archive and needs no new image.

```sh
git show origin/main:data/discussion-summary.json > "$WORK/base.json"
git diff --cached --no-renames --name-only -z origin/main |
  node scripts/edition-artwork.mjs --check "$WORK/base.json" data/discussion-summary.json
```

Review the [GitHub checks](../.github/workflows/discussion-summary.yml) and Vercel preview before merging. The renderer decodes the image when building the newspaper. Check the Top Story, archive preview, PDF and JPG. The Markdown download links to the same dated illustration. Leave evidence, prompts, temporary renders and market cache changes out of the daily commit.

## Newspaper files

`npm run editions` renders a one-page A4 PDF and a high-resolution JPG for each retained issue in `public/editions/`. It also versions the archive thumbnails. Restart the development server after editing an issue to regenerate these files and reload the cover manifest. Markdown downloads are generated by [the briefings route](../app/api/briefings/route.ts).

- **Illustrations.** Local builds reproduce each brief in `output/illustration-prompts.md`. The [front page](../app/today.tsx), archive and downloads use the same dated image. Earlier editions keep their original artwork. Vercel renders the supplied image without calling an image service.
- **Market data.** The renderer fills missing dates in [the market data file](../data/edition-markets.json). [CoinGecko](https://www.coingecko.com/en/coins/nervos-network/historical_data) supplies the closing price at the following UTC midnight and the market cap at the beginning of the reporting day. [CKB Explorer](https://explorer.nervos.org/charts/hash-rate) supplies the daily average hash rate for the same calendar date in UTC+8. Missing values show a dash. Use `node scripts/edition-markets.mjs` to refresh the data and `node --test scripts/edition-markets.test.mjs` to check date matching offline.
