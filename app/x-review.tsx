"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getExternalUrl, type Topic } from "../lib/briefing";
import "./x-review.css";

type Draft = {
  day: string;
  digest: string;
  receivedAt: string;
  receivedCount: number | null;
  status: "pending" | "reviewed";
  reviewedAt: string | null;
  approvedCount: number | null;
};

type DraftDetail = Draft & { receivedCount: number; posts: Topic[]; selectedPostIds: string[] };
type DraftPage = { drafts: Draft[]; cursor: string | null };
type ReviewReceipt = { day: string; digest: string; reviewedAt: string; approvedCount: number };
type ReadState<T> = { kind: "loading" } | { kind: "ready"; data: T } | { kind: "error"; status: number };

const reviewPath = "/api/grok-x/review";
const signInPath = `/signin-with-chatgpt?return_to=${encodeURIComponent("/?view=x-review")}`;
const timeFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

class ReviewRequestError extends Error {
  constructor(readonly status: number) {
    super(`Review request failed (${status})`);
  }
}

async function reviewRequest<T>(params?: URLSearchParams, options?: RequestInit): Promise<T> {
  const path = params ? `${reviewPath}?${params}` : reviewPath;
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...options });
  if (!response.ok) throw new ReviewRequestError(response.status);
  return response.json();
}

function statusOf(error: unknown) {
  return error instanceof ReviewRequestError ? error.status : 0;
}

function formatTime(value: string | null) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? timeFormat.format(time) : null;
}

function draftKey(draft: Pick<Draft, "day" | "digest">) {
  return `${draft.day}/${draft.digest}`;
}

function labelOf(draft: Draft) {
  if (draft.status === "pending") return "待审核";
  return draft.approvedCount ? `已发布 ${draft.approvedCount} 条` : "已关闭";
}

function ReviewError({ status, onRetry }: { status: number; onRetry?: () => void }) {
  const message = status === 401 ? "登录 ChatGPT 后可查看审核页面。"
    : status === 403 ? "当前账号没有审核权限。"
      : status === 404 ? "这份草稿已不可用。"
        : status === 409 ? "这份草稿已有审核决定，请重新读取。"
          : "暂时无法完成请求，请稍后重试。";

  return (
    <div className="x-review-message is-error" role="alert">
      <p>{message}</p>
      {status === 401 && <a className="x-review-button" href={signInPath}>用 ChatGPT 登录</a>}
      {status !== 401 && status !== 403 && onRetry && (
        <button className="x-review-button" type="button" onClick={onRetry}>重新读取</button>
      )}
    </div>
  );
}

