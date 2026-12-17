import { useId } from "react";
import { telegramDailySummaries } from "../data/telegram-daily-summaries";
import { topicCountFormat } from "../lib/briefing";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import "./telegram-summary.css";

const summaries = [...telegramDailySummaries].sort((first, second) => second.date.localeCompare(first.date));

function TelegramDailyCard({ summary }: { summary: (typeof telegramDailySummaries)[number] }) {
  const headingId = useId();
  const { date, messageCount, participantCount, paragraphs } = summary;

  return (
    <article className="telegram-summary-day" aria-labelledby={headingId}>
      <header className="telegram-summary-meta">
        <h3 id={headingId}><time dateTime={date}>{formatBriefingDate(date)}</time></h3>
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
      <div className="telegram-summary-text">
        {paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      </div>
    </article>
  );
}

export function LatestTelegramSummary() {
  const latest = summaries[0];
  if (!latest) return null;

  return (
    <section className="telegram-summary today-telegram" aria-labelledby="today-telegram-title">
      <header className="today-events-heading">
        <h2 id="today-telegram-title">Telegram</h2>
      </header>
      <TelegramDailyCard summary={latest} />
    </section>
  );
}

export function TelegramSummary({ onViewAll }: { onViewAll: () => void }) {
  return (
    <section className="telegram-summary" aria-labelledby="telegram-summary-title">
      <header className="telegram-summary-header">
        <h2 id="telegram-summary-title">Telegram Discussion Summary</h2>
        <button className="all-sources" type="button" aria-label="View all sources" onClick={onViewAll}>
          View all
        </button>
      </header>

      <ol className="telegram-summary-days" role="list">
        {summaries.map((summary) => (
          <li key={summary.date}>
            <TelegramDailyCard summary={summary} />
          </li>
        ))}
      </ol>
      <p className="telegram-summary-scope">
        Counts include text and media from the four imports. The statistics and summaries exclude messages from identified bots and Telegram service events. Each sender account is counted once per UTC day across the four chats.
      </p>
    </section>
  );
}
