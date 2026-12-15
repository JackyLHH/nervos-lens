"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getExternalUrl, topicCountFormat, topicMetricValue, type Topic } from "../lib/briefing";
import type { FeedAgeRange } from "./feed-age-filter";
import { useLocalTimeFormatter } from "./local-time";
import { preloadXWidgets, xMetrics, XPostEmbed, xTimeOptions } from "./x-post-embed";

const xListMetrics = [...xMetrics, { key: "repostCount", label: "Reposts" }] as const;

const displayModes = [
  { key: "cards", label: "Cards" },
  { key: "list", label: "List" },
] as const;

type Metric = typeof xListMetrics[number]["key"];
type DisplayMode = typeof displayModes[number]["key"];
const cardsPerBatch = 6;

function pixels(value: string): number {
  return Number.parseFloat(value) || 0;
}

function XPostRow({ post, publishedAt, timeFormat }: {
  post: Topic;
  publishedAt: number;
  timeFormat: Intl.DateTimeFormat;
}) {
  const url = getExternalUrl(post.url);
  const author = post.author?.trim().replace(/^@+/, "");

  return (
    <li className="x-post-row">
      <div>
        <span className="topic-source x-post-row-author">
          {author ? `@${author}` : "Unknown author"}
        </span>
        {url ? (
          <a className="topic-title" href={url} target="_blank" rel="noopener noreferrer">{post.title}</a>
        ) : (
          <span className="topic-title">{post.title}</span>
        )}
      </div>
      <div className="x-post-row-time">
        <span className="x-post-row-label">Posted</span>
        <time dateTime={post.publishedAt}>{timeFormat.format(publishedAt)}</time>
      </div>
      <dl className="x-post-row-metrics">
        {xListMetrics.map(({ key, label }) => {
          const value = topicMetricValue(post, key);
          return (
            <div key={key}>
              <dt className="x-post-row-label">{label}</dt>
              <dd>{value === null ? (
                <>
                  <span aria-hidden="true">—</span>
                  <span className="sr-only">Not collected</span>
                </>
              ) : topicCountFormat.format(value)}</dd>
            </div>
          );
        })}
      </dl>
    </li>
  );
}

function XCardFeed({ posts, selection, timeFormat }: {
  posts: readonly Topic[];
  selection: string;
  timeFormat: Intl.DateTimeFormat;
}) {
  const [page, setPage] = useState({ selection, limit: cardsPerBatch });
  const [progress, setProgress] = useState({ orderedIds: "", ready: 0 });
  const listRef = useRef<HTMLOListElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  if (page.selection !== selection) setPage({ selection, limit: cardsPerBatch });

  const cards = posts.slice(0, page.limit);
  const orderedIds = cards.map(({ id }) => id).join("\u0000");
  const loading = progress.orderedIds !== orderedIds || progress.ready !== cards.length;
  const hasMore = cards.length < posts.length;
  const loadMore = useCallback(() => {
    setPage((current) => current === page ? { ...page, limit: page.limit + cardsPerBatch } : current);
  }, [page]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const items = Array.from(list.children) as HTMLLIElement[];
    let frame = 0;
    let listWidth = 0;

    function layout() {
      if (!list || !list.clientWidth) return;
      const ready = items.filter((item) => item.firstElementChild?.getAttribute("data-embed-state") !== "loading");
      setProgress((current) => current.orderedIds === orderedIds && current.ready === ready.length
        ? current : { orderedIds, ready: ready.length });
      if (typeof ResizeObserver === "undefined") return;

      listWidth = list.clientWidth;
      list.dataset.masonry = "";
      const style = getComputedStyle(list);
      const tracks = style.gridTemplateColumns.match(/[\d.]+px/g) ?? ["0px"];
      const columns = Math.min(items.length, tracks.length);
      if (!columns) return;
      const left = pixels(style.paddingLeft);
      const top = pixels(style.paddingTop);
      const gap = pixels(style.columnGap);
      const contentWidth = listWidth - left - pixels(style.paddingRight);
      const columnWidth = (contentWidth - (columns - 1) * gap) / columns;
      list.style.setProperty("--x-column-width", `${columnWidth}px`);

      const measurements = ready.map((item) => item.getBoundingClientRect());
      const nextTop = Array<number>(columns).fill(top);
      ready.forEach((item, index) => {
        const column = nextTop.indexOf(Math.min(...nextTop));
        const { width, height } = measurements[index];
        const x = left + column * (columnWidth + gap) + (columnWidth - width) / 2;
        item.style.setProperty("--x-card-left", `${x}px`);
        item.style.setProperty("--x-card-top", `${nextTop[column]}px`);
        nextTop[column] += height + gap;
      });
      const contentHeight = ready.length ? Math.max(...nextTop) - gap : top;
      list.style.setProperty("--x-list-height", `${contentHeight + pixels(style.paddingBottom)}px`);
    }

    function scheduleLayout() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        layout();
      });
    }

    layout();
    const states = new MutationObserver(scheduleLayout);
    states.observe(list, { subtree: true, attributes: true, attributeFilter: ["data-embed-state"] });
    const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
      if (entries.some(({ target }) => target !== list || list.clientWidth !== listWidth)) scheduleLayout();
    });
    size?.observe(list);
    items.forEach((item) => size?.observe(item));
    return () => {
      states.disconnect();
      size?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [orderedIds]);

  useEffect(() => {
    const next = moreRef.current;
    if (!next || loading || !hasMore || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      loadMore();
    }, { rootMargin: "320px" });
    observer.observe(next);
    return () => observer.disconnect();
  }, [loading, hasMore, loadMore]);

  return (
    <div className="x-card-feed">
      <ol ref={listRef} className="x-post-list" aria-label="X posts" aria-busy={loading}>
        {cards.map((post) => <li key={post.id}><XPostEmbed topic={post} timeFormat={timeFormat} /></li>)}
      </ol>
      {loading && <p className="x-card-feed-status" role="status">Loading X posts…</p>}
      {hasMore && !loading && (
        <div ref={moreRef} className="x-card-feed-more">
          <button type="button" className="all-sources" onClick={loadMore}>
            Load more X posts
          </button>
        </div>
      )}
    </div>
  );
}

