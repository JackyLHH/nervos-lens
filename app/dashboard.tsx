"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { findDiscussionOverviewEvent, publishedDiscussionEvents, sourceLabels, topicCountFormat, type SourceId, type Topic } from "../lib/briefing";
import { readReport, reports } from "../lib/analysis-navigation";
import { siteArchiveIssues } from "../lib/briefing-archive";
import { isRetainedBriefingDate } from "../lib/daily-briefing-date";
import { editionFiles, telegramSummaryTitle } from "../lib/edition";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import type { DeveloperActivitySnapshot } from "../lib/developer-activity";
import { discussionDayMs, isInDiscussionWindow } from "../lib/discussion-window";
import { countTalkActivity, countTalkReplies, matchesTalkTopic, selectTalkTopics, type TalkMode } from "../lib/talk-feed";
import { Analysis } from "./analysis";
import { AnalysisHelp } from "./analysis-help";
import { Methodology } from "./methodology";
import { DailyDigest } from "./daily-digest";
import { AudienceTracker } from "./audience-tracker";
import { EventDetail } from "./event-detail";
import { defaultFeedAgeRange, FeedAgeFilter, FeedResultCount, type FeedAgeRange } from "./feed-age-filter";
import { PlatformIcon, SourceStats, TelegramSourceStats, XSourceStats, type CollectionCounts } from "./source-stats";
import { LensMark, ReadingTools } from "./press-tools";
import { TelegramSummary } from "./telegram-summary";
import { TodayOverview } from "./today";
import { EditionSwitch, selectedWeeklyIssue, WeeklyArchive, WeeklyOverview, WeeklyUnavailable } from "./weekly";
import { weeklyFilesFor } from "../lib/weekly";
import { TopicList } from "./topic-list";
import { XFeed } from "./x-feed";
import "./discussions-preview.css";

const platforms = ["x", "nervos-talk", "reddit", "telegram"] as const;
const allFeedSources = new Set<SourceId>(["x", "nervos-talk", "reddit"]);
type View = typeof navigation[number][0] | "event";
type FeedSource = SourceId | "all";
type Snapshot = {
  sources: { id: SourceId; status: "active" | "degraded" }[];
  items: Topic[];
  collection?: { lastCollectedAt: string; complete: boolean };
};
type ForumResult = { snapshot: Snapshot | null; failed: boolean; visitKey: string };
type XSnapshot = {
  status: "active" | "pending" | "degraded";
  items: Topic[];
  hasMore: boolean;
  lastCollectedAt: string | null;
  counts: CollectionCounts;
  countsAsOf: string | null;
  countsArePartial: boolean;
};
type RedditIndicators = {
  searchCoverage?: "normal" | "limited" | "unknown";
  pendingReviews?: number | null;
};
type RedditSnapshot = RedditIndicators & {
  status: "active" | "pending" | "degraded" | "paused";
  items: (Topic & { source: "reddit"; subreddit: string })[];
  lastCollectedAt: string | null;
  nextCollectedAt: number | null;
  coverageLimited?: boolean;
  collectionStarted?: boolean;
  searchedDays?: string[];
  trial: { completedDays: number; totalDays: number; completedRuns?: number; totalRuns?: number; ended?: boolean } | null;
  preview: boolean;
};
type RedditResult = { snapshot: RedditSnapshot | null; indicators?: RedditIndicators; failed: boolean; visitKey: string };

const feedTitles = {
  x: "X posts",
  reddit: "Reddit threads",
  "nervos-talk": "Nervos Talk",
  telegram: telegramSummaryTitle,
} as const;

const navigation = [
  ["today", "Briefings"],
  ["feed", "Discussions"],
  ["analysis", "Analysis"],
  ["digest", "Archive"],
  ["methodology", "Methodology"],
] as const;

const hourMs = 60 * 60 * 1000;

function isSource(value: string | null): value is SourceId {
  return platforms.some((source) => source === value);
}

