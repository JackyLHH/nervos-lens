"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocalTimeFormatter } from "../local-time";

type ImportRecord = {
  id: string;
  chatName: string;
  messageCount: number;
  skippedCount: number;
  firstMessageAt: string | null;
  lastMessageAt: string | null;
  uploadedAt: string;
};

type UploadResult = { import: ImportRecord; duplicate: boolean };

const sessionEndpoint = "/api/admin/session";
const importsEndpoint = "/api/admin/telegram-imports";
const uploadLimit = 4 * 1024 * 1024;
const numberFormat = new Intl.NumberFormat("en-US");
const fileSizeFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const timeOptions: Intl.DateTimeFormatOptions = {
  year: "numeric", month: "short", day: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};

async function parseResponse<T>(response: Response, fallback: string): Promise<T> {
  const data: unknown = await response.json().catch(() => null);
  if (response.ok && data && typeof data === "object") return data as T;

  const error = data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : fallback;
  throw new Error(error || fallback);
}

function displayError(error: unknown, fallback: string): string {
  return error instanceof Error && !(error instanceof TypeError) ? error.message : fallback;
}

async function updateSession(method: "POST" | "DELETE", password?: string) {
  const signingIn = method === "POST";
  const response = await fetch(sessionEndpoint, {
    method,
    ...(signingIn && { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) }),
  });
  const fallback = signingIn ? "Could not sign in. Try again." : "Could not sign out. Try again.";
  const result = await parseResponse<{ ok: true }>(response, fallback);
  if (result.ok !== true) throw new Error(fallback);
  window.location.reload();
}

export function AdminSignIn() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const password = new FormData(event.currentTarget).get("password");
    if (typeof password !== "string" || !password) return;
    setError(null);
    setPending(true);
    try {
      await updateSession("POST", password);
    } catch (error) {
      setError(displayError(error, "Could not sign in. Check your connection and try again."));
      setPending(false);
    }
  }

  return (
    <section className="admin-card admin-signin" aria-labelledby="admin-signin-title">
      <h1 id="admin-signin-title">Sign in</h1>
      <p>Enter your admin access key to view analytics and manage Telegram imports.</p>
      <form method="post" className="admin-form" onSubmit={signIn}>
        <label htmlFor="admin-password">Admin access key</label>
        <input id="admin-password" name="password" type="password" autoComplete="current-password" required disabled={pending} />
        {error && <p className="admin-feedback admin-feedback-error" role="alert">{error}</p>}
        <button className="admin-primary" type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
      </form>
    </section>
  );
}

export function AdminSignOut() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await updateSession("DELETE");
    } catch (error) {
      setError(displayError(error, "Could not sign out. Try again."));
      setPending(false);
    }
  }

  return (
    <div className="admin-signout">
      <button type="button" className="admin-secondary" onClick={signOut} disabled={pending}>{pending ? "Signing out…" : "Sign out"}</button>
      {error && <p className="admin-signout-error" role="alert">{error}</p>}
    </div>
  );
}

