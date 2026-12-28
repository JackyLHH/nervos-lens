"use client";

import Image from "next/image";
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { siteOrigin } from "../lib/site-origins";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import { ToolIcon } from "./press-tools";
import { PlatformIcon } from "./source-stats";
import { shareTitles, type SharePanels, type ShareSnapshot, type ShareTarget } from "./analysis-share-model";
import "./analysis-share.css";

type Registry = Map<keyof SharePanels, () => SharePanels[keyof SharePanels]>;
const Sharing = createContext<{ registry: Registry; open: (key: ShareTarget) => void } | null>(null);

// Each chart owns its filters. Read their current values only when a reader
// requests an image, without copying the underlying feed into another store.
export function useSharePanel<K extends keyof SharePanels>(key: K, read: () => SharePanels[K]) {
  const sharing = useContext(Sharing);
  useLayoutEffect(() => {
    if (!sharing) return;
    sharing.registry.set(key, read);
    return () => { sharing.registry.delete(key); };
  }, [key, read, sharing]);
}

export function ShareButton({ target }: { target: ShareTarget }) {
  const sharing = useContext(Sharing);
  if (!sharing) return null;
  const label = "Share " + shareTitles[target];
  return <button type="button" className={target === "overview" ? "analysis-share" : "chart-share"}
    title={label} aria-label={label} aria-haspopup="dialog" onClick={() => sharing.open(target)}>
    <ToolIcon name="share" />{target === "overview" && <span>Share</span>}
  </button>;
}

export function AnalysisSharing({ children, start, end, loading }: {
  children: ReactNode; start: string; end: string; loading: boolean;
}) {
  const [target, open] = useState<ShareTarget | null>(null);
  const [sharing] = useState(() => ({ registry: new Map() as Registry, open }));
  // The browser can look for a fragment before the dynamic dashboard mounts.
  // Resolve a shared chart once, after the feeds above it have settled.
  const followed = useRef(false);
  useEffect(() => {
    if (loading || followed.current) return;
    const hash = location.hash;
    if (!hash.startsWith("#analysis-")) return;
    const frame = requestAnimationFrame(() => {
      followed.current = true;
      if (location.hash === hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [loading]);

  const waiting = loading && (target === "overview" || target === "projects" || target === "activity");
  return <Sharing.Provider value={sharing}>
    {children}
    {target && createPortal(<ShareDialog target={target} start={start} end={end} registry={sharing.registry}
      waiting={waiting} close={() => open(null)} />, document.body)}
  </Sharing.Provider>;
}

function shareDetails({ target, panels, start, end, selected }: ShareSnapshot) {
  const day = target === "price" ? panels.price?.selected ?? selected :
    target === "developers" ? panels.developers?.asOf.slice(0, 10) || end : target === "projects" ? end : selected;
  const title = shareTitles[target];
  const label = target === "projects" ? formatBriefingDate(start) + " – " + formatBriefingDate(end)
    : (target === "developers" ? "30 days to " : "") + formatBriefingDate(day);
  const url = new URL("/", siteOrigin);
  url.searchParams.set("view", "analysis");
  if (target === "activity" || target === "overview" || target === "snapshot") url.searchParams.set("date", day);
  if (panels.price?.selected && (target === "price" || panels.price.selected !== end)) {
    url.searchParams.set("priceDate", panels.price.selected);
  }
  if (target === "activity" || target === "overview") {
    const visible = panels.activity?.series.map(s => s.id);
    if (visible && visible.length < 4) url.searchParams.set("sources", visible.join(",") || "none");
  }
  if (target === "overview") {
    if (panels.telegram && panels.telegram.selected !== end) url.searchParams.set("telegramDate", panels.telegram.selected);
    if (panels.coverage?.selected) url.searchParams.set("coverageDate", panels.coverage.selected);
    if (panels.forum) url.searchParams.set("forumFilter", panels.forum.choice);
    if (panels.watch && panels.watch.choice !== "all") url.searchParams.set("watchFilter", panels.watch.choice);
  } else url.hash = "analysis-" + target;
  const text = "Nervos Lens · " + title + " · " + label + " UTC";
  return {
    x: "https://x.com/intent/tweet?" + new URLSearchParams({ text, url: url.href }),
    filename: "Nervos-Lens-" + title.replace(/ & /g, "-").replaceAll(" ", "-") + "-" + day + ".jpg",
    label, title,
  };
}

type Preview = ReturnType<typeof shareDetails> & { src: string; width: number; height: number };

function ShareDialog({ target, start, end, registry, waiting, close }: {
  target: ShareTarget; start: string; end: string; registry: Registry; waiting: boolean; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const download = useRef<HTMLAnchorElement>(null);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [failed, setFailed] = useState(false);
  const [retry, retryImage] = useState(0);
  const id = useId();
  useLayoutEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (waiting) return;
    let disposed = false;
    let src: string | undefined;
    async function prepare() {
      const panels: Partial<SharePanels> = {};
      for (const [key, read] of registry) {
        if (target === "overview" || key === target) Object.assign(panels, { [key]: read() });
      }
      const selected = panels.snapshot?.date ?? panels.activity?.selected ?? end;
      const snapshot = { start, end, selected, panels, target };
      const { shareImage } = await import("./analysis-share-image");
      if (disposed) return;
      const { blob, width, height } = await shareImage(snapshot);
      if (disposed) return;
      src = URL.createObjectURL(blob);
      setPreview({ src, width, height, ...shareDetails(snapshot) });
    }
    prepare().catch(() => { if (!disposed) setFailed(true); });
    return () => {
      disposed = true;
      if (src) URL.revokeObjectURL(src);
    };
  }, [start, end, target, registry, waiting, retry]);

  return <dialog className="edition-dialog analysis-share-dialog" ref={dialog} aria-labelledby={id}
    onClose={close} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
    <section className="share-sheet">
      <button className="share-dismiss" type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
        <ToolIcon name="close" />
      </button>
      <div className="share-thumbnail">
        {failed ? <p role="alert">Couldn’t create the image.</p> : preview ?
          <a href={preview.src} target="_blank" rel="noopener noreferrer" aria-label="Open full-size JPG">
            <Image src={preview.src} alt={preview.title} width={preview.width} height={preview.height}
              unoptimized loading="eager" onError={() => setFailed(true)} />
          </a> : <p role="status">{waiting ? "Loading chart data…" : "Preparing JPG…"}</p>}
      </div>
      <div className="share-options">
        <p className="share-dateline">{preview ? preview.label + " UTC" : "Nervos Lens"}</p>
        <h2 id={id}>Share {shareTitles[target]}</h2>
        {failed ? <button className="share-action" type="button" onClick={() => {
          setPreview(undefined); setSaved(false); setFailed(false); retryImage(n => n + 1);
        }}>Try again</button> : preview && <>
          <div className="share-resolution">JPG · {preview.width} × {preview.height} px</div>
          <a className="share-action share-download" href={preview.src} ref={download}
            download={preview.filename} onClick={() => setSaved(true)}><ToolIcon name="download" /> Download JPG</a>
          <a className="share-action share-x" href={preview.x} target="_blank" rel="noopener noreferrer"
            onClick={() => { if (!saved) download.current?.click(); }} aria-describedby={id + "-hint"}>
            <PlatformIcon source="x" /> Post on X
          </a>
          <p className="share-help" id={id + "-hint"} role="status">
            {saved ? "Attach the downloaded JPG to your X draft before posting."
              : "Post on X downloads the JPG and opens a draft. Attach the image before posting."}
          </p>
        </>}
      </div>
    </section>
  </dialog>;
}
