"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { findDiscussionOverviewEvent, getExternalUrl, publishedDiscussionEvents, sourceLabels, topicCountFormat, topicMetricValue, type SourceId, type Topic } from "../lib/briefing";
import { discussionSummaryArchiveDays, type PublishedDiscussionSummary } from "../lib/discussion-summary";
import { discussionDayMs, isInDiscussionWindow } from "../lib/discussion-window";
import { DailyDigest } from "./daily-digest";
import { EventDetail } from "./event-detail";
import { FeedAgeFilter, past24HoursFeedAgeRange, type FeedAgeRange } from "./feed-age-filter";
import { ForumParticipantCount } from "./forum-participant-count";
import { useLocalTimeFormatter } from "./local-time";
import { SourceStats, XSourceStats, type CollectionCounts } from "./source-stats";
import { TodayOverview } from "./today";
import { XFeed } from "./x-feed";

const platforms = ["x", "reddit", "nervos-talk", "telegram"] as const;
const discussionPlatforms = ["x", "nervos-talk", "telegram", "reddit"] as const;
const allFeedSources = new Set<SourceId>(["x", "nervos-talk", "reddit"]);
const topicListMetrics = [
  { key: "viewCount", label: "Views" },
  { key: "likeCount", label: "Likes" },
  { key: "replyCount", label: "Replies" },
] as const;
type View = "today" | "feed" | "digest" | "coverage" | "event";
type FeedSource = SourceId | "all";
type Snapshot = {
  asOf: string | null;
  sources: { id: SourceId; status: "active" | "degraded" }[];
  items: Topic[];
  collection?: { lastCollectedAt: string; complete: boolean };
};
type ForumScope = "combined" | "latest";
type ForumResult = { snapshot: Snapshot | null; failed: boolean; reload: number };
type XSnapshot = {
  status: "active" | "pending" | "degraded";
  asOf: string | null;
  items: Topic[];
  hasMore: boolean;
  lastCollectedAt: string | null;
  counts: CollectionCounts;
  countsAsOf: string | null;
  countsArePartial: boolean;
};

const sourceDetails = {
  reddit: "Reddit collection is pending.",
  "nervos-talk": "Recent public topics with links to the original posts.",
  telegram: "Collection from authorized channels is pending.",
} as const;

const feedTitles = {
  x: "X",
  reddit: "Reddit posts",
  "nervos-talk": "Nervos Talk topics",
  telegram: "Telegram messages",
} as const;

const navigation = [
  ["today", "Nervos Today"],
  ["feed", "Discussions"],
  ["digest", "Daily Briefing"],
  ["coverage", "Coverage"],
] as const;

const timeOptions: Intl.DateTimeFormatOptions = {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};
const hourMs = 60 * 60 * 1000;

function isSource(value: string | null): value is SourceId {
  return platforms.some((source) => source === value);
}

function Time({ value, formatter }: { value: string; formatter: Intl.DateTimeFormat }) {
  const time = new Date(value);
  if (!Number.isFinite(time.valueOf())) return <span>Unknown time</span>;
  return <time dateTime={value}>{formatter.format(time)}</time>;
}

