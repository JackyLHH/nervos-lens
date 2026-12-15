"use client";

import { useEffect, useRef, useState } from "react";
import { topicCountFormat } from "../lib/briefing";

export function ForumParticipantCount({ topicId }: { topicId: string }) {
  const id = /^nervos-talk:([1-9]\d{0,15})$/.exec(topicId)?.[1];
  const cell = useRef<HTMLElement>(null);
  const [count, setCount] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    if (!id || !cell.current) return;

    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/nervos-talk?participantTopic=${id}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Participant count unavailable");
        const { participantCount }: { participantCount?: unknown } = await response.json();
        if (!controller.signal.aborted) {
          setCount(typeof participantCount === "number" && Number.isSafeInteger(participantCount) && participantCount >= 0
            ? participantCount : null);
        }
      } catch {
        if (!controller.signal.aborted) setCount(null);
      }
    }

    if (typeof IntersectionObserver === "undefined") {
      void load();
      return () => controller.abort();
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        void load();
      }
    }, { rootMargin: "120px 0px" });
    observer.observe(cell.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [id]);

  const emptyLabel = id && count === undefined ? "Loading participant count" : "Unavailable";
  return <dd ref={cell}>{count == null ? (
    <><span aria-hidden="true">—</span><span className="sr-only">{emptyLabel}</span></>
  ) : topicCountFormat.format(count)}</dd>;
}
