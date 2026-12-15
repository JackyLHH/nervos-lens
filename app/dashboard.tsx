"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { beijingDay, deriveBriefing, getExternalUrl, sourceLabels, type SourceId, type Topic } from "../lib/briefing";
import { isInDiscussionWindow } from "../lib/discussion-window";
import { DailyDigest } from "./daily-digest";
import { EventDetail } from "./event-detail";
import { TodayOverview } from "./today";
import { XFeed } from "./x-feed";
import { preloadXWidgets } from "./x-post-embed";
import { XSourceStats } from "./x-source-stats";

const platforms = ["x", "reddit", "nervos-talk", "telegram"] as const;
const discussionPlatforms = ["x", "nervos-talk", "telegram", "reddit"] as const;
type View = "today" | "feed" | "digest" | "coverage" | "event";
type FeedSource = SourceId | "all";
type Snapshot = {
  asOf: string | null;
  sources: { id: SourceId; status: "active" | "degraded" }[];
  items: Topic[];
  archive?: Topic[];
};
type XSnapshot = {
  status: "active" | "pending" | "degraded";
  asOf: string | null;
  items: Topic[];
  hasMore: boolean;
  lastCollectedAt: string | null;
  counts: { last24Hours: number; last7Days: number; last30Days: number };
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

const timeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function isSource(value: string | null): value is SourceId {
  return platforms.some((source) => source === value);
}

function Time({ value }: { value: string }) {
  const time = new Date(value);
  if (!Number.isFinite(time.valueOf())) return <span>Unknown time</span>;
  return <time dateTime={value}>{timeFormat.format(time)}</time>;
}

export default function Dashboard() {
  const params = useSearchParams();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [xSnapshot, setXSnapshot] = useState<XSnapshot | null>(null);
  const [xFailed, setXFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState<number | null>(null);
  const requestedView = params.get("view");
  const view: View = requestedView === "event" ? "event" : navigation.find(([id]) => id === requestedView)?.[0] ?? "today";
  const requestedSource = params.get("source");
  const sourceId = isSource(requestedSource) ? requestedSource : "all";
  const isXView = view === "feed" && sourceId === "x";
  const isForumView = sourceId === "all" || sourceId === "nervos-talk";
  const pollX = view === "feed";

  useEffect(() => {
    if (isXView) preloadXWidgets();
  }, [isXView]);

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch("/api/nervos-talk", { signal: controller.signal });
        if (!response.ok) throw new Error("Forum feed unavailable");
        const data: Snapshot = await response.json();
        if (!Array.isArray(data.items) || !Array.isArray(data.sources)) throw new Error("Invalid forum feed");
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setFailed(data.sources.some((source) => source.status === "degraded"));
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) {
          setNow(Date.now());
          setLoading(false);
        }
      }
    }
    void refresh();
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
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
    if (!pollX) return () => controller.abort();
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
  }, [pollX, reload]);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const briefing = useMemo(
    () => deriveBriefing(snapshot?.items ?? [], snapshot?.asOf ?? null, now),
    [snapshot, now],
  );
  const event = briefing.events.find((entry) => entry.id === params.get("id"));
  const normalizedQuery = query.trim().toLowerCase();
  const topics = useMemo(() => (
    [...(snapshot?.items ?? []), ...(xSnapshot?.items ?? [])]
      .filter((topic) => (sourceId === "all" || topic.source === sourceId) &&
        (now === null || isInDiscussionWindow(topic.publishedAt, now)) &&
        `${topic.title} ${topic.author ? `@${topic.author}` : ""}`.toLowerCase().includes(normalizedQuery))
      .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt))
  ), [snapshot, xSnapshot, sourceId, normalizedQuery, now]);
  const xLoading = xSnapshot === null && !xFailed;
  const xConnected = xSnapshot?.status === "active";
  const showsTopicCount = isForumView && snapshot !== null;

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
    if (source === "x") preloadXWidgets();
    setQuery("");
    go("feed", { source });
  }

  function renderPlatforms(showSelection = false) {
    const sourceOrder = showSelection ? discussionPlatforms : platforms;
    return (
      <div className="sources" aria-label="Sources">
        {sourceOrder.map((source) => {
          const isTalk = source === "nervos-talk";
          const isX = source === "x";
          const state = (isTalk && failed) || (isX && xFailed) ? "degraded" :
            (isTalk && snapshot !== null) || (isX && xConnected) ? "active" : "pending";
          const status = {
            degraded: "Unavailable",
            active: "Connected",
            pending: (isTalk && loading) || (isX && xLoading) ? "Loading" : "Pending",
          }[state];
          return (
            <button key={source} type="button" className="source-card"
              aria-pressed={showSelection ? sourceId === source : undefined} onClick={() => openFeed(source)}>
              <span className="source-card-top">
                <span className="source-name">{sourceLabels[source]}</span>
                <span className={`source-status ${state}`}><span aria-hidden="true" />{status}</span>
              </span>
              {!isX && <span className="source-detail">{sourceDetails[source]}</span>}
              {isTalk && snapshot?.asOf && (
                <span className="source-timestamp">Forum snapshot <Time value={snapshot.asOf} /></span>
              )}
              {isX && showSelection && (
                <XSourceStats now={now}
                  counts={xConnected ? xSnapshot.counts : null}
                  countsAsOf={xSnapshot?.countsAsOf}
                  countsArePartial={xSnapshot?.countsArePartial}
                  lastCollectedAt={xSnapshot?.lastCollectedAt ?? null} />
              )}
              {isX && !showSelection && xSnapshot?.asOf && (
                <span className="source-timestamp">Last published <Time value={xSnapshot.asOf} /></span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={isXView ? "shell shell-x-feed" : "shell"}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <span className="mark" aria-hidden="true">N</span>
            <span>Nervos Lens</span>
          </Link>
          <button type="button" className="refresh" onClick={() => { setLoading(true); setReload((count) => count + 1); }} disabled={loading}>
            <span aria-hidden="true">↻</span> {loading ? "Loading" : "Refresh"}
          </button>
        </div>
      </header>

      <div className={isXView ? "workspace workspace-x-feed" : "workspace"}>
        <nav className="side-rail" aria-label="Main navigation">
          <div className="section-navigation">
            {navigation.map(([id, label]) => (
              <button key={id} type="button" className="section-button"
                aria-pressed={view === id || (view === "event" && id === "today")}
                onClick={() => id === "feed" ? openFeed() : go(id)}>
                {label}
              </button>
            ))}
          </div>
        </nav>

        <main id="main" tabIndex={-1} className="main-content">
          {(view === "today" || (view === "event" && !event)) && (
            <>
              <TodayOverview briefing={briefing} loading={loading}
                isCurrentDay={now !== null && briefing.day === beijingDay(now)} latestEditorialDay={null}
                onOpenEvent={(id) => go("event", { id })} onOpenFeed={openFeed}
                onOpenDigest={(day) => go("digest", { day })} />
              <section className="platform-directory" aria-labelledby="platform-heading">
                <h2 id="platform-heading">Platform discussions</h2>
                {renderPlatforms()}
              </section>
            </>
          )}

          {view === "event" && event && <EventDetail event={event} onBack={() => go("today")} />}

          {view === "feed" && (
            <>
              <div className="page-heading">
                <h1>Discussions</h1>
                <span className="timezone">Beijing time</span>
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
              <section className="feed-panel" aria-label="Topic list" aria-busy={(isForumView && loading) || (isXView && xLoading)}>
                <div className="feed-toolbar">
                  <div className="feed-scope">
                    <h2>{sourceId === "all" ? "All sources" : feedTitles[sourceId]}</h2>
                    {showsTopicCount && <span className="topic-count">{topics.length} {topics.length === 1 ? "topic" : "topics"}</span>}
                  </div>
                  <div className="feed-controls">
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
                {isXView && xConnected ? <XFeed posts={topics} now={now} searchQuery={normalizedQuery} /> : topics.length > 0 ? (
                  <ol className="topic-list">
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
                            <span>Posted <Time value={topic.publishedAt} /></span>
                            <span>Updated <Time value={topic.updatedAt} /></span>
                          </div>
                          <div className="topic-replies">
                            <span className="reply-label">Replies </span>{topic.replyCount ?? "—"}
                          </div>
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
                    loading ? "Loading discussions." :
                      normalizedQuery ? "No topics match your search." :
                        "No discussions are available."}</p>
                )}
              </section>
            </>
          )}

          {view === "digest" && (
            <DailyDigest items={snapshot?.archive ?? snapshot?.items ?? []} editorial={null}
              now={now} day={params.get("day")} onSelectDay={(day) => go("digest", { day })} onBrowse={openFeed} />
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
                  <div><dt>X collection times</dt>
                    <dd>In Beijing time, the morning run covers 20:00 the previous day to 08:00, and the evening run covers 08:00 to 20:00.</dd></div>
                  <div><dt>Briefings and alerts</dt>
                    <dd>The preview shows recently collected discussions in Beijing time. Scheduled briefs, AI analysis, and alerts are in development.</dd></div>
                </dl>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