export default function Dashboard({ publishedIssues }: { publishedIssues: readonly PublishedDiscussionSummary[] }) {
  const params = useSearchParams();
  const timeFormat = useLocalTimeFormatter(timeOptions);
  const [forumResults, setForumResults] = useState<Partial<Record<ForumScope, ForumResult>>>({});
  const [xSnapshot, setXSnapshot] = useState<XSnapshot | null>(null);
  const [xFailed, setXFailed] = useState(false);
  const [feedAgeSelection, setFeedAgeSelection] = useState<{ source: FeedSource; range: FeedAgeRange } | null>(null);
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState<number | null>(null);
  const requestedView = params.get("view");
  const view: View = requestedView === "event" ? "event" : navigation.find(([id]) => id === requestedView)?.[0] ?? "today";
  const requestedDay = params.get("day");
  const isDigest = view === "digest";
  const isArchivedEvent = view === "event" && requestedDay !== null;
  const needsLiveSources = !isDigest && !isArchivedEvent;
  const requestedSource = params.get("source");
  const sourceId = isSource(requestedSource) ? requestedSource : "all";
  const isOverview = view === "today" || view === "event";
  const isAllFeed = view === "feed" && sourceId === "all";
  const isTalkFeed = view === "feed" && sourceId === "nervos-talk";
  const isXView = view === "feed" && sourceId === "x";
  const isForumView = sourceId === "all" || sourceId === "nervos-talk";
  const showSourceStats = isOverview || view === "feed";
  const forumScope = showSourceStats ? "combined" : "latest";
  const forumResult = forumResults[forumScope];
  const snapshot = forumResult?.snapshot ?? null;
  const failed = forumResult?.failed ?? false;
  const loading = forumResult?.reload !== reload;
  const combinedResult = forumResults.combined;
  const combinedForum = combinedResult?.snapshot ?? null;
  const xLoading = xSnapshot === null && !xFailed;
  const xConnected = xSnapshot?.status === "active";

  useEffect(() => {
    if (!needsLiveSources) return;
    const controller = new AbortController();
    async function refresh(scope: ForumScope) {
      try {
        const endpoint = scope === "combined" ? "/api/nervos-talk?scope=combined" : "/api/nervos-talk";
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) throw new Error("Forum feed unavailable");
        const data: Snapshot = await response.json();
        if (!Array.isArray(data.items) || !Array.isArray(data.sources)) throw new Error("Invalid forum feed");
        if (controller.signal.aborted) return;
        setForumResults((current) => ({
          ...current,
          [scope]: { snapshot: data, failed: data.sources.some((source) => source.status === "degraded"), reload },
        }));
      } catch {
        if (!controller.signal.aborted) {
          setForumResults((current) => ({
            ...current,
            [scope]: { snapshot: current[scope]?.snapshot ?? null, failed: true, reload },
          }));
        }
      } finally {
        if (!controller.signal.aborted) setNow(Date.now());
      }
    }
    void refresh(forumScope);
    return () => controller.abort();
  }, [forumScope, needsLiveSources, reload]);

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
    if (!showSourceStats) return () => controller.abort();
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
  }, [needsLiveSources, showSourceStats, reload]);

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
    const oldest = (Math.floor(now / discussionDayMs) - discussionSummaryArchiveDays + 1) * discussionDayMs;
    return publishedIssues.filter(({ windowEnd }) => Date.parse(windowEnd) >= oldest);
  }, [now, publishedIssues]);
  const publishedSummary = issues[0] ?? null;
  const overviewTopics = useMemo(
    () => [...(combinedForum?.items ?? []), ...(xSnapshot?.items ?? [])],
    [combinedForum, xSnapshot],
  );
  const highlights = useMemo(
    () => publishedSummary ? publishedDiscussionEvents(publishedSummary.featuredDiscussions, publishedSummary.windowEnd) : [],
    [publishedSummary],
  );
  const eventId = params.get("id");
  const eventIssue = isArchivedEvent
    ? issues.find(({ windowEnd }) => windowEnd.slice(0, 10) === requestedDay)
    : undefined;
  const eventHighlights = eventIssue ? publishedDiscussionEvents(eventIssue.featuredDiscussions, eventIssue.windowEnd) : isArchivedEvent ? [] : highlights;
  const event = view === "event" && eventId
    ? eventHighlights.find((entry) => entry.id === eventId) ?? (isArchivedEvent ? null : findDiscussionOverviewEvent(overviewTopics, now, eventId))
    : null;
  const normalizedQuery = query.trim().toLowerCase();
  const feedAgeRange = feedAgeSelection?.source === sourceId ? feedAgeSelection.range : past24HoursFeedAgeRange;
  const rangeDays = feedAgeRange.days;
  const topics = useMemo(() => {
    const matching = [...(snapshot?.items ?? []), ...(xSnapshot?.items ?? [])].filter((topic) => {
      const matchesSource = isAllFeed ? allFeedSources.has(topic.source) : sourceId === "all" || topic.source === sourceId;
      return matchesSource &&
        (now === null || isInDiscussionWindow(topic.publishedAt, now, rangeDays)) &&
        `${topic.title} ${topic.author ? `@${topic.author}` : ""}`.toLowerCase().includes(normalizedQuery);
    });
    return isAllFeed
      ? matching.sort((first, second) => Date.parse(second.publishedAt) - Date.parse(first.publishedAt) || first.id.localeCompare(second.id))
      : matching.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
  }, [snapshot, xSnapshot, isAllFeed, sourceId, normalizedQuery, now, rangeDays]);
  const showsTopicCount = isForumView && (snapshot !== null || (isAllFeed && xSnapshot !== null));
  const feedLoading = (isForumView && loading) || ((isAllFeed || isXView) && xLoading);
  const talkCounts = useMemo(() => {
    if (!combinedForum || now === null) return null;
    const counts: CollectionCounts = { last24Hours: 0, last7Days: 0, last30Days: 0 };
    for (const topic of combinedForum.items) {
      if (topic.source !== "nervos-talk" || !isInDiscussionWindow(topic.publishedAt, now)) continue;
      counts.last30Days++;
      if (isInDiscussionWindow(topic.publishedAt, now, 7)) counts.last7Days++;
      if (isInDiscussionWindow(topic.publishedAt, now, 1)) counts.last24Hours++;
    }
    return counts;
  }, [combinedForum, now]);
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
    }
    if (next !== view) window.scrollTo({ top: 0, behavior: "instant" });
  }

  function openFeed(source: FeedSource = "all") {
    setQuery("");
    if (view !== "feed" || source !== sourceId) setFeedAgeSelection(null);
    go("feed", { source });
  }

  function renderPlatforms(withStats = false) {
    const sourceOrder = withStats ? discussionPlatforms : platforms;
    const forumSnapshot = withStats ? combinedForum : snapshot;
    const forumFailed = withStats ? combinedResult?.failed : failed;
    const forumLoading = withStats ? combinedResult?.reload !== reload : loading;
    return (
      <div className="sources" aria-label="Sources">
        {sourceOrder.map((source) => {
          const isTalk = source === "nervos-talk";
          const isX = source === "x";
          const state = (isTalk && forumFailed) || (isX && xFailed) ? "degraded" :
            (isTalk && forumSnapshot !== null) || (isX && xConnected) ? "active" : "pending";
          const status = {
            degraded: "Unavailable",
            active: "Connected",
            pending: (isTalk && forumLoading) || (isX && xLoading) ? "Loading" : "Pending",
          }[state];
          return (
            <button key={source} type="button" className="source-card"
              aria-pressed={view === "feed" ? sourceId === source : undefined} onClick={() => openFeed(source)}>
              <span className="source-card-top">
                <span className="source-name">{sourceLabels[source]}</span>
                <span className={`source-status ${state}`}><span aria-hidden="true" />{status}</span>
              </span>
              {!isX && (!isTalk || !withStats) && <span className="source-detail">{sourceDetails[source]}</span>}
              {isTalk && !withStats && snapshot?.asOf && (
                <span className="source-timestamp">Forum snapshot <Time value={snapshot.asOf} formatter={timeFormat} /></span>
              )}
              {isTalk && withStats && (
                <SourceStats counts={talkCounts}
                  countsArePartial={combinedForum?.collection?.complete === false}
                  lastCollectedAt={combinedForum?.collection?.lastCollectedAt ?? null}
                  nextCollectedAt={nextTalkCollectionAt} />
              )}
              {isX && withStats && (
                <XSourceStats now={now}
                  counts={xConnected ? xSnapshot.counts : null}
                  countsAsOf={xSnapshot?.countsAsOf}
                  countsArePartial={xSnapshot?.countsArePartial}
                  lastCollectedAt={xSnapshot?.lastCollectedAt ?? null} />
              )}
              {isX && !withStats && xSnapshot?.asOf && (
                <span className="source-timestamp">Last published <Time value={xSnapshot.asOf} formatter={timeFormat} /></span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <span className="mark" aria-hidden="true">N</span>
            <span>Nervos Lens</span>
          </Link>
          <button type="button" className="refresh" onClick={() => setReload((count) => count + 1)} disabled={loading}>
            <span aria-hidden="true">↻</span> {loading ? "Loading" : "Refresh"}
          </button>
        </div>
      </header>

      <div className="workspace">
        <nav className="side-rail" aria-label="Main navigation">
          <div className="section-navigation">
            {navigation.map(([id, label]) => (
              <button key={id} type="button" className="section-button"
                aria-pressed={view === id || (view === "event" && id === (isArchivedEvent ? "digest" : "today"))}
                onClick={() => id === "feed" ? openFeed() : go(id)}>
                {label}
              </button>
            ))}
          </div>
        </nav>

        <main id="main" tabIndex={-1} className="main-content">
          {(view === "today" || (view === "event" && !isArchivedEvent && !event)) && (
            <TodayOverview highlights={highlights}
              publishedSummary={publishedSummary}
              platforms={renderPlatforms(true)}
              onOpenEvent={(id) => go("event", { id })} onOpenFeed={() => openFeed()} />
          )}

          {view === "event" && event && (
            <EventDetail event={event} backLabel={eventIssue ? "Back to Daily Briefing" : undefined}
              onBack={() => eventIssue ? go("digest", { day: eventIssue.windowEnd.slice(0, 10) }) : go("today")} />
          )}

          {view === "feed" && (
            <>
              <div className="page-heading">
                <h1>Discussions</h1>
              </div>
              {renderPlatforms(true)}
              {failed && isForumView && (
                <p className="notice" role="status">{snapshot?.items.length
                  ? "The forum feed is temporarily unavailable. Showing the latest available data."
                  : "Forum data is temporarily unavailable."}</p>
              )}
              {xFailed && (isXView || sourceId === "all") && (
                <p className="notice" role="status">{xSnapshot?.items.length
                  ? "X could not refresh. Showing the last loaded posts."
                  : "X posts are temporarily unavailable."}</p>
              )}
              <section className="feed-panel" aria-label="Topic list" aria-busy={feedLoading}>
                <div className="feed-toolbar">
                  <div className="feed-scope">
                    <h2>{sourceId === "all" ? "All sources" : feedTitles[sourceId]}</h2>
                    {showsTopicCount && <span className="topic-count">{topicCountFormat.format(topics.length)} {topics.length === 1 ? "topic" : "topics"}</span>}
                  </div>
                  <div className="feed-controls">
                    <FeedAgeFilter label="Filter by post age" range={feedAgeRange}
                      onChange={(range) => setFeedAgeSelection({ source: sourceId, range })} />
                    {sourceId !== "all" && (
                      <button type="button" className="all-sources" aria-label="View all sources" onClick={() => openFeed()}>
                        View all
                      </button>
                    )}
                    {(isForumView || isXView) && (
                      <label className="search">
                        <span className="sr-only">Search by topic or author</span>
                        <span className="search-mark" aria-hidden="true" />
                        <input type="search" placeholder="Search topics or authors"
                          value={query} onChange={(change) => setQuery(change.target.value)} />
                      </label>
                    )}
                  </div>
                </div>
                {isXView && xSnapshot?.hasMore && (
                  <p className="x-sort-note">Showing the 2,000 most recent published posts.</p>
                )}
                {isXView && xConnected ? <XFeed posts={topics} now={now} ageRangeKey={feedAgeRange.key} searchQuery={normalizedQuery} /> : topics.length > 0 ? (
                  <ol className={isAllFeed ? "topic-list topic-list-combined" : isTalkFeed ? "topic-list topic-list-forum" : "topic-list"}>
                    {topics.map((topic) => {
                      const href = getExternalUrl(topic.url);
                      return (
                        <li key={topic.id} className="topic">
                          <div className="topic-main">
                            <span className="topic-source">{sourceLabels[topic.source]}{topic.author && ` · @${topic.author}`}</span>
                            {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="topic-title">{topic.title}</a>
                              : <span className="topic-title">{topic.title}</span>}
                          </div>
                          <div className="topic-times">
                            <span>Posted <Time value={topic.publishedAt} formatter={timeFormat} /></span>
                            {!isAllFeed && <span>Updated <Time value={topic.updatedAt} formatter={timeFormat} /></span>}
                          </div>
                          {isAllFeed || isTalkFeed ? (
                            <dl className="topic-metrics">
                              {topicListMetrics.map(({ key, label }) => {
                                const value = topicMetricValue(topic, key);
                                return (
                                  <div key={key}>
                                    <dt>{label}</dt>
                                    <dd>{value === null ? (
                                      <><span aria-hidden="true">—</span><span className="sr-only">Not collected</span></>
                                    ) : topicCountFormat.format(value)}</dd>
                                  </div>
                                );
                              })}
                              {isTalkFeed && (
                                <div>
                                  <dt title="Unique users who posted or replied, including the topic author">Unique participants</dt>
                                  <ForumParticipantCount key={`${topic.updatedAt}/${reload}`} topicId={topic.id} />
                                </div>
                              )}
                            </dl>
                          ) : (
                            <div className="topic-replies">
                              <span className="reply-label">Replies </span>{topic.replyCount ?? "—"}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="empty-state" role="status">{isXView ? (
                    xLoading ? "Loading X posts." :
                      xFailed ? "Please refresh and try again later." :
                        "The X source is pending setup."
                  ) : !isForumView ? "This source is pending setup." :
                      feedLoading ? "Loading discussions." :
                      normalizedQuery ? "No topics match your search in the selected time range." :
                        "No discussions in the selected time range."}</p>
                )}
              </section>
            </>
          )}

          {(isDigest || (isArchivedEvent && !event)) && (
            <DailyDigest issues={issues} day={requestedDay} onSelectDay={(day) => go("digest", { day })}
              onOpenEvent={(id, day) => go("event", { id, day })} />
          )}

          {view === "coverage" && (
            <div className="coverage">
              <div className="page-heading"><div>
                <h1>Coverage</h1>
                <p>Follow public activity across Nervos, CKB, and ecosystem projects.</p>
              </div></div>
              <section aria-labelledby="coverage-platforms">
                <h2 id="coverage-platforms">Platforms and collection status</h2>
                {renderPlatforms()}
              </section>
              <section aria-labelledby="coverage-rules">
                <h2 id="coverage-rules">Collection and publication</h2>
                <dl className="coverage-rules">
                  <div><dt>Original posts</dt>
                    <dd>Discussion titles retain their original language and link to the source.</dd></div>
                  <div><dt>X collection schedule</dt>
                    <dd>Posts are collected twice daily. Each run covers the previous 12 hours.</dd></div>
                  <div><dt>Briefings and alerts</dt>
                    <dd>Daily discussion summaries appear on the homepage. Alert delivery is in development.</dd></div>
                </dl>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
