"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { beijingDay, deriveBriefing, getExternalUrl, type BriefingEvent, type SourceId, type Topic } from "../lib/briefing";
import { editorialBriefing } from "../lib/editorial-briefing";
import { DailyDigest } from "./daily-digest";
import { EventDetail } from "./event-detail";
import { TodayOverview } from "./today";
import { XPostEmbed } from "./x-post-embed";
import { XReview } from "./x-review";

type SourceStatus = "active" | "pending" | "degraded" | "pilot";

type Source = {
  id: SourceId;
  label: string;
  status: SourceStatus;
  lastSuccessAt: string | null;
  description: string;
};

type Snapshot = { asOf: string | null; sources: Source[]; items: Topic[]; archive?: Topic[]; hasMore?: boolean };
type View = "today" | "event" | "feed" | "digest" | "coverage" | "x-review";

const initialSources: Source[] = [
  { id: "x", label: "X", status: "pending", lastSuccessAt: null, description: "含追踪账号与关键词发现的 Nervos 生态帖子，经人工审核后发布。" },
  { id: "reddit", label: "Reddit", status: "pending", lastSuccessAt: null, description: "计划覆盖 r/NervosNetwork 的公开讨论，数据接入待确认。" },
  { id: "nervos-talk", label: "Nervos Talk", status: "pending", lastSuccessAt: null, description: "正在读取公开论坛讨论。" },
  { id: "telegram", label: "Telegram", status: "pending", lastSuccessAt: null, description: "接入范围以获授权的 Nervos 生态频道为准。" },
];

const navigation: { id: Exclude<View, "event" | "x-review">; title: string }[] = [
  { id: "today", title: "今日 Nervos" },
  { id: "feed", title: "讨论动态" },
  { id: "digest", title: "每日日报" },
  { id: "coverage", title: "监测范围" },
];

const statusLabels: Record<SourceStatus, string> = {
  active: "已接入",
  pending: "待接入",
  degraded: "采集异常",
  pilot: "试运行",
};

const timeFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const xSortMetrics = [
  ["viewCount", "浏览量"],
  ["replyCount", "回复数"],
  ["likeCount", "点赞数"],
] as const;
type XSortMetric = typeof xSortMetrics[number][0];
type XSort = XSortMetric | "latest";
const countFormat = new Intl.NumberFormat("zh-CN");

function xMetric(topic: Topic, key: XSortMetric): number | null {
  const count = topic[key];
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function mergeXTopics(seed: Snapshot | null, published: Snapshot | null): Topic[] {
  const posts = new Map<string, Topic>();
  for (const topic of seed?.items ?? []) posts.set(topic.id, topic);
  for (const topic of published?.items ?? []) {
    const existing = posts.get(topic.id);
    posts.set(topic.id, {
      ...topic,
      viewCount: xMetric(topic, "viewCount") ?? existing?.viewCount,
      replyCount: xMetric(topic, "replyCount") ?? existing?.replyCount ?? null,
      likeCount: xMetric(topic, "likeCount") ?? existing?.likeCount,
    });
  }
  return [...posts.values()];
}

async function readSnapshot(path: string, signal: AbortSignal): Promise<Snapshot> {
  const response = await fetch(path, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`Snapshot unavailable (${response.status})`);
  const data: Snapshot = await response.json();
  if (!Array.isArray(data?.sources) || !Array.isArray(data?.items)) {
    throw new Error("Invalid monitoring snapshot");
  }
  return data;
}

function Time({ value }: { value: string }) {
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? (
    <time dateTime={value}>{timeFormat.format(date)}</time>
  ) : <span>时间未知</span>;
}

function PlatformCards({ sources, selected, onSelect }: {
  sources: Source[];
  selected?: SourceId | "all";
  onSelect: (sourceId: SourceId) => void;
}) {
  return (
    <div className="sources" aria-label="采集来源">
      {sources.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className="source-card"
          aria-pressed={selected === undefined ? undefined : selected === entry.id}
          onClick={() => onSelect(entry.id)}
        >
          <span className="source-card-top">
            <span className="source-name">{entry.label}</span>
            <span className={`source-status ${entry.status}`}>
              <span aria-hidden="true" />
              {statusLabels[entry.status]}
            </span>
          </span>
          <span className="source-detail">{entry.description}</span>
          {entry.lastSuccessAt && (
            <span className="source-timestamp">{entry.status === "pilot" ? "上次导入" : "上次成功"} <Time value={entry.lastSuccessAt} /></span>
          )}
        </button>
      ))}
    </div>
  );
}