function DraftPanel({ entry, onReviewed, onConflict }: {
  entry: Draft;
  onReviewed: (receipt: ReviewReceipt) => void;
  onConflict: () => void;
}) {
  const [state, setState] = useState<ReadState<DraftDetail>>({ kind: "loading" });
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [reload, setReload] = useState(0);
  const [submitStatus, setSubmitStatus] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const saving = useRef(false);
  const mounted = useRef(false);
  const { day, digest, status } = entry;

  useEffect(() => {
    const controller = new AbortController();
    void reviewRequest<{ draft: DraftDetail }>(new URLSearchParams({ day, digest }), { signal: controller.signal })
      .then(({ draft }) => {
        if (!controller.signal.aborted) setState({ kind: "ready", data: draft });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ kind: "error", status: statusOf(error) });
      });
    return () => controller.abort();
  }, [day, digest, reload, status]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function reloadDraft() {
    setState({ kind: "loading" });
    setSubmitStatus(null);
    setSelected(new Set());
    setReload((value) => value + 1);
  }

  function toggle(postId: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(postId);
      else next.delete(postId);
      return next;
    });
  }

  async function submit(ids: string[]) {
    if (saving.current || state.kind !== "ready" || state.data.status !== "pending") return;
    saving.current = true;
    setSubmitting(true);
    setSubmitStatus(null);

    try {
      const receipt = await reviewRequest<ReviewReceipt>(undefined, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day, digest, selectedPostIds: ids }),
      });
      if (mounted.current) {
        setState({
          kind: "ready",
          data: {
            ...state.data,
            reviewedAt: receipt.reviewedAt,
            approvedCount: receipt.approvedCount,
            status: "reviewed",
            selectedPostIds: ids,
          },
        });
      }
      onReviewed(receipt);
    } catch (error) {
      if (mounted.current) setSubmitStatus(statusOf(error));
    } finally {
      saving.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  if (state.kind === "loading") return <p className="x-review-message" role="status">正在读取草稿。</p>;
  if (state.kind === "error") return <ReviewError status={state.status} onRetry={reloadDraft} />;

  const draft = state.data;
  const pending = draft.status === "pending";
  const approved = new Set(draft.selectedPostIds);
  const reviewedAt = formatTime(draft.reviewedAt);

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected.size > 0) void submit([...selected]);
  }

  return (
    <form className="x-review-draft" onSubmit={publish}>
      <div className="x-review-draft-header">
        <div>
          <h2>{draft.day} 草稿</h2>
          <p>{draft.receivedCount} 条候选帖子{reviewedAt && <> · 审核于 {reviewedAt}</>}</p>
        </div>
        <span className={`x-review-status ${pending ? "is-pending" : ""}`}>{labelOf(draft)}</span>
      </div>

      {pending && draft.posts.length > 0 && (
        <p className="x-review-instructions">打开原帖核对内容，勾选要发布到 X 帖子流的条目。</p>
      )}
      {draft.posts.length > 0 ? (
        <ul className="x-review-posts" aria-label="候选帖子">
          {draft.posts.map((post) => {
            const link = getExternalUrl(post.url);
            const time = formatTime(post.publishedAt);
            const checkboxId = `x-review-${post.id}`;
            return (
              <li className="x-review-post" key={post.id}>
                {pending && (
                  <input id={checkboxId} type="checkbox" checked={selected.has(post.id)} disabled={submitting}
                    onChange={(event) => toggle(post.id, event.target.checked)} />
                )}
                <div className="x-review-post-body">
                  {pending ? <label htmlFor={checkboxId}>{post.title}</label> : <p>{post.title}</p>}
                  <div className="x-review-post-meta">
                    {post.author && <span>@{post.author}</span>}
                    {time && <time dateTime={post.publishedAt}>{time}</time>}
                    {!pending && approved.has(post.id) && <span className="x-review-status">已发布</span>}
                  </div>
                </div>
                {link && <a className="x-review-original" href={link} target="_blank" rel="noopener noreferrer"
                  aria-label={`查看原帖 ${post.title}`}>查看原帖</a>}
              </li>
            );
          })}
        </ul>
      ) : <p className="x-review-message">此草稿没有候选帖子。</p>}

      {submitStatus !== null && <ReviewError status={submitStatus} onRetry={submitStatus === 409 ? onConflict : undefined} />}
      {pending && (
        <div className="x-review-actions" aria-busy={submitting}>
          <output aria-live="polite">已选 {selected.size} 条</output>
          <button className="x-review-button" type="button" onClick={() => void submit([])}
            disabled={submitting || selected.size > 0}>关闭草稿</button>
          <button className="x-review-button is-primary" type="submit" disabled={submitting || selected.size === 0}>
            {submitting ? "正在保存" : "发布选中帖子"}
          </button>
        </div>
      )}
    </form>
  );
}

