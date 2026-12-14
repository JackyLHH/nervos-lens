"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { beijingDay, deriveBriefing, getExternalUrl, sourceLabels, type SourceId, type Topic } from "../lib/briefing";
import { choose, languageTag, type Locale } from "../lib/locale";
import { DailyDigest } from "./daily-digest";
import { EventDetail } from "./event-detail";
import { TodayOverview } from "./today";
import { XFeed } from "./x-feed";
import { XSourceStats } from "./x-source-stats";

const platforms = ["x", "reddit", "nervos-talk", "telegram"] as const;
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
  x: ["Grok 每天北京时间 08:00 和 20:00 采集，结果自动收录。", "Grok collects posts at 08:00 and 20:00 Beijing time and publishes them automatically."],
  reddit: ["正在准备 Reddit 采集。", "Reddit collection is pending."],
  "nervos-talk": ["读取近期公开主题，附原文链接。", "Recent public topics with links to the original posts."],
  telegram: ["正在准备获授权的频道采集。", "Collection from authorized channels is pending."],
} as const;

const feedTitles = {
  x: ["X", "X"],
  reddit: ["Reddit 帖子", "Reddit posts"],
  "nervos-talk": ["Nervos Talk 主题", "Nervos Talk topics"],
  telegram: ["Telegram 消息", "Telegram messages"],
} as const;

function isSource(value: string | null): value is SourceId {
  return platforms.some((source) => source === value);
}

