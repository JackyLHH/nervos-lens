import type { editionFigures } from "../lib/edition";
import { previousMarketDay } from "../lib/market-change";

type Figure = ReturnType<typeof editionFigures>[number];

export function MarketFigure({ day, figure, newTab, comparisonDay = previousMarketDay(day) }: {
  day: string; figure: Figure; newTab?: boolean; comparisonDay?: string;
}) {
  const { label, value, source, description, change } = figure;
  const comparison = !change ? "Change unavailable"
    : change.direction === "flat" ? "Unchanged from " + comparisonDay
    : `${change.direction === "up" ? "Up" : "Down"} ${change.amount} from ${comparisonDay}`;
  const title = `${description} · ${day} · ${comparison}`;
  return (
    <a href={source} target={newTab ? "_blank" : undefined} rel="noopener noreferrer"
      title={title} aria-label={`${label} ${value}, ${title}`}>
      <span>{label}</span>{" "}<strong>{value}</strong>{" "}
      {value !== "—" && <small className="market-change" data-direction={change?.direction}>
        {change && change.direction !== "flat" && (
          <svg aria-hidden="true" viewBox="0 0 10 9" fill="currentColor">
            <path d={change.direction === "up" ? "M5 0 10 9H0Z" : "M5 9 0 0H10Z"} />
          </svg>
        )}
        {change?.amount ?? "—"}
      </small>}
    </a>
  );
}