export function XReview({ onBack, onPublished }: { onBack: () => void; onPublished: () => void }) {
  const [state, setState] = useState<ReadState<DraftPage>>({ kind: "loading" });
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [paging, setPaging] = useState(false);
  const [pagingError, setPagingError] = useState<number | null>(null);
  const pagingRequest = useRef<AbortController | null>(null);
  const detail = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void reviewRequest<DraftPage>(undefined, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setState({ kind: "ready", data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ kind: "error", status: statusOf(error) });
      });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => () => pagingRequest.current?.abort(), []);

  function reloadList() {
    if (pagingRequest.current) return;
    setState({ kind: "loading" });
    setPagingError(null);
    setReload((value) => value + 1);
  }

  async function loadMore(cursor: string) {
    if (pagingRequest.current) return;
    const controller = new AbortController();
    pagingRequest.current = controller;
    setPaging(true);
    setPagingError(null);

    try {
      const data = await reviewRequest<DraftPage>(new URLSearchParams({ cursor }), { signal: controller.signal });
      if (controller.signal.aborted) return;
      setState((current) => {
        if (current.kind !== "ready") return current;
        const known = new Set(current.data.drafts.map(draftKey));
        return { kind: "ready", data: { ...data, drafts: [
          ...current.data.drafts,
          ...data.drafts.filter((draft) => !known.has(draftKey(draft))),
        ] } };
      });
    } catch (error) {
      if (!controller.signal.aborted) setPagingError(statusOf(error));
    } finally {
      pagingRequest.current = null;
      if (!controller.signal.aborted) setPaging(false);
    }
  }

  function updateList(receipt: ReviewReceipt) {
    setState((current) => current.kind === "ready" ? {
      kind: "ready",
      data: { ...current.data, drafts: current.data.drafts.map((draft) =>
        draftKey(draft) === draftKey(receipt) ? { ...draft, ...receipt, status: "reviewed" } : draft,
      ) },
    } : current);
    setNotice(receipt.approvedCount ? `已发布 ${receipt.approvedCount} 条帖子。` : "草稿已关闭。");
    if (receipt.approvedCount > 0) onPublished();
  }

  const drafts = state.kind === "ready" ? [...state.data.drafts].sort((first, second) =>
    Number(first.status === "reviewed") - Number(second.status === "reviewed") ||
    second.day.localeCompare(first.day) || second.receivedAt.localeCompare(first.receivedAt),
  ) : [];
  const active = drafts.find((draft) => draftKey(draft) === activeKey);
  const cursor = state.kind === "ready" ? state.data.cursor : null;

  return (
    <section className="x-review" aria-labelledby="x-review-title">
      <header className="x-review-header">
        <h1 id="x-review-title">X 草稿审核</h1>
        <button className="x-review-button" type="button" onClick={onBack}>返回讨论动态</button>
      </header>
      {notice && <p className="x-review-message is-success" role="status">{notice}</p>}
      {state.kind === "loading" && <p className="x-review-message" role="status">正在读取审核列表。</p>}
      {state.kind === "error" && <ReviewError status={state.status} onRetry={reloadList} />}
      {state.kind === "ready" && (
        <div className="x-review-workspace">
          <aside className="x-review-index" aria-label="草稿列表">
            <div className="x-review-index-heading">
              <h2>草稿</h2>
              <button type="button" className="x-review-text-button" onClick={reloadList} disabled={paging}>刷新列表</button>
            </div>
            <ul className="x-review-drafts">
              {drafts.map((draft) => {
                const key = draftKey(draft);
                const receivedAt = formatTime(draft.receivedAt);
                return (
                  <li key={key}>
                    <button type="button" className="x-review-draft-button" aria-pressed={activeKey === key} onClick={() => {
                      setActiveKey(key);
                      setNotice(null);
                      detail.current?.focus();
                    }}>
                      <span><strong>{draft.day}</strong><span className="x-review-status">{labelOf(draft)}</span></span>
                      {receivedAt && <span className="x-review-received">收到于 {receivedAt}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {pagingError !== null && <ReviewError status={pagingError} />}
            {cursor && <button type="button" className="x-review-button x-review-more" disabled={paging}
              onClick={() => void loadMore(cursor)}>{paging ? "正在读取" : "载入更多草稿"}</button>}
          </aside>
          <div className="x-review-detail" role="region" aria-label="草稿详情" tabIndex={-1} ref={detail}>
            {active ? <DraftPanel key={draftKey(active)} entry={active} onReviewed={updateList} onConflict={reloadList} /> : (
              <p className="x-review-message">{drafts.length ? "选择一份草稿查看候选帖子。" : "暂无草稿。"}</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
