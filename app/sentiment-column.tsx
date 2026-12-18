import type { CommunitySentiment, SentimentWindow } from "../lib/community-sentiment";

const trendMark = { up: "↑", down: "↓", steady: "→" };
const tones = ["positive", "neutral", "negative"] as const;

function MethodHelp({ section }: { section: "topics" | "mood" }) {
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

function Period({ period, label, showHelp }: { period: SentimentWindow; label: string; showHelp: boolean }) {
  const { mood, topics } = period;
  return (
    <section className="sentiment-period" aria-label={label}>
      <h3>Hot Topics{showHelp && <MethodHelp section="topics" />}<span className="sentiment-print-period"> · {label}</span></h3>
      {topics.length ? <ol>
        {topics.map(({ name, trend }, index) => (
          <li key={index}><span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            {name}{trend && <b aria-label={trend} title={trend}>{trendMark[trend]}</b>}
          </li>
        ))}
      </ol> : <p>Insufficient topic data.</p>}
      <h3>Community Mood{showHelp && <MethodHelp section="mood" />}</h3>
      {mood ? <div className="sentiment-scale">
        <div aria-hidden="true">{tones.map(t => <i key={t} style={{ width: mood[t] + "%" }} />)}</div>
        <dl>{tones.map(t => <div key={t}><dt>{t}</dt><dd>{mood[t]}%</dd></div>)}</dl>
      </div> : <p>Insufficient evidence for a mood estimate.</p>}
    </section>
  );
}

export function SentimentColumn({ data, showHelp }: { data: CommunitySentiment; showHelp: boolean }) {
  return (
    <aside className="sentiment-column" aria-label="Community Sentiment">
      <h2>Community Sentiment</h2>
      <div className="sentiment-switch" role="group" aria-label="Reporting period">
        <label><input type="radio" name="mood-window" value="day" defaultChecked />Today</label>
        <label><input type="radio" name="mood-window" value="week" />Past 7 days</label>
      </div>
      <div className="sentiment-periods">
        <Period label="Today" period={data.today} showHelp={showHelp} />
        <Period label="Past 7 days" period={data.week} showHelp={showHelp} />
      </div>
    </aside>
  );
}