function RedditCollectionStatus({ searchCoverage, pendingReviews }: RedditIndicators) {
  const unavailable = <><span aria-hidden="true">—</span><span className="sr-only">Unavailable</span></>;
  return (
    <dl className="notice reddit-indicators" aria-label="Reddit collection" aria-live="polite">
      <div>
        <dt>
          Search coverage
          <AnalysisHelp label="About Reddit search coverage">
            Normal means both providers completed their scheduled searches. Even successful searches can miss Reddit threads.
          </AnalysisHelp>
        </dt>
        <dd data-limited={searchCoverage === "limited"}>
          {searchCoverage === "normal" ? "Normal" : searchCoverage === "limited" ? "Limited" : unavailable}
        </dd>
      </div>
      <div>
        <dt>
          Pending reviews
          <AnalysisHelp label="About pending Reddit reviews">
            Each thread awaiting a date or relevance check in the current review window counts once.
            Threads with estimated dates may already appear in the feed.
          </AnalysisHelp>
        </dt>
        <dd>{typeof pendingReviews === "number" && Number.isSafeInteger(pendingReviews) && pendingReviews >= 0
          ? topicCountFormat.format(pendingReviews) : unavailable}</dd>
      </div>
    </dl>
  );
}

function countSourceTopics(items: readonly Topic[], source: SourceId, now: number): CollectionCounts {
  const counts: CollectionCounts = { last24Hours: 0, last7Days: 0, last30Days: 0 };
  for (const topic of items) {
    if (topic.source !== source || !isInDiscussionWindow(topic.publishedAt, now, 30)) continue;
    counts.last30Days++;
    if (isInDiscussionWindow(topic.publishedAt, now, 7)) counts.last7Days++;
    if (isInDiscussionWindow(topic.publishedAt, now, 1)) counts.last24Hours++;
  }
  return counts;
}

