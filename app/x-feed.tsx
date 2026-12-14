"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { getExternalUrl, type Topic } from "../lib/briefing";
import { discussionRetentionDays, isInDiscussionWindow } from "../lib/discussion-window";
import { choose, languageTag, type Locale } from "../lib/locale";
import { XPostEmbed } from "./x-post-embed";

const metrics = [
  { key: "viewCount", zh: "浏览量", en: "Views" },
  { key: "replyCount", zh: "回复数", en: "Replies" },
  { key: "likeCount", zh: "点赞数", en: "Likes" },
] as const;

const ageRanges = [
  { key: "24h", days: 1, zh: "过去 24 小时", en: "Past 24h" },
  { key: "7d", days: 7, zh: "过去 7 天", en: "Past 7 days" },
  { key: "30d", days: discussionRetentionDays, zh: `过去 ${discussionRetentionDays} 天`, en: `Past ${discussionRetentionDays} days` },
] as const;

const displayModes = [
  { key: "cards", zh: "瀑布流", en: "Cards" },
  { key: "list", zh: "列表", en: "List" },
] as const;

type Metric = typeof metrics[number]["key"];
type Sort = Metric | "latest";
type AgeRange = typeof ageRanges[number];
type DisplayMode = typeof displayModes[number]["key"];

const countFormats = {
  zh: new Intl.NumberFormat(languageTag.zh),
  en: new Intl.NumberFormat(languageTag.en),
};

const timeOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Shanghai",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};
const timeFormats = {
  zh: new Intl.DateTimeFormat(languageTag.zh, timeOptions),
  en: new Intl.DateTimeFormat(languageTag.en, timeOptions),
};

function metricValue(post: Topic, metric: Metric): number | null {
  const count = post[metric];
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function pixels(value: string): number {
  return Number.parseFloat(value) || 0;
}

function XPostRow({ post, publishedAt, locale }: { post: Topic; publishedAt: number; locale: Locale }) {
  const url = getExternalUrl(post.url);
  const author = post.author?.trim().replace(/^@+/, "");

  return (
    <li className="x-post-row">
      <div>
        <span className="topic-source x-post-row-author">
          {author ? `@${author}` : choose(locale, "作者未知", "Unknown author")}
        </span>
        {url ? (
          <a className="topic-title" href={url} target="_blank" rel="noopener noreferrer">{post.title}</a>
        ) : (
          <span className="topic-title">{post.title}</span>
        )}
      </div>
      <div className="x-post-row-time">
        <span className="x-post-row-label">{choose(locale, "发帖时间（北京时间）", "Posted (Beijing time)")}</span>
        <time dateTime={post.publishedAt}>{timeFormats[locale].format(publishedAt)}</time>
      </div>
      <dl className="x-post-row-metrics">
        {metrics.map(({ key, zh, en }) => {
          const value = metricValue(post, key);
          return (
            <div key={key}>
              <dt className="x-post-row-label">{choose(locale, zh, en)}</dt>
              <dd>{value === null ? (
                <>
                  <span aria-hidden="true">—</span>
                  <span className="sr-only">{choose(locale, "未采集", "Not collected")}</span>
                </>
              ) : countFormats[locale].format(value)}</dd>
            </div>
          );
        })}
      </dl>
    </li>
  );
}

export function XFeed({ locale, posts, now, searchActive }: {
  locale: Locale;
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
        score: sort === "latest" ? null : metricValue(post, sort),
      }];
    }).sort((first, second) =>
      (second.score ?? -1) - (first.score ?? -1) ||
      second.publishedAt - first.publishedAt ||
      second.post.id.localeCompare(first.post.id),
    );
  }, [posts, sort, ageRange.days, now]);
  const missing = sort !== "latest" && orderedPosts.some(({ score }) => score === null);
  const orderedIds = display === "cards" ? orderedPosts.map(({ post }) => post.id).join("\u0000") : "";
  const count = countFormats[locale].format(orderedPosts.length);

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
        <div className="x-feed-age-ranges" role="group" aria-label={choose(locale, "X 帖子发布时间范围", "X post time range")}>
          {ageRanges.map((range) => (
            <button type="button" key={range.key} aria-pressed={ageRange.key === range.key} onClick={() => setAgeRange(range)}>
              {choose(locale, range.zh, range.en)}
            </button>
          ))}
        </div>
        <div className="x-feed-sort-controls">
          {now !== null && (
            <span className="topic-count">{choose(locale, `${count} 条帖子`, `${count} ${orderedPosts.length === 1 ? "post" : "posts"}`)}</span>
          )}
          <label className="x-sort">
            <span className="sr-only">{choose(locale, "X 帖子排序", "Sort X posts")}</span>
            <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              {metrics.map(({ key, zh, en }) => (
                <option key={key} value={key}>{choose(locale, `${zh}（降序）`, `${en} (highest first)`)}</option>
              ))}
              <option value="latest">{choose(locale, "按发帖时间", "Most recent posts")}</option>
            </select>
          </label>
          <div className="x-feed-display-options" role="group" aria-label={choose(locale, "X 帖子显示方式", "X post display mode")}>
            {displayModes.map((mode) => (
              <button type="button" key={mode.key} aria-pressed={display === mode.key} onClick={() => setDisplay(mode.key)}>
                {choose(locale, mode.zh, mode.en)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {missing && (
        <p className="x-sort-note" role="status">
          {choose(locale, "缺少所选指标的帖子排在末尾。", "Posts without this metric appear last.")}
        </p>
      )}
      {orderedPosts.length > 0 && display === "cards" && (
        <ol ref={listRef} className="x-post-list" aria-label={choose(locale, "X 帖子", "X posts")}>
          {orderedPosts.map(({ post }) => (
            <li key={post.id}>
              <XPostEmbed topic={post} locale={locale} />
            </li>
          ))}
        </ol>
      )}
      {orderedPosts.length > 0 && display === "list" && (
        <>
          <div className="x-post-row x-post-row-heading" aria-hidden="true">
            <span>{choose(locale, "内容摘要", "Summary")}</span>
            <span>{choose(locale, "发帖时间（北京时间）", "Posted (Beijing time)")}</span>
            <div className="x-post-row-metrics">
              {metrics.map(({ key, zh, en }) => <span key={key}>{choose(locale, zh, en)}</span>)}
            </div>
          </div>
          <ol className="x-post-row-list" role="list" aria-label={choose(locale, "X 帖子", "X posts")}>
            {orderedPosts.map(({ post, publishedAt }) => <XPostRow key={post.id} post={post} publishedAt={publishedAt} locale={locale} />)}
          </ol>
        </>
      )}
      {orderedPosts.length === 0 && (
        <p className="empty-state" role="status">
          {now === null ? choose(locale, "正在载入帖子。", "Loading posts…") : searchActive
            ? choose(locale, "所选时段内没有符合搜索条件的 X 帖子。", "No X posts match this search in the selected time range.")
            : choose(locale, "所选时段暂无 X 帖子。", "No X posts in the selected time range.")}
        </p>
      )}
    </>
  );
}
