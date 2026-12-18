import { useEffect, useRef, useState } from "react";
import type { TalkReply } from "../lib/briefing";

// Only look up stored translations that the reader can see. This also keeps
// replies inside collapsed details from generating requests on initial load.
export function TalkReplyText({ reply }: { reply: TalkReply }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [summary, setSummary] = useState<string | null>();
  const id = reply.id;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch(`/api/nervos-talk?translationPost=${id}`, { signal });
        const data = response.ok ? await response.json() : null;
        if (!signal.aborted) setSummary(typeof data?.summary === "string" ? data.summary : null);
      } catch {
        if (!signal.aborted) setSummary(null);
      }
    }
    if (typeof IntersectionObserver === "undefined") {
      void load();
      return () => controller.abort();
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        void load();
      }
    }, { rootMargin: "100px" });
    observer.observe(element);
    return () => { controller.abort(); observer.disconnect(); };
  }, [id]);
  return <span ref={ref} className={summary ? undefined : "talk-reply-unavailable"}>
    {summary === undefined ? "Loading summary…" : summary ?? "English summary unavailable."}
  </span>;
}
