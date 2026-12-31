import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { fullArchiveUrl, siteArchiveLimit } from "../lib/briefing-archive";
import { discussionRetentionDays } from "../lib/discussion-window";
import { coverageLabels } from "../lib/community-sentiment";
import { briefingReportingDay, formatBriefingDate } from "../lib/daily-briefing-date";
import { discussionSummaryArchiveDays, discussionSummaryHighlightLimit } from "../lib/discussion-summary-categories";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { editionFigures, editionFiles } from "../lib/edition";
import { MarketFigure } from "./market-figure";
import { PlatformIcon } from "./source-stats";
import "./methodology.css";

const chapters = [
  ["edition", "Daily & Weekly"],
  ["collection", "Sources & collection"],
  ["metrics", "Discussion metrics"],
  ["topics", "Hot Topics"],
  ["mood", "Community Mood"],
  ["network", "Market & network data"],
  ["analysis", "Analysis & tracking"],
] as const;
const ranking = [
  ["Contributors", 30, "How many distinct authors brought up the topic."],
  ["Mentions", 25, "How often the topic appeared after grouping repeated comments."],
  ["Growth", 20, "How much the topic gained as a share of discussion."],
  ["Platforms", 15, "How broadly the discussion spread across sources."],
  ["Engagement", 10, "How much interaction the posts attracted, with less weight on unusually large counts."],
] as const;
const chapterNumber = (n: number) => String(n + 1).padStart(2, "0");

function goToChapter(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  // Preserve the dashboard's routing state during in-page navigation.
  const hash = "#" + id;
  if (location.hash !== hash) window.history.pushState(null, "", hash);
  target.focus({ preventScroll: true });
  target.scrollIntoView();
}

function Contents() {
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    const sections = chapters.map(([id]) => document.getElementById(id));
    function trackReading() {
      const cutoff = Math.max(96, window.innerHeight * .2);
      const index = sections.findLastIndex(section => section && section.getBoundingClientRect().top <= cutoff);
      setCurrent(Math.max(0, index));
    }
    trackReading();
    window.addEventListener("scroll", trackReading, { passive: true });
    window.addEventListener("resize", trackReading);
    return () => {
      window.removeEventListener("scroll", trackReading);
      window.removeEventListener("resize", trackReading);
    };
  }, []);
  return (
    <nav aria-label="On this page" id="contents" tabIndex={-1} className="method-index">
      <h2>Contents</h2>
      <ol>
        {chapters.map(([id, title], index) => <li key={id}>
          <Link href={"#" + id} prefetch={false} aria-current={index === current ? "location" : undefined}
            onNavigate={event => { event.preventDefault(); goToChapter(id); }}>
            <span aria-hidden="true">{chapterNumber(index)}</span>{title}
          </Link>
        </li>)}
      </ol>
      <select aria-label="Go to section" value={chapters[current][0]} onChange={event => goToChapter(event.target.value)}>
        {chapters.map(([id, title], index) => <option value={id} key={id}>{chapterNumber(index)} · {title}</option>)}
      </select>
    </nav>
  );
}

function Chapter({ index, children }: { index: number; children: ReactNode }) {
  const [id, title] = chapters[index];
  return (
    <section id={id} tabIndex={-1} aria-labelledby={id + "-title"} className="method-chapter">
      <h2 id={id + "-title"}><span aria-hidden="true">{chapterNumber(index)}</span>{title}</h2>
      {children}
    </section>
  );
}