export default function Home() {
  const [view, setView] = useState<View>("today");
  const [event, setEvent] = useState<BriefingEvent | null>(null);
  const [sourceId, setSourceId] = useState<SourceId | "all">("all");
  const [digestDay, setDigestDay] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [xSort, setXSort] = useState<XSort>("viewCount");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [xSnapshot, setXSnapshot] = useState<Snapshot | null>(null);
  const [publishedX, setPublishedX] = useState<Snapshot | null>(null);
  const [publishedXFailed, setPublishedXFailed] = useState(false);
  const [canReviewX, setCanReviewX] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [xFailed, setXFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState<number | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const focusMain = useRef(false);
  const isXFeed = view === "feed" && sourceId === "x";
  const showX = sourceId === "x" || sourceId === "all";
  const displaysX = view !== "event" && (view !== "feed" || showX);

  useEffect(() => {
    function readLocation() {
      const params = new URLSearchParams(window.location.search);
      const requestedView = params.get("view");
      const requestedSource = params.get("source");
      const nextView = requestedView === "x-review" ? "x-review" : navigation.find((tab) => tab.id === requestedView)?.id ?? "today";
      setView(nextView);
      setSourceId(nextView === "x-review" ? "x" : initialSources.find((entry) => entry.id === requestedSource)?.id ?? "all");
      setDigestDay(params.get("day"));
      setQuery("");
    }
    readLocation();
    window.addEventListener("popstate", readLocation);
    return () => window.removeEventListener("popstate", readLocation);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadSnapshot() {
      const [monitor, x] = await Promise.allSettled([
        readSnapshot("/api/nervos-talk", controller.signal),
        readSnapshot("/grok-x-data.json", controller.signal),
      ]);
      if (controller.signal.aborted) return;

      if (monitor.status === "fulfilled") setSnapshot(monitor.value);
      if (x.status === "fulfilled") setXSnapshot(x.value);
      setFailed(monitor.status === "rejected");
      setXFailed(x.status === "rejected");
      setLoading(false);
    }

    void loadSnapshot();
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (!displaysX) return;
    const controller = new AbortController();
    let loadingPublished = false;

    async function loadPublished() {
      if (loadingPublished || controller.signal.aborted) return;
      loadingPublished = true;
      try {
        const data = await readSnapshot("/api/grok-x/published", controller.signal);
        if (!controller.signal.aborted) {
          setPublishedX(data);
          setPublishedXFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setPublishedXFailed(true);
      } finally {
        loadingPublished = false;
      }
    }

    void loadPublished();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadPublished();
    }, 30_000);
    window.addEventListener("focus", loadPublished);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", loadPublished);
    };
  }, [displaysX, isXFeed, reload]);

  useEffect(() => {
    if (!isXFeed) return;
    const controller = new AbortController();
    void fetch("/api/grok-x/review?access=1", { cache: "no-store", signal: controller.signal })
      .then((response) => response.ok ? response.json() : { canReview: false })
      .then((data) => {
        if (!controller.signal.aborted) {
          setCanReviewX(!!data && typeof data === "object" && "canReview" in data && data.canReview === true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCanReviewX(false);
      });
    return () => controller.abort();
  }, [isXFeed, reload]);

  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    const initialUpdate = window.setTimeout(updateTime, 0);
    const interval = window.setInterval(updateTime, 60_000);
    return () => {
      window.clearTimeout(initialUpdate);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (focusMain.current) {
      focusMain.current = false;
      mainRef.current?.focus({ preventScroll: true });
    }
  }, [view]);

  const sources = initialSources.map((source) => {
    if (source.id === "x") {
      if (publishedXFailed) return { ...source, status: "degraded" as const, description: "已审核帖子暂时无法同步。", lastSuccessAt: publishedX?.asOf ?? null };
      const live = publishedX?.sources.find((entry) => entry.id === "x");
      if (live) return { ...live, description: source.description };
      if (xSnapshot?.items.length) return { ...source, status: "pilot" as const, description: "目前可浏览初始收录。新采集帖子经人工审核后发布。" };
    }
    if (source.id === "nervos-talk") {
      if (failed) return { ...source, status: "degraded" as const, description: "论坛数据暂时无法读取。", lastSuccessAt: snapshot?.asOf ?? null };
      return snapshot?.sources.find((entry) => entry.id === source.id) ?? source;
    }
    return source;
  });
  const source = sources.find((entry) => entry.id === sourceId);
  const snapshotTime = snapshot?.asOf;
  const latestSync = [snapshotTime, publishedX?.asOf].filter(Boolean).sort().at(-1) ?? null;
  const displayedUpdateTime = isXFeed ? publishedX?.asOf : latestSync;
  const xFeedLoaded = publishedX ?? xSnapshot;
  const feedLoaded = sourceId === "x" ? xFeedLoaded : sourceId === "all" ? snapshot ?? xFeedLoaded : sourceId === "nervos-talk" ? snapshot : null;
  const currentItems = useMemo(() => [...(snapshot?.items ?? []), ...(publishedX?.items ?? [])], [snapshot, publishedX]);
  const dailyItems = useMemo(
    () => [...(snapshot?.archive ?? snapshot?.items ?? []), ...(publishedX?.items ?? [])],
    [snapshot, publishedX],
  );
  const briefing = useMemo(
    () => deriveBriefing(currentItems, latestSync, now, editorialBriefing),
    [currentItems, latestSync, now],
  );
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const topics = useMemo(() => {
    const combined = [...(snapshot?.items ?? []), ...mergeXTopics(xSnapshot, publishedX)];
    return combined
      .filter((topic) => (sourceId === "all" || topic.source === sourceId)
        && `${topic.title} ${topic.author ? `@${topic.author}` : ""}`.toLocaleLowerCase().includes(normalizedQuery))
      .sort((first, second) => {
        if (sourceId === "x") {
          if (xSort !== "latest") {
            const difference = (xMetric(second, xSort) ?? -1) - (xMetric(first, xSort) ?? -1);
            if (difference !== 0) return difference;
          }
          return Date.parse(second.publishedAt) - Date.parse(first.publishedAt);
        }
        return Date.parse(second.updatedAt) - Date.parse(first.updatedAt);
      });
  }, [snapshot, xSnapshot, publishedX, sourceId, normalizedQuery, xSort]);
  const missingXMetrics = isXFeed && xSort !== "latest" && topics.some((topic) => xMetric(topic, xSort) === null);

  function refresh() {
    setNow(Date.now());
    setLoading(true);
    setReload((count) => count + 1);
  }

  function showView(next: View, nextSource: SourceId | "all" = "all", day: string | null = null) {
    if (next !== "event") {
      const url = new URL(window.location.href);
      for (const parameter of ["view", "source", "day"]) url.searchParams.delete(parameter);
      if (next !== "today") url.searchParams.set("view", next);
      if (next === "feed" && nextSource !== "all") url.searchParams.set("source", nextSource);
      if (next === "digest" && day) url.searchParams.set("day", day);
      if (url.href !== window.location.href) window.history.pushState(window.history.state, "", url);
    }
    setSourceId(nextSource);
    setDigestDay(day);
    if (view !== next) {
      focusMain.current = true;
      setView(next);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function openFeed(nextSource: SourceId | "all" = "all") {
    setQuery("");
    showView("feed", nextSource);
  }

  function openEvent(id: string) {
    const selected = briefing.events.find((item) => item.id === id);
    if (!selected) return;
    setEvent(selected);
    showView("event");
  }

  return (
    <div className={isXFeed ? "shell shell-x-feed" : "shell"}>
      <a className="skip-link" href="#main">跳到主要内容</a>
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="brand" onClick={() => showView("today")}>
            <span className="mark" aria-hidden="true">N</span>
            <span>Nervos 舆情监测</span>
          </button>
          <div className="topbar-actions">
            <output className="snapshot-time" aria-live="polite">
              {displayedUpdateTime && <>{isXFeed ? "X 最近发布 " : "最近收录 "}<Time value={displayedUpdateTime} /></>}
            </output>
            <button type="button" className="refresh" onClick={refresh} disabled={loading}>
              <span aria-hidden="true">↻</span> {loading ? "读取中" : "刷新"}
            </button>
          </div>
        </div>
      </header>

      <div className={isXFeed ? "workspace workspace-x-feed" : "workspace"}>
        <aside className="side-rail">
          <nav aria-label="主导航" className="section-navigation">
            {navigation.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="section-button"
                aria-pressed={view === tab.id || (view === "event" && tab.id === "today") || (view === "x-review" && tab.id === "feed")}
                onClick={() => showView(tab.id)}
              >
                {tab.title}
              </button>
            ))}
          </nav>
        </aside>

        <main id="main" ref={mainRef} tabIndex={-1} className="main-content">
          {view === "today" && (
            <>
              <TodayOverview
                briefing={briefing}
                loading={loading}
                isCurrentDay={now !== null && briefing.day === beijingDay(now)}
                latestEditorialDay={editorialBriefing.day}
                onOpenEvent={openEvent}
                onOpenFeed={openFeed}
                onOpenDigest={(day) => showView("digest", "all", day)}
              />
              <section className="platform-directory" aria-labelledby="platform-heading">
                <h2 id="platform-heading">平台讨论流</h2>
                <PlatformCards sources={sources} onSelect={openFeed} />
              </section>
            </>
          )}

          {view === "event" && event && <EventDetail event={event} onBack={() => showView("today")} />}

          {view === "x-review" && (
            <XReview onBack={() => openFeed("x")} onPublished={() => setReload((count) => count + 1)} />
          )}

          {view === "feed" && (
            <>
              <div className="page-heading">
                <h1>讨论动态</h1>
                <span className="timezone">北京时间</span>
              </div>
              <PlatformCards sources={sources} selected={sourceId} onSelect={openFeed} />

              {showX && xFailed && !publishedX?.items.length && (
                <p className="notice" role="alert">
                  {xSnapshot ? "暂时无法读取 X 新数据，当前显示上次成功载入的结果。" : "暂时无法读取 X 试运行数据。"}
                </p>
              )}
              {showX && publishedXFailed && (
                <p className="notice" role="status">暂时无法读取最新已审核帖子，当前显示可用的 X 数据。</p>
              )}
              {(sourceId === "all" || sourceId === "nervos-talk") && failed && (
                <p className="notice" role="alert">
                  {snapshot ? "暂时无法读取论坛新数据，当前显示上次成功载入的结果。" : "暂时无法读取论坛采集数据。"}
                </p>
              )}
              <section className="feed-panel" aria-label="主题列表" aria-busy={loading}>
                <div className="feed-toolbar">
                  <div className="feed-scope">
                    {source && (
                      <button className="all-sources" type="button" onClick={() => openFeed()}>
                        全部来源
                      </button>
                    )}
                    <h2>{source?.label ?? "全部来源"}</h2>
                    {feedLoaded && <span className="topic-count">{topics.length} 条</span>}
                  </div>
                  <div className="feed-controls">
                    <label className="search">
                      <span className="sr-only">按主题或作者搜索</span>
                      <span className="search-mark" aria-hidden="true" />
                      <input
                        type="search"
                        placeholder="搜索主题或作者"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                      />
                    </label>
                    {sourceId === "x" && (
                      <label className="x-sort">
                        <span className="sr-only">X 帖子排序</span>
                        <select value={xSort} onChange={(event) => setXSort(event.target.value as XSort)}>
                          {xSortMetrics.map(([key, label]) => <option key={key} value={key}>{label}（降序）</option>)}
                          <option value="latest">最新</option>
                        </select>
                      </label>
                    )}
                    {isXFeed && canReviewX && (
                      <button type="button" className="all-sources" onClick={() => showView("x-review")}>
                        审核 X 草稿
                      </button>
                    )}
                  </div>
                </div>

                {topics.length ? (
                  sourceId === "x" ? (
                    <>
                      {missingXMetrics && <p className="x-sort-note">暂缺所选指标的帖子排在后面。</p>}
                      {publishedX?.hasMore && <p className="x-sort-note">当前展示最近 2,000 条已审核帖子及初始收录。</p>}
                      <ol className="x-post-list" aria-label="X 帖子">
                        {topics.map((topic) => (
                          <li key={topic.id}>
                            <XPostEmbed topic={topic} />
                            <dl className="x-post-metrics" aria-label="采集时的帖子数据">
                              {xSortMetrics.map(([key, label]) => {
                                const count = xMetric(topic, key);
                                return (
                                  <div key={key} data-selected={xSort === key}>
                                    <dt>{label}</dt>
                                    <dd>{count === null ? <span aria-label="未采集">—</span> : countFormat.format(count)}</dd>
                                  </div>
                                );
                              })}
                            </dl>
                          </li>
                        ))}
                      </ol>
                    </>
                  ) : <>
                    <div className="topic-columns" aria-hidden="true">
                      <span>主题</span><span>时间</span><span>回复</span>
                    </div>
                    <ol className="topic-list">
                      {topics.map((topic) => {
                        const url = getExternalUrl(topic.url);
                        const topicSource = sources.find((entry) => entry.id === topic.source);
                        return (
                          <li key={`${topic.source}:${topic.id}`} className="topic">
                            <div className="topic-main">
                              <span className="topic-source">
                                {topicSource?.label ?? topic.source}{topic.author && <> · @{topic.author}</>}
                              </span>
                              {url ? (
                                <a href={url} target="_blank" rel="noopener noreferrer" className="topic-title">
                                  {topic.title}<span className="sr-only">（在新标签打开原文）</span>
                                </a>
                              ) : <span className="topic-title">{topic.title}</span>}
                            </div>
                            <div className="topic-times">
                              <span>发布 <Time value={topic.publishedAt} /></span>
                              {(topic.source !== "x" || topic.updatedAt !== topic.publishedAt) && (
                                <span>更新 <Time value={topic.updatedAt} /></span>
                              )}
                            </div>
                            <div className="topic-replies">
                              {topic.replyCount === null ? <span aria-label="未采集回复数">—</span> : (
                                <><span className="reply-label">回复 </span>{topic.replyCount}</>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </>
                ) : (
                  <p className="empty-state" role="status">
                    {source?.status === "pending" && (sourceId === "reddit" || sourceId === "telegram") ? `${source.label} 的采集尚未接入。` :
                      loading && !feedLoaded ? "正在读取讨论。" :
                        source?.status === "degraded" && !feedLoaded ? "数据暂时无法读取，请刷新后重试。" :
                          normalizedQuery ? "没有符合搜索条件的主题。" : "当前没有可展示的主题。"}
                  </p>
                )}
              </section>
            </>
          )}

          {view === "digest" && (
            <DailyDigest
              items={dailyItems}
              editorial={editorialBriefing}
              now={now}
              day={digestDay}
              onSelectDay={(day) => showView("digest", "all", day)}
              onBrowse={() => openFeed()}
            />
          )}

          {view === "coverage" && (
            <div className="coverage">
              <div className="page-heading">
                <div>
                  <h1>监测范围</h1>
                  <p>跟踪 Nervos、CKB 核心组件和生态项目的公开动态。</p>
                </div>
              </div>
              <section aria-labelledby="coverage-platforms">
                <h2 id="coverage-platforms">平台与收录状态</h2>
                <PlatformCards sources={sources} onSelect={openFeed} />
              </section>
              <section aria-labelledby="coverage-rules">
                <h2 id="coverage-rules">收录与发布规则</h2>
                <dl className="coverage-rules">
                  <div><dt>入选内容</dt><dd>收录中英文讨论，保留原文链接，过滤纯价格喊单与无关同名词。X 追踪账号收录与 Nervos 生态有关的原创帖和引用帖。</dd></div>
                  <div><dt>审核与核实</dt><dd>X 的新增收录经人工审核后发布。人工简报标注已核实进展和待核实信息。讨论页保留原帖出处。</dd></div>
                  <div><dt>日报与告警</dt><dd>站内按北京时间查阅往期简报和收录记录。定时日报、获准来源的 AI 分析及指定接收人的告警仍在准备中。</dd></div>
                </dl>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
