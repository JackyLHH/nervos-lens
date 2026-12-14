"use client";

import { useMemo, useState } from "react";
import type { Topic } from "../lib/briefing";
import { choose, languageTag, type Locale } from "../lib/locale";
import { XPostEmbed } from "./x-post-embed";

const metrics = [
  { key: "viewCount", zh: "浏览量", en: "Views" },
  { key: "replyCount", zh: "回复数", en: "Replies" },
  { key: "likeCount", zh: "点赞数", en: "Likes" },
] as const;

type Metric = typeof metrics[number]["key"];
type Sort = Metric | "latest";

const countFormats = {
  zh: new Intl.NumberFormat(languageTag.zh),
  en: new Intl.NumberFormat(languageTag.en),
};

function metricValue(post: Topic, metric: Metric): number | null {
  const count = post[metric];
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export function XFeed({ locale, posts }: { locale: Locale; posts: readonly Topic[] }) {
  const [sort, setSort] = useState<Sort>("viewCount");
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

  return (
    <>
      <div className="feed-toolbar">
        <span className="topic-count">{choose(locale, "收录时的指标", "Counts at collection")}</span>
        <label className="x-sort">
          <span className="sr-only">{choose(locale, "X 帖子排序", "Sort X posts")}</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
            {metrics.map(({ key, zh, en }) => (
              <option key={key} value={key}>{choose(locale, `${zh}（降序）`, `${en} (highest first)`)}</option>
            ))}
            <option value="latest">{choose(locale, "按发帖时间", "Most recent posts")}</option>
          </select>
        </label>
      </div>
      {missing && (
        <p className="x-sort-note" role="status">
          {choose(locale, "缺少所选指标的帖子排在末尾。", "Posts without this metric appear last.")}
        </p>
      )}
      <ol className="x-post-list" aria-label={choose(locale, "X 帖子", "X posts")}>
        {orderedPosts.map(({ post }) => (
          <li key={post.id}>
            <XPostEmbed topic={post} locale={locale} />
            <dl className="x-post-metrics" aria-label={choose(locale, "收录时的帖子指标", "Post counts at collection")}>
              {metrics.map(({ key, zh, en }) => {
                const value = metricValue(post, key);
                return (
                  <div key={key} data-selected={sort === key}>
                    <dt>{choose(locale, zh, en)}</dt>
                    <dd>{value === null ? (
                      <><span aria-hidden="true">—</span><span className="sr-only">{choose(locale, "未采集", "Not collected")}</span></>
                    ) : countFormats[locale].format(value)}</dd>
                  </div>
                );
              })}
            </dl>
          </li>
        ))}
      </ol>
    </>
  );
}
