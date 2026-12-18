// Private evidence for the local Codex job. Never include this intermediate file in a publication.
import { createHmac, randomBytes } from 'node:crypto';
import { lstat, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { redditDiscussionUrl } from '../lib/discussion-summary-sources.ts';
import { siteOrigin } from '../lib/site-origins.ts';

const dayMs = 86_400_000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const timestamp = (s) => typeof s === 'string' && /(?:Z|[+-]\d\d:?\d\d)$/.test(s) ? Date.parse(s) : NaN;
const clean = (s) => typeof s === 'string' ? s.trim() : '';
const maxBytes = 8 * 1024 * 1024;

function range(end, prior, now) {
  const last = Date.parse(end + 'T00:00:00Z');
  if (!Number.isFinite(last) || isoDay(last) !== end || last + dayMs > now) {
    throw new Error('--end must name a completed UTC day (YYYY-MM-DD), inclusive.');
  }
  return { start: last - (prior ? 13 : 6) * dayMs, stop: last + dayMs };
}

function when(ms, window) {
  return ms >= window.start && ms < window.stop
    ? { day: isoDay(ms), publishedAt: new Date(ms).toISOString() } : null;
}

function plain(value) {
  if (!Array.isArray(value)) return clean(value);
  return value.map((v) => typeof v === 'string' ? v : typeof v?.text === 'string' ? v.text : '').join('').trim();
}

function automated(message, text) {
  return Boolean(message.from_is_bot || message.via_bot || message.is_bot || message.bot_id)
    || /^Nervos\s+Lens\s+test$/i.test(text)
    || /(?:bot\b|机器人|群验证|Shieldy|Group Help|Miss Rose|Combot|Safeguard|Captcha|Join.?Guard)/i.test(clean(message.from))
    || /kindly move price\/trading discussion|if you receive a DM it is scam|to know more about the supply & issuance of \$CKB/i.test(text)
    || /(?:verify (?:you(?: are|'re)|that you|your identity)|prove you are human|click.*(?:verify|captcha)|will never (?:contact|message|dm) you first|^⚠.*(?:scam|诈骗)|请.*(?:完成|点击|进行).{0,8}验证|入群验证|谨防诈骗|管理员.{0,5}不会主动私聊)/i.test(text);
}

// The same sender keeps one pseudonym across groups and days *within this run*.
function telegramRecords(chats, window, key = randomBytes(32)) {
  const hash = (value) => createHmac('sha256', key).update(value).digest('hex').slice(0, 24);
  const items = new Map();
  for (const chat of chats) {
    if (!Number.isSafeInteger(chat?.id) || !chat.id || !Array.isArray(chat.messages)
      || !['private_group', 'public_supergroup', 'private_supergroup', 'public_channel', 'private_channel'].includes(chat.type)) {
      throw new Error('Expected a single authorized Telegram Desktop group export per --telegram file.');
    }
    for (const m of chat.messages) {
      if (m?.type !== 'message' || !Number.isSafeInteger(m.id) || m.id <= 0) continue;
      const ms = /^\d{1,12}$/.test(String(m.date_unixtime)) ? Number(m.date_unixtime) * 1000 : timestamp(m.date);
      const time = when(ms, window);
      if (!time) continue;
      const text = plain(m.text) || plain(m.text_entities);
      if (automated(m, text) || !(text || m.photo || m.file || m.media_type || m.poll || m.location_information)) continue;
      const id = 'telegram:' + hash('message:' + chat.id + ':' + m.id);
      if (!text && items.has(id)) continue;
      const author = m.from_id ? hash('author:' + m.from_id) : undefined;
      const replyTo = m.reply_to_message_id ? 'telegram:' + hash('message:' + chat.id + ':' + m.reply_to_message_id) : undefined;
      items.set(id, { id, source: 'telegram', ...time, author, replyTo, text });
    }
  }
  return [...items.values()].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
}

export function telegramItems(chats, window, key) {
  return telegramRecords(chats, window, key).filter(item => item.text);
}

// The public day card counts media. Only available text can inform the analysis.
export function telegramDayCounts(chats, end, now = Date.now()) {
  const { stop } = range(end, false, now);
  const records = telegramRecords(chats, { start: stop - dayMs, stop });
  return {
    date: end,
    messageCount: records.length,
    participantCount: new Set(records.map(item => item.author).filter(Boolean)).size,
    textCount: records.filter(item => item.text).length,
    missingSenderCount: records.filter(item => !item.author).length,
  };
}

async function readChat(path) {
  const file = await lstat(path);
  if (!file.isFile() || file.size > maxBytes) throw new Error('Expected one Telegram Desktop JSON file up to 8 MiB.');
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new Error('Cannot read authorized Telegram export.');
  }
}

// Optionally project post_id and json_extract(payload, '$.analysis') AS analysis
// from the existing private Grok store. Never expose the labels in the public feed.
function xAnalysis(rows) {
  if (!Array.isArray(rows)) throw new Error('Expected a JSON array of projected X labels.');
  const analysis = new Map();
  for (const row of rows) {
    if (!/^x:[1-9]\d{0,19}$/.test(row?.post_id)) continue;
    let value = row.analysis;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch { continue; }
    }
    if (!Array.isArray(value?.topics) || !value.topics.length || value.topics.length > 3
      || value.topics.some(t => typeof t !== 'string' || !t.trim() || t.length > 48)
      || !['positive', 'negative', 'mixed', 'neutral'].includes(value.sentiment)
      || !['excitement', 'optimism', 'anticipation', 'neutral', 'concern', 'frustration', 'pessimism', 'anger', 'mixed'].includes(value.emotion)
      || !['market', 'ecosystem', 'both'].includes(value.sentimentTarget)
      || !['low', 'medium', 'high'].includes(value.confidence) || typeof value.isPromotion !== 'boolean') continue;
    const { topics, sentiment, emotion, sentimentTarget, confidence, isPromotion } = value;
    analysis.set(row.post_id, { topics, sentiment, emotion, sentimentTarget, confidence, isPromotion });
  }
  return analysis;
}

async function json(fetcher, url) {
  const response = await fetcher(url, {
    redirect: 'error', signal: AbortSignal.timeout(15_000), cache: 'no-store',
    headers: { Accept: 'application/json', 'User-Agent': 'NervosLens/1.0 (+https://nervoslens.top)' },
  });
  if (!response.ok || !response.body || !/^application\/json\b/i.test(response.headers.get('Content-Type') ?? '')
    || Number(response.headers.get('Content-Length')) > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('Unavailable JSON response.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new Error('Response exceeded its size limit.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const feeds = {
  x: ['/api/grok-x/published', /^https:\/\/x\.com\/[\w]{1,15}\/status\/(?<id>[1-9]\d{0,19})$/],
  'nervos-talk': ['/api/nervos-talk?scope=combined', /^https:\/\/talk\.nervos\.org\/t\/(?<id>[1-9]\d{0,15})$/],
  reddit: ['/api/reddit', redditDiscussionUrl],
};
const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;

async function readSnapshot(file, source) {
  const info = await stat(file);
  if (!info.isFile() || info.size > maxBytes) throw new Error('Expected a site snapshot of up to 8 MiB.');
  const data = JSON.parse(await readFile(file, 'utf8'));
  if (!Array.isArray(data?.items) || data.preview || !Number.isFinite(timestamp(data.lastCollectedAt ?? data.asOf))
    || data.items.some(item => item?.source !== source || !Number.isFinite(timestamp(item.publishedAt)))) {
    throw new Error('Expected an unmodified production API snapshot for ' + source + '.');
  }
  return data;
}

async function snapshot(source, ctx) {
  const { window, items, gaps, labels, fetcher } = ctx;
  const [path, urlPattern] = feeds[source];
  try {
    const data = ctx.snapshots[source] ?? await json(fetcher, siteOrigin + path);
    if (!Array.isArray(data.items) || data.preview) throw new Error();
    if (!(timestamp(data.lastCollectedAt ?? data.asOf) >= window.stop)
      || data.status && data.status !== 'active' || data.collection?.complete === false) gaps.add(source + ':stale');
    if (data.hasMore && !data.items.some(row => timestamp(row?.publishedAt) <= window.start)) gaps.add(source + ':truncated');
    for (const row of data.items) {
      const time = when(timestamp(row?.publishedAt), window);
      if (!time) continue;
      const match = typeof row.url === 'string' && urlPattern.exec(row.url);
      const text = clean(row.title);
      if (!match || row.source !== source || row.id !== source + ':' + match.groups.id || !text || row.publishedAtEstimated) {
        gaps.add(source + ':uncertain-records');
        continue;
      }
      const { id, url } = row;
      const engagement = count(row.replyCount) + count(row.likeCount) + count(row.score) + count(row.repostCount);
      const xAnalysis = source === 'x' ? labels.get(id) : undefined;
      if (source === 'x' && !xAnalysis) gaps.add('x:summary-only');
      items.set(id, { id, source, ...time, text, author: clean(row.author) || undefined, url, engagement, xAnalysis });
    }
  } catch {
    gaps.add(source + ':unavailable');
  }
}

// Discourse's chronological post stream includes new replies even to topics
// that have aged out of the site's topic list. Never count a bumped topic twice.
async function talk(ctx) {
  const { fetcher, window, items, gaps } = ctx;
  let before = Number.MAX_SAFE_INTEGER;
  try {
    for (let page = 0; page < 40; page++) {
      const path = 'https://talk.nervos.org/posts.json' + (page ? '?before=' + before : '');
      const { latest_posts: posts } = await json(fetcher, path);
      if (!Array.isArray(posts)) break;
      if (!posts.length) return;
      for (const post of posts) {
        const time = when(timestamp(post?.created_at), window);
        if (!time || post.post_type !== 1 || post.hidden || post.deleted_at || post.user_deleted
          || !count(post.id) || !count(post.topic_id) || !count(post.post_number)) continue;
        const first = post.post_number === 1;
        const id = first ? 'nervos-talk:' + post.topic_id : 'nervos-talk:post:' + post.id;
        const context = clean(post.topic_title) || items.get(id)?.text || '';
        const raw = (clean(post.raw) || clean(post.cooked).replace(/<[^>]+>/g, ' '))
          .replace(/\[quote[^\]]*\][\s\S]*?\[\/quote\]/gi, ' ').trim();
        if (!raw) continue;
        const like = Array.isArray(post.actions_summary) ? post.actions_summary.find(a => a?.id === 2)?.count : 0;
        const url = 'https://talk.nervos.org/t/' + post.topic_id + (first ? '' : '/' + post.post_number);
        items.set(id, { id, source: 'nervos-talk', ...time, url, text: first ? context + '\n' + raw : raw, context,
          author: clean(post.username) || undefined, engagement: count(post.reply_count) + count(like) });
      }
      const last = posts.at(-1);
      if (timestamp(last?.created_at) < window.start) return;
      if (!count(last?.id) || last.id >= before) break;
      before = last.id;
    }
  } catch { /* Keep all successfully fetched replies and fallback titles. */ }
  gaps.add('nervos-talk:partial-stream');
}

function redditText(value) {
  const text = clean(value);
  return text === '[removed]' || text === '[deleted]' ? '' : text;
}

async function reddit(ctx) {
  const { fetcher, items, gaps, window } = ctx;
  const threads = [...items.values()].filter(row => row.source === 'reddit');
  for (const thread of threads.slice(0, 40)) {
    // Only use validated canonical URLs. Stop on refusal, throttling or network
    // failure. Keep the public headline as a clearly marked, weaker input.
    try {
      const [root, replies] = await json(fetcher, thread.url + '.json');
      const post = root?.data?.children?.[0]?.data;
      if ('reddit:' + post?.id !== thread.id) throw new Error();
      const time = when(post.created_utc * 1000, window);
      if (!time) {
        items.delete(thread.id);
        gaps.add('reddit:uncertain-records');
        continue;
      }
      const body = redditText(post.selftext);
      const title = thread.text;
      Object.assign(thread, time, { author: redditText(post.author) || undefined, context: body ? title : undefined });
      if (body) thread.text += '\n' + body;
      if (!Array.isArray(replies?.data?.children)) throw new Error();
      const pending = [...replies.data.children];
      while (pending.length) {
        const node = pending.pop();
        if (node?.kind === 'more') { gaps.add('reddit:partial-comments'); continue; }
        const reply = node?.data;
        if (node?.kind !== 't1' || !/^[a-z0-9]+$/.test(reply?.id)) continue;
        const children = reply.replies?.data?.children;
        if (Array.isArray(children)) pending.push(...children);
        const date = when(reply.created_utc * 1000, window);
        const text = redditText(reply.body);
        if (!date || !text || reply.author === 'AutoModerator') continue;
        const id = 'reddit:comment:' + reply.id;
        items.set(id, { id, source: 'reddit', ...date, text, author: redditText(reply.author) || undefined,
          engagement: count(reply.score), url: thread.url + '_/' + reply.id + '/', context: title });
      }
    } catch {
      gaps.add('reddit:partial-comments');
      break;
    }
  }
}

export async function prepareSentiment({ end, prior = false, chats = [], telegramPartial = false, xRows = [], snapshots = {}, fetcher = fetch, now = Date.now() }) {
  const window = range(end, prior, now);
  const ctx = { window, fetcher, snapshots, items: new Map(), gaps: new Set(), labels: xAnalysis(xRows) };
  await Promise.all(Object.keys(feeds).map(source => snapshot(source, ctx)));
  // A supplied snapshot replaces all network calls for its source. The three
  // snapshots together therefore also work on a completely offline machine.
  if (snapshots['nervos-talk']) ctx.gaps.add('nervos-talk:partial-stream');
  if (snapshots.reddit) ctx.gaps.add('reddit:partial-comments');
  await Promise.all([!snapshots['nervos-talk'] && talk(ctx), !snapshots.reddit && reddit(ctx)]);
  const telegram = telegramItems(chats, window);
  if (telegramPartial) ctx.gaps.add('telegram:partial');
  if (!telegram.some(item => item.day === end)) ctx.gaps.add('telegram:pending');
  const items = [...ctx.items.values(), ...telegram].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  if (!items.length) throw new Error('No usable input for the requested reporting period.');
  if (items.some(item => item.source === 'nervos-talk' && !item.context)) ctx.gaps.add('nervos-talk:headline-only');
  if (items.some(item => item.source === 'reddit' && !item.context)) ctx.gaps.add('reddit:headline-only');
  return { end, items, partial: ctx.gaps.size > 0, gaps: [...ctx.gaps].sort() };
}

export async function writePrivate(path, data) {
  const folder = await realpath(dirname(resolve(path)));
  const root = await realpath(fileURLToPath(new URL('..', import.meta.url)));
  const rel = relative(root, folder);
  if ((!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel)) || ((await stat(folder)).mode & 0o077) !== 0) {
    throw new Error('Use a private output directory outside the repository, e.g. mktemp -d.');
  }
  await writeFile(path, JSON.stringify(data) + '\n', { flag: 'wx', mode: 0o600 });
}

// A single frozen input for the daily count, summary and two sentiment periods.
// Group IDs and the list of approved files belong to the operator's local job.
export async function readTelegramBundle(path, end) {
  const file = await lstat(path);
  if (!file.isFile() || file.mode & 0o077 || file.size > 64 * 1024 * 1024) {
    throw new Error('Expected a private, regular Telegram bundle of at most 64 MiB.');
  }
  const data = JSON.parse(await readFile(path, 'utf8'));
  if (data?.version !== 1 || data.end !== end || typeof data.partial !== 'boolean'
      || !Array.isArray(data.chats) || data.chats.length > 4
      || new Set(data.chats.map(chat => chat?.id)).size !== data.chats.length) {
    throw new Error('Invalid Telegram bundle or wrong reporting date.');
  }
  return data;
}

async function main() {
  const { values } = parseArgs({ options: {
    end: { type: 'string' }, prior: { type: 'boolean' }, out: { type: 'string' },
    telegram: { type: 'string', multiple: true, default: [] }, 'telegram-only': { type: 'boolean' }, 'x-rows': { type: 'string' },
    'telegram-bundle': { type: 'string' },
    'x-snapshot': { type: 'string' }, 'forum-snapshot': { type: 'string' }, 'reddit-snapshot': { type: 'string' },
  } });
  const paths = { x: values['x-snapshot'], 'nervos-talk': values['forum-snapshot'], reddit: values['reddit-snapshot'] };
  const bundlePath = values['telegram-bundle'];
  if (!values.out || values.telegram.length > 16 || (bundlePath && values.telegram.length)
      || (values['telegram-only'] && ((!values.telegram.length && !bundlePath) || Object.values(paths).some(Boolean)))) {
    throw new Error('Specify --end YYYY-MM-DD --out PRIVATE_FILE [--prior] [--telegram FILE (up to 16) or --telegram-bundle FILE] [--telegram-only] [--x-rows PRIVATE_FILE] [--x-snapshot FILE] [--forum-snapshot FILE] [--reddit-snapshot FILE].');
  }
  const window = range(values.end, values.prior, Date.now());
  const snapshots = {};
  for (const [source, path] of Object.entries(paths)) {
    if (path) snapshots[source] = await readSnapshot(path, source);
  }
  const bundle = bundlePath ? await readTelegramBundle(bundlePath, values.end) : null;
  const chats = bundle?.chats ?? await Promise.all(values.telegram.map(readChat));
  const xRows = values['x-rows'] ? JSON.parse(await readFile(values['x-rows'], 'utf8')) : [];
  const data = values['telegram-only']
    ? { end: values.end, items: telegramItems(chats, window), telegramDay: telegramDayCounts(chats, values.end),
      partial: true, gaps: ['telegram-only'] }
    : await prepareSentiment({ end: values.end, prior: values.prior, chats, telegramPartial: bundle?.partial, xRows, snapshots });
  await writePrivate(values.out, data);
  console.error(`Prepared ${data.items.length} private inputs. Gaps: ${data.gaps.join(', ') || 'none detected'}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err instanceof Error && !(err instanceof SyntaxError) && !('code' in err)
      ? err.message : 'Cannot read input or create a new private output file.');
    process.exitCode = 1;
  });
}
