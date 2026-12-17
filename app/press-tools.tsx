"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { EditionFiles } from "../lib/edition";
import { siteOrigin, vercelOrigin } from "../lib/site-origins";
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

function ToolIcon({ name }: { name: "share" | "download" | "close" }) {
  return (
    <svg viewBox="0 0 24 24" height="20" width="20" fill="none" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === "share" ? (
        <><circle cx="18" cy="5" r="3" /><circle cx="18" cy="19" r="3" /><circle cx="5" cy="12" r="3" />
          <path d="m7.65 10.6 7.7-4.2M7.65 13.4l7.7 4.2" /></>
      ) : name === "download" ? (
        <path d="M12 2.5v12m-5-5 5 5 5-5M3 15v5.5h18V15" />
      ) : <path d="M5 5l14 14M19 5 5 19" />}
    </svg>
  );
}

function ShareEdition({ files }: { files: EditionFiles }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const download = useRef<HTMLAnchorElement>(null);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [opened, setOpened] = useState(false);
  const day = formatBriefingDate(files.day);
  const title = "Nervos Today · " + day;
  const filename = files.name + ".jpg";
  const origin = opened && window.location.origin === siteOrigin ? siteOrigin : vercelOrigin;
  const x = "https://x.com/intent/tweet?" + new URLSearchParams({ text: title, url: origin + files.permalink });

  function openComposer() {
    // X web intents cannot attach files. Avoid a second download if the
    // reader already saved this image while the dialog was open.
    if (!downloadStarted) download.current?.click();
  }

  return (
    <>
      <button type="button" aria-label="Share edition" title="Share edition" aria-haspopup="dialog"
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
        title={larger ? "Use standard text" : "Enlarge text"} aria-label="Enlarge text" aria-pressed={larger}>
        Aa
      </button>
      {files && <>
        <a className="pdf-tool" download={files.name + ".pdf"} href={files.pdf} title="Download PDF" aria-label="Download PDF">
          <ToolIcon name="download" />
        </a>
        <ShareEdition files={files} key={files.jpg} />
      </>}
    </div>
  );
}
