import { useState } from "react";
import type { CommunitySentiment, SentimentWindow } from "../lib/community-sentiment";
import type { DiscussionContext } from "../lib/discussion-notes";
import { TopicDialog, type TopicSelection } from "./discussion-notes";

const trendMark = { up: "↑", down: "↓", steady: "→" };
const tones = ["positive", "neutral", "negative"] as const;

export function MethodHelp({ section }: { section: "topics" | "mood" }) {
  const description = section === "topics" ? "How Hot Topics are ranked" : "How Community Mood is calculated";
  return (
    <a className="sentiment-help" href={`/?view=methodology#${section}`} aria-label={description} title={description}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
        <circle cx="10" cy="10" r="8.6" />
        <path d="M7.6 7.3a2.45 2.45 0 0 1 4.85.45c0 1.8-2.45 1.95-2.45 3.55" strokeLinecap="round" />
        <circle cx="10" cy="14.15" r="1" fill="currentColor" stroke="none" />
      </svg>
    </a>
  );
}

function Period({ period, label, showHelp, context, openTopic }: {
  period: SentimentWindow; label: string; showHelp: boolean;
  context?: DiscussionContext; openTopic: (selection: TopicSelection) => void;
}) {
  const { mood, topics } = period;
  return (
    <section className="sentiment-period" aria-label={label}>
      <h3>Hot Topics{showHelp && <MethodHelp section="topics" />}<span className="sentiment-print-period"> · {label}</span></h3>
      {topics.length ? <ol>
        {topics.map(({ name, trend }, index) => {
          const days = context?.forTopic(name, period.start);
          return (
            <li key={index}><span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              {days?.length ? <button type="button" className="topic-open" aria-haspopup="dialog"
                onClick={event => {
                  // Safari may leave focus on the previous control after a pointer click.
                  // Make this button the native dialog's return target.
                  event.currentTarget.focus({ preventScroll: true });
                  openTopic({ name, start: period.start, end: period.end, days });
                }}>{name}</button> : name}
              {trend && <b aria-label={trend} title={trend}>{trendMark[trend]}</b>}
            </li>
          );
        })}
      </ol> : <p>Insufficient topic data.</p>}
      <h3>Community Mood{showHelp && <MethodHelp section="mood" />}</h3>
      {mood ? <div className="sentiment-scale">
        <div aria-hidden="true">{tones.map(t => <i key={t} style={{ width: mood[t] + "%" }} />)}</div>
        <dl>{tones.map(t => <div key={t}><dt>{t}</dt><dd>{mood[t]}%</dd></div>)}</dl>
      </div> : <p>Insufficient evidence for a mood estimate.</p>}
    </section>
  );
}

export function SentimentColumn({ data, showHelp, context }: {
  data: CommunitySentiment; showHelp: boolean; context?: DiscussionContext;
}) {
  const [selection, setSelection] = useState<TopicSelection | null>(null);
  return (
    <>
      <aside className="sentiment-column" aria-label="Community Sentiment">
        <h2>Community Sentiment</h2>
        <div className="sentiment-switch" role="group" aria-label="Reporting period">
          <label><input type="radio" name="mood-window" value="day" defaultChecked />Today</label>
          <label><input type="radio" name="mood-window" value="week" />Past 7 days</label>
        </div>
        <div className="sentiment-periods">
          <Period label="Today" period={data.today} showHelp={showHelp} context={context} openTopic={setSelection} />
          <Period label="Past 7 days" period={data.week} showHelp={showHelp} context={context} openTopic={setSelection} />
        </div>
      </aside>
      {selection && <TopicDialog topic={selection} onClose={() => setSelection(null)} />}
    </>
  );
}
