"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { getExternalUrl, type Topic } from "../lib/briefing";
import { discussionRetentionDays, isInDiscussionWindow } from "../lib/discussion-window";
import { xCountFormat, xMetrics, xMetricValue, XPostEmbed, xTimeFormat } from "./x-post-embed";

const ageRanges = [
  { key: "24h", days: 1, label: "Past 24h" },
  { key: "7d", days: 7, label: "Past 7 days" },
  { key: "30d", days: discussionRetentionDays, label: `Past ${discussionRetentionDays} days` },
] as const;

const displayModes = [
  { key: "cards", label: "Cards" },
  { key: "list", label: "List" },
] as const;

type Metric = typeof xMetrics[number]["key"];
type Sort = Metric | "latest";
type AgeRange = typeof ageRanges[number];
type DisplayMode = typeof displayModes[number]["key"];

function pixels(value: string): number {
  return Number.parseFloat(value) || 0;
}

function XPostRow({ post, publishedAt }: { post: Topic; publishedAt: number }) {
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
        <span className="x-post-row-label">Posted (Beijing time)</span>
        <time dateTime={post.publishedAt}>{xTimeFormat.format(publishedAt)}</time>
      </div>
      <dl className="x-post-row-metrics">
        {xMetrics.map(({ key, label }) => {
          const value = xMetricValue(post, key);
          return (
            <div key={key}>
              <dt className="x-post-row-label">{label}</dt>
              <dd>{value === null ? (
                <>
                  <span aria-hidden="true">—</span>
                  <span className="sr-only">Not collected</span>
                </>
              ) : xCountFormat.format(value)}</dd>
            </div>
          );
        })}
      </dl>
    </li>
  );
}

export function XFeed({ posts, now, searchActive }: {
  posts: readonly Topic[];
  now: number | null;
  searchActive?: boolean;
}) {
  const [sort, setSort] = useState<Sort>("viewCount");
  const [ageRange, setAgeRange] = useState<AgeRange>(ageRanges[1]);
  const [display, setDisplay] = useState<DisplayMode>("cards");
  const listRef = useRef<HTMLOListElement>(null);
  const orderedPosts = useMemo(() => {
    if (now === null || !Number.isFinite(now)) return [];
    return posts.flatMap((post) => {
      if (!isInDiscussionWindow(post.publishedAt, now, ageRange.days)) return [];
      return [{
        post,
        publishedAt: Date.parse(post.publishedAt),
        score: sort === "latest" ? null : xMetricValue(post, sort),
      }];
    }).sort((first, second) =>
      (second.score ?? -1) - (first.score ?? -1) ||
      second.publishedAt - first.publishedAt ||
      second.post.id.localeCompare(first.post.id),
    );
  }, [posts, sort, ageRange.days, now]);
  const missing = sort !== "latest" && orderedPosts.some(({ score }) => score === null);
  const orderedIds = display === "cards" ? orderedPosts.map(({ post }) => post.id).join("\u0000") : "";
  const count = xCountFormat.format(orderedPosts.length);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !orderedIds || typeof ResizeObserver === "undefined") return;
    const cards = Array.from(list.querySelectorAll<HTMLLIElement>(":scope > li"));
    let frame = 0;
    let listWidth = 0;

    function layout() {
      if (!list || !list.clientWidth) return;
      listWidth = list.clientWidth;
      list.dataset.masonry = "";

      const style = getComputedStyle(list);
      const tracks = style.gridTemplateColumns.match(/[\d.]+px/g) ?? ["0px"];
      const columns = Math.min(cards.length, tracks.length);
      const left = pixels(style.paddingLeft);
      const top = pixels(style.paddingTop);
      const gap = pixels(style.columnGap);
      const contentWidth = listWidth - left - pixels(style.paddingRight);
      const columnWidth = (contentWidth - (columns - 1) * gap) / columns;
      list.style.setProperty("--x-column-width", `${columnWidth}px`);

      const measurements = cards.map((card) => card.getBoundingClientRect());
      const nextTop = Array<number>(columns).fill(top);
      cards.forEach((card, index) => {
        const column = nextTop.indexOf(Math.min(...nextTop));
        const { width, height } = measurements[index];
        const x = left + column * (columnWidth + gap) + (columnWidth - width) / 2;
        card.style.setProperty("--x-card-left", `${x}px`);
        card.style.setProperty("--x-card-top", `${nextTop[column]}px`);
        nextTop[column] += height + gap;
      });
      list.style.setProperty("--x-list-height", `${Math.max(...nextTop) - gap + pixels(style.paddingBottom) + pixels(style.borderTopWidth)}px`);
    }

    layout();
    const observer = new ResizeObserver((entries) => {
      if (!frame && entries.some(({ target }) => target !== list || list.clientWidth !== listWidth)) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          layout();
        });
      }
    });
    observer.observe(list);
    cards.forEach((card) => observer.observe(card));
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [orderedIds]);

  return (
    <>
      <div className="feed-toolbar x-feed-controls">
        <div className="x-feed-age-ranges" role="group" aria-label="X post time range">
          {ageRanges.map((range) => (
            <button type="button" key={range.key} aria-pressed={ageRange.key === range.key} onClick={() => setAgeRange(range)}>
              {range.label}
            </button>
          ))}
        </div>
        <div className="x-feed-sort-controls">
          {now !== null && (
            <span className="topic-count">{count} {orderedPosts.length === 1 ? "post" : "posts"}</span>
          )}
          <label className="x-sort">
            <span className="sr-only">Sort X posts</span>
            <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              {xMetrics.map(({ key, label }) => (
                <option key={key} value={key}>{label} (highest first)</option>
              ))}
              <option value="latest">Most recent posts</option>
            </select>
          </label>
          <div className="x-feed-display-options" role="group" aria-label="X post display mode">
            {displayModes.map((mode) => (
              <button type="button" key={mode.key} aria-pressed={display === mode.key} onClick={() => setDisplay(mode.key)}>
                {mode.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {missing && (
        <p className="x-sort-note" role="status">
          Posts without this metric appear last.
        </p>
      )}
      {orderedPosts.length > 0 && display === "cards" && (
        <ol ref={listRef} className="x-post-list" aria-label="X posts">
          {orderedPosts.map(({ post }) => (
            <li key={post.id}>
              <XPostEmbed topic={post} />
            </li>
          ))}
        </ol>
      )}
      {orderedPosts.length > 0 && display === "list" && (
        <>
          <div className="x-post-row x-post-row-heading" aria-hidden="true">
            <span>Summary</span>
            <span>Posted (Beijing time)</span>
            <div className="x-post-row-metrics">
              {xMetrics.map(({ key, label }) => <span key={key}>{label}</span>)}
            </div>
          </div>
          <ol className="x-post-row-list" role="list" aria-label="X posts">
            {orderedPosts.map(({ post, publishedAt }) => <XPostRow key={post.id} post={post} publishedAt={publishedAt} />)}
          </ol>
        </>
      )}
      {orderedPosts.length === 0 && (
        <p className="empty-state" role="status">
          {now === null ? "Loading posts…" : searchActive
            ? "No X posts match this search in the selected time range."
            : "No X posts in the selected time range."}
        </p>
      )}
    </>
  );
}
