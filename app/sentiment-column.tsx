import type { CommunitySentiment, SentimentWindow } from "../lib/community-sentiment";

const trendMark = { up: "↑", down: "↓", steady: "→" };
const tones = ["positive", "neutral", "negative"] as const;

function Period({ period, label }: { period: SentimentWindow; label: string }) {
  const { mood, topics } = period;
  return (
    <section className="sentiment-period" aria-label={label}>
      <h3>Hot Topics<span className="sentiment-print-period"> · {label}</span></h3>
      {topics.length ? <ol>
        {topics.map(({ name, trend }, index) => (
          <li key={index}><span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            {name}{trend && <b aria-label={trend} title={trend}>{trendMark[trend]}</b>}
          </li>
        ))}
      </ol> : <p>Insufficient topic data.</p>}
      <h3>Community Mood</h3>
      {mood ? <div className="sentiment-scale">
        <div aria-hidden="true">{tones.map(t => <i key={t} style={{ width: mood[t] + "%" }} />)}</div>
        <dl>{tones.map(t => <div key={t}><dt>{t}</dt><dd>{mood[t]}%</dd></div>)}</dl>
      </div> : <p>Insufficient evidence for a mood estimate.</p>}
    </section>
  );
}

export function SentimentColumn({ data }: { data: CommunitySentiment }) {
  return (
    <aside className="sentiment-column" aria-label="Community Sentiment">
      <h2>Community Sentiment</h2>
      <div className="sentiment-switch" role="group" aria-label="Reporting period">
        <label><input type="radio" name="mood-window" value="day" defaultChecked />Today</label>
        <label><input type="radio" name="mood-window" value="week" />Past 7 days</label>
      </div>
      <div className="sentiment-periods">
        <Period label="Today" period={data.today} />
        <Period label="Past 7 days" period={data.week} />
      </div>
    </aside>
  );
}
