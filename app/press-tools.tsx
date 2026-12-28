"use client";

import Image from "next/image";
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { EditionFiles } from "../lib/edition";
import { siteOrigin } from "../lib/site-origins";
import { PlatformIcon } from "./source-stats";
import "./press-tools.css";

export function LensMark() {
  return (
    <svg className="lens-mark" width="32" height="32" viewBox="0 0 36 36" aria-hidden="true">
      {Array.from({ length: 6 }, (_, index) => (
        <path key={index} transform={`rotate(${index * 60} 18 18)`}
          d="M2.2 11.74A17 17 0 0 1 14.1 1.45L20.04 11.74Z"
          fill={index === 1 ? "var(--accent)" : "currentColor"} />
      ))}
    </svg>
  );
}

export function ToolIcon({ name }: { name: "share" | "download" | "print" | "close" }) {
  return (
    <svg viewBox="0 0 24 24" height="20" width="20" fill="none" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === "share" ? (
        <><circle cx="18" cy="5" r="3" /><circle cx="18" cy="19" r="3" /><circle cx="5" cy="12" r="3" />
          <path d="m7.65 10.6 7.7-4.2M7.65 13.4l7.7 4.2" /></>
      ) : name === "download" ? (
        <path d="M12 2.5v12m-5-5 5 5 5-5M3 15v5.5h18V15" />
      ) : name === "print" ? (
        <path d="M6 8V3h12v5M6 17H3a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-3M6 14h12v7H6zM18 11h.5" />
      ) : <path d="M5 5l14 14M19 5 5 19" />}
    </svg>
  );
}

export function DownloadEdition({ files, showLabel = false }: { files: EditionFiles; showLabel?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const formats = [
    { id: "markdown", label: "Markdown", detail: "Editable text and links", ext: "md", href: files.markdown },
    { id: "jpg", label: "JPG", detail: "High-resolution image", ext: "jpg", href: files.jpg },
    { id: "pdf", label: "PDF", detail: "Single-page A4 newspaper", ext: "pdf", href: files.pdf },
  ];
  return (
    <>
      <button type="button" className={showLabel ? "digest-download" : undefined}
        aria-label={showLabel ? undefined : "Download edition"} aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}>
        {showLabel && "Download"}
        <ToolIcon name="download" />
      </button>
      <dialog className="edition-dialog download-dialog" ref={dialog} aria-labelledby={headingId}
        onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
        <section className="download-sheet">
          <button className="share-dismiss" type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
            <ToolIcon name="close" />
          </button>
          <p className="share-dateline">{files.label ?? "Nervos Today · " + formatBriefingDate(files.day)}</p>
          <h2 id={headingId}>Download this edition</h2>
          {formats.map(({ id, label, detail, ext, href }) => (
            <a key={id} className="download-format" data-download={id} href={href} download={files.name + "." + ext}
              aria-label={"Download " + label} onClick={() => dialog.current?.close()}>
              <strong>{label}</strong>
              <span>{detail}</span>
              <ToolIcon name="download" />
            </a>
          ))}
        </section>
      </dialog>
    </>
  );
}

function PrintEdition({ files }: { files: EditionFiles }) {
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const error = useRef<HTMLDialogElement>(null);
  const loading = status === "loading";
  function print() {
    if (status === "ready") window.print();
    else setStatus("loading");
  }

  return (
    <>
      <button type="button" className="print-tool" aria-label={loading ? "Preparing print…" : "Print edition"}
        aria-busy={loading} disabled={loading} onClick={print}>
        <ToolIcon name="print" />
      </button>
      {(loading || status === "ready") && createPortal(
        <Image className="edition-print" alt="" src={files.print} width={702} height={1027} unoptimized loading="eager"
          onLoad={event => {
            if (!event.currentTarget.isConnected) return;
            setStatus("ready");
            window.print();
          }}
          onError={() => { setStatus("error"); error.current?.showModal(); }} />,
        document.body,
      )}
      <dialog className="edition-dialog download-dialog" ref={error} aria-labelledby="print-error"
        onClick={event => { if (event.target === event.currentTarget) error.current?.close(); }}>
        <section className="download-sheet">
          <button className="share-dismiss" type="button" aria-label="Close" onClick={() => error.current?.close()}>
            <ToolIcon name="close" />
          </button>
          <h2 id="print-error">Print view unavailable</h2>
          <p>Open the single-page PDF to print this edition.</p>
          <a className="share-action" href={files.pdf} target="_blank" rel="noopener noreferrer"
            onClick={() => error.current?.close()}>Open PDF</a>
        </section>
      </dialog>
    </>
  );
}

