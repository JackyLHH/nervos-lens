import { useSearchParams } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { analysisHref, readReport, reports, type Report } from "../lib/analysis-navigation";
import "./analysis-navigation.css";

export function useAnalysisControls() {
  const params = useSearchParams();
  function set(changes: Record<string, string>) {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (url.href !== window.location.href) {
      window.history.replaceState({ fromAnalysis: history.state?.fromAnalysis }, "", url);
    }
  }
  return { get: (key: string) => params.get(key) ?? "", set, report: readReport(params.get("report")) };
}

function navigate(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
  event.preventDefault();
  openReport(event.currentTarget.href, event.currentTarget.dataset.origin);
}

function openReport(href: string, origin?: string) {
  const from = readReport(new URLSearchParams(location.search).get("report"));
  const to = readReport(new URL(href, location.origin).searchParams.get("report"));
  // Keep browser Back working between reports, while “Analysis overview” goes
  // straight back to the original chart, scroll position and filters.
  const depth = Number(history.state?.fromAnalysis ?? 0);
  if (!to && depth > 0) {
    history.go(-depth);
    return;
  }
  // Remember the exact entry point, even if the overview is taller than
  // the report or browser scroll restoration runs before React renders it.
  history.replaceState({ fromAnalysis: history.state?.fromAnalysis, reader: { origin, y: scrollY } }, "", location.href);
  history.pushState({ fromAnalysis: to && (!from || depth) ? depth + 1 : 0 }, "", href);
}

export function ReportLink({ report, metric, children }: {
  report: Report; metric?: "mood" | "telegram" | "coverage"; children: ReactNode;
}) {
  const params = useSearchParams();
  const href = analysisHref(params, report) + (metric ? "&metric=" + metric : "");
  return <a className="report-link" data-origin={metric ? report + "-" + metric : report} href={href} onClick={navigate}>
    {children} <span aria-hidden="true">→</span>
  </a>;
}

function ReportTitle({ id }: { id: Report }) {
  const icon = {
    projects: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    forum: "M3 4h18v13H10l-5 4v-4H3z M7 9h10 M7 12.5h6",
    watch: "M2 12Q12 -3 22 12Q12 27 2 12z M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
    daily: "M3 4h18v16H3z M3 9h18 M3 14.5h18 M9 9v11 M15 9v11",
  }[id];
  return <>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
      <path d={icon} />
    </svg>
    {reports[id]}
  </>;
}

export function ReportNav({ report }: { report: Report | null }) {
  const params = useSearchParams();
  const nav = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const el = menu.current;
      if (el?.open && !el.contains(event.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  useLayoutEffect(() => {
    if (menu.current) menu.current.open = false;
    const saved = history.state?.reader;
    const frame = requestAnimationFrame(() => {
      const page = nav.current?.closest(".analysis");
      const originKey = saved?.origin?.startsWith("nav-") || saved?.origin === "overview" ? "reports" : saved?.origin;
      const origin = originKey && page?.querySelector<HTMLElement>('[data-origin="' + CSS.escape(originKey) + '"]');
      const heading = page?.querySelector("h1");
      if (origin || report) (origin || heading)?.focus({ preventScroll: true });
      if (saved || report) window.scrollTo({ top: saved?.y ?? 0, behavior: "instant" });
      if (origin && (origin.getBoundingClientRect().bottom < 0 || origin.getBoundingClientRect().top > innerHeight)) {
        origin.scrollIntoView({ block: "center" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [report]);
  const links = (Object.keys(reports) as Report[]).map(id => report === id
    ? <span key={id} aria-current="page"><ReportTitle id={id} /></span>
    : <a key={id} href={analysisHref(params, id)} data-origin={"nav-" + id} onClick={navigate}><ReportTitle id={id} /></a>);
  return <nav className="report-picker" ref={nav} aria-label="Analysis reports">
    <details ref={menu} onKeyDown={event => {
      if (event.key === "Escape") {
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }
    }} onBlur={({ currentTarget, relatedTarget }) => {
      // WebKit can focus the enclosing <main tabIndex={-1}> between pointerdown
      // and click on a link. Keep it mounted until the click reaches the link.
      if (!(relatedTarget instanceof Node) || currentTarget.contains(relatedTarget) || relatedTarget.contains(currentTarget)) return;
      currentTarget.open = false;
    }}>
      <summary data-origin="reports">
        <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2 3h16v14H2zM2 8h16M2 12.5h16M8 8v9" />
        </svg>
        Full reports <span aria-hidden="true" />
      </summary>
      <div>
        {links}
        {report && <a data-origin="overview" href={analysisHref(params, null)} onClick={navigate}>
          <span aria-hidden="true">←</span> Analysis overview
        </a>}
      </div>
    </details>
  </nav>;
}

export function ReportTools({ placeholder, searchLabel, count, total, noun, active, onReset, children, note, toggleLabel = "Filters" }: {
  placeholder: string; searchLabel?: string; count: number; total: number; noun: string;
  active: boolean; onReset: () => void; children: ReactNode; note?: ReactNode; toggleLabel?: string;
}) {
  const { get, set } = useAnalysisControls();
  const query = get("q");
  const input = useRef<HTMLInputElement>(null);
  const filtersId = useId();
  const [showFilters, toggleFilters] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!input.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setScrolled(entry.boundingClientRect.bottom <= 0));
    observer.observe(input.current);
    return () => observer.disconnect();
  }, []);
  const unit = total !== 1 ? noun : noun === "replies" ? "reply" : noun.slice(0, -1);
  useLayoutEffect(() => {
    if (input.current && document.activeElement !== input.current) input.current.value = query;
  }, [query]);
  return <div className="report-tools">
    <div className="report-filters">
      <label>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
        </svg>
        <input type="search" ref={input} defaultValue={query} aria-label={searchLabel ?? placeholder} placeholder={placeholder}
          onChange={e => set({ q: e.currentTarget.value })} />
      </label>
      <button className="report-filter-toggle" type="button" aria-controls={filtersId} aria-expanded={showFilters}
        onClick={() => toggleFilters(!showFilters)}>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M1 6h4m4 0h10M1 14h10m4 0h4"/><circle cx="7" cy="6" r="2"/><circle cx="13" cy="14" r="2"/>
        </svg>
        {toggleLabel}
      </button>
      <div id={filtersId} className="report-options" data-shown={showFilters}>{children}</div>
    </div>
    <div className="report-count" data-stuck={scrolled} data-active={!!(active || query)}>
      <span role="status">
        {count.toLocaleString("en-US")}{count !== total && " of " + total.toLocaleString("en-US")} <span className="count-detail">{unit}</span>
      </span>
      {!scrolled && note}
      {scrolled ? <button type="button" onClick={() => {
        document.querySelector<HTMLElement>(".analysis-header h1")?.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: "instant" });
      }}>↑ Filters</button> : (active || query) && <button type="button" onClick={() => {
        if (input.current) input.current.value = "";
        onReset();
        input.current?.focus();
      }}>Reset<span className="count-detail"> filters</span></button>}
    </div>
  </div>;
}
