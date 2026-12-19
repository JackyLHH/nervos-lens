import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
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
  if (!to && history.state?.fromAnalysis) {
    history.back();
    return;
  }
  // Remember the exact entry point, even if the overview is taller than
  // the report or browser scroll restoration runs before React renders it.
  history.replaceState({ fromAnalysis: history.state?.fromAnalysis, reader: { origin, y: scrollY } }, "", location.href);
  history.pushState({ fromAnalysis: !from && !!to }, "", href);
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

export function ReportNav({ report }: { report: Report | null }) {
  const params = useSearchParams();
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const saved = history.state?.reader;
    const frame = requestAnimationFrame(() => {
      const page = nav.current?.closest(".analysis");
      const origin = saved?.origin && page?.querySelector<HTMLElement>('[data-origin="' + CSS.escape(saved.origin) + '"]');
      const heading = page?.querySelector("h1");
      if (origin || report) (origin || heading)?.focus({ preventScroll: true });
      if (saved || report) window.scrollTo({ top: saved?.y ?? 0, behavior: "instant" });
      if (origin && (origin.getBoundingClientRect().bottom < 0 || origin.getBoundingClientRect().top > innerHeight)) {
        origin.scrollIntoView({ block: "center" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [report]);
  return <nav className="report-nav" ref={nav} aria-label="Analysis reports">
    {report ? <a data-origin="overview" href={analysisHref(params, null)} onClick={navigate}>← Analysis</a>
      : <span>Full reports</span>}
    {(Object.keys(reports) as Report[]).map(id => report === id
      ? <span key={id} aria-current="page">{reports[id]}</span>
      : <a key={id} href={analysisHref(params, id)} data-origin={"nav-" + id} onClick={navigate}>{reports[id]}</a>)}
    {report && <select className="report-switch" data-origin="switch" aria-label="Switch report" value=""
      onChange={e => openReport(analysisHref(params, readReport(e.currentTarget.value)), "switch")}>
      <option value="" disabled>Switch report</option>
      {Object.entries(reports).filter(([id]) => id !== report).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
    </select>}
  </nav>;
}

export function ReportTools({ placeholder, count, total, noun, active, onReset, children }: {
  placeholder: string; count: number; total: number; noun: string;
  active: boolean; onReset: () => void; children: ReactNode;
}) {
  const { get, set } = useAnalysisControls();
  const query = get("q");
  const input = useRef<HTMLInputElement>(null);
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
        <input type="search" ref={input} defaultValue={query} aria-label={placeholder} placeholder={placeholder}
          onChange={e => set({ q: e.currentTarget.value })} />
      </label>
      {children}
    </div>
    <div className="report-count" data-stuck={scrolled}>
      <span role="status">{count.toLocaleString("en-US")} of {total.toLocaleString("en-US")} {unit}</span>
      {scrolled ? <button type="button" onClick={() => {
        document.querySelector<HTMLElement>(".analysis-header h1")?.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: "instant" });
      }}>↑ Filters</button> : (active || query) && <button type="button" onClick={() => {
        if (input.current) input.current.value = "";
        onReset();
        input.current?.focus();
      }}>Reset filters</button>}
    </div>
  </div>;
}
