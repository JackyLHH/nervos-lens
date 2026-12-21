import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import { questionDates, type IssueThread, type TopicDay } from "../lib/discussion-notes";
import { compactWatchCount, fitWatchList } from "../lib/watch-layout";
import { siteOrigin } from "../lib/site-origins";
import "./discussion-notes.css";

function platform(url: string) {
  const host = new URL(url).hostname;
  return host === "talk.nervos.org" ? "Nervos Talk" : host === "www.reddit.com" ? "Reddit" : "X";
}

// Keep a jointly sourced highlight together. The editor may have combined
// several posts into one observation that no single account made.
function SourceNotes({ date, stories }: TopicDay) {
  return stories.map(({ detail, urls }, i) => (
    <article className="source-note" key={i}>
      <header>
        {!urls.length ? "Telegram summary" : urls.map((url, index) => (
          <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="today-summary-source">
            {platform(url)}<span className="source-arrow" aria-hidden="true" />
            <span className="sr-only"> source {index + 1} for {formatBriefingDate(date)} (opens in a new tab)</span>
          </a>
        ))}
      </header>
      <p>{detail}</p>
    </article>
  ));
}

function CoverageDialog({ title, dateline, className = "", onClose, children }: {
  title: string; dateline: string; className?: string; onClose: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);
  return (
    <dialog className={`edition-dialog topic-dialog ${className}`} ref={dialog} aria-labelledby={heading} onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <section className="topic-sheet">
        <header className="topic-heading">
          <button type="button" className="share-dismiss" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
          <p className="share-dateline">{dateline}</p>
          <h2 id={heading}>{title}</h2>
        </header>
        {children}
        {className === "question-dialog" && <button type="button" className="topic-done"
          onClick={() => dialog.current?.close()}>Close timeline</button>}
      </section>
    </dialog>
  );
}

export type TopicSelection = { name: string; start: string; end: string; days: TopicDay[] };

export function TopicDialog({ topic, onClose }: { topic: TopicSelection; onClose: () => void }) {
  const { name, start, end, days } = topic;
  const period = (start !== end ? formatBriefingDate(start) + " – " : "") + formatBriefingDate(end);
  return (
    <CoverageDialog title={name} dateline={`Related coverage · ${period}`} onClose={onClose}>
      {days.map(({ date, comparison, stories }) => (
        <div className="topic-day" key={date}>
          {start !== end && <h3><time dateTime={date}>{formatBriefingDate(date)}</time></h3>}
          {comparison && <p className="topic-comparison">{comparison}</p>}
          <SourceNotes date={date} stories={stories} />
        </div>
      ))}
    </CoverageDialog>
  );
}

const statusLabel = { open: null, updated: "Updated", responded: "Response received", resolved: "Resolved" };

export function QuestionDialog({ thread, onClose }: { thread: IssueThread; onClose: () => void }) {
  const { first, response, resolution } = questionDates(thread);
  return (
    <CoverageDialog className="question-dialog" title={thread.question} dateline="Timeline · UTC" onClose={onClose}>
      {thread.updates.length > 1 && (
        <dl className="question-milestones">
          <div><dt>First recorded</dt><dd>{formatBriefingDate(first)}</dd></div>
          {response && <div><dt>First response</dt><dd>{formatBriefingDate(response)}</dd></div>}
          {resolution && <div><dt>First resolution</dt><dd>{formatBriefingDate(resolution)}</dd></div>}
        </dl>
      )}
      {thread.updates.map(({ date, status, stories }) => (
        <div className="topic-day" key={date}>
          <h3>
            <time dateTime={date}>{formatBriefingDate(date)}</time>
            {statusLabel[status] && ` · ${statusLabel[status]}`}
          </h3>
          <SourceNotes date={date} stories={stories} />
        </div>
      ))}
    </CoverageDialog>
  );
}

export function FollowUps({ threads, day, interactive }: {
  threads: IssueThread[]; day: string; interactive: boolean;
}) {
  const heading = useId();
  const [selected, select] = useState<string | null>(null);
  const active = threads.find(thread => thread.id === selected);
  const listRef = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    const pair = list?.closest(".edition-pair");
    if (!list || !interactive) return;
    const fit = () => {
      const focused = list.querySelector("li:focus-within");
      fitWatchList(list, compactWatchCount);
      if (focused?.hasAttribute("hidden")) {
        list.closest(".follow-ups")?.querySelector("a")?.focus({ preventScroll: true });
      }
    };
    fit();
    if (!pair) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(pair);
    pair.querySelectorAll(".nl-layout, .today-telegram, .watch-heading, .follow-ups > ul")
      .forEach(node => observer.observe(node));
    document.fonts.addEventListener("loadingdone", schedule);
    const print = window.matchMedia("print");
    print.addEventListener("change", fit);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.fonts.removeEventListener("loadingdone", schedule);
      print.removeEventListener("change", fit);
    };
  }, [interactive, threads, day]);

  if (!threads.length) return null;
  return (
    <section className="follow-ups" aria-labelledby={heading}>
      <header className="watch-heading">
        <h2 className="press-heading" id={heading}>What to Watch</h2>
        <a href={(interactive ? "" : siteOrigin) + "/?view=analysis&report=watch"} aria-label="More items to watch">
          More <span aria-hidden="true">→</span>
        </a>
      </header>
      <ul ref={listRef} className="today-summary-items" role="list">
        {threads.map(({ id, question, updates }, index) => {
          const { date, status } = updates[0];
          const headline = <span>
            {date !== day && <time dateTime={date} title={formatBriefingDate(date) + " UTC"}>
              {formatBriefingDate(date).split(",")[0]}
            </time>}
            {question}
            {status !== "open" && <span className="follow-status"> {statusLabel[status]}</span>}
          </span>;
          return <li key={id} hidden={index >= compactWatchCount}>
            <p>{interactive ? (
              <button className="question-open" type="button" aria-haspopup="dialog"
                onClick={event => { event.currentTarget.focus({ preventScroll: true }); select(id); }}>
                {headline}
              </button>
            ) : headline}</p>
          </li>;
        })}
      </ul>
      {active && <QuestionDialog thread={active} onClose={() => select(null)} />}
    </section>
  );
}
