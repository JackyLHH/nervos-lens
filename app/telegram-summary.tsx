import { useId } from "react";
import { topicCountFormat } from "../lib/briefing";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import { telegramSummaryTitle } from "../lib/edition";
import { telegramSummaries, type TelegramDailySummary } from "../lib/today-content";
import "./telegram-summary.css";

function TelegramDailyCard({ summary, latest, edition = false }: {
  summary: TelegramDailySummary;
  latest?: boolean;
  edition?: boolean;
}) {
  const headingId = useId();
  const { date, messageCount, participantCount, paragraphs } = summary;

  return (
    <article className="telegram-summary-day" aria-labelledby={headingId}>
      <header className="telegram-summary-meta">
        <h3 id={headingId}>
          {latest && <span className="telegram-latest">Latest available · </span>}
          <time dateTime={date}>{formatBriefingDate(date)}</time>
        </h3>
        <dl className="telegram-summary-stats">
          <div>
            <dt>Messages</dt>
            <dd>{topicCountFormat.format(messageCount)}</dd>
          </div>
          <div>
            <dt>Distinct users</dt>
            <dd>{topicCountFormat.format(participantCount)}</dd>
          </div>
        </dl>
      </header>
      {edition ? (
        <ul className="today-summary-items" role="list">
          {paragraphs.map(paragraph => <li key={paragraph}><p>{paragraph}</p></li>)}
        </ul>
      ) : (
        <div className="telegram-summary-text">
          {paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
        </div>
      )}
    </article>
  );
}

export function TelegramSummarySection({ summary, latest }: { summary: TelegramDailySummary; latest?: boolean }) {
  return (
    <section className="telegram-summary today-telegram" aria-labelledby="today-telegram-title">
      <header className="today-events-heading">
        <h2 id="today-telegram-title" tabIndex={-1}>{telegramSummaryTitle}</h2>
      </header>
      <TelegramDailyCard summary={summary} latest={latest} edition />
    </section>
  );
}

export function TelegramSummary() {
  return (
    <section className="telegram-summary" aria-labelledby="telegram-summary-title">
      <header className="telegram-summary-header">
        <h2 id="telegram-summary-title">{telegramSummaryTitle}</h2>
      </header>

      <ol className="telegram-summary-days" role="list">
        {telegramSummaries.map((summary) => (
          <li key={summary.date}>
            <TelegramDailyCard summary={summary} />
          </li>
        ))}
      </ol>
      <p className="telegram-summary-scope">
        Counts cover the available group exports for each UTC day. We count each message once and each identifiable sender once across groups. We exclude identified bots and service messages.
      </p>
    </section>
  );
}
