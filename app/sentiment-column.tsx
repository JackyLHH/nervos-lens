import { coverageLabels, platformNames, type CommunitySentiment, type SentimentWindow } from "../lib/community-sentiment";

const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const trendMark = { up: "↑", down: "↓", steady: "→" };
const tones = ["positive", "neutral", "negative"] as const;

function Period({ period, label, partial }: { period: SentimentWindow; label: string; partial: boolean }) {
  const { mood, topics, days, start, end, sample, sources } = period;
  const interval = date.formatRange(new Date(start), new Date(end));
  return (
    <section className="sentiment-period" aria-label={label}>
      <header><strong>{label}</strong> <span>{interval} UTC</span></header>
      <div className="sentiment-meta">
        {sample} {sample === 1 ? "item" : "items"} · {sources.length}/4 sources
        {start !== end && days < 7 && <> · {days}/7 days</>}
        {partial && <> · Partial</>}
      </div>
      <h3>Hot Topics</h3>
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
      <dl className="sentiment-tones">
        <div><dt>Market</dt><dd>{period.market}</dd></div>
        <div><dt>Ecosystem</dt><dd>{period.ecosystem}</dd></div>
      </dl>
      {period.note && <p>{period.note}</p>}
      <div className="sentiment-sources">{sources.map(s => platformNames[s]).join(" · ")}</div>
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
        <Period label="Today" period={data.today} partial={data.partial} />
        <Period label="Past 7 days" period={data.week} partial={data.partial} />
      </div>
      <details>
        <summary>Sources &amp; method</summary>
        <p>Today follows the issue’s UTC date. The week ends on that date. Counts include posts,
          replies and grouped chat messages after deduplication.</p>
        <p>AI estimates tone from the available text. Repeated opinions, promotions and high-volume
          sources have less influence. Unclear text can inform topics without a mood vote.
          Percentages describe the weighted sample. Individual users may hold several views.</p>
        <p>Topics reflect contributors, mentions, growth, platform reach and engagement.
          Arrows compare discussion share with the preceding week when coverage allows.</p>
        {data.gaps.length > 0 && <p>{data.gaps.map(g => coverageLabels[g]).join(" ")}</p>}
      </details>
    </aside>
  );
}