function useForumSnapshot(scope: "combined" | "activity", enabled: boolean, visitKey: string) {
  const [forumResult, setForumResult] = useState<ForumResult | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch(`/api/nervos-talk?scope=${scope}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Forum feed unavailable");
        const data: Snapshot = await response.json();
        if (!Array.isArray(data.items) || !Array.isArray(data.sources)) throw new Error("Invalid forum feed");
        if (controller.signal.aborted) return;
        setForumResult({ snapshot: data, failed: data.sources.some((source) => source.status === "degraded"), visitKey });
      } catch {
        if (!controller.signal.aborted) {
          setForumResult((current) => ({ snapshot: current?.snapshot ?? null, failed: true, visitKey }));
        }
      }
    }
    void refresh();
    return () => controller.abort();
  }, [enabled, scope, visitKey]);

  return forumResult;
}

export default function Dashboard({ publishedIssues, activity }: {
  publishedIssues: readonly PublishedDiscussionSummary[];
  activity: DeveloperActivitySnapshot | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [talkMode, setTalkMode] = useState<TalkMode>("active");
  const [xSnapshot, setXSnapshot] = useState<XSnapshot | null>(null);
  const [xFailed, setXFailed] = useState(false);
  const [redditResult, setRedditResult] = useState<RedditResult | null>(null);
  const [feedAgeSelection, setFeedAgeSelection] = useState<{ source: FeedSource; range: FeedAgeRange } | null>(null);
  const [query, setQuery] = useState("");
  const searchBox = useRef<HTMLInputElement>(null);
  const [repeatVisit, setRepeatVisit] = useState(0);
  const [now, setNow] = useState<number | null>(null);
  const requestedView = params.get("view");
  const isRemovedCoverage = requestedView === "coverage";
  // Reports share the same source snapshots. Typing, sorting and changing
  // dates must not trigger a router refresh or three new feed requests.
  const visitKey = `${repeatVisit}:${requestedView === "analysis" ? "analysis" : isRemovedCoverage ? "" : params.toString()}`;
  const previousVisit = useRef(visitKey);
  const view: View = requestedView === "event" ? "event" : navigation.find(([id]) => id === requestedView)?.[0] ?? "today";
  const requestedDay = params.get("day");
  const isDigest = view === "digest";
  const weeklySelected = params.get("edition") === "weekly" && (view === "today" || (isDigest && requestedDay === null));
  const readingWeekly = view === "today" && weeklySelected;
  const pinnedWeek = readingWeekly && params.has("week");
  const weeklyIssue = readingWeekly ? selectedWeeklyIssue(params.getAll("week")) : undefined;
  const weeklyFiles = weeklyIssue ? weeklyFilesFor(weeklyIssue) : null;
  const isArchivedEvent = view === "event" && requestedDay !== null;
  const isAnalysis = view === "analysis";
  const needsLiveSources = view === "feed" || isAnalysis || (view === "event" && !isArchivedEvent);
  const requestedSource = params.get("source");
  const sourceId = isSource(requestedSource) ? requestedSource : "all";
  const report = isAnalysis ? readReport(params.get("report")) : null;
  const briefingLabel = readingWeekly ? (pinnedWeek && weeklyFiles?.label) || "Nervos Weekly" : "Nervos Today";
  const pageLabel = view === "today" ? briefingLabel : report ? reports[report]
    : view === "feed" && sourceId !== "all" ? feedTitles[sourceId]
      : navigation.find(([id]) => view === id)?.[1] ?? "Story";
  const isAllFeed = view === "feed" && sourceId === "all";
  const isTalkFeed = view === "feed" && sourceId === "nervos-talk";
  const isXView = view === "feed" && sourceId === "x";
  const isRedditView = view === "feed" && sourceId === "reddit";
  const isForumView = sourceId === "all" || sourceId === "nervos-talk";
  // Keep All sources independent of the larger reply snapshot.
  const combined = useForumSnapshot("combined", needsLiveSources && !isTalkFeed && !isAnalysis, visitKey);
  const talkActivity = useForumSnapshot("activity", view === "feed" || isAnalysis, visitKey);
  const forumResult = isTalkFeed ? talkActivity : combined;
  const snapshot = forumResult?.snapshot ?? null;
  const failed = forumResult?.failed ?? false;
  const loading = forumResult?.visitKey !== visitKey;
  const xLoading = xSnapshot === null && !xFailed;
  const xConnected = xSnapshot?.status === "active";
  const redditSnapshot = redditResult?.snapshot ?? null;
  const redditLoading = redditSnapshot === null && redditResult?.visitKey !== visitKey;
  const redditState = redditResult?.failed ? "degraded" : redditSnapshot?.status ?? "pending";
  const redditCollectionStarted = redditSnapshot?.collectionStarted ?? Boolean(redditSnapshot?.trial);
  const redditAvailable = redditSnapshot?.status === "active" || redditSnapshot?.status === "paused" || Boolean(redditSnapshot?.lastCollectedAt);

  useEffect(() => {
    if (isRemovedCoverage) window.history.replaceState(null, "", "/");
  }, [isRemovedCoverage]);

  useEffect(() => {
    if (previousVisit.current === visitKey) return;
    previousVisit.current = visitKey;
    if (view !== "feed") router.refresh();
  }, [router, view, visitKey]);

  useEffect(() => {
    if (!needsLiveSources) return;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch("/api/reddit", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Reddit feed unavailable");
        const data: RedditSnapshot = await response.json();
        if (!Array.isArray(data.items) || !["active", "pending", "degraded", "paused"].includes(data.status)) {
          throw new Error("Invalid Reddit feed");
        }
        if (!controller.signal.aborted) {
          setRedditResult((current) => ({
            snapshot: data.status === "degraded" && !data.collectionStarted && !data.trial
              ? current?.snapshot ?? data : data,
            // A failed refresh may keep old posts, but only the latest response can report collection status.
            indicators: { searchCoverage: data.searchCoverage, pendingReviews: data.pendingReviews },
            failed: data.status === "degraded",
            visitKey,
          }));
        }
      } catch {
        if (!controller.signal.aborted) {
          setRedditResult((current) => ({ snapshot: current?.snapshot ?? null, failed: true, visitKey }));
        }
      }
    }
    void refresh();
    return () => controller.abort();
  }, [needsLiveSources, visitKey]);

  useEffect(() => {
    if (!needsLiveSources) return;
    const controller = new AbortController();
    let inFlight = false;

    async function readPublished() {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        const response = await fetch("/api/grok-x/published", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("X feed unavailable");
        const data: XSnapshot = await response.json();
        if (!Array.isArray(data.items) || (data.status !== "active" && data.status !== "pending")) {
          throw new Error("Invalid X feed");
        }
        if (controller.signal.aborted) return;
        setXSnapshot(data);
        setXFailed(false);
        setNow(Date.now());
      } catch {
        if (!controller.signal.aborted) setXFailed(true);
      } finally {
        inFlight = false;
      }
    }

    void readPublished();
    if (isAnalysis) return () => controller.abort();
    function refreshVisibleFeed() {
      if (document.visibilityState === "visible") void readPublished();
    }
    const timer = window.setInterval(refreshVisibleFeed, 60_000);
    document.addEventListener("visibilitychange", refreshVisibleFeed);
    window.addEventListener("focus", refreshVisibleFeed);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisibleFeed);
      window.removeEventListener("focus", refreshVisibleFeed);
    };
  }, [isAnalysis, needsLiveSources, visitKey]);

  useEffect(() => {
    const updateClock = () => setNow(Date.now());
    const initial = window.setTimeout(updateClock, 0);
    const interval = window.setInterval(updateClock, 60_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, []);

  const issues = useMemo(() => {
    if (now === null) return publishedIssues;
    return publishedIssues.filter(({ windowEnd }) => isRetainedBriefingDate(windowEnd.slice(0, 10), now));
  }, [now, publishedIssues]);
  const siteIssues = useMemo(() => siteArchiveIssues(issues), [issues]);
  const publishedSummary = issues[0] ?? null;
  const analysisSources = useMemo(() => {
    const available: SourceId[] = [];
    if (xSnapshot?.status === "active" && !xFailed && !xSnapshot.hasMore && !xSnapshot.countsArePartial) available.push("x");
    if (talkActivity?.snapshot && !talkActivity.failed && talkActivity.snapshot.collection?.complete) available.push("nervos-talk");
    if (redditResult?.snapshot?.status === "active" && !redditResult.snapshot.coverageLimited && !redditResult.failed) available.push("reddit");
    return {
      items: isAnalysis ? [...(talkActivity?.snapshot?.items ?? []), ...(xSnapshot?.items ?? []),
        ...(redditResult?.snapshot?.items ?? [])] : [],
      available,
      redditSearchedDays: redditResult?.snapshot?.searchedDays,
    };
  }, [isAnalysis, talkActivity, redditResult, xSnapshot, xFailed]);
  const readingHome = view === "today";
  const readingIssue = readingHome && !readingWeekly ? publishedSummary : isDigest && requestedDay
    ? siteIssues.find(issue => issue.windowEnd.slice(0, 10) === requestedDay) : null;
  const readingFiles = weeklyFiles ?? (readingIssue ? editionFiles(readingIssue, readingHome) : null);
  const overviewTopics = useMemo(
    () => [...(snapshot?.items ?? []), ...(xSnapshot?.items ?? [])],
    [snapshot, xSnapshot],
  );
  const highlights = useMemo(
    () => publishedSummary ? publishedDiscussionEvents(publishedSummary.featuredDiscussions, publishedSummary.windowEnd) : [],
    [publishedSummary],
  );
  const eventId = params.get("id");
  const eventIssue = isArchivedEvent
    ? siteIssues.find(({ windowEnd }) => windowEnd.slice(0, 10) === requestedDay)
    : undefined;
  const eventHighlights = eventIssue ? publishedDiscussionEvents(eventIssue.featuredDiscussions, eventIssue.windowEnd) : isArchivedEvent ? [] : highlights;
  const event = view === "event" && eventId
    ? eventHighlights.find((entry) => entry.id === eventId) ?? (isArchivedEvent ? null : findDiscussionOverviewEvent(overviewTopics, now, eventId))
    : null;
  const normalizedQuery = query.trim().toLowerCase();
  const feedAgeRange = feedAgeSelection?.source === sourceId ? feedAgeSelection.range : defaultFeedAgeRange;
  const rangeDays = feedAgeRange.days;
  const rangeTopics = useMemo(() => {
    if (view !== "feed" || now === null || sourceId === "telegram") return [];
    if (isTalkFeed) return snapshot ? selectTalkTopics(snapshot.items, now, rangeDays, talkMode) : [];
    const matching = [...overviewTopics, ...(redditSnapshot?.items ?? [])].filter((topic) => {
      const matchesSource = isAllFeed ? allFeedSources.has(topic.source) : topic.source === sourceId;
      return matchesSource && isInDiscussionWindow(topic.publishedAt, now, rangeDays);
    });
    return isAllFeed || isRedditView
      ? matching.sort((first, second) => Date.parse(second.publishedAt) - Date.parse(first.publishedAt) || first.id.localeCompare(second.id))
      : matching.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
  }, [view, overviewTopics, redditSnapshot, isAllFeed, isRedditView, sourceId, now, rangeDays, isTalkFeed, talkMode, snapshot]);
  // Count every match in the selected window, independently of sorting and
  // the number of X embeds mounted by the card view.
  const topics = useMemo(() => !normalizedQuery ? rangeTopics : rangeTopics.filter(topic => {
    if (isTalkFeed) return matchesTalkTopic(topic, normalizedQuery);
    const attribution = topic.subreddit ? `r/${topic.subreddit}` : topic.author ? `@${topic.author}` : "";
    return `${topic.title} ${attribution}`.toLowerCase().includes(normalizedQuery);
  }), [rangeTopics, isTalkFeed, normalizedQuery]);
  const showsTopicCount = isForumView && (snapshot !== null || (isAllFeed && (xSnapshot !== null || redditAvailable)));
  const feedLoading = (isForumView && loading) || ((isAllFeed || isXView) && xLoading)
    || ((isAllFeed || isRedditView) && redditLoading);
  const talkCounts = useMemo(() =>
    talkActivity?.snapshot && now !== null ? countTalkActivity(talkActivity.snapshot.items, now) : null,
  [talkActivity, now]);
  const redditCounts = useMemo(() =>
    redditSnapshot && redditAvailable && now !== null ? countSourceTopics(redditSnapshot.items, "reddit", now) : null,
  [redditSnapshot, redditAvailable, now]);
  // The forum schedule in vercel.json matches the start of each Beijing hour.
  const nextTalkCollectionAt = now === null ? null : (Math.floor(now / hourMs) + 1) * hourMs;

  function go(next: View, options: { source?: FeedSource; day?: string; id?: string } = {}) {
    const nextParams = new URLSearchParams();
    if (next !== "today") nextParams.set("view", next);
    if (options.source && options.source !== "all") nextParams.set("source", options.source);
    if (options.day) nextParams.set("day", options.day);
    if (options.id) nextParams.set("id", options.id);
    const path = nextParams.size ? `/?${nextParams.toString()}` : "/";
    if (path !== window.location.pathname + window.location.search) {
      window.history.pushState(null, "", path);
      if (next === "analysis" && isAnalysis) setRepeatVisit(count => count + 1);
    } else {
      if (window.location.hash) window.history.replaceState(null, "", path);
      setRepeatVisit((count) => count + 1);
    }
    if (next !== view || next === "analysis" || next === "digest" || next === "methodology") window.scrollTo({ top: 0, behavior: "instant" });
  }

  function openFeed(source: FeedSource = "all") {
    setQuery("");
    if (view !== "feed" || source !== sourceId) {
      setFeedAgeSelection(null);
      setTalkMode("active");
    }
    go("feed", { source });
  }

  function navigationHref(id: View) {
    if (id === "today") return weeklySelected ? "/?edition=weekly" : "/";
    if (id === "digest" && weeklySelected) return "/?view=digest&edition=weekly";
    return "/?view=" + id;
  }

  function renderFeedToolbar(displayOptions?: ReactNode) {
    const showsXPostCount = isXView && xConnected && now !== null;
    const countLabel = showsXPostCount ? "post" : isRedditView && redditAvailable ? "thread"
      : showsTopicCount ? isAllFeed ? "discussion" : "topic" : null;
    const xTruncated = (isXView || isAllFeed) && now !== null && !!xSnapshot?.hasMore
      && !xSnapshot.items.some(item => Date.parse(item.publishedAt) < now - rangeDays * discussionDayMs);
    const partial = xTruncated || (isForumView && snapshot?.collection?.complete === false)
      || (isAllFeed && (!xConnected || !redditAvailable || !snapshot));
    const searchPlaceholder = isRedditView ? "Search Reddit" : isXView ? "Search X posts" : "Search topics or authors";
    return (
      <>
        <div className="feed-toolbar">
          <div className="feed-scope">
            <h2>{sourceId === "all" ? "All sources" : feedTitles[sourceId]}</h2>
            {countLabel && !feedLoading && now !== null && (
              <FeedResultCount count={topics.length} total={normalizedQuery ? rangeTopics.length : undefined}
                noun={countLabel} partial={partial} replies={isTalkFeed ? countTalkReplies(topics) : undefined} />
            )}
            {isAllFeed && topics.length > 0 && <span className="discussion-sort-order">Newest first</span>}
          </div>
          <div className="feed-controls">
            {isTalkFeed && (
              <div className="talk-modes" role="group" aria-label="Nervos Talk topics">
                <button type="button" aria-pressed={talkMode === "active"} onClick={() => setTalkMode("active")}>Active Topics</button>
                <button type="button" aria-pressed={talkMode === "new"} onClick={() => setTalkMode("new")}>New Topics</button>
              </div>
            )}
            <FeedAgeFilter label={isTalkFeed && talkMode === "active" ? "Filter by activity" : "Filter by post age"} range={feedAgeRange}
              onChange={(range) => setFeedAgeSelection({ source: sourceId, range })} />
            {displayOptions}
            {(isForumView || isXView || isRedditView) && (
              <label className="search">
                <span className="sr-only">{isRedditView ? "Search titles or communities" : isTalkFeed ? "Search titles, topic authors or reply authors" : "Search posts or authors"}</span>
                <span className="search-mark" aria-hidden="true" />
                <input ref={searchBox} type="search" placeholder={searchPlaceholder}
                  value={query} onChange={(change) => setQuery(change.target.value)} />
              </label>
            )}
          </div>
        </div>
        {xTruncated && (
          <p className="x-sort-note">Some older X posts may be missing from this period.</p>
        )}
      </>
    );
  }

  function renderFeed() {
    const emptyRedditMessage = redditLoading ? "Loading Reddit threads…"
      : redditState === "degraded" ? "Reddit collection is temporarily unavailable."
        : redditState === "pending" ? "Waiting for the first Reddit collection."
          : normalizedQuery ? "No threads match. Try another search or a longer time range."
            : "No threads found for this period. Try a longer time range.";
    const emptyMessage = isXView
      ? xLoading ? "Loading X posts…" : xFailed ? "Please try again later." : "The X source is pending setup."
      : isRedditView ? emptyRedditMessage : !isForumView ? "This source is pending setup."
        : feedLoading ? isTalkFeed ? "Loading topics and replies…" : "Loading discussions…"
          : isTalkFeed && failed && !snapshot ? "Please try again later."
          : normalizedQuery ? "No matches. Try a different search or a longer time range."
            : "No discussions in this period. Try a longer time range.";
    const fallback = (
      <TopicList key={isTalkFeed ? sourceId + talkMode : sourceId} talkMode={talkMode} topics={topics} variant={isAllFeed ? "all" : isTalkFeed ? "forum" : isRedditView ? "reddit" : "other"}
        refresh={repeatVisit} emptyMessage={emptyMessage} />
    );
    if (isXView) {
      return (
        <XFeed posts={topics} now={now} ageRangeKey={feedAgeRange.key} searchQuery={normalizedQuery}
          connected={xConnected} renderToolbar={renderFeedToolbar} fallback={fallback} />
      );
    }
    return <>{renderFeedToolbar()}{fallback}</>;
  }

  function renderPlatforms() {
    return (
      <div className="sources" role="group" aria-label="Discussion sources">
        {platforms.map((source) => {
          const isTalk = source === "nervos-talk";
          const isX = source === "x";
          const isTelegram = source === "telegram";
          const isReddit = source === "reddit";
          const state = isReddit ? redditState : (isTalk && talkActivity?.failed) || (isX && xFailed) ? "degraded" :
            isTelegram || (isTalk && talkActivity?.snapshot) || (isX && xConnected) ? "active" : "pending";
          const redditLabel = redditSnapshot?.preview ? "Preview" : redditCollectionStarted ? null : "Snapshot";
          const status = {
            degraded: isTalk && talkActivity?.snapshot ? talkActivity.snapshot.collection?.complete === false ? "Partial" : "Delayed" : "Unavailable",
            paused: "Quota paused",
            active: isReddit ? redditLabel : null,
            pending: (isTalk && talkActivity?.visitKey !== visitKey) || (isX && xLoading) || (isReddit && redditLoading) ? "Loading" : "Pending",
          }[state];
          return (
            <div key={source} className="source-card">
              <button type="button" className="source-card-top"
                aria-pressed={sourceId === source} onClick={() => openFeed(source)}>
                <span className="source-name">
                  <PlatformIcon source={source} />
                  <span className={isX ? "sr-only" : undefined}>{sourceLabels[source]}</span>
                </span>
                {status && <span className={`source-status ${state}`}><span aria-hidden="true" />{status}</span>}
              </button>
              {isReddit && (
                <SourceStats unit="threads" counts={redditCounts} lastCollectedAt={redditSnapshot?.lastCollectedAt ?? null}
                  nextCollectedAt={redditSnapshot?.nextCollectedAt ?? undefined}
                  nextCollectedLabel={redditState === "paused" ? "Next check" : "Next collection"} />
              )}
              {isTelegram && <TelegramSourceStats now={now} />}
              {isTalk && (
                <SourceStats counts={talkCounts?.topics ?? null} talkReplies={talkCounts?.replies ?? null}
                  countsArePartial={talkActivity?.snapshot?.collection?.complete === false}
                  lastCollectedAt={talkActivity?.snapshot?.collection?.lastCollectedAt ?? null}
                  nextCollectedAt={nextTalkCollectionAt} />
              )}
              {isX && (
                <XSourceStats now={now}
                  counts={xConnected ? xSnapshot.counts : null}
                  countsAsOf={xSnapshot?.countsAsOf}
                  countsArePartial={xSnapshot?.countsArePartial}
                  lastCollectedAt={xSnapshot?.lastCollectedAt ?? null} />
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="shell" id="top">
      {!(isDigest || (isArchivedEvent && !event)) && <title>{pageLabel + " · Nervos Lens"}</title>}
      {process.env.NEXT_PUBLIC_VERCEL_ENV === "production" && (
        <AudienceTracker section={view === "feed" && sourceId !== "all" ? sourceId :
          isDigest && requestedDay ? "issue" : view}
          reportingDay={isDigest ? readingIssue?.windowStart.slice(0, 10) : undefined} />
      )}
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand" prefetch={false} onNavigate={(event) => {
            event.preventDefault();
            go("today");
          }}>
            <LensMark />
            <span>Nervos Lens</span>
          </Link>
          <nav className="side-rail" aria-label="Main navigation">
            <div className="section-navigation">
              {navigation.map(([id, label]) => (
                <Link key={id} href={navigationHref(id)} prefetch={false}
                  className="section-button" aria-label={label}
                  aria-current={view === id || (view === "event" && id === (isArchivedEvent ? "digest" : "today")) ? "page" : undefined}
                  onNavigate={event => {
                    if (weeklySelected && (id === "today" || id === "digest")) return;
                    event.preventDefault();
                    if (id === "feed") openFeed();
                    else go(id);
                  }}>
                  {label}
                </Link>
              ))}
            </div>
          </nav>
          <ReadingTools files={readingFiles} />
        </div>
      </header>

      <div className="workspace">
        <main id="main" tabIndex={-1} className="main-content newsprint" data-view={view} key={view}>
          {((view === "today" && !pinnedWeek) || (isDigest && requestedDay === null)) && (
            <EditionSwitch active={weeklySelected} archive={isDigest} />
          )}
          {readingWeekly && (weeklyIssue
            ? <WeeklyOverview issue={weeklyIssue} key={weeklyIssue.end} issues={issues} archived={pinnedWeek} />
            : <WeeklyUnavailable />)}
          {((readingHome && !readingWeekly) || (view === "event" && !isArchivedEvent && !event)) && (
            <TodayOverview issues={issues} activity={activity} />
          )}

          {isAnalysis && <Analysis issues={issues} activity={activity} {...analysisSources} forumLoading={talkActivity?.visitKey !== visitKey}
            xLoading={xLoading} redditLoading={redditLoading} />}
          {view === "methodology" && <Methodology latest={publishedSummary} />}

          {view === "event" && event && (
            <EventDetail event={event} backLabel={eventIssue ? "Back to Daily Briefing" : undefined}
              onBack={() => eventIssue ? go("digest", { day: eventIssue.windowEnd.slice(0, 10) }) : go("today")} />
          )}

          {view === "feed" && (
            <div className="discussion-page">
              <header className="page-heading discussion-heading">
                <h1>Discussions</h1>
                <button type="button" className="discussion-all" aria-pressed={isAllFeed} onClick={() => openFeed()}>
                  All sources
                </button>
              </header>
              {renderPlatforms()}
              {failed && isForumView && (
                <p className="notice" role="status">{isTalkFeed && snapshot?.collection?.complete === false
                  ? "Some topics or replies are missing. Counts marked + are minimums."
                  : snapshot?.items.length ? "The forum feed is delayed. Showing the latest available data."
                  : "Forum data is temporarily unavailable."}</p>
              )}
              {xFailed && (isXView || sourceId === "all") && (
                <p className="notice" role="status">{xSnapshot?.items.length
                  ? "X could not refresh. Showing the last loaded posts."
                  : "X posts are temporarily unavailable."}</p>
              )}
              {(isAllFeed || isRedditView) && redditSnapshot?.preview && (
                <p className="notice" role="status">Local Reddit snapshot. Scores and replies reflect the collection time.</p>
              )}
              {isRedditView && redditState === "paused" && (
                <p className="notice" role="status">Reddit searches will resume automatically when free search credits are available.</p>
              )}
              {isRedditView && redditAvailable && redditState !== "paused" && !redditSnapshot?.preview && !redditCollectionStarted && (
                <p className="notice" role="status">Showing the initial Reddit snapshot while waiting for the first scheduled search.</p>
              )}
              {isRedditView && <RedditCollectionStatus {...redditResult?.indicators} />}
              {isRedditView && redditSnapshot?.trial && !redditSnapshot.trial.ended && (
                <p className="notice" role="status">
                  First week of Reddit collection ·{" "}
                  {redditSnapshot.trial.completedRuns ?? redditSnapshot.trial.completedDays} of{" "}
                  {redditSnapshot.trial.totalRuns ?? redditSnapshot.trial.totalDays} collections completed.
                </p>
              )}
              {redditState === "degraded" && (isAllFeed || (isRedditView && topics.length > 0)) && (
                <p className="notice" role="status">{redditSnapshot?.items.length
                  ? "Reddit could not refresh. Showing the latest available posts."
                  : "Reddit collection is temporarily unavailable."}</p>
              )}
              {sourceId === "telegram" ? <TelegramSummary range={feedAgeRange}
                onRangeChange={(range) => setFeedAgeSelection({ source: sourceId, range })} /> : (
                <section className="feed-panel" aria-label="Topic list" aria-busy={feedLoading}>
                  {renderFeed()}
                  {normalizedQuery && !feedLoading && topics.length === 0 && rangeTopics.length > 0 && (
                    <button className="clear-query" type="button" onClick={() => {
                      setQuery("");
                      searchBox.current?.focus();
                    }}>Clear search</button>
                  )}
                </section>
              )}
            </div>
          )}

          {(isDigest || (isArchivedEvent && !event)) && (
            weeklySelected ? <WeeklyArchive /> : <DailyDigest issues={issues} day={requestedDay} />
          )}

        </main>
      </div>
    </div>
  );
}
