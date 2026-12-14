"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Topic } from "../lib/briefing";
import { choose, type Locale } from "../lib/locale";
import { XPostEmbed } from "./x-post-embed";

const metrics = [
  { key: "viewCount", zh: "浏览量", en: "Views" },
  { key: "replyCount", zh: "回复数", en: "Replies" },
  { key: "likeCount", zh: "点赞数", en: "Likes" },
] as const;

type Metric = typeof metrics[number]["key"];
type Sort = Metric | "latest";

function metricValue(post: Topic, metric: Metric): number | null {
  const count = post[metric];
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function pixels(value: string): number {
  return Number.parseFloat(value) || 0;
}

export function XFeed({ locale, posts }: { locale: Locale; posts: readonly Topic[] }) {
  const [sort, setSort] = useState<Sort>("viewCount");
  const listRef = useRef<HTMLOListElement>(null);
  const orderedPosts = useMemo(() => {
    return posts.map((post) => {
      const publishedAt = Date.parse(post.publishedAt);
      return {
        post,
        publishedAt: Number.isFinite(publishedAt) ? publishedAt : Number.NEGATIVE_INFINITY,
        score: sort === "latest" ? null : metricValue(post, sort),
      };
    }).sort((first, second) =>
      (second.score ?? -1) - (first.score ?? -1) ||
      second.publishedAt - first.publishedAt ||
      second.post.id.localeCompare(first.post.id),
    );
  }, [posts, sort]);
  const missing = sort !== "latest" && orderedPosts.some(({ score }) => score === null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !list.children.length || typeof ResizeObserver === "undefined") return;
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
  }, [orderedPosts]);

  return (
    <>
      <label className="feed-toolbar x-sort">
        <span className="topic-count">{choose(locale, "X 帖子排序", "Sort X posts")}</span>
        <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
          {metrics.map(({ key, zh, en }) => (
            <option key={key} value={key}>{choose(locale, `${zh}（降序）`, `${en} (highest first)`)}</option>
          ))}
          <option value="latest">{choose(locale, "按发帖时间", "Most recent posts")}</option>
        </select>
      </label>
      {missing && (
        <p className="x-sort-note" role="status">
          {choose(locale, "缺少所选指标的帖子排在末尾。", "Posts without this metric appear last.")}
        </p>
      )}
      <ol ref={listRef} className="x-post-list" aria-label={choose(locale, "X 帖子", "X posts")}>
        {orderedPosts.map(({ post }) => (
          <li key={post.id}>
            <XPostEmbed topic={post} locale={locale} />
          </li>
        ))}
      </ol>
    </>
  );
}