export function XFeed({ posts, now, ageRangeKey, searchQuery, connected, renderToolbar, fallback }: {
  posts: readonly Topic[];
  now: number | null;
  ageRangeKey: FeedAgeRange["key"];
  searchQuery: string;
  connected: boolean;
  renderToolbar: (displayOptions?: ReactNode) => ReactNode;
  fallback: ReactNode;
}) {
  const [sort, setSort] = useState<Metric>("viewCount");
  const [display, setDisplay] = useState<DisplayMode>("list");
  const timeFormat = useLocalTimeFormatter(xTimeOptions);
  const orderedPosts = useMemo(() => {
    if (now === null || !Number.isFinite(now)) return [];
    return posts.map((post) => ({
      post,
      publishedAt: Date.parse(post.publishedAt),
      score: topicMetricValue(post, sort),
    })).sort((first, second) =>
      (second.score ?? -1) - (first.score ?? -1) ||
      second.publishedAt - first.publishedAt ||
      second.post.id.localeCompare(first.post.id),
    );
  }, [posts, sort, now]);
  const missing = orderedPosts.some(({ score }) => score === null);
  const toolbar = renderToolbar(connected ? (
    <div className="x-feed-display-options" role="group" aria-label="X post display mode">
      {displayModes.map((mode) => (
        <button type="button" key={mode.key} aria-pressed={display === mode.key} onClick={() => {
          if (mode.key === "cards") preloadXWidgets();
          setDisplay(mode.key);
        }}>
          {mode.label}
        </button>
      ))}
    </div>
  ) : undefined);
  if (!connected) return <>{toolbar}{fallback}</>;

  return (
    <>
      {toolbar}
      {missing && (
        <p className="x-sort-note" role="status">
          Posts without this metric appear last.
        </p>
      )}
      {orderedPosts.length > 0 && (
        <div className={display === "list" ? "x-post-row x-post-row-heading" : "x-post-row x-post-row-heading x-card-heading"}>
          {display === "list" && (
            <>
              <span className="x-post-column">Summary</span>
              <span className="x-post-column">Posted</span>
            </>
          )}
          <div className="x-post-row-metrics" role="group" aria-label="Sort X posts">
            {xListMetrics.map(({ key, label }) => (
              <button key={key} type="button" className="metric-sort-button"
                title={`Sort by ${label.toLowerCase()}, highest first`} aria-pressed={sort === key} onClick={() => setSort(key)}>
                {label}{sort === key && <span aria-hidden="true"> ↓</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      {orderedPosts.length > 0 && display === "cards" && (
        <XCardFeed posts={orderedPosts.map(({ post }) => post)} selection={`${ageRangeKey}\u0000${sort}\u0000${searchQuery}`}
          timeFormat={timeFormat} />
      )}
      {orderedPosts.length > 0 && display === "list" && (
        <ol className="x-post-row-list" role="list" aria-label="X posts">
          {orderedPosts.map(({ post, publishedAt }) => (
            <XPostRow key={post.id} post={post} publishedAt={publishedAt} timeFormat={timeFormat} />
          ))}
        </ol>
      )}
      {orderedPosts.length === 0 && (
        <p className="empty-state" role="status">
          {now === null ? "Loading posts…" : searchQuery
            ? "No X posts match this search in the selected time range."
            : "No X posts in the selected time range."}
        </p>
      )}
    </>
  );
}
