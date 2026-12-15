"use client";

import { useEffect, useRef, useState } from "react";
import type { Topic } from "../lib/briefing";

export const xMetrics = [
  { key: "viewCount", label: "Views", singular: "view" },
  { key: "replyCount", label: "Replies", singular: "reply" },
  { key: "likeCount", label: "Likes", singular: "like" },
] as const;

export const xCountFormat = new Intl.NumberFormat("en-US");

export function xMetricValue(post: Topic, metric: typeof xMetrics[number]["key"] | "repostCount"): number | null {
  const count = post[metric];
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null;
}

type XWidgets = {
  createTweet: (
    postId: string,
    container: HTMLElement,
    options: { dnt: boolean; lang: string; theme: "light" },
  ) => Promise<HTMLElement | undefined>;
};

type XWidgetApi = { ready?: (callback: (api?: XWidgetApi) => void) => void; widgets?: XWidgets };
type EmbedState = "loading" | "embedded" | "fallback";

const widgetsUrl = "https://platform.twitter.com/widgets.js";
const widgetOrigins = [
  "https://platform.twitter.com",
  "https://syndication.twitter.com",
  "https://cdn.syndication.twimg.com",
];
const widgetTimeout = 10_000;
const xHosts = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
export const xTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

let loadingWidgets: Promise<XWidgets> | undefined;

function loadWidgets(): Promise<XWidgets> {
  if (loadingWidgets) return loadingWidgets;

  const attempt = new Promise<XWidgets>((resolve, reject) => {
    const browser = window as Window & { twttr?: XWidgetApi };
    if (typeof browser.twttr?.widgets?.createTweet === "function") {
      resolve(browser.twttr.widgets);
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${widgetsUrl}"]`);
    const script = existing ?? document.createElement("script");
    let settled = false;
    const timeout = window.setTimeout(fail, widgetTimeout);

    function cleanUp() {
      settled = true;
      window.clearTimeout(timeout);
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", fail);
    }

    function fail() {
      if (settled) return;
      cleanUp();
      script.remove();
      reject(new Error("X widgets unavailable"));
    }

    function onReady(api = browser.twttr) {
      if (settled) return;
      if (typeof api?.widgets?.createTweet !== "function") {
        fail();
        return;
      }

      cleanUp();
      resolve(api.widgets);
    }

    function onLoad() {
      const api = browser.twttr;
      try {
        if (api?.ready) api.ready(onReady);
        else onReady(api);
      } catch {
        fail();
      }
    }

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", fail, { once: true });
    if (!existing) {
      script.async = true;
      script.src = widgetsUrl;
      document.head.appendChild(script);
    }
  });
  loadingWidgets = attempt;
  void attempt.catch(() => {
    loadingWidgets = undefined;
  });

  return attempt;
}

export function preloadXWidgets(): void {
  if (typeof window === "undefined") return;

  for (const origin of widgetOrigins) {
    if (document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) continue;
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = origin;
    if (origin === "https://cdn.syndication.twimg.com") link.crossOrigin = "anonymous";
    document.head.appendChild(link);
  }
  void loadWidgets();
}

function parsePostUrl(value: string): { id: string; url: string; author?: string } | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password || !xHosts.has(url.hostname)) {
      return null;
    }
    const match = url.pathname.match(/^\/(?:(i\/web|i)|([A-Za-z0-9_]{1,15}))\/status\/([1-9]\d{0,19})\/?$/);
    return match ? { id: match[3], url: `https://x.com${url.pathname}`, author: match[2] } : null;
  } catch {
    return null;
  }
}

function PostCard({ topic, author, postId, postUrl }: {
  topic: Topic;
  author?: string;
  postId: string | null;
  postUrl: string | null;
}) {
  const widgetRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<EmbedState>(postId ? "loading" : "fallback");

  useEffect(() => {
    const widget = widgetRef.current;
    if (!widget || !postId) return;

    let active = true;
    let renderTimeout: number | undefined;
    const host = document.createElement("div");
    widget.appendChild(host);

    function showFallback() {
      if (!active) return;
      active = false;
      host.remove();
      setState("fallback");
    }

    async function load(id: string) {
      try {
        const widgets = await loadWidgets();
        if (!active) return;

        renderTimeout = window.setTimeout(showFallback, widgetTimeout);
        const element = await widgets.createTweet(id, host, { dnt: true, lang: "en", theme: "light" });
        if (!active) return;

        if (element && host.contains(element)) setState("embedded");
        else showFallback();
      } catch {
        showFallback();
      } finally {
        window.clearTimeout(renderTimeout);
      }
    }

    void load(postId);

    return () => {
      active = false;
      window.clearTimeout(renderTimeout);
      host.remove();
    };
  }, [postId]);

  const published = new Date(topic.publishedAt);
  const observedMetrics = xMetrics.flatMap(({ key, label, singular }) => {
    const value = xMetricValue(topic, key);
    return value === null ? [] : [{ key, value, label: value === 1 ? singular : label.toLowerCase() }];
  });

  return (
    <article className="x-post" data-embed-state={state}>
      <div className="x-post-widget" ref={widgetRef} />
      {state === "fallback" && (
        <div className="x-post-fallback">
          <p className="x-post-meta">
            <span className="x-post-kicker">X</span>
            <span>{author ? `@${author}` : "Unknown author"}</span>
            {Number.isFinite(published.valueOf()) && (
              <time dateTime={topic.publishedAt}>{xTimeFormat.format(published)}</time>
            )}
          </p>
          {observedMetrics.length > 0 && (
            <p className="x-post-meta">
              {observedMetrics.map(({ key, value, label }) => <span key={key}>{xCountFormat.format(value)} {label}</span>)}
            </p>
          )}
          {postUrl ? (
            <a className="x-post-link" href={postUrl} target="_blank" rel="noopener noreferrer">View the original on X</a>
          ) : <p className="x-post-status" role="status">The original link is unavailable</p>}
        </div>
      )}
    </article>
  );
}

export function XPostEmbed({ topic }: { topic: Topic }) {
  const post = parsePostUrl(topic.url);
  const knownId = topic.id.match(/^x:([1-9]\d{0,19})$/)?.[1];
  const postUrl = post?.url ?? (knownId ? `https://x.com/i/status/${knownId}` : null);
  const author = topic.author?.trim().replace(/^@+/, "") || post?.author;
  return <PostCard key={post?.id ?? topic.id} topic={topic} author={author} postId={post?.id ?? null} postUrl={postUrl} />;
}