const platforms = [
  ["x", "X", "00:00 & 12:00 UTC",
    "Grok searches tracked accounts and public discussions in English and Chinese. Each run covers the preceding 12 hours. It keeps price calls, criticism and complaints, removes duplicate post IDs and excludes unrelated uses of the same name.",
    "List view gives an English summary. Cards show the original post in its own language. New posts take priority over rechecking older engagement counts."],
  ["nervos-talk", "Nervos Talk", "Hourly",
    "The forum view groups replies under each topic. The latest reply appears first. Expand earlier replies from the selected period or follow Read reply to the exact post. Author reply marks a follow-up from the original poster.",
    "Previews automatically select a short passage from the English text or the forum’s English translation. If neither is available, you can still open the reply. The briefing and sentiment analysis use each reply’s own UTC date, even on older threads."],
  ["reddit", "Reddit", "00:00 & 12:00 UTC",
    "We search r/NervosNetwork and look for Nervos and CKB across Reddit. “Fiber Network” needs a Nervos or CKB connection. Tavily and Google via SerpApi run in parallel when their free allowances permit. Each looks back at least seven days to catch late results.",
    "Codex checks for missed threads at 01:00 and 02:00 UTC, then revisits only pending reviews at 04:00 UTC. Discussions, the briefing and Analysis use the same feed, deduplicated by thread ID. Headlines alone can inform Hot Topics but do not determine Community Mood."],
  ["telegram", "Telegram", "Daily export at 00:00 UTC",
    <>New summaries and sentiment analysis use authorized messages from <a href="https://t.me/CKBCNCommunity">CKB CN</a>, <a href="https://t.me/NervosNation">Nervos Nation</a> and <a href="https://t.me/NervosNetwork">Nervos Network</a> only. The same scope applies to the reporting day, the past seven days and the comparison week. Earlier editions retain their original coverage.</>,
    "A local bot collects messages from all three groups. At 00:00 UTC the previous day’s messages are exported for analysis. Manual Telegram Desktop exports can fill gaps. We remove duplicates, identified bot messages, verification prompts and service messages. Readers see one anonymous summary across groups and aggregate counts."],
] as const;

