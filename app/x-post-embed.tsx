"use client";

import { useEffect, useRef, useState } from "react";
import type { Topic } from "../lib/briefing";
import { choose, type Locale } from "../lib/locale";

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
const timeOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};
const timeFormats = { zh: new Intl.DateTimeFormat("zh-CN", timeOptions), en: new Intl.DateTimeFormat("en-US", timeOptions) };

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

function parsePostUrl(value: string): { id: string; url: string } | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password || !xHosts.has(url.hostname)) {
      return null;
    }
    const match = url.pathname.match(/^\/(?:[A-Za-z0-9_]{1,15}|i\/web)\/status\/([1-9]\d{0,19})\/?$/);
    return match ? { id: match[1], url: `https://x.com${url.pathname}` } : null;
  } catch {
    return null;
  }
}

function PostCard({ topic, locale, postId, postUrl }: { topic: Topic; locale: Locale; postId: string | null; postUrl: string | null }) {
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
        const element = await widgets.createTweet(id, container, { dnt: true, lang: choose(locale, "zh-cn", "en"), theme: "light" });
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
  }, [postId, locale]);

  const published = new Date(topic.publishedAt);

  return (
    <article className="x-post" ref={cardRef} data-embed-state={state}>
      <div className="x-post-widget" ref={widgetRef} />
      {state !== "embedded" && (
        <div className="x-post-fallback">
          <p className="x-post-kicker">{choose(locale, "X 帖子摘要", "X post summary")}</p>
          <p className="x-post-title">{topic.title}</p>
          <p className="x-post-meta">
            {topic.author && <span>@{topic.author}</span>}
            {Number.isFinite(published.valueOf()) && (
              <time dateTime={topic.publishedAt}>{timeFormats[locale].format(published)}</time>
            )}
          </p>
          {postUrl && <a className="x-post-link" href={postUrl} target="_blank" rel="noopener noreferrer">{choose(locale, "在 X 查看原帖", "View the original on X")}</a>}
          {state === "loading" && <p className="x-post-status" role="status">{choose(locale, "正在载入 X 原帖", "Loading the X post…")}</p>}
          {state === "fallback" && (
            <p className="x-post-status" role="status">{postUrl ? choose(locale, "暂时无法嵌入原帖", "The embedded post is unavailable") : choose(locale, "原帖链接不可用", "The original link is unavailable")}</p>
          )}
        </div>
      )}
    </article>
  );
}

export function XPostEmbed({ topic, locale }: { topic: Topic; locale: Locale }) {
  const post = parsePostUrl(topic.url);
  const knownId = topic.id.match(/^x:([1-9]\d{0,19})$/)?.[1];
  const postUrl = post?.url ?? (knownId ? `https://x.com/i/status/${knownId}` : null);
  return <PostCard key={`${locale}:${post?.id ?? topic.id}`} topic={topic} locale={locale} postId={post?.id ?? null} postUrl={postUrl} />;
}
