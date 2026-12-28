import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "./analysis-help.css";

export function AnalysisHelp({ label, children, href }: {
  label: string; children: ReactNode; href?: string;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);

  function close() {
    pinned.current = false;
    setOpen(false);
  }

  useLayoutEffect(() => {
    const anchor = button.current, tip = panel.current;
    if (!open || !anchor || !tip) return;
    // The top layer escapes chart clipping while preserving the link's tab order.
    tip.showPopover?.();
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const { width, height } = tip.getBoundingClientRect();
      const { clientWidth: w, clientHeight: h } = document.documentElement;
      if (rect.bottom < 0 || rect.top > h || rect.right < 0 || rect.left > w) return close();
      const x = rect.left + (rect.width - width) / 2;
      const above = h - rect.bottom < height + 8 && rect.top > h - rect.bottom;
      const y = above ? rect.top - height : rect.bottom;
      tip.style.left = Math.max(8, Math.min(x, w - width - 8)) + "px";
      tip.style.top = Math.max(8, Math.min(y, h - height - 8)) + "px";
    };
    const outside = (event: Event) => {
      if (!anchor.parentElement?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (tip.contains(document.activeElement)) anchor.focus({ preventScroll: true });
      close();
    };
    position();
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    document.addEventListener("beforetoggle", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
      document.removeEventListener("beforetoggle", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return <span className="analysis-help"
    onPointerEnter={e => { if (e.pointerType === "mouse") setOpen(true); }}
    onPointerLeave={e => {
      if (e.pointerType === "mouse" && !pinned.current && !panel.current?.contains(document.activeElement)) close();
    }}>
    <button ref={button} type="button" aria-label={label} aria-expanded={open}
      aria-describedby={open ? id : undefined}
      onFocus={e => { if (e.currentTarget.matches(":focus-visible")) setOpen(true); }}
      onClick={() => {
        if (pinned.current) close();
        else { pinned.current = true; setOpen(true); }
      }}>
      <span aria-hidden="true">?</span>
    </button>
    {open && <span ref={panel} popover="manual" className="analysis-help-panel">
      <span className="analysis-help-body">
        <span id={id} role={href ? "note" : "tooltip"}>{children}</span>
        {href && <a href={href}>Methodology <span aria-hidden="true">↗</span></a>}
      </span>
    </span>}
  </span>;
}