function Time({ value, locale }: { value: string; locale: Locale }) {
  const time = new Date(value);
  if (!Number.isFinite(time.valueOf())) return <span>{choose(locale, "时间未知", "Unknown time")}</span>;
  return (
    <time dateTime={value}>
      {new Intl.DateTimeFormat(languageTag[locale], {
        timeZone: "Asia/Shanghai", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).format(time)}
    </time>
  );
}

export default function Dashboard({ locale }: { locale: Locale }) {
  const params = useSearchParams();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [xSnapshot, setXSnapshot] = useState<XSnapshot | null>(null);
  const [xFailed, setXFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState<number | null>(null);
  const t = (chinese: string, english: string) => choose(locale, chinese, english);

  const navigation = [
    ["today", t("今日 Nervos", "Nervos Today")],
    ["feed", t("讨论动态", "Discussions")],
    ["digest", t("每日日报", "Daily Briefing")],
    ["coverage", t("监测范围", "Coverage")],
  ] as const;

  const requestedView = params.get("view");
  const view: View = requestedView === "event" ? "event" : navigation.find(([id]) => id === requestedView)?.[0] ?? "today";
  const requestedSource = params.get("source");
  const sourceId = isSource(requestedSource) ? requestedSource : "all";
  const isXView = view === "feed" && sourceId === "x";
  const isForumView = sourceId === "all" || sourceId === "nervos-talk";
  const pollX = view === "feed";
  const otherLocale = locale === "zh" ? "en" : "zh";
  const languageHref = `/${otherLocale}${params.size > 0 ? `?${params.toString()}` : ""}`;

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
    () => deriveBriefing(snapshot?.items ?? [], snapshot?.asOf ?? null, now, locale),
    [snapshot, now, locale],
  );
  const event = briefing.events.find((entry) => entry.id === params.get("id"));
  const normalizedQuery = query.trim().toLowerCase();
  const topics = useMemo(() => (
    [...(snapshot?.items ?? []), ...(xSnapshot?.items ?? [])]
      .filter((topic) => (sourceId === "all" || topic.source === sourceId) &&
        `${topic.title} ${topic.author ? `@${topic.author}` : ""}`.toLowerCase().includes(normalizedQuery))
      .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt))
  ), [snapshot, xSnapshot, sourceId, normalizedQuery]);
  const xLoading = xSnapshot === null && !xFailed;
  const xConnected = xSnapshot?.status === "active";
  const showsTopicCount = (isForumView && snapshot !== null) || (isXView && xConnected);

  function go(next: View, options: { source?: FeedSource; day?: string; id?: string } = {}) {
    const nextParams = new URLSearchParams();
    if (next !== "today") nextParams.set("view", next);
    if (options.source && options.source !== "all") nextParams.set("source", options.source);
    if (options.day) nextParams.set("day", options.day);
    if (options.id) nextParams.set("id", options.id);
    const path = `/${locale}${nextParams.size ? `?${nextParams.toString()}` : ""}`;
    if (path !== window.location.pathname + window.location.search) {
      window.history.pushState(null, "", path);
    }
    if (next !== view) window.scrollTo({ top: 0, behavior: "instant" });
  }

  function openFeed(source: FeedSource = "all") {
    setQuery("");
    go("feed", { source });
  }

  function renderPlatforms(showSelection = false) {
    return (
      <div className="sources" aria-label={t("采集来源", "Sources")}>
        {platforms.map((source) => {
          const isTalk = source === "nervos-talk";
          const isX = source === "x";
          const state = (isTalk && failed) || (isX && xFailed) ? "degraded" :
            (isTalk && snapshot !== null) || (isX && xConnected) ? "active" : "pending";
          const status = {
            degraded: t("采集异常", "Unavailable"),
            active: t("已接入", "Connected"),
            pending: (isTalk && loading) || (isX && xLoading) ? t("读取中", "Loading") : t("待接入", "Pending"),
          }[state];
          return (
            <button key={source} type="button" className="source-card"
              aria-pressed={showSelection ? sourceId === source : undefined} onClick={() => openFeed(source)}>
              <span className="source-card-top">
                <span className="source-name">{sourceLabels[source]}</span>
                <span className={`source-status ${state}`}><span aria-hidden="true" />{status}</span>
              </span>
              <span className="source-detail">{choose(locale, sourceDetails[source][0], sourceDetails[source][1])}</span>
              {isTalk && snapshot?.asOf && (
                <span className="source-timestamp">{t("论坛快照", "Forum snapshot")} <Time value={snapshot.asOf} locale={locale} /></span>
              )}
              {isX && showSelection && (
                <XSourceStats locale={locale} now={now}
                  counts={xConnected ? xSnapshot.counts : null}
                  countsAsOf={xSnapshot?.countsAsOf}
                  countsArePartial={xSnapshot?.countsArePartial}
                  lastCollectedAt={xSnapshot?.lastCollectedAt ?? null} />
              )}
              {isX && !showSelection && xSnapshot?.asOf && (
                <span className="source-timestamp">{t("最近发布", "Last published")} <Time value={xSnapshot.asOf} locale={locale} /></span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={isXView ? "shell shell-x-feed" : "shell"}>
      <a className="skip-link" href="#main">{t("跳到主要内容", "Skip to content")}</a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href={`/${locale}`} className="brand">
            <span className="mark" aria-hidden="true">N</span>
            <span>{t("Nervos 观察", "Nervos Lens")}</span>
          </Link>
          <div className="topbar-actions">
            <Link className="language-link" href={languageHref} hrefLang={languageTag[otherLocale]} lang={languageTag[otherLocale]}>
              {t("English", "简体中文")}
            </Link>
            <button type="button" className="refresh" onClick={() => { setLoading(true); setReload((count) => count + 1); }} disabled={loading}>
              <span aria-hidden="true">↻</span> {loading ? t("读取中", "Loading") : t("刷新", "Refresh")}
            </button>
          </div>
        </div>
      </header>

      <div className={isXView ? "workspace workspace-x-feed" : "workspace"}>
        <nav className="side-rail" aria-label={t("主导航", "Main navigation")}>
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
              <TodayOverview locale={locale} briefing={briefing} loading={loading}
                isCurrentDay={now !== null && briefing.day === beijingDay(now)} latestEditorialDay={null}
                onOpenEvent={(id) => go("event", { id })} onOpenFeed={openFeed}
                onOpenDigest={(day) => go("digest", { day })} />
              <section className="platform-directory" aria-labelledby="platform-heading">
                <h2 id="platform-heading">{t("平台讨论流", "Platform discussions")}</h2>
                {renderPlatforms()}
              </section>
            </>
          )}

          {view === "event" && event && <EventDetail locale={locale} event={event} onBack={() => go("today")} />}

          {view === "feed" && (
            <>
              <div className="page-heading">
                <h1>{t("讨论动态", "Discussions")}</h1>
                <span className="timezone">{t("北京时间", "Beijing time")}</span>
              </div>
              {renderPlatforms(true)}
              {failed && isForumView && (
                <p className="notice" role="status">{snapshot?.items.length
                  ? t("论坛暂时无法同步，正在显示最近可用的数据。", "The forum feed is temporarily unavailable. Showing the latest available data.")
                  : t("暂时无法读取论坛数据。", "Forum data is temporarily unavailable.")}</p>
              )}
              {xFailed && (isXView || sourceId === "all") && (
                <p className="notice" role="status">{xSnapshot?.items.length
                  ? t("暂时无法同步 X，正在显示上次读取的帖子。", "X could not refresh. Showing the last loaded posts.")
                  : t("暂时无法读取 X 帖子。", "X posts are temporarily unavailable.")}</p>
              )}
              <section className="feed-panel" aria-label={t("主题列表", "Topic list")} aria-busy={(isForumView && loading) || (isXView && xLoading)}>
                <div className="feed-toolbar">
                  <div className="feed-scope">
                    <h2>{sourceId === "all" ? t("全部来源", "All sources") : choose(locale, feedTitles[sourceId][0], feedTitles[sourceId][1])}</h2>
                    {showsTopicCount && <span className="topic-count">{t(`${topics.length} 条`, `${topics.length} ${isXView ? "posts" : "topics"}`)}</span>}
                  </div>
                  <div className="feed-controls">
                    {sourceId !== "all" && (
                      <button type="button" className="all-sources" aria-label={t("查看全部来源", "View all sources")} onClick={() => openFeed()}>
                        {t("查看全部", "View all")}
                      </button>
                    )}
                    {(isForumView || isXView) && (
                      <label className="search">
                        <span className="sr-only">{t("按主题或作者搜索", "Search by topic or author")}</span>
                        <span className="search-mark" aria-hidden="true" />
                        <input type="search" placeholder={t("搜索主题或作者", "Search topics or authors")}
                          value={query} onChange={(change) => setQuery(change.target.value)} />
                      </label>
                    )}
                  </div>
                </div>
                {isXView && xSnapshot?.hasMore && (
                  <p className="x-sort-note">{t("显示最近发布的 2,000 条帖子。", "Showing the 2,000 most recent published posts.")}</p>
                )}
                {isXView && topics.length > 0 ? <XFeed locale={locale} posts={topics} /> : topics.length > 0 ? (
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
                            <span>{t("发布", "Posted")} <Time value={topic.publishedAt} locale={locale} /></span>
                            <span>{t("更新", "Updated")} <Time value={topic.updatedAt} locale={locale} /></span>
                          </div>
                          <div className="topic-replies">
                            <span className="reply-label">{t("回复", "Replies")} </span>{topic.replyCount ?? "—"}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="empty-state" role="status">{isXView ? (
                    xLoading ? t("正在读取 X 帖子。", "Loading X posts.") :
                      xFailed ? t("请稍后刷新重试。", "Please refresh and try again later.") :
                        !xConnected ? t("X 数据源尚未配置。", "The X source is pending setup.") :
                          normalizedQuery && xSnapshot?.items.length ? t("没有符合条件的 X 帖子。", "No X posts match your search.") :
                            t("暂无已采集的 X 帖子。下一批采集成功后会自动显示在这里。", "No X posts have been collected yet. The next successful collection will appear here.")
                  ) : !isForumView ? t("此来源正在接入。", "This source is pending setup.") :
                    loading ? t("正在读取讨论。", "Loading discussions.") :
                      normalizedQuery ? t("没有符合条件的讨论。", "No topics match your search.") :
                        t("暂无可显示的讨论。", "No discussions are available.")}</p>
                )}
              </section>
            </>
          )}

          {view === "digest" && (
            <DailyDigest locale={locale} items={snapshot?.archive ?? snapshot?.items ?? []} editorial={null}
              now={now} day={params.get("day")} onSelectDay={(day) => go("digest", { day })} onBrowse={openFeed} />
          )}

          {view === "coverage" && (
            <div className="coverage">
              <div className="page-heading"><div>
                <h1>{t("监测范围", "Coverage")}</h1>
                <p>{t("跟踪 Nervos、CKB 与生态项目的公开动态。", "Follow public activity across Nervos, CKB, and ecosystem projects.")}</p>
              </div></div>
              <section aria-labelledby="coverage-platforms">
                <h2 id="coverage-platforms">{t("平台与收录状态", "Platforms and collection status")}</h2>
                {renderPlatforms()}
              </section>
              <section aria-labelledby="coverage-rules">
                <h2 id="coverage-rules">{t("收录与发布", "Collection and publication")}</h2>
                <dl className="coverage-rules">
                  <div><dt>{t("原文", "Original posts")}</dt>
                    <dd>{t("保留讨论的原语言与链接。", "Discussion titles retain their original language and link to the source.")}</dd></div>
                  <div><dt>{t("X 采集时间", "X collection times")}</dt>
                    <dd>{t("以北京时间为准，早班收录前一天 20:00 至当天 08:00，晚班收录当天 08:00 至 20:00。",
                      "In Beijing time, the morning run covers 20:00 the previous day to 08:00, and the evening run covers 08:00 to 20:00.")}</dd></div>
                  <div><dt>{t("日报与告警", "Briefings and alerts")}</dt>
                    <dd>{t("预览按北京时间展示近期收录记录。定时日报、AI 分析与告警正在准备。",
                      "The preview shows recently collected discussions in Beijing time. Scheduled briefs, AI analysis, and alerts are in development.")}</dd></div>
                </dl>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