function ShareEdition({ files }: { files: EditionFiles }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const download = useRef<HTMLAnchorElement>(null);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [opened, setOpened] = useState(false);
  const day = formatBriefingDate(files.day);
  const title = files.label ?? "Nervos Today · " + day;
  const filename = files.name + ".jpg";
  const x = "https://x.com/intent/tweet?" + new URLSearchParams({ text: title, url: siteOrigin + files.permalink });

  function openComposer() {
    // X web intents cannot attach files. Avoid a second download if the
    // reader already saved this image while the dialog was open.
    if (!downloadStarted) download.current?.click();
  }

  return (
    <>
      <button type="button" aria-label="Share edition" aria-haspopup="dialog"
        onClick={() => { setOpened(true); dialog.current?.showModal(); }}>
        <ToolIcon name="share" />
      </button>
      <dialog className="edition-dialog" ref={dialog} aria-labelledby="share-heading"
        onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
        onClose={() => { setOpened(false); setDownloadStarted(false); setFailed(false); }}>
        {opened && (
          <section className="share-sheet">
            <button className="share-dismiss" type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
              <ToolIcon name="close" />
            </button>
            <div className="share-thumbnail">
              {failed ? <p role="alert">Image unavailable. Close this window and try again.</p> :
                <a target="_blank" rel="noopener noreferrer" href={files.jpg} aria-label="Open full-size JPG">
                  <Image src={files.jpg} alt={title} width={280} height={380} unoptimized loading="eager"
                    onError={() => setFailed(true)} />
                </a>}
            </div>
            <div className="share-options">
              <p className="share-dateline">{title}</p>
              <h2 id="share-heading">Share this edition</h2>
              <a className="share-pdf" href={files.pdf} target="_blank" rel="noopener noreferrer">Open PDF ↗</a>
              {!failed && (
                <>
                  <a className="share-action share-download" ref={download} href={files.jpg} download={filename}
                    onClick={() => setDownloadStarted(true)}>
                    <ToolIcon name="download" /> Download JPG
                  </a>
                  <a className="share-action share-x" href={x} target="_blank" rel="noopener noreferrer"
                    onClick={openComposer} aria-describedby="share-help">
                    <PlatformIcon source="x" /> Post on X
                  </a>
                  <p className="share-help" id="share-help" role="status">
                    {downloadStarted
                      ? "Attach the downloaded JPG to your X draft before posting."
                      : "Post on X downloads the JPG and opens a draft. Attach the image before posting."}
                  </p>
                </>
              )}
            </div>
          </section>
        )}
      </dialog>
    </>
  );
}

export function ReadingTools({ files }: { files: EditionFiles | null }) {
  const [larger, setLarger] = useState(false);
  return (
    <div className="reading-tools" role="group" aria-label="Reading tools">
      <button type="button" className="type-switch" onClick={() => setLarger(value => !value)}
        aria-label={larger ? "Use standard text" : "Enlarge text"} aria-pressed={larger}>
        Aa
      </button>
      {files && <>
        <DownloadEdition files={files} key={files.markdown} />
        {files.home && <PrintEdition files={files} key={files.print} />}
        <ShareEdition files={files} key={files.jpg} />
      </>}
    </div>
  );
}
