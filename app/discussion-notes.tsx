import { useEffect, useId, useRef } from "react";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { IssueThread, TopicDay } from "../lib/discussion-notes";
import "./discussion-notes.css";

function platform(url: string) {
  const host = new URL(url).hostname;
  return host === "talk.nervos.org" ? "Nervos Talk" : host.endsWith("reddit.com") ? "Reddit" : "X";
}

// Keep a jointly sourced highlight together. The editor may have combined
// several posts into one observation that no single account made.
function SourceNotes({ date, stories }: TopicDay) {
  return stories.map(({ detail, urls }, i) => (
    <article className="source-note" key={i}>
      <header>
        {!urls.length ? "Telegram summary" : urls.map((url, index) => (
          <a key={url} href={url} target="_blank" rel="noopener noreferrer">
            {platform(url)}{urls.length > 1 ? " " + (index + 1) : ""} <span aria-hidden="true">↗</span>
          </a>
        ))}
        <time dateTime={date}>{formatBriefingDate(date)}</time>
      </header>
      <p>{detail}</p>
    </article>
  ));
}

export type TopicSelection = { name: string; start: string; end: string; days: TopicDay[] };

export function TopicDialog({ topic, onClose }: { topic: TopicSelection; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const { name, start, end, days } = topic;
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog className="edition-dialog topic-dialog" ref={dialog} aria-labelledby={heading} onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <section className="topic-sheet">
        <button type="button" className="share-dismiss" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        <p className="share-dateline">Related coverage · {start !== end && formatBriefingDate(start) + " – "}{formatBriefingDate(end)}</p>
        <h2 id={heading}>{name}</h2>
        {days.map(({ date, comparison, stories }) => (
          <div className="topic-day" key={date}>
            {comparison && <p className="topic-comparison">{comparison}</p>}
            <SourceNotes date={date} stories={stories} />
          </div>
        ))}
      </section>
    </dialog>
  );
}

const statusLabel = { open: "Open", responded: "Response received", resolved: "Resolved" };

export function FollowUps({ threads }: { threads: IssueThread[] }) {
  const heading = useId();
  if (!threads.length) return null;
  return (
    <section className="follow-ups" aria-labelledby={heading}>
      <h2 className="press-heading" id={heading}>Issues to Follow Up</h2>
      {threads.map(({ id, question, updates }) => (
        <details key={id}>
          <summary>
            <span className="follow-status">{statusLabel[updates[0].status]}</span>
            <span className="follow-question">{question}</span>
            <time dateTime={updates[0].date}>{formatBriefingDate(updates[0].date)}</time>
          </summary>
          {updates.map(({ date, status, stories }) => (
            <div className="follow-update" key={date}>
              {updates.length > 1 && <h3>{statusLabel[status]} · {formatBriefingDate(date)}</h3>}
              <SourceNotes date={date} stories={stories} />
            </div>
          ))}
        </details>
      ))}
    </section>
  );
}
