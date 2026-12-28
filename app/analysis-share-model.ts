import type { AnalysisDay } from "../lib/analysis";
import type { PulseMonth } from "../lib/developer-activity";

export const shareTitles = {
  overview: "Analysis",
  activity: "Discussion Activity",
  snapshot: "Community Mood & Hot Topics",
  projects: "Project Spotlight",
  developers: "Developer Momentum",
  price: "Price & Sentiment",
} as const;

export type ShareTarget = keyof typeof shareTitles;
type Story = { title: string; date: string };

export type SharePanels = {
  activity: {
    dates: string[]; selected: string; partial: boolean; estimated: boolean;
    series: { id: string; name: string; color: string; values: (number | null)[]; partial: boolean }[];
  };
  snapshot: AnalysisDay;
  trend: { days: AnalysisDay[]; selected: string };
  coverage: {
    categories: { name: string; count: number; color: string }[];
    editions: number; start: string; end: string; selected?: string; timeline: (number[] | null)[];
  };
  telegram: {
    rows: { date: string; messages: number | null; people: number | null }[];
    selected: string; partial: boolean;
  };
  projects: { rows: { name: string; total: number; daily: number[]; sources: string }[]; partial: boolean; days: number };
  developers: { month: PulseMonth | null; asOf: string };
  forum: { totals: string[]; items: (Story & { author: string })[]; filter: string; choice: string; partial: boolean };
  watch: { items: (Story & { status: string })[]; filter: string; choice: string };
  price: { rows: { date: string; close: number | null; balance: number | null; partial: boolean }[]; selected: string };
};

export type ShareSnapshot = {
  start: string; end: string; selected: string; target: ShareTarget; panels: Partial<SharePanels>;
};
