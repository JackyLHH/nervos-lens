import { useId } from "react";
import { topicCountFormat } from "../lib/briefing";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import { telegramSummaryTitle } from "../lib/edition";
import { selectTelegramDays } from "../lib/telegram-feed";
import { telegramSummaries, type TelegramDailySummary } from "../lib/today-content";
import { FeedAgeFilter, FeedResultCount, type FeedAgeRange } from "./feed-age-filter";
import "./telegram-summary.css";

function TelegramDailyCard({ summary, showDateLabel, week, edition = false }: {
  week?: string;
  summary: TelegramDailySummary;
  showDateLabel?: boolean;
  edition?: boolean;
}) {
  const headingId = useId();
  const { date, messageCount, participantCount, paragraphs } = summary;

  return (
    <article className="telegram-summary-day" aria-labelledby={headingId}>
      <header className="telegram-summary-meta">
        <h3 id={headingId} className={showDateLabel ? "telegram-date" : undefined}>
          {showDateLabel && <span>{week ? "Week " : "Date "}</span>}
          <time dateTime={date}>{week ?? formatBriefingDate(date)}</time>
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

export function TelegramSummarySection({ summary, showDateLabel, week }: { summary: TelegramDailySummary; showDateLabel?: boolean; week?: string }) {
  return (
    <section className="telegram-summary today-telegram" aria-labelledby="today-telegram-title">
      <header className="today-events-heading">
        <h2 id="today-telegram-title" tabIndex={-1}>{telegramSummaryTitle}</h2>
      </header>
      <TelegramDailyCard summary={summary} showDateLabel={showDateLabel} week={week} edition />
    </section>
  );
}

export function TelegramSummary({ range, onRangeChange }: {
  range: FeedAgeRange;
  onRangeChange: (range: FeedAgeRange) => void;
}) {
  const { items, messages } = selectTelegramDays(telegramSummaries, range.days);
  const latest = items[0]?.date;
  return (
    <section className="telegram-summary" aria-labelledby="telegram-summary-title">
      <header className="feed-toolbar">
        <div className="feed-scope">
          <h2 id="telegram-summary-title">{telegramSummaryTitle}</h2>
          <FeedResultCount count={items.length} noun="daily summary" messages={messages} />
        </div>
        <div className="feed-controls">
          <FeedAgeFilter label="Filter by completed UTC days" range={range} onChange={onRangeChange} />
        </div>
      </header>

      {latest ? (
        <p className="telegram-range-note">Complete UTC days through <time dateTime={latest}>{formatBriefingDate(latest)}</time></p>
      ) : <p className="empty-state" role="status">No Telegram summaries are available for this period.</p>}
      <ol className="telegram-summary-days" role="list">
        {items.map((summary) => (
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