function Time({ value, timeFormat }: { value: string; timeFormat: Intl.DateTimeFormat }) {
  const instant = Date.parse(value);
  return Number.isFinite(instant) ? <time dateTime={value}>{timeFormat.format(instant)}</time> : <>Unavailable</>;
}

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${fileSizeFormat.format(bytes / 1024)} KiB`;
  return `${fileSizeFormat.format(bytes / (1024 * 1024))} MiB`;
}

export function TelegramImport() {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [imports, setImports] = useState<ImportRecord[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [reloadHistory, setReloadHistory] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const timeFormat = useLocalTimeFormatter(timeOptions);

  useEffect(() => {
    const controller = new AbortController();
    const fallback = "Could not load recent imports. Try again.";

    async function loadImports() {
      try {
        const response = await fetch(importsEndpoint, { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          window.location.reload();
          return;
        }
        const data = await parseResponse<{ imports: ImportRecord[] }>(response, fallback);
        if (!Array.isArray(data.imports)) throw new Error(fallback);
        if (!controller.signal.aborted) setImports(data.imports);
      } catch (error) {
        if (!controller.signal.aborted) setHistoryError(displayError(error, fallback));
      }
    }

    void loadImports();
    return () => controller.abort();
  }, [reloadHistory]);

  function refreshHistory() {
    setHistoryError(null);
    setReloadHistory((count) => count + 1);
  }

  function selectFile(input: HTMLInputElement) {
    const selected = input.files?.[0] ?? null;
    setResult(null);
    setUploadError(null);
    setFile(null);
    if (!selected) return;

    let error: string | undefined;
    if (!selected.name.toLowerCase().endsWith(".json")) error = "Choose a .json file from Telegram Desktop.";
    else if (selected.size === 0) error = "The selected file is empty.";
    else if (selected.size > uploadLimit) error = "This file exceeds 4 MiB. Export a smaller date range and try again.";

    if (error) {
      input.value = "";
      setUploadError(error);
      return;
    }
    setFile(selected);
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || uploading) return;
    const fallback = "Could not upload the export. Try again.";
    setUploading(true);
    setUploadError(null);
    setResult(null);
    try {
      const response = await fetch(importsEndpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: file,
      });
      if (response.status === 401) {
        window.location.reload();
        return;
      }
      const data = await parseResponse<UploadResult>(response, fallback);
      if (!data.import?.id) throw new Error(fallback);
      setResult(data);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      refreshHistory();
    } catch (error) {
      setUploadError(displayError(error, fallback));
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <div className="admin-intake">
        <section className="admin-card admin-upload" aria-labelledby="admin-upload-title">
          <h2 id="admin-upload-title">Upload a chat export</h2>
          <p id="admin-file-help">Select a Telegram Desktop JSON export, up to 4 MiB.</p>
          <form method="post" className="admin-form" onSubmit={upload}>
            <label htmlFor="admin-import-file">JSON file</label>
            <input id="admin-import-file" type="file" accept=".json,application/json" aria-describedby="admin-file-help"
              ref={inputRef} onChange={(event) => selectFile(event.currentTarget)} disabled={uploading} />
            {file && <p className="admin-file-size">{fileSize(file.size)} selected</p>}
            {uploadError && <p className="admin-feedback admin-feedback-error" role="alert">{uploadError}</p>}
            <button className="admin-primary" type="submit" disabled={!file || uploading}>{uploading ? "Uploading…" : "Upload export"}</button>
          </form>
          {result && (
            <div className="admin-feedback admin-feedback-success" role="status">
              <strong>{result.duplicate ? "Already imported" : result.import.messageCount === 0 ? "No text messages found" : "Import complete"}</strong>
              <p>{result.import.chatName} · {numberFormat.format(result.import.messageCount)} {result.import.messageCount === 1 ? "message" : "messages"}</p>
            </div>
          )}
        </section>
        <aside className="admin-card admin-export-guide" aria-labelledby="admin-export-title">
          <h2 id="admin-export-title">Export one chat</h2>
          <ol>
            <li>Open the chat in Telegram Desktop.</li>
            <li>Open its menu and choose <strong>Export chat history</strong>.</li>
            <li>Choose <strong>JSON</strong>, set the date range, and export messages without media.</li>
          </ol>
          <p>Exports from public chats may contain only your own messages.</p>
        </aside>
      </div>

      <section className="admin-card admin-imports" aria-labelledby="admin-imports-title">
        <div className="admin-section-heading">
          <h2 id="admin-imports-title">Recent imports</h2>
        </div>
        {historyError && (
          <div className="admin-history-error">
            <p role="alert">{historyError}</p>
            <button className="admin-secondary" type="button" onClick={refreshHistory}>Retry</button>
          </div>
        )}
        {!historyError && imports === null && <p className="admin-history-empty" role="status">Loading imports…</p>}
        {!historyError && imports?.length === 0 && <p className="admin-history-empty">No imports yet.</p>}
        {!!imports?.length && (
          <ul className="admin-import-list" role="list">
            {imports.map((item) => (
              <li key={item.id}>
                <div className="admin-import-identity">
                  <h3>{item.chatName}</h3>
                  <p>{numberFormat.format(item.messageCount)} {item.messageCount === 1 ? "message" : "messages"}
                    {item.skippedCount > 0 && ` · ${numberFormat.format(item.skippedCount)} skipped`}
                  </p>
                </div>
                <dl className="admin-import-details">
                  <div>
                    <dt>First message</dt>
                    <dd>{item.firstMessageAt ? <Time value={item.firstMessageAt} timeFormat={timeFormat} /> : "Unavailable"}</dd>
                  </div>
                  <div>
                    <dt>Last message</dt>
                    <dd>{item.lastMessageAt ? <Time value={item.lastMessageAt} timeFormat={timeFormat} /> : "Unavailable"}</dd>
                  </div>
                  <div>
                    <dt>Imported</dt>
                    <dd><Time value={item.uploadedAt} timeFormat={timeFormat} /></dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
