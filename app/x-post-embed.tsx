"use client";

import { useEffect, useRef, useState } from "react";
import type { Topic } from "../lib/briefing";

export const xMetrics = [
  { key: "viewCount", label: "Views", singular: "view" },
  { key: "replyCount", label: "Replies", singular: "reply" },
  { key: "likeCount", label: "Likes", singular: "like" },
] as const;

export const xCountFormat = new Intl.NumberFormat("en-US");

export function xMetricValue(post: Topic, metric: typeof xMetrics[number]["key"]): number | null {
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
type EmbedState = "idle" | "loading" | "embedded" | "fallback";

const widgetsUrl = "https://platform.x.com/widgets.js";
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

  loadingWidgets = new Promise<XWidgets>((resolve, reject) => {
    const browser = window as Window & { twttr?: XWidgetApi };
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${widgetsUrl}"]`);
    const script = existing ?? document.createElement("script");
    const timeout = window.setTimeout(fail, widgetTimeout);

    function cleanUp() {
      window.clearTimeout(timeout);
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", fail);
    }

    function fail() {
      cleanUp();
      reject(new Error("X widgets unavailable"));
    }

    function onReady(api = browser.twttr) {
      if (typeof api?.widgets?.createTweet !== "function") {
        fail();
        return;
      }

      cleanUp();
      resolve(api.widgets);
    }

    function onLoad() {
      const api = browser.twttr;
      if (api?.ready) api.ready(onReady);
      else onReady(api);
    }

    if (browser.twttr?.widgets) {
      onLoad();
      return;
    }

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", fail, { once: true });
    if (!existing) {
      script.async = true;
      script.src = widgetsUrl;
      document.head.appendChild(script);
    }
  });

  return loadingWidgets;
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
  const cardRef = useRef<HTMLElement>(null);
  const widgetRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<EmbedState>(postId ? "idle" : "fallback");

  useEffect(() => {
    const card = cardRef.current;
    const widget = widgetRef.current;
    if (!card || !widget || !postId) return;

    let active = true;
    let observer: IntersectionObserver | undefined;
    let host: HTMLDivElement | undefined;
    let renderTimeout: number | undefined;

    function showFallback() {
      if (!active) return;
      active = false;
      host?.remove();
      setState("fallback");
    }

    async function load(container: HTMLDivElement, id: string) {
      try {
        const widgets = await loadWidgets();
        if (!active) return;

        renderTimeout = window.setTimeout(showFallback, widgetTimeout);
        const element = await widgets.createTweet(id, container, { dnt: true, lang: "en", theme: "light" });
        window.clearTimeout(renderTimeout);
        if (!active) return;

        if (element && container.contains(element)) setState("embedded");
        else showFallback();
      } catch {
        window.clearTimeout(renderTimeout);
        showFallback();
      }
    }

    function start(container: HTMLDivElement, id: string) {
      if (!active || host) return;
      observer?.disconnect();
      host = document.createElement("div");
      container.appendChild(host);
      setState("loading");
      void load(host, id);
    }

    if (typeof IntersectionObserver === "undefined") {
      start(widget, postId);
    } else {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) start(widget, postId);
      }, { rootMargin: "180px" });
      observer.observe(card);
    }

    return () => {
      active = false;
      observer?.disconnect();
      window.clearTimeout(renderTimeout);
      host?.remove();
    };
  }, [postId]);

  const published = new Date(topic.publishedAt);
  const observedMetrics = xMetrics.flatMap(({ key, label, singular }) => {
    const value = xMetricValue(topic, key);
    return value === null ? [] : [{ key, value, label: value === 1 ? singular : label.toLowerCase() }];
  });

  return (
    <article className="x-post" ref={cardRef} data-embed-state={state}>
      <div className="x-post-widget" ref={widgetRef} />
      {state !== "embedded" && (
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
          {postUrl && <a className="x-post-link" href={postUrl} target="_blank" rel="noopener noreferrer">View the original on X</a>}
          {state === "loading" && <p className="x-post-status" role="status">Loading the X post…</p>}
          {state === "fallback" && (
            <p className="x-post-status" role="status">{postUrl ? "The embedded post is unavailable" : "The original link is unavailable"}</p>
          )}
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
