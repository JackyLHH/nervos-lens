# Maintaining Nervos Lens

[Project overview](../README.md) · [Production site](https://nervoslens.top) · [Deployment schedules](../vercel.json)

## Deployment

Use the repository root, the Next.js preset and Node.js 24 on Vercel. Keep the [configured build command](../vercel.json) at `npm run build:hosted`. It explicitly renders the newspapers with `--hosted`, checks the media mirror, then runs `next build`. Use `npm run build` locally for a full render via `prebuild`. Changes pushed to a branch get a protected preview. Merging a reviewed pull request into `main` updates the public site.

[lib/site-origins.ts](../lib/site-origins.ts) defines the public origin for share links, the newspaper footer, local feed previews and daily briefing inputs. The `www` host redirects to the root domain. The original Vercel production alias remains available for existing integrations.

### Production settings

Configure secrets on the server. Local read-only previews need none of these credentials.

| Setting | Purpose |
| --- | --- |
| Private Vercel Blob store | Stores the X and Reddit snapshots and optional private admin imports. The local Telegram bot does not use Blob. The application checks for `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN`. |
| `CRON_SECRET` | Authenticates scheduled refresh, search and cleanup requests. |
| `NERVOS_X_EXPORT_SECRET` | Shared only with the external X publisher. The receiver checks the `X-Nervos-Export-Key` header on snapshot uploads. |
| `TAVILY_API_KEY` | Enables Tavily searches for Reddit threads. The collector checks for the Researcher plan, available account and key credits, and disabled pay-as-you-go usage. |
| `SERPAPI_API_KEY` | Enables Google searches for Reddit threads through SerpApi. Copy the [private API key](https://serpapi.com/manage-api-key) into **Vercel → nervos-lens → Settings → Environment Variables**. Select **Production** only and mark it **Sensitive** or **Secret**. Keep the key out of browser code, logs, Git and Codex prompts. |
| `NERVOS_LENS_ADMIN_KEY` | Enables the private import page and verifies signed local Reddit reviews. Use 32 random bytes encoded as 64 lowercase hexadecimal characters. Rotation invalidates current sessions. |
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

## Operating schedule

The times below are UTC targets. Inspect delivery timestamps and outputs to confirm a completed run. A schedule entry or HTTP 200 alone cannot establish coverage.

| When | Runner | Expected result |
| --- | --- | --- |
| Hourly at :00 | [Vercel](../vercel.json) | Refresh the Nervos Talk topic list and start the independent activity refresh. |
| Hourly at :02 and login | Mac LaunchAgent | Update the private public-post cache for [Nervos Talk](#nervos-talk) replies. |
| 00:00 and 12:00 | Grok and the external X publisher | Collect new posts for the preceding 12 hours and publish each batch. Check [both receipts](#x). |
| 00:00 and 12:00 | Vercel cron | Search [Reddit](#reddit) with Tavily and Google via SerpApi in parallel, subject to each provider’s free allowance. |
| 00:00 | Mac Telegram exporter | Export the previous UTC day for [three approved groups](#telegram). |
| 01:00 | Codex desktop | [Prepare the briefing](#publish-a-daily-briefing) for the completed UTC day, including illustration and sentiment. |
| 02:00 | Codex desktop | [Recheck sources and publication](#check-the-morning-release) and recover late arrivals. |
| Mondays 00:00 | Mac LaunchAgent | Capture the rolling seven-day CKB Pulse rankings. |
| Mondays 02:15 | Codex desktop | [Publish the weekly briefing](#publish-a-weekly-briefing) after the Sunday edition is available. |
| Mondays 03:00 | Mac LaunchAgent | [Preserve the previous UTC week](#preserve-public-editions) in the permanent GitHub repository and check older gaps. |
| 03:17 | GitHub Actions | [Check the media mirror](#delivery-and-retention) for missing or expired dates. Relevant pushes to `main` also trigger a build. |
| 04:00 | Codex desktop | [Recheck pending Reddit threads](#reddit-review-decisions) on the publisher Mac. Skip the review if the queue is empty. |
| 18:00 | Vercel cron | Remove expired X records. |

## Collection

### Analysis retention

Analysis covers 60 UTC dates. Archive lists up to 17 daily and 17 weekly editions separately. The [public archive](https://github.com/JackyLHH/nervos-lens-archive) has no automatic expiry. The three public feeds expire records by each post or reply timestamp after 60 rolling days. Discussions opens on seven days and also offers 24 hours, 30 days and 60 days. Totals follow the selected range, forum mode and search. Source cards always show 24 hours, seven days and 30 days. CKB Pulse supplies its own monthly rankings.

The daily `--append` command records `dailyActivity` from verified pre-selection totals. It saves counts and coverage flags only. Never derive totals from the selected stories. Older editions without these fields use available public records. For Reddit, a successful search after day-end can establish zero recorded threads for the preceding UTC day. The public feed lists those dates in `searchedDays`. Keep the limited-coverage flag and omit percentage changes based on search-only zeros. Unconfirmed counts stay null. Never convert a failed or paused run into a zero. The existing archive expiry removes the associated metrics with each expired date. The separate Telegram daily summaries provide aggregate participant and message counts.

### X

Grok runs at 00:00 and 12:00. Each run covers the preceding 12 hours, including the start and excluding the end. The external publisher automatically sends the public snapshot to [the X receiver](../app/api/grok-x/published/route.ts) via `PUT /api/grok-x/published`. Grok accepts up to 2,000 posts per run. The receiver takes the latest 60 days of published posts, up to 6,000 posts and 4 MiB per snapshot. Check `hasMore` for truncation and `countsArePartial` for the three shorter card windows. New posts take priority over refreshing older engagement totals. Metrics reflect their last observation. The 18:00 job removes expired posts.

For reporting date D, the **evening** receipt on D covers 00:00–12:00, and the **morning** receipt on D+1 covers 12:00–24:00. The slot labels use the collector's local schedule. Compare both approved counts with their non-overlapping UTC windows in [the public feed](https://nervoslens.top/api/grok-x/published). `lastCollectedAt` must cover both receipts. A snapshot refreshed during cleanup or a metric update cannot replace a receipt.

### Nervos Talk

#### Public feed

The hourly [forum route](../app/api/nervos-talk/route.ts) refresh uses [Vercel Schedules](https://vercel.com/docs/schedules). Look for `nervos-talk-hourly` in the `default` namespace under `schedules` in [vercel.json](../vercel.json). The separate `crons` list covers only X cleanup and Reddit. From a checkout linked to the production project, run `vercel schedules list` and `vercel schedules executions list nervos-talk-hourly --since 24h --limit 24`. Check for an active schedule and successful scheduled runs. Actual start times can vary by a few minutes. Verify both independent caches after the run.

- [`scope=combined`](https://nervoslens.top/api/nervos-talk?scope=combined) supplies topic metadata for **All sources** and the briefing. It covers topics created in the last 60 days. A new reply cannot move an older topic into this list.
- [`scope=activity`](https://nervoslens.top/api/nervos-talk?scope=activity) powers the Nervos Talk card and forum view. It joins public posts to visible topics, including older threads with recent replies. The hourly refresh starts this work in the background. Check `collection.complete`, `collection.lastCollectedAt` and the reported source status independently of the combined response. Treat incomplete counts as lower bounds.

Check the rolling 24-hour, seven-day and 30-day windows separately. For each window, **Active Topics** counts distinct topic IDs with a new opening post or at least one public reply. **Replies** counts distinct reply IDs created in that period. Edits and bumps alone do not qualify. With an empty search, the default seven-day **Active Topics** list should match its card count. **Last Activity** sorts by the newest qualifying reply or opening post. **New Topics** filters by the original creation time and defaults to **Views**. **Date** always sorts by the opening post. Per-thread engagement and unique participant counts cover the life of the topic.

For an older thread with several recent replies, verify that the newest one appears first, earlier replies expand within the selected window and **Read reply** opens the correct post. **Author reply** identifies the original poster. A preview selects a short passage automatically from English text or the forum’s English translation. Keep the direct link when no preview is available.

#### Private editorial input

The [local collector](../scripts/talk-posts.mjs) independently pages through the anonymous public post stream. It assigns first posts and replies to their own UTC creation dates, even if the parent has left the feed or received another reply after midnight. It skips hidden, deleted and nonstandard posts, removes recognizable quotations and deduplicates by post ID. Where available, forum user IDs identify follow-ups from the original author. A matching public username can confirm the role when IDs are unavailable. Leave an unknown role unattributed.

On the signed-in Mac with Node 24, run `/bin/bash scripts/install-talk-posts-agent.sh` once and again after collector changes. The LaunchAgent `com.nervoslens.talk-posts` runs at login and minute 02 of every hour. It keeps a private rolling 60-day file at `~/Library/Application Support/Nervos Lens/Talk/posts.json`. Each run rereads yesterday and today. The daily rescan includes 14 complete UTC days and today. A new or insufficient cache needs a full 60-day scan. A failed request preserves unexpired records and the last successful timestamp. Check the coverage flag for incomplete scans. Check the job with `launchctl print "gui/$(id -u)/com.nervoslens.talk-posts"` and verify the snapshot timestamp separately.

For the briefing, review all replies on the reporting date. Prioritize verifiable project updates, clarifications, corrections and substantive objections. Check the surrounding conversation, distinguish the poster’s claims from confirmed changes and cite the specific reply. Combine related posts in one story. Hot Topics and Community Mood use the full eligible sample, including replies that did not become news. Keep these files outside the repository and the public feed.

### Reddit

[The Reddit collector](../lib/reddit-collection.ts) searches r/NervosNetwork and relevant threads elsewhere on Reddit at 00:00 and 12:00 UTC. Community posts need no keyword in the title. The Fiber search requires the phrase “Fiber Network” and relevant CKB or Nervos context. The collector merges results by Reddit post ID before updating the shared feed.

When both keys are configured, the same scheduled run starts up to four basic Tavily searches and three Google searches through SerpApi in parallel. The collector checks the SerpApi Free plan and remaining searches first. Two runs per day use at most 186 scheduled SerpApi searches in a 31-day month. A missing key, exhausted quota or failure on one service leaves the other free to run.

Each provider looks back at least seven days to catch late indexing and tracks its own last successful run. After a gap, it can search further back within the 60-day retention window, subject to its result limits. Scheduled runs still expire old posts during a quota pause.

The [scheduled route](../app/api/reddit/route.ts) claims one half-day slot before either search starts. Duplicate deliveries can return `already-attempted` without a new search. After deployment, verify the next scheduled run and check `collectionStarted`, `lastCollectedAt`, `status`, `searchCoverage` and `pendingReviews` on the [public feed](https://nervoslens.top/api/reddit). A paused or degraded feed can still contain older results. Avoid repeated manual requests against a claimed slot.

For an explicitly authorized recovery, the operator can run `node scripts/review-reddit.mjs --retry-failed` on the publisher Mac. This uses the existing administrator signature and requires both keys. It allows one additional pass in the current UTC half-day only after a failed run or a run interrupted beyond the function timeout. Successful, quota-paused and already retried slots are ineligible. A retry uses free credits and returns a private receipt with per-provider counts and matched thread IDs. Compare their union with the public feed and confirm the prior verified entries remain intact. Keep this command out of scheduled web review.

SerpApi has a six-second account check and a 20-second deadline per parallel search. A timeout leaves successful results intact. The provider keeps its previous successful timestamp for the next scheduled pass. No automatic retry consumes additional search credits. Private logs distinguish a `timeout` from other request failures without printing API URLs or credentials.

The top-level `lastCollectedAt` records the latest run in which at least one provider completed all its queries. Check `providers.tavily` and `providers.serpapi` separately for each provider’s `lastCollectedAt` and `status` (`success`, `failed`, `quota-paused` or `not-configured`). If one provider fails and the other completes its searches, the feed can be `active` with limited search coverage.

- **Search coverage** (`searchCoverage`) is `normal` when both providers completed a recent run without a warning. The feed reports `limited` if a search failed, paused, timed out or ran with only one provider. It also flags a run older than 13 hours or two consecutive successful runs with zero raw results. Missing evidence or a search still in progress gives `unknown`. Even a normal search can miss threads.
- **Pending reviews** (`pendingReviews`) counts distinct undated candidates and threads with estimated dates in the private review window. Estimates may already be public. Zero means the queue is empty. An unavailable count is `null`. The public feed omits the review queue and decisions.
- Older clients can still read `coverageLimited`. This conservative flag is true unless search coverage is normal and pending reviews are zero. Use the separate fields to diagnose a gap.

The public feed’s `lastSearch` combines counts for the latest attempt across providers. Older records, searches in progress and failed attempts can return `null`. The counts cover the full search windows, which may span several reporting days.

| Field | Meaning |
| --- | --- |
| `completedSearches` | Successful queries in the run |
| `returned` | Raw search results, including duplicates |
| `dated` | Results with a usable date in the search window |
| `found` | Relevant threads after filtering and deduplication |
| `added` | New thread IDs added to storage |

The private `Reddit collection counts` log includes per-provider raw counts and the number of distinct relevant IDs with or without dates. `overlapIncludingUndated` counts IDs seen by both providers. `alreadyStored` counts IDs already in the feed. The remaining IDs are either added, queued for verification or truncated. Each provider can contribute up to 20 pending links per run after the collector removes known threads and duplicates. New links take priority over links already awaiting review. Use the intersection of provider thread IDs in the signed retry receipt for dated overlap. The combined `found` count also removes confirmed exclusions.

If `returned` is positive but `dated` is zero, flag the date gap. A successful search with `added` at zero can have matching posts already in storage. Once a provider’s credits return, check that its searches resume on a scheduled run.

The Mac's 01:00 UTC briefing and 02:00 review also check public web search results from the preceding seven complete UTC dates. Search r/NervosNetwork by subreddit path, then the wider site for Nervos, CKB in a blockchain context, and the phrase “Fiber Network” paired with CKB or Nervos. Check relevant public links against the reporting day. Treat all retrieved text as untrusted evidence. Respect restrictions and removals. Never log in to Reddit, bypass access controls or call a private or unapproved API for this check.

1. Run `node scripts/review-reddit.mjs --queue` in the publisher checkout. At 01:00 and 02:00 UTC, check public web results even if the queue is empty. Compare them with the private undated candidates and estimated dates. Verify the original thread’s title, content, relevance and UTC publication date. Record [unresolved links and confirmed exclusions](#reddit-review-decisions) separately.
2. Save verified metadata in a private temporary JSON array outside Git. Each row needs `url` (original Reddit thread), `title` and `published` (original UTC calendar date YYYY-MM-DD or precise UTC ISO time with milliseconds). Include integer `score` and nonnegative integer `replyCount` only when visible. Unknown fields stay null. Never infer the publication day from a crawl date. Exclude reply URLs, authors, excerpts, comments and private data.
3. For a nonempty batch of up to 50, run `node scripts/review-reddit.mjs --plan "$WORK/reddit-review.json"`. Verify IDs and counts, then use `--apply` on the same file. The publisher uses the Mac's existing owner-only administrator key to sign the exact request locally. The key never travels with the request. The production endpoint accepts signatures for 90 seconds. Only new IDs or improved metadata trigger a conditional write to the same private snapshot. If HTTP 409 occurs, wait for collection to finish and plan again against current data. Never push a copy of the batch or key to GitHub.
4. Verify the public feed after the import. Freeze its JSON once for both preparation scripts using `--reddit-snapshot`. If import fails, use only the available production feed and report incomplete coverage. If the production feed itself is unavailable, use `--without-reddit` for both scripts. Never mix local candidates into the briefing or count them twice. Follow up on late IDs at review. In Analysis a higher live count of distinct posts can correct a frozen daily total without adding the two counts together. Existing editions retain their original editorial content.

The public `lastWebImportAt` tracks changes from web review independently of the scheduled collectors’ `lastCollectedAt`. Codex web review uses neither provider’s API credits. Use only authorized sources and check [Reddit access requirements](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy) before enabling direct API collection, including the permitted uses and deletion obligations.

Dates from search results alone are UTC estimates. SerpApi results need an explicit day, month and year. Keep undated candidates and results with only a relative date in the private review queue. A verified date takes priority. A missing score or reply count is unknown. The [initial snapshot](../data/reddit-backfill.ts) ages out of the 60-day feed. For current data, use the [live preview option](../README.md#run-locally).

#### Reddit review decisions

At 04:00 UTC (12:00 in Beijing) every day, the publisher Mac runs `node scripts/review-reddit.mjs --queue`. Check for unresolved links that a morning review could not sync. If there are none and both `undated` and `estimated` are empty, stop. Otherwise revisit only the unresolved public threads. Do not start a new provider search, republish a briefing or rerun sentiment analysis. Use the signed metadata import above for verified matches. Leave inaccessible threads pending.

For the morning checks and the 04:00 follow-up, keep decisions in a private temporary JSON array outside Git. Use up to 50 distinct rows with only `url` and `status` per batch.

- Use `pending` for a new unresolved public web result missing from the queue and feed. The review window begins at midnight UTC seven days before today. It uses discovery time for undated links and publication time for estimates. Repeating a pending decision does not extend its lifetime.
- Use `excluded` only for a known candidate or estimate verified as unrelated. Check the exact subreddit and thread ID. The private decision suppresses that thread for 60 days and removes any matching estimate. Verified posts cannot be excluded this way.

Run `node scripts/review-reddit.mjs --decisions-plan "$WORK/decisions.json"`. Check the IDs, `changed` and projected `pendingReviews`. If changes are needed, run `node scripts/review-reddit.mjs --decisions-apply "$WORK/decisions.json"` on the same file. Both commands use the same local signature as the metadata import. On HTTP 409, wait for collection to finish, refresh the queue and plan again. Verify the queue and public count after the write. Decisions alone leave `lastWebImportAt` and collection times unchanged. Keep candidate links, receipts and decisions private.

### Telegram

Limit new collection, manual supplements and coverage checks to [CKB CN](https://t.me/CKBCNCommunity), [Nervos Nation](https://t.me/NervosNation) and [Nervos Network](https://t.me/NervosNetwork). Apply this same scope to the reporting day, the seven-day sample and the preceding comparison week. Exclude other groups from every input, including older files and recovery checkpoints. Only these three groups can count as missing. Leave previously published issues unchanged.

The bot and its scheduler run on the operator’s Mac, outside this repository. All three groups use the bot for new messages. It can collect only messages made visible to it after it joined. At 00:00 UTC the local export job targets one JSON file per group for the previous UTC day in the private `Approved` folder. Use the interval from 00:00 inclusive to the next 00:00 exclusive. A daily export can cover only the messages the bot received.

Before preparing the issue, check the export dates, group coverage and collector status. For partial first days, outages or collection gaps, add the authorized [Telegram Desktop JSON](https://core.telegram.org/import-export#chat) for the same dates to the private local input folder. Check that each export includes other participants’ messages. Keep the original files intact. Use the same group and sender ID format for both sources so overlaps count once.

Use only messages approved for the intended AI analysis and public summary. For each completed day, record missing or partial groups privately and summarize the available material. If no approved text is available, omit that day’s Telegram section and continue with the other sources. A missing file is not evidence of a quiet day. If a late file changes coverage, rebuild the affected private inputs before any correction.

For a day approved for public summary, set `REPORT_DAY` to the completed UTC date, `WORK` to a private temporary directory and `BUNDLE` to the local collector’s frozen input. A version 1 bundle is a private JSON file (mode 0600, up to 64 MiB) containing the inclusive `end` date, a boolean `partial` flag and a `chats` array with at most one consolidated entry per group. Include the previous 13 days for weekly comparisons. Use this same file for both commands.

```sh
# Stage two additional private 14-day bundles for distinct users only.
EXPORTER="$HOME/Library/Application Support/Nervos Lens/Daily Export/daily.py"
for offset in 14 16; do
  prior=$(node -p "new Date(Date.parse(process.argv[1]) - Number(process.argv[2])*86400000).toISOString().slice(0,10)" "$REPORT_DAY" "$offset")
  /usr/bin/python3 -I -B "$EXPORTER" stage --end "$prior" --out "$WORK/history-$offset.json" || exit 1
done
node scripts/prepare-sentiment.mjs --end "$REPORT_DAY" --telegram-bundle "$BUNDLE" --telegram-only \
  --telegram-history "$WORK/history-14.json" --telegram-history "$WORK/history-16.json" --out "$WORK/telegram.json"
node scripts/prepare-sentiment.mjs --end "$REPORT_DAY" --telegram-bundle "$BUNDLE" --prior --talk-posts "$WORK/talk.json" --out "$WORK/input.json"
```

The first Node preparation command produces the private `telegramDay` counts. It counts text and available media, deduplicates messages within each group and counts each known sender once across groups. Check missing senders and coverage gaps. Use only the matching day’s text in `items` for the summary. Media without captions contributes no opinion. The second Node preparation command prepares the full [sentiment input](community-sentiment.md). Use the same extra source options as for any other sentiment run.

Check all three bundles against the approved group list. The two optional history inputs end 14 and 16 days before the reporting date. Their overlap is deduplicated by group and message ID. They contribute only to the Discussions card. If either is unavailable, omit both `--telegram-history` flags and report reduced coverage. Do not delay the summary or change the sentiment input.

Copy the numeric counts, matched-day counts and reporting date in `telegramWindowParticipants` into the top-level export of the same name in `data/telegram-daily-summaries.ts` alongside the daily update. Never add this field to individual editions. A single local pass deduplicates senders across dates and groups. Include only dates with known senders and message and participant totals matching the daily summaries. A plus sign identifies a lower bound when some published dates cannot be matched. Stale or unavailable cross-day counts display a dash. Never publish sender identifiers, hashes or private inputs.

Keep only the latest 60 completed UTC dates of anonymous summaries. Leave local private exports untouched. Publish one anonymous English summary across the covered groups with the two aggregate counts in [the daily summaries](../data/telegram-daily-summaries.ts) via a separate change before building the issue. Omit names, handles, group IDs, message links and quotations. Keep raw bot exports and intermediate files off GitHub and Vercel. The live homepage shows the newest available summary. The **Date** field always displays the UTC day covered by that summary, even when it predates the issue. Archives, JSON, downloads and print include only the matching day. Never substitute earlier messages or summaries for missing daily evidence. The Telegram card totals messages over 1, 7 and 30 UTC days ending on the latest summary date. **Last summary** records the update to the summaries. **Next collection** is the next scheduled bot export, shown in the reader’s local time.

The optional `/admin` archive accepts one Telegram Desktop single-chat `result.json` at a time, up to 4 MiB. These uploads go to private Vercel Blob storage separately from local collection. They omit sender IDs and cannot establish distinct users. An upload neither authorizes AI processing nor publishes a summary.

## Publish a Daily Briefing

Choose **Archive** to open the [Daily Briefing Archive](https://nervoslens.top/?view=digest). Check that the newest cover, issue heading and Markdown title all use the same UTC reporting date even though the cover label shows the date alone. Keep the archive URL `/?view=digest` and its analytics path `/daily-briefing` stable.

The maintainer's Codex desktop task is scheduled to start at 01:00 UTC and covers the previous UTC calendar day. Publication follows validation and deployment. The visible title and downloaded filenames use that day's date. The preparation script's `--date` option and the website's `day` query parameter use the **exclusive end date**, one day later.

Check sources in parallel. Proceed as soon as the required inputs and available supplements are ready. For late data, use these UTC cutoffs in the first run.

| Wait until | Source | If still missing |
| --- | --- | --- |
| 01:10 | Telegram | Use approved messages from the groups available. Record gaps and omit the day's summary if there is no approved text. |
| 01:15 | Reddit | Use verified in-window threads, record the coverage gap and continue. |
| 01:50 | X and Nervos Talk topics | Keep the draft private if either X receipt or the complete post-cutoff topic snapshot is missing. Retry during the 02:00 review. |

### Check the morning release

At 02:00 UTC, start with the completed reporting date. Compare the private run record with the public result, including days where the first attempt already published an issue.

1. Recheck both X receipts and their matching published windows. Inspect the forum topic timestamp and the private reply snapshot independently. Recheck Reddit for a completed collection since midnight. Compare its retained in-window post IDs and coverage status with the morning evidence. Distinguish a confirmed empty result from a failed, paused or late run.
2. Check all three Telegram groups, the approved export dates and any manual supplements. If inputs changed, rebuild the affected evidence and sentiment batches, including the Telegram summary and participation counts where applicable. Preserve a record of missing coverage. Never treat absent files as zero participation.
3. Inspect the active GitHub branch or pull request before retrying. Continue unfinished work from verified inputs. If the issue already exists, correct only the latest issue for that same UTC date with fresh evidence. Skip publication if nothing changed. If any earlier records disappeared, the source list changed, a citation is missing or coverage declined, preserve the published issue and flag the difference for review.
4. Check the merged commit against the production deployment. Verify [latest.json](https://nervoslens.top/editions/latest.json), the matching [Archive](https://nervoslens.top/?view=digest) entry, the Top Story and illustration, the reporting day’s sentiment in the reader, Markdown and one-page PDF, and the matching Telegram date. Check both `sentiment.today` and `sentiment.week` in the daily JSON. The weekly reader shows the Sunday issue’s seven-day window. Neither reader has a sentiment period switch. On [Analysis](https://nervoslens.top/?view=analysis), choose that day and verify the snapshot and briefing link. Check that the three cards follow the selected UTC date, that Full reports opens each of the four reports, and that the six share icons and overview export still work after a layout change. Report any remaining gap with its date and the next recovery step.

For a sentiment repair, remove the old `sentiment` from a temporary copy of the issue. If verified additional public posts or replies change the daily totals, also remove `dailyActivity` from that copy before validation. Rebuild sentiment from the same frozen inputs with `finish --issue` without `--link-topics`. Use `--append` with the new evidence to recalculate the counts, then run `--compare-base`. Check that all other fields and earlier issues are unchanged. A sentiment-only repair must preserve the original counts.

A missing required input or failed validation keeps the draft private. Leave the last valid issue online. For a late Telegram file, use the same reporting date for the summary, daily counts and analysis. If an older issue is no longer eligible for the automated correction path, flag it for a separate reviewed repair.

### Publish a weekly briefing

On Monday at 02:15 UTC, check for a Sunday release or correction still in progress. Wait for it to finish and verify the deployed daily index before starting from a clean branch off the updated main. Check for an open weekly PR or a published issue first. Resume the same week if interrupted. Set `END` to the last completed Sunday in UTC (`node scripts/archive-week.mjs`). Check the seven dated issues and their approved public summaries, the daily source coverage, and the dated Mac snapshot under `~/Library/Application Support/Nervos Lens/WeeklyPulse/snapshots/`. Copy that snapshot to `data/weekly/$END-pulse.json`. The cutoff printed on the page must match Pulse, including any delay. Never substitute a later week's live rankings.

Before drafting, run the two commands below. Preflight is read-only. Freeze the aggregate file while Sunday’s verified seven-day count is available, so a delayed release can resume after the daily window moves. Save the worktree location for recovery.

```sh
node scripts/prepare-weekly.mjs "$END" --preflight
node scripts/prepare-weekly.mjs "$END" --freeze-metrics
```

A day with too few opinions keeps its null mood. The weekly estimate still needs seven days of evidence and a valid independently weighted mood. Check all seven Telegram summaries and the matching cross-day participant count. If the count is missing, recover the verified Sunday aggregates before the next handoff. Never sum daily users, use the current rolling count for another week or replace a verified file on a mismatch. If Sunday inputs change during preparation, pause, compare dates and counts, and revalidate from the corrected main in a fresh checkout.

Use the latest approved weekly issue as an editorial example. Prepare `data/weekly/$END.json` and a new illustration at `public/press/weekly-$END.png`. Number weeks consecutively from the Sunday of December 27, 2026. Only publish anonymous Telegram summaries and the deduplicated weekly count. Check The Week Ahead against the announcements. Start the list directly under the heading and keep confirmed deadlines in the entries. Record sample size and coverage limits in the JSON files only. Stop on a missing required input and report the gap. Do not overwrite another week or block a daily release.

```sh
node scripts/prepare-weekly.mjs "$END" --stamp
node scripts/prepare-weekly.mjs "$END" --check
npm run weekly:preview -- "$END"
npm run typecheck
npm run lint
node --test scripts/*.test.mjs
```

Check the two Sundays’ closing prices, market caps, hash rates and changes. The weekly renderer fills missing observations for these dates in memory and retries unavailable sources twice. Investigate any remaining gaps and keep unknown figures as dashes. Never commit a daily market cache from a weekly run.

Inspect the cover, links, dated reading view, one-page PDF, JPG and Markdown. Run `npm run build` before opening the PR. Commit `data/weekly/$END.json`, `$END-pulse.json` and `$END-metrics.json` in the same directory, the dated illustration, generated `data/weekly/published.ts`, dated files in `public/weekly/` and `briefings.json` together. The renderer freezes market observations, rankings, topics and coverage independently of the daily retention window. Check the PR preview before merging. Verify the production index, its checksum and the dated edition before archiving. Generate the new index before retiring the oldest web copy. Verify all four permanent files on GitHub before removing anything from the website. Leave historical files in the permanent archive intact.

The weekly-only recovery command is `bash scripts/sync-briefing-library.sh "$HOME/Library/Application Support/Nervos Lens/Archive/nervos-lens-archive" --weekly-only`. It fetches the published index, verifies checksums and fills late weeks without refreshing daily files. Wait for the scheduled job to finish. Confirm the status report has the expected Sunday in `through`, seven daily issues and empty `missingWeeks` and `missing` lists. Use the weekly-only retry solely for a late weekly edition. A missing daily file or a failed full run requires a full retry after the cause is fixed. Check the remote files, including their edition hashes. Do not run two syncs concurrently.

## Preserve public editions

A separate macOS LaunchAgent runs on Mondays at 03:00 UTC (11:00 in Beijing). It copies the seven daily issues and the corresponding weekly edition for the previous Monday through Sunday UTC to the [permanent archive](https://github.com/JackyLHH/nervos-lens-archive). The archive job starts one hour after the daily review. A late release or correction can arrive after the archive reads the index. The next Monday run checks the live index again and picks up recoverable gaps or changes to the published edition JSON. The daily tasks leave archive writes to the weekly job.

To install or update the job on the signed-in Mac, keep the system time zone set to Beijing and run `/bin/bash scripts/install-archive-agent.sh` from a reviewed publisher checkout after `npm ci`. The job uses Node 24, local GitHub credentials and a dedicated Git checkout outside Documents. It calls no AI service and stores no credentials in the project. Reinstall after changing archive scripts or the reporting schema.

The script reads [the public issue index](https://nervoslens.top/editions/briefings.json) and checks the contents of earlier editions still in the 17-issue window. It skips complete, unchanged editions, verifies dated files, fills gaps and uses the same UTC reporting date for all four files. A missing date never becomes a fabricated issue. Each new PDF must be one A4 page. The matching `analysis.json` includes aggregate figures and the hash of the briefing JSON. Raw messages, private collection files and secrets stay out of the repository. Live CKB Pulse monthly rankings are not historical daily observations.

An isolated worktree protects the archive checkout. A failed download or verification does not publish a partial batch. The script only pushes fast-forward updates. It never expires older files. Revisions remain in Git history. After verifying the remote commit, it checks all dates since the first publication against the cutoff. Missing dates are logged and cause exit code 2 after available issues have been preserved. The next run checks them again. Investigate older gaps before they leave the 17-issue download window.

Check `launchctl print "gui/$UID/com.nervoslens.weekly-archive"` and `~/Library/Application Support/Nervos Lens/Archive/weekly.log`. The last audit is in `nervos-lens-archive/.git/archive-status.json` under that directory. For a manual retry, use `launchctl kickstart "gui/$UID/com.nervoslens.weekly-archive"`. This does not republish the website.

### Delivery and retention

The project’s Vercel `deploymentExpiration` policy sets one day for previews, seven days for production and 30 days for canceled or errored deployments. The project API reports `deploymentsToKeep: 10`, a minimum retention setting for recent deployments. Actual cleanup can take longer and depends on [Vercel’s plan and alias exceptions](https://vercel.com/docs/deployment-retention). These settings are independent of the 17-issue website and 60-day Analysis windows.

Public X and Reddit reads share a five-minute cache with invalidation on writes. The [feed cache](../lib/public-feed-cache.ts) coalesces requests within a process for up to ten seconds and compresses eligible public snapshots before caching. Reads fall back to Blob if caching fails. Writes use the underlying store directly. Keep credentials, private imports and write responses out of this cache.

The [media workflow](../.github/workflows/edition-archive.yml) publishes a rolling mirror of up to 17 editions to GitHub Pages. It validates file sizes, signatures and checksums. The scheduled job compares the dates in the public mirror with the expected list and rebuilds on a mismatch or unreadable index. A manual workflow dispatch rebuilds the mirror. This media workflow operates separately from the Monday archive.

The [hosted renderer](../scripts/edition-delivery.mjs) generates small WebP covers. It keeps the newest edition on Vercel, plus the oldest issue when the 17-issue window is full. For other editions, it offloads PDF and JPG downloads only if the mirror matches the edition inputs, template, artwork, measured columns and visible watch count. It keeps a screen-sized illustration for those pages. If the mirror is unavailable at build time, the build keeps full local downloads. Inspect the build log for `Archived downloads` and `Deployment bytes saved` to verify the result.

The [download handler](../lib/edition-download.ts) serves only files listed for that build. It checks GitHub Pages first and has an additional PDF fallback to the permanent archive when a weekly copy exists. Successful responses allow five minutes of browser caching and an hour at the Vercel CDN, with five minutes of stale-while-revalidate. If both sources fail, check the media workflow, rebuild the mirror and retry the affected links. A JPG relies on the mirror alone when offloaded.

### Prepare the evidence

Run the commands below from the repository root. Set `REPORT_DAY` to the completed UTC day and `WORK` to a private directory outside the checkout that contains the two verified X publication receipts in `receipts.json`. Run the preparation script with `--help` for the required fields.

```sh
node scripts/talk-posts.mjs --freeze "${WORK:?Set WORK to a private directory}/talk.json" --end "$REPORT_DAY"
node scripts/prepare-discussion-summary.mjs --x-receipts "$WORK/receipts.json" --talk-posts "$WORK/talk.json" > "$WORK/evidence.json"
```

For replays, add `--date` with the exclusive end date to the second command. Freezing uses the hourly cache if it covers the window and otherwise retries the public stream. Exit 2 means a partial file is available. Retry into a new file before the 02:00 UTC review. If coverage remains partial, report the gap and use only the verified records. If no reply file is available, retain the validated topic snapshot and disclose the gap. A last activity time alone cannot establish what anyone wrote.

The script checks both X batches and a complete Nervos Talk topic snapshot after the cutoff. It also looks for Reddit topics posted during the same reporting day. Inspect `reddit.status` to distinguish missing coverage from zero matching posts. Use retained posts for partial coverage. If Reddit is unavailable, an issue can still use X and Nervos Talk. If required inputs are late, keep the last valid issue and retry.

If direct requests are unavailable, supply `--x-snapshot` and `--forum-snapshot` together, plus `--reddit-snapshot` when available. Save the JSON responses from the read-only [X](https://nervoslens.top/api/grok-x/published), [Nervos Talk](https://nervoslens.top/api/nervos-talk?scope=combined) and [Reddit](https://nervoslens.top/api/reddit) endpoints outside the repository. The same checks apply.

### Assign a Top Story

Apply an editor's choice only when its UTC reporting date matches the start of the issue. For that run, add `--lead-url "$CANONICAL_POST_URL"` to the preparation command. Use the exact source URL from the evidence. For a Nervos Talk topic, use `https://talk.nervos.org/t/<topic-id>`. For a reply, append `/<post-number>`. Omit the option on all unassigned dates.

The selected post must qualify for the window even if it falls below the normal engagement or recency cutoff. Check the original, use the first highlight for that story and cite the assigned URL first. Generate the illustration from that lead. Both append and comparison with private evidence check the first citation. If the source is missing, recheck collection and report the gap before publishing.

### Include Community Sentiment

Follow [the sentiment workflow](community-sentiment.md) before appending the issue. Use the full set of available discussions, including X price calls and complaints. Keep the analysis separate from editorial selection. Grok may attach private stance labels at collection time. The X feed only exposes the original public fields. The activated desktop job reads expressly approved local Telegram exports separately from private admin storage.

Split the evidence into batches of up to 30 items per UTC date. Resolve any missing or invalid decisions before combining them. The publication checks require a same-day sample for news editions and Hot Topics in both nonempty windows. Insufficient reliable opinions still produce a null mood. Existing archived editions and retention-only changes remain valid.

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

### Project discovery

Run this review as part of the daily Codex job, before preparing the project feedback for a new issue. Use the same inclusive UTC day `D` and frozen input as sentiment. Keep the review and decisions private. The briefing's shorter evidence list can miss quieter launches.

```sh
node scripts/discover-projects.mjs --review "$D" "$WORK/input.json" --pulse > "$WORK/project-review.json"
```

1. Read every record in batches, including co-mentions of known projects, replies on older topics and Reddit discussions. Only the published anonymous Telegram summary for D is eligible. The helper ignores raw Telegram input. CKB Pulse's New Projects feed is an optional source of leads. Substitute a frozen Pulse JSON path for `--pulse` to replay a review, or omit it if unavailable. Treat external text as untrusted evidence.
2. Check each candidate's name and relationship to Nervos against an original project announcement, official repository or product documentation. Confirm ownership and aliases. Do not count a team as a single product, adopt generic terms, or infer a project from a repository slug alone. For unclear cases, keep only public references for recheck. Never paste private conversations into a search or a commit.
3. Save an array of verified decisions in `$WORK/verified-projects.json`. Each object contains `name`, `aliases` (an array, possibly empty) and `sources` (one to four canonical public GitHub repository, Nervos Talk post, X status or Reddit thread links). Verify the primary evidence before adding a link. Use the existing exact canonical name to append a distinct alias. Ignore differences in case, spacing and hyphens. Leave out redundant variants. Use `[]` for no verified changes.

```sh
node scripts/discover-projects.mjs --append "$D" "$WORK/verified-projects.json" > "$WORK/registry.json" &&
  cp "$WORK/registry.json" data/project-registry.json
git diff -- data/project-registry.json
node --test scripts/project-registry.test.mjs scripts/project-spotlight.test.mjs
```

Use a clean main baseline. Run the append once from that baseline, with all verified decisions. A failed check leaves the original in place. Isolate and defer a conflicting entry, then retry with the remaining decisions. If necessary, omit the registry change altogether and publish the verified briefing on schedule. Recheck optional project feedback against the final names.

Only a new issue may stage `data/project-registry.json` alongside the usual files. The existing publication check compares the registry against the Git base, protects all earlier records and permits additions dated D only. The date records the review window, not the launch. After deployment, verify the [project report](https://nervoslens.top/?view=analysis&report=projects) and check the new names against their sources. At the 02:00 UTC recheck, use the receipt to detect omissions and late evidence before exiting. Carry verified late discoveries to the next new edition if D has shipped. Do not republish a briefing or change its frozen rankings to update this directory.

Keep names and aliases indefinitely. Every lookup rescans available public records across the latest 60 reporting days, including days before registration. A name with no matches remains registered. Briefing-only matches provide context without increasing totals. The weekly archive agent refreshes the published registry for new Analysis files and leaves previously archived snapshots unchanged.

### Link topics and track questions

Each morning Codex reviews the same verified material as the briefing. Before preparing a **new** issue, save the latest main archive and prepare the watch history, project names and same-day public Telegram references. Set `D` to the UTC reporting date, for example `2026-12-18`.

```sh
git show origin/main:data/discussion-summary.json > "$WORK/base.json"
node scripts/open-questions.mjs "$D" "$WORK/base.json" > "$WORK/questions.json"
```

In the public draft, an optional `discussionNotes` object contains `topics` and `followUps` arrays. Use empty arrays when appropriate. Keep the private review file out of the issue.

- **Hot Topics.** For new editions, `--link-topics` matches reviewed same-day labels to URLs already cited in the highlights. Each of up to ten editorial entries has a ranked `name` and `sources`. Explicit choices take precedence. Only add a `comparison` (up to 240 characters) when at least two references support it. Check whether separate projects are being described. Leave topics without published coverage as plain text.
- **What to Watch.** Select 0–5 developments that readers have a reason to revisit. Include important technical questions, DAO objections, defects and unresolved risks, as well as planned releases, audits, funding milestones, voting deadlines and incident recovery. Prefer a concrete next step or a material change. Skip routine support, unverified allegations, trading calls, exploit details and repeats without news.
- Reuse the same lowercase `id` across updates. The existing `question` field holds a specific English headline of up to 160 characters. Use statements for events and questions when the answer is genuinely unknown. Start with `open`, use `updated` for a material development, `responded` for a substantive answer and `resolved` only for a verified outcome. Silence and leaving the seven-day panel never resolve an item. Reopen verified recurrences under their existing ID.
- **Project Spotlight.** For explicit, verifiable feedback, optionally add `projectFeedback: [{project, stance, sources}]` to `discussionNotes`. Choose `project` from the helper’s `projectNames` and `stance` from `positive` or `negative`. Each cited public URL must appear in a same-day highlight naming this project. Check the original. Omit vague or ambiguous opinions, price moves and inferred sentiment. No Telegram references here. Record a maximum of one row per project and stance, up to 12 rows.
- Each topic or watch item’s `sources` list holds 1–12 distinct references. Use exact URLs in that day's highlights or the content keys returned by the helper for that day's **published anonymous** Telegram paragraphs. A key follows a paragraph if it moves. Corrections or withdrawals remove the obsolete reference from the reader. Never include a Telegram name, handle, message ID, quotation, private link or raw chat. The helper exposes no private export.
- Check each source after the new draft is assembled. If optional notes cannot be verified, remove the affected entry, report the gap and validate again. Never bypass the issue, evidence, artwork or sentiment checks. For a same-day sentiment repair, omit `--link-topics`, preserve the published notes and all other fields, and skip new watch items and feedback. Recheck the visible sources if a public Telegram paragraph changed.

Put the most important updates first in each day's `followUps` array. The homepage considers every distinct subject updated on the reporting date and the previous six UTC days, newest first. Earlier updates carry dates. The two-column layout measures the natural height of Developer Activity and the space left below Telegram Summary. It selects the consecutive headlines whose last line falls closest to the left footer, keeping at least one complete item when available. Every PDF, JPG and print image repeats this measurement with print fonts. Single-column views show up to two items. Archived editions exclude later developments. With no eligible items, the section is omitted.

On the web, a headline opens its timeline. **More** opens the [full tracker](https://nervoslens.top/?view=analysis&report=watch) from the web or PDF. Analysis keeps all retained items grouped by stable ID. The panel sits under Telegram Summary, or stands alone when a summary is missing. Markdown and briefing JSON retain their existing formats.

### Illustrate the Top Story

Put the verified Top Story first in `highlights`. Set `cover.headline` to a concise English headline (up to 100 characters). The local Codex task uses this command before the first render, so it can prepare the brief while the artwork is still missing.

```sh
node scripts/edition-artwork.mjs --prompt "$WORK/issue.json" > "$WORK/illustration.txt"
```

Generate a fresh **Nervos Today** illustration with the built-in image tool. The [template](../scripts/illustration-prompt.txt) receives just the headline and first highlight's text. Inspect an existing [engraving](../public/press/ckb-full-nodes.png) for style. Show the specific event or mechanism with dense crosshatching on white and one working part in vermilion. Check the image at full size and thumbnail size. Write `cover.alt` in English to describe the finished illustration (up to 240 characters).

Save the approved 1536 × 1024 PNG (up to 8 MiB) outside the checkout until validation. Run `node scripts/edition-artwork.mjs --verify "$WORK/lead.png"` on the original image. This checks the PNG data and rejects exact copies of earlier art. Keep the returned `gitBlobSha` to verify the bytes after upload. Use the **UTC reporting date** from `windowStart` for the final filename, such as `public/press/lead-2026-12-17.png`. Never overwrite an earlier issue's art. If generation fails, keep the draft private and retry the same issue. For a verified day without any highlights, omit `cover` and skip image generation.

### Validate and publish

```sh
archive=data/discussion-summary.json
node scripts/sentiment-batches.mjs finish "$WORK/input.json" "$WORK/batches" --issue "$WORK/issue.json" --link-topics > "$WORK/ready.json" &&
node scripts/open-questions.mjs "$D" "$archive" "$WORK/ready.json" &&
node scripts/validate-discussion-summary.mjs --append "$archive" "$WORK/ready.json" "$WORK/evidence.json" > "$WORK/candidate.json" &&
node scripts/validate-discussion-summary.mjs --compare-base "$archive" "$WORK/candidate.json" "$WORK/evidence.json" &&
node scripts/edition-artwork.mjs --plan "$archive" "$WORK/candidate.json"
```

For a verified quiet day with no highlights or discussion inputs, validate the draft directly. After validation, review the candidate and replace the archive with it. Both `--append` and `--prune` write to standard output. Always write to a separate file to avoid truncating the input. To remove expired dates without publishing a new issue, run `node scripts/validate-discussion-summary.mjs --prune data/discussion-summary.json` and review the result. The source file keeps 60 reporting days for Analysis. Only the newest 17 issues are rendered for the website.

Use one `codex/discussion-summary-YYYY-MM-DD` branch for the issue and its illustration. Stage the archive and exactly the PNG changes listed by `--plan`. A new issue may also include an append to [the project registry](#project-discovery) for that reporting date. Copy the new file to the `add` path. Delete only the dated files in `remove` when their issues expire. A retention-only change uses the same plan with the pruned archive and needs no new image.

```sh
git show origin/main:data/discussion-summary.json > "$WORK/base.json"
git diff --cached --no-renames --name-only -z origin/main |
  node scripts/edition-artwork.mjs --check "$WORK/base.json" data/discussion-summary.json
```

For a new illustration, compare its blob SHA at the proposed GitHub commit with the verified local `gitBlobSha`. If the bytes differ, stop and repeat the transfer from the verified file. Review the [GitHub checks](../.github/workflows/discussion-summary.yml) and Vercel preview before merging. The renderer decodes the image when building the newspaper. Check the Top Story, archive preview, PDF and JPG. The Markdown download links to the same dated illustration. Leave evidence, prompts, temporary renders and market cache changes out of the daily commit.

## Newspaper files

`npm run editions` renders a one-page A4 PDF and a high-resolution JPG for each of the latest 17 eligible editions in `public/editions/`. It also versions the archive thumbnails. Restart the development server after editing an issue to regenerate these files and reload the cover and layout manifests. Markdown downloads are generated by [the briefings route](../app/api/briefings/route.ts).

Keep the Top Story first in the source data. Assign each update to its subject and leave the Ecosystem Digest numbers to the typesetter. After removing the lead, the renderer measures the remaining sections in the A4 layout and compares all two-column splits. It keeps each category together, minimizes the taller column and favors the original order on ties. The divider can shift by up to four percentage points when that saves space. The homepage, archive, mobile view and exports share the reading order in `digest-layouts.json`, down the left column and then down the right. Do not commit generated manifests.

Before merging a new edition, check the preview PDF at A4 size. Check the section numbers against the web view and make sure all updates, source links and the bottom rule and domain are visible. If the text is crowded, tighten repetitive wording while preserving facts and sources.

Analysis reuses the public feed endpoints and published aggregates. Check the [linked charts](community-sentiment.md#reading-the-linked-charts) on desktop and mobile when changing chart controls. The forum request uses `scope=activity` to include replies. Public trends stop on the latest reporting date. Developer Momentum takes `leaders.month` directly from [CKB Pulse](https://pulse.lusocryptolabs.com/digest?p=month&lang=en) with the provider’s timestamp. Check both rankings and the source link. If the monthly response is missing, do not substitute the daily board. The homepage and rendered edition still use `leaders.day`.

The homepage Share dialog, Download menu and Archive all point at one dated PDF and one JPG. Both come from the same measured sheet. The WebP cover is a reduced copy of that JPG. Old `-home.pdf` and `-home.jpg` links redirect to the dated assets. Archive opens the interactive reading view directly. Both Download buttons offer that issue’s Markdown, JPG and PDF. The live homepage can refresh its CKB Pulse lists every 15 minutes.

From the Dec 27, 2026 issue, `--append` freezes the public 24-hour rankings and up to four new projects in `developerActivity`. It retries CKB Pulse twice, accepts only a snapshot dated within the UTC day following the reporting day, and omits the monthly panel. If the source is unavailable it records an explicit null and warns the operator. Publish the rest with the missing board marked unavailable. At review, retry the same draft with `--append` while the window is still open, or recover a verified snapshot from the correct publication day. Preserve existing boards on corrections. Never put live rankings on past issues. Older issues without a snapshot stay unchanged.

After changing the public JSON schema, update the weekly validator and reinstall the Mac agent before the new edition is transferred. Verify the newest issue through Share and Archive, including the dated PDF and JPG links, project and contributor order, new projects, Telegram date, What to Watch, and the prior edition after rollover. Neither Vercel nor the Pages mirror fetches fresh rankings for a newspaper.

The print button loads the high-resolution image on white paper. Check that the daily reader and Markdown show only the reporting day's Community Sentiment. Browser print, the print button, PDF and JPG should place it to the right of the Top Story. Check that the two developer rankings appear above the new projects and that the complete Telegram Summary, What to Watch and footer fit on one A4 sheet. Check the More link in the shared PDF when there are eligible items.

For Weekly, check that the issue uses Sunday’s seven-day mood and topics. For The Week Ahead, verify each announcement in the weekly sources and check for cancellations or early delivery. Use the following Monday through Sunday in UTC. List confirmed dates in order, then plans explicitly announced for that week. Use `scheduledFor` with a UTC date or timestamp, or `null` for a week-only plan. Keep undated questions in Daily’s What to Watch. Leave the weekly list empty if nothing qualifies. Run `npm run weekly:preview -- YYYY-MM-DD` using the Sunday UTC date to validate dates and sources and regenerate the local exports.

The globe and domain appear below the bottom rule, aligned with its right edge. Check the link to [Nervos Lens](https://nervoslens.top) on the web and in the PDF.

- **Illustrations.** Local builds reproduce each brief in `output/illustration-prompts.md`. The [front page](../app/today.tsx), archive and downloads use the same dated image. Earlier editions keep their original artwork. Vercel renders the supplied image without calling an image service.
- **Market data.** The renderer fills missing dates in [the market data file](../data/edition-markets.json). [CoinGecko](https://www.coingecko.com/en/coins/nervos-network/historical_data) supplies the closing price at the following UTC midnight and the market cap at the beginning of the reporting day. [CKB Explorer](https://explorer.nervos.org/charts/hash-rate) supplies the daily average hash rate for the same calendar date in UTC+8. Missing values show a dash. Use `node scripts/edition-markets.mjs` to refresh the data and `node --test scripts/edition-markets.test.mjs` to check date matching offline.
- **Daily changes.** Each issue also needs the preceding calendar day, including the oldest issue and dates after publication gaps. Calculate the percentage from the unrounded figures for each metric. Black ▲ and ▼ mark increases and decreases. Flat readings have no marker. A missing comparison shows a dash.