export function Methodology({ latest }: { latest: PublishedDiscussionSummary | null }) {
  const data = latest?.sentiment;
  const day = latest && briefingReportingDay(latest);
  const mood = data?.today.mood;
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash !== "contents" && !chapters.some(([id]) => id === hash)) return;
    // The newspaper fonts can change the height of every preceding chapter.
    const target = document.getElementById(hash);
    void document.fonts.ready.then(() => {
      if (target?.isConnected && window.location.hash === "#" + hash) target.scrollIntoView();
    });
  }, []);
  return (
    <article className="methodology" aria-labelledby="method-title">
      <header className="method-heading">
        <h1 id="method-title">Methodology</h1>
        <p>Where the stories come from, what the charts measure and how to read the numbers.</p>
      </header>
      <div className="method-layout">
        <Contents />
        <div className="method-body">
          <Chapter index={0}>
            <p>Choose <Link href="/">Daily</Link> for one UTC day or <Link href="/?edition=weekly">Weekly</Link> for Monday through Sunday. <strong>Reporting window</strong> shows the dates covered. <strong>Generated</strong> shows when we prepared the issue. Both use UTC.</p>
            <h3>Nervos Today</h3>
            <ol className="method-schedule" aria-label="The next morning in UTC">
              <li><b>00:00 UTC</b>Reporting day ends</li>
              <li><b>01:00 UTC</b>Codex starts preparing the issue</li>
              <li><b>02:00 UTC</b>Codex checks for late data and publishing issues</li>
            </ol>
            <p>These are scheduled start times. We check the sources, illustration and layout before publication. Missing X or forum topic data can delay an issue. Gaps in Reddit, forum replies or Telegram can limit coverage.</p>
            <dl className="method-definitions">
              <div><dt>Top Story</dt><dd>The lead covers a concrete development, such as a release, a proposal decision or a security update. The accompanying artwork is an AI-generated illustration.</dd></div>
              <div><dt>Ecosystem Digest</dt><dd>Codex selects up to {discussionSummaryHighlightLimit} stories from X, Nervos Talk and Reddit, including the lead. It combines reports about the same event and groups stories by what changed. A grant decision belongs under DAOs &amp; Funding. A product release from the same team goes under Apps &amp; Ecosystem Projects. Each story links to its sources.</dd></div>
              <div><dt>Developer Activity</dt><dd>The Daily homepage updates throughout the day. We show up to five projects and five people from the rolling 24-hour <a href="https://pulse.lusocryptolabs.com/digest?p=day&amp;lang=en">CKB Pulse</a> rankings. New Projects shows up to four repositories from its 14-day list. Since Dec 27, 2026, dated issues and downloads preserve the rankings captured for publication. A missing snapshot is marked unavailable.</dd></div>
              <div><dt>Telegram Summary</dt><dd>The homepage shows the latest published summary. Date refers to the UTC day covered by that summary, which may differ from the issue date. Archived issues and downloads include only a matching summary. Missing groups reduce coverage. Earlier summaries never count toward today’s sentiment.</dd></div>
            </dl>
            <h3>Nervos Weekly</h3>
            <p>On Mondays at <strong>02:15 UTC</strong>, Codex starts preparing the previous week’s issue. We check all seven daily issues, Telegram summaries and counts, sentiment data and developer rankings. If a required input is missing, publication waits.</p>
            <p>We combine related updates into one story and link to the original sources. <strong>The Week Ahead</strong> lists announced events, votes, deadlines and releases for the following Monday through Sunday. Plans with no exact date follow the dated entries. We omit the section when no plans qualify.</p>
            <p><strong>Hot Topics and Community Mood</strong> use the seven-day sample saved with Sunday’s issue. We weight opinions across the full week, so the result can differ from an average of daily percentages. Telegram counts each participant once across all seven days and three groups.</p>
            <p><strong>Developer Activity</strong> uses a rolling seven-day <a href="https://pulse.lusocryptolabs.com/digest?p=week&amp;lang=en">CKB Pulse</a> snapshot scheduled for Monday at 00:00 UTC. The printed cutoff can differ from the calendar week, as it did in the first issue. We show up to five projects and five people. New Projects lists up to eight repositories from the separate 14-day list.</p>
            <h3>Reading, sharing and archiving</h3>
            <p>The <Link href="/?view=digest">Daily</Link> and <Link href="/?view=digest&amp;edition=weekly">Weekly</Link> lists in Archive each show up to {siteArchiveLimit} issues, newest first. Open a cover to read the issue. <strong>Download</strong> offers Markdown, a single-page PDF or a high-resolution JPG. On the homepage, <strong>Print</strong> uses the newspaper layout. In <strong>Share</strong>, choose <strong>Post on X</strong> to download the JPG and open a linked draft. Attach the image before posting.</p>
            <p>On Mondays at <strong>03:00 UTC</strong>, the archive job copies the previous week’s <a href={fullArchiveUrl}>daily issues</a> and <a href={fullArchiveUrl + "/tree/main/weekly"}>weekly edition</a> to GitHub for permanent storage. It also checks for gaps and corrections. Each folder holds a PDF, Markdown, the issue JSON and a separate analysis JSON. Weekly folders use the Sunday date.</p>
            <p>For machine-readable editions, open the <a href="/editions/latest.json">latest daily JSON</a> or use the <a href="/editions/briefings.json">daily index</a> and <a href="/weekly/briefings.json">weekly index</a> to find dates and checksums.</p>
          </Chapter>
          <Chapter index={1}>
            <p>In <Link href="/?view=feed">Discussions</Link>, <strong>All sources</strong> lists X posts, newly opened Nervos Talk topics and Reddit threads by publication time, newest first. Select Nervos Talk to follow replies on older threads. Telegram has a separate summary view. Each source covers only what the collector could retrieve.</p>
            <div className="method-sources">
              {platforms.map(([id, title, cadence, summary, caveat]) => (
                <section key={id}>
                  <h3><Link href={"/?view=feed&source=" + id} prefetch={false}><PlatformIcon source={id} />{title}<span aria-hidden="true">↗</span></Link></h3>
                  <div className="method-frequency">{cadence}</div>
                  <p>{summary}</p><p>{caveat}</p>
                </section>
              ))}
            </div>
            <h3>When was the feed updated?</h3>
            <p><strong>Last collection</strong> shows the latest recorded update. <strong>Next collection</strong> is the planned run. On the Telegram card, <strong>Last summary</strong> shows when the summary was updated and the next collection is the scheduled bot export. Summaries appear after review. The feed displays these times in your browser’s local time zone. A dash means a value is unavailable or no run is scheduled.</p>
          </Chapter>
          <Chapter index={2}>
            <p>The feed opens on the past seven days. X, Nervos Talk and Reddit use rolling windows of 24 hours, 7 days, 30 days or 60 days. Search narrows the results and shows the number of matches. The source cards keep their 24-hour, 7-day and 30-day counts. Engagement figures beside a post are lifetime totals at the last observation.</p>
            <dl className="method-definitions">
              <div><dt>Active Topics</dt><dd>The Nervos Talk card counts each thread once if it opened or received a reply during the window. <strong>Replies</strong> counts all public replies posted during that time. Three replies today on a month-old thread add one active topic and three replies to the 24-hour figures.</dd></div>
              <div><dt>Forum sorting</dt><dd><strong>Active Topics</strong> opens in order of <strong>Last Activity</strong>, with the most recent opening post or reply first. <strong>New Topics</strong> includes only threads opened during the window and defaults to views. <strong>Date</strong> sorts by the opening post in either view.</dd></div>
              <div><dt>Post counts</dt><dd>The X and Reddit cards count posts published in each window. Grok accepts up to 2,000 posts per run. The public X snapshot holds the newest 6,000 posts or 4 MiB, whichever limit comes first. A “+” marks a lower bound and “Counted as of” gives the time of a saved count.</dd></div>
              <div><dt>Views &amp; likes</dt><dd>Views measure exposure and can include multiple views by one person. Likes reflect platform reactions. On Nervos Talk we use the topic’s like count. X sorts by views by default.</dd></div>
              <div><dt>Replies &amp; reposts</dt><dd>Replies count responses or comments. Reposts count shares reported by X. These numbers can lag behind the original platform.</dd></div>
              <div><dt>Participants</dt><dd>Nervos Talk counts the author and each distinct person who replies. If one author starts a topic and two other people each reply three times, that makes six replies and three participants.</dd></div>
              <div><dt>Reddit score</dt><dd>Reddit’s displayed net vote score determines the default order. A missing score or reply count means the value was unavailable when collected.</dd></div>
              <div><dt>Search coverage</dt><dd><strong>Normal</strong> means both providers completed their scheduled Reddit searches. Even then, some threads can be missed. <strong>Limited</strong> flags an incomplete or overdue search, or two searches in a row with no results before filtering. A dash means we cannot confirm search status.</dd></div>
              <div><dt>Pending reviews</dt><dd>We count each Reddit thread awaiting a date or relevance check once, regardless of your feed filters. Undated links stay private. Threads with estimated dates may already appear in the feed. Verification replaces estimates and clears the review. A zero means the queue is empty. A dash means the count is unknown.</dd></div>
              <div><dt>Telegram counts</dt><dd><p>The Telegram card covers 1, 7 and 30 UTC days ending on the latest summary date. Messages are the sum of published daily totals. Distinct users counts each person once per period, even if they posted on several days or in multiple groups. The Telegram feed also offers 60 days. Its totals count published summaries and the messages they cover. Missing days never extend the selected range.</p><p>Some older summaries have daily totals only. A plus sign marks the minimum number of distinct users we can verify. Hover over or tap the question mark beside the count to see how many days we could verify. We never add daily user counts together. Missing exports can lower the totals. Only text and captions contribute to sentiment.</p></dd></div>
            </dl>
          </Chapter>
          <Chapter index={3}>
            <p>Hot Topics ranks up to five subjects from the wider discussion sample. A topic can rank highly without becoming a news story. For example, price predictions count toward discussion even when the digest has no price story.</p>
            <p>Select a topic marked › to read coverage from the issue’s day or week. Links open the original posts. Telegram entries come from published anonymous summaries. Topics without matching coverage stay in the ranking as plain text.</p>
            <h3>What counts toward a ranking?</h3>
            <p>AI groups names for the same topic across languages and merges repeated claims. Each identifiable account contributes at most one mention per topic per UTC day. We weight mentions by confidence, reduce the influence of promotions and give less weight to individual posts from high-volume sources. Each factor is scaled against the highest score for that factor.</p>
            <dl className="method-weights">
              {ranking.map(([name, weight, description]) => <div key={name}>
                <dt>{name}</dt><dd><span className="method-weight"><i style={{ width: weight / 30 * 100 + "%" }} />{weight}%</span>{description}</dd>
              </div>)}
            </dl>
            <h3>What do the arrows mean?</h3>
            <p>In <strong>Daily and Weekly</strong>, arrows compare a topic’s share of weighted mentions with the seven days immediately before the reporting window. A rise of at least 25% earns ↑ and a fall of at least 20% earns ↓. Smaller changes, including any shift under two percentage points, get →. We omit arrows when coverage is incomplete or evidence is too thin.</p>
            <p>In <strong>Analysis</strong>, arrows track rank. For example, ↑ 2 means a topic climbed two places since the previous UTC day. <strong>New</strong> means it was outside that day’s top five. We leave the marker blank without a comparable prior ranking.</p>
            <p>In the daily edition, <Link href="/?view=methodology#analysis">What to Watch</Link> follows open questions, milestones and events. Select a headline to see the timeline and its sources.</p>
          </Chapter>
          <Chapter index={4}>
            <p>Community Mood estimates the share of positive, neutral and negative opinions in the discussions we could observe. People who never post are outside the sample, so the percentages cannot tell us how all CKB holders feel.</p>
            {latest && day && data && mood && (
              <aside className="method-example" aria-label="Latest mood estimate">
                <Link href={editionFiles(latest, false).permalink}>{formatBriefingDate(day)} · Read this issue ↗</Link>
                <div className="method-meter" aria-hidden="true">
                  {(["positive", "neutral", "negative"] as const).map(tone =>
                    <i key={tone} style={{ width: mood[tone] + "%" }} />)}
                </div>
                <div className="method-shares">
                  <span>Positive <b>{mood.positive}%</b></span>
                  <span>Neutral <b>{mood.neutral}%</b></span>
                  <span>Negative <b>{mood.negative}%</b></span>
                </div>
                {data.gaps.length > 0 && <details>
                  <summary>Coverage limits for this issue</summary>
                  <ul>{data.gaps.map(gap => <li key={gap}>{coverageLabels[gap]}</li>)}</ul>
                </details>}
              </aside>
            )}
            <p><strong>Sampled</strong> in Analysis counts items used for topics or mood after removing duplicates. That number can differ from Discussion Activity, which counts recorded posts, replies and messages. An item can help identify a topic without expressing an opinion.</p>
            <h3>How do we weigh opinions?</h3>
            <p>Grok can classify X posts as it reads them. Codex reviews those labels alongside available forum posts and replies, Reddit content and approved Telegram messages. An endorsement of a release can count as positive, a factual announcement as neutral and a complaint about a bug as negative. A headline alone can identify a topic without providing a reliable opinion.</p>
            <p>Each account gets one vote per stance, subject area and UTC day. We weight votes by confidence and give promotional posts a quarter of their usual weight. As a platform contributes more votes, each carries less weight. Accounts on different platforms count separately.</p>
            <p>We publish percentages only when we have <strong>at least five reliable opinions from three distinct voices</strong>. We leave out unclear statements and opinions with a confidence score below 0.55 on a scale of 0 to 1. Missing posts never count as neutral. Positive, neutral and negative shares add up to 100% after rounding.</p>
            <p>Search gaps, missing replies, sarcasm and translation can affect the result. See the <a href="https://github.com/JackyLHH/nervos-lens/blob/main/scripts/community-sentiment.mjs">ranking and weighting code ↗</a> for the calculations.</p>
            <h3>Which days can you compare?</h3>
            <p><Link href="/?view=analysis">Analysis</Link> compares daily rankings and mood estimates from Dec 18, 2026, when Telegram coverage changed to three groups. You can still read earlier snapshots individually. We exclude them from trend and rank comparisons.</p>
            <p>The trend appears after 30 calendar days of comparable coverage and grows to {discussionSummaryArchiveDays} days. Each column shows that day’s weighted percentages. Stripes indicate a missing issue or too little evidence. Partial coverage means some inputs to the published analysis were incomplete.</p>
          </Chapter>
          <Chapter index={5}>
            <p>The figures beneath the masthead refer to the issue date. Weekly editions compare the Sunday figures with the previous Sunday, using the original values before rounding.</p>
            <dl className="method-definitions">
              <div><dt>Close Price</dt><dd>CKB’s closing price in US dollars, taken from <a href="https://www.coingecko.com/en/coins/nervos-network/historical_data">CoinGecko</a> at 00:00 UTC the following day. We display five decimal places.</dd></div>
              <div><dt>Market cap</dt><dd>The value of circulating CKB at 00:00 UTC on the reporting day, in millions of US dollars to one decimal place. CoinGecko’s opening market cap and closing price refer to different moments.</dd></div>
              <div><dt>Hash rate</dt><dd>The average computing power used to mine CKB, in quadrillions of hashes per second (PH/s) to two decimal places. <a href="https://explorer.nervos.org/charts/hash-rate">CKB Explorer</a> uses a UTC+8 day for this average.</dd></div>
              <div><dt>Daily change</dt><dd>Each percentage compares the original figure with the previous calendar day before rounding. ▲ means an increase and ▼ means a decrease. A flat reading shows 0.00% without a triangle. A dash means the figure or its comparison is unavailable.</dd></div>
            </dl>
            {day && <div className="method-figures">
              <span>{formatBriefingDate(day)}</span>
              {editionFigures(day).map(figure => <MarketFigure key={figure.label} day={day} figure={figure} />)}
            </div>}
            <p>If a provider has no matching observation, we use a saved value for that same date when available. Otherwise we show a dash.</p>
          </Chapter>
          <Chapter index={6}>
            <p><Link href="/?view=analysis">Analysis</Link> covers {discussionSummaryArchiveDays} UTC days through the latest daily briefing. Select a bar in <strong>Discussion Activity</strong> to see that day’s Community Mood, Hot Topics and briefing link when available. Hover to preview counts. Source filters change only the activity chart and its peak. Telegram Participation and Price &amp; Sentiment have their own date controls.</p>
            <p>Use <strong>Full reports</strong> to open Project Spotlight, Forum Follow-ups, What to Watch or Daily Figures. Copy the report URL to share your search, filters and sort order. Hover over a question mark, focus it with the keyboard or tap it for details.</p>
            <p><strong>Share</strong> saves the overview as a high-resolution JPG in the desktop layout. Six chart icons offer individual images of Discussion Activity, Community Mood with Hot Topics, Telegram Participation, Project Spotlight, Developer Momentum and Price &amp; Sentiment. The JPG captures the selected dates and filters. <strong>Post on X</strong> opens a draft with a live link. Attach the downloaded JPG yourself. Live counts and rankings may change later.</p>
            <p>Public posts and replies expire {discussionRetentionDays} days after their own publication time. Missing observations leave gaps. Shorter charts start with the first available observation.</p>
            <dl className="method-definitions">
              <div><dt>Discussion Activity</dt><dd><p>Stacked bars add up X posts, Reddit threads, Telegram messages and Nervos Talk topics and replies from the selected sources. Each reply counts on its own date. <strong>Peak</strong> marks the highest recorded daily total. Coverage gaps can affect which day ranks first.</p><p>We use daily totals saved at publication where available. Older counts from the rolling feeds can be incomplete. We show the change from the preceding day only when both counts support a comparison.</p></dd></div>
              <div><dt>Reddit counts</dt><dd>In Discussion Activity and Daily Figures, <strong>0</strong> means we recorded no threads for that date, based on a saved count or a successful search the following UTC day. <strong>—</strong> means the count is unknown. Searches can miss posts, so we skip percentage changes when a zero comes from search alone. Late discoveries and verified publication dates can change earlier counts.</dd></div>
              <div><dt>Ecosystem Breakdown</dt><dd>Each story counts once in its editorial category, including the lead. The chart measures what the daily briefing covered. A story citing multiple platforms still counts once. Stripes mark dates without classified editions.</dd></div>
              <div><dt>Telegram Participation</dt><dd>Bars show messages. The line shows distinct senders across groups, counted once each day. We divide these counts to get messages per user. A dashed line marks the change to three groups on Dec 18, 2026.</dd></div>
              <div><dt><Link href="/?view=analysis&amp;report=forum">Forum Follow-ups</Link></dt><dd>A follow-up is a reply to a topic opened on an earlier UTC date. The totals cover all follow-ups in the window. The overview shows the latest matching reply per topic. The full report lists individual replies. Filters narrow the reading list. “In briefings” matches a reply’s exact URL to a citation on its reporting day. Author replies match the original poster. Updates and questions use keywords in the available excerpt.</dd></div>
              <div><dt><Link href="/?view=analysis&amp;report=watch">What to Watch</Link></dt><dd>Codex looks for important questions and events with a next step, such as technical blockers, grant decisions, votes, releases and service recovery. Updates from the reporting day come first, followed by dated updates from the previous six days. Each subject appears once. The newspaper fits complete headlines alongside Developer Activity. Single-column reading views show up to two. Select More to open the full tracker. The tracker groups the retained {discussionSummaryArchiveDays} days of reports by subject. Each timeline stops at its edition date and cites public posts or anonymous Telegram summaries.</dd></div>
              <div><dt>Tracking status</dt><dd>Tracking marks the start of coverage or a reopening. Updated indicates a new development. Replied means there was a substantive response. Resolved requires evidence of an outcome. Silence never resolves an item. Dates show when we recorded the development.</dd></div>
              <div><dt><Link href="/?view=analysis&amp;report=projects">Project Spotlight</Link></dt><dd>Each day, we check public discussions, published Telegram summaries and CKB Pulse for new projects. We verify their connection to Nervos and add confirmed names and aliases to a <a href="https://github.com/JackyLHH/nervos-lens/blob/main/data/project-registry.json">permanent directory</a>. The ranking covers the 60 UTC days ending on the latest briefing date. New names are matched against all available records in that window, including earlier mentions. We count each project once per X summary, forum topic title, reply excerpt or Reddit title, and once per public Telegram summary per day. Identical texts on the same day count once. Briefings and CKB Pulse listings add no mentions. Source filters select projects while totals still include all sources. Support and criticism need explicit evidence from a public post cited in that day’s story.</dd></div>
              <div><dt>Developer Momentum</dt><dd><a href="https://pulse.lusocryptolabs.com/digest?p=month&amp;lang=en">CKB Pulse</a> supplies rolling 30-day totals and rankings as of the displayed time. An update is a public GitHub action such as a commit, pull request, review or comment. The Daily and Weekly rankings cover 24 hours and seven days respectively.</dd></div>
              <div><dt><Link href="/?view=analysis&amp;report=daily">Daily Figures</Link></dt><dd>Compare discussion counts, Telegram participation, editorial categories and price alongside mood on the same UTC dates as the charts. Dashes indicate unavailable data and sort last in either direction. Select a linked date to read its briefing.</dd></div>
              <div><dt>Price &amp; Sentiment</dt><dd>The upper line shows the USD closing price. Once two or more daily mood estimates are available, each bar below it shows the positive percentage minus the negative percentage for the same UTC day. For example, 47% positive and 17% negative gives +30 percentage points. The chart does not establish causation.</dd></div>
            </dl>
          </Chapter>
        </div>
      </div>
    </article>
  );
}
