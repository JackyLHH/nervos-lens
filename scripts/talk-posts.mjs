// Standalone so the Mac can collect public posts without access to the project directory.
import { randomUUID } from 'node:crypto';
import { lstat, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const origin = 'https://talk.nervos.org';
const day = 86_400_000;
// The LaunchAgent runs outside the checkout, so this script must stay standalone.
const retention = 60 * day;
const maxBytes = 64 * 1024 * 1024;
const iso = t => new Date(t).toISOString();
const time = s => typeof s === 'string' && /(?:Z|[+-]\d\d:?\d\d)$/.test(s) ? Date.parse(s) : NaN;
const count = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
const clean = s => typeof s === 'string' ? s.trim() : '';
const key = (topic, number, id) => 'nervos-talk:' + (number === 1 ? topic : 'post:' + id);
const link = (topic, number) => origin + '/t/' + topic + (number === 1 ? '' : '/' + number);
const unavailable = { posts: [], complete: false, collectedAt: null };

async function request(fetcher, path, deadline) {
  const response = await fetcher(origin + path, {
    redirect: 'error', signal: AbortSignal.any([deadline, AbortSignal.timeout(18_000)]), cache: 'no-store',
    headers: { Accept: 'application/json', 'User-Agent': 'NervosLens/1.0 (+https://nervoslens.top)' },
  });
  if (!response.ok || !response.body || !/^application\/json\b/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel().catch(() => {});
    throw new Error('Talk request unavailable.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 8 * 1024 * 1024) throw new Error('Oversized forum response.');
    chunks.push(chunk);
  }
  return { data: JSON.parse(Buffer.concat(chunks).toString('utf8')), date: Date.parse(response.headers.get('date')) };
}

function body(post) {
  // Do not attribute the quoted speaker's words to the person replying.
  let text = clean(post.raw);
  if (!text) text = clean(post.cooked).replace(/<(aside|blockquote)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  let depth = 0;
  return text.split(/(\[\/?quote(?:[^\]]*)\])/i).filter((part, i) => {
    if (i % 2 === 0) return !depth;
    depth = part[1] === '/' ? Math.max(0, depth - 1) : depth + 1;
    return false;
  }).join(' ').replace(/^[ \t]*>.*$/gm, '').trim();
}

export function isTalkTopicAuthor(post, originalAuthor) {
  if (typeof post.isTopicAuthor === 'boolean') return post.isTopicAuthor;
  const author = clean(post.author).replace(/^@/, '').toLowerCase();
  const op = clean(originalAuthor).replace(/^@/, '').toLowerCase();
  return author && op ? author === op : null;
}

// Activity order includes recently answered threads even when their first post is years old.
// A missing match means unknown authorship, never an inferred project announcement.
async function identifyAuthors(fetcher, posts, userIds, owners, deadline) {
  const missing = new Set(posts.filter(p => userIds.has(p.id) && !owners.has(p.topicId)).map(p => p.topicId));
  try {
    for (let page = 0; missing.size && page < 40; page++) {
      const { data } = await request(fetcher, '/latest.json?order=activity&page=' + page + '&no_definitions=true', deadline);
      const list = data.topic_list;
      if (!Array.isArray(list?.topics) || !list.topics.length) break;
      for (const topic of list.topics) {
        if (!missing.has(topic.id)) continue;
        const op = topic.posters?.find(p => /^Original Poster(?:,|$)/.test(p?.description));
        if (count(op?.user_id)) owners.set(topic.id, op.user_id);
        missing.delete(topic.id);
      }
      if (!list.more_topics_url) break;
    }
  } catch { /* Keep the reply, leave unverified roles unset. */ }
  for (const post of posts) {
    if (owners.has(post.topicId) && userIds.has(post.id)) post.isTopicAuthor = owners.get(post.topicId) === userIds.get(post.id);
  }
}

async function collect({ fetcher, start, stop, now }) {
  const deadline = AbortSignal.timeout(5 * 60_000);
  const found = new Map(), userIds = new Map(), owners = new Map();
  let before = 0, covered = false, invalid = false, observed;
  try {
    for (let page = 0; page < 140; page++) {
      const { data, date } = await request(fetcher, '/posts.json' + (page ? '?before=' + before : ''), deadline);
      const rows = data?.latest_posts;
      // An unexpected empty response is not proof that this established forum
      // had no replies. Require a real post preceding the requested window.
      if (!Array.isArray(rows) || !rows.length) break;
      if (!page) observed = Number.isFinite(date) ? Math.min(now, date) : now;
      for (const row of rows) {
        if (row?.post_type !== 1 || row.hidden || row.deleted_at || row.user_deleted || row.deleted
          || row.visible === false || row.unlisted || row.read_restricted || row.archetype && row.archetype !== 'regular') continue;
        const topicId = count(row.topic_id), postNumber = count(row.post_number), t = time(row.created_at);
        if (!Number.isFinite(t) || !topicId || !postNumber || !count(row.id) || t > observed + 60_000) {
          invalid = true;
          continue;
        }
        if (postNumber === 1 && count(row.user_id)) owners.set(topicId, row.user_id);
        if (t < start || t >= stop) continue;
        const id = key(topicId, postNumber, row.id);
        const text = body(row);
        if (!text || found.has(id)) continue;
        const likes = Array.isArray(row.actions_summary) ? row.actions_summary.find(a => a?.id === 2)?.count : 0;
        if (count(row.user_id)) userIds.set(id, row.user_id);
        found.set(id, { id, source: 'nervos-talk', topicId, postNumber, publishedAt: iso(t), url: link(topicId, postNumber),
          author: clean(row.username), isTopicAuthor: postNumber === 1 ? true : null, context: clean(row.topic_title),
          text, engagement: count(row.reply_count) + count(likes) });
      }
      const last = rows.at(-1);
      if (time(last?.created_at) < start) { covered = true; break; }
      if (!count(last?.id) || before && last.id >= before) break;
      before = last.id;
    }
  } catch { /* A partial interval is useful, but never certify it as empty or complete. */ }
  if (observed === undefined) return unavailable;
  const posts = [...found.values()];
  if (covered) await identifyAuthors(fetcher, posts, userIds, owners, deadline);
  return { posts, complete: covered && !invalid, collectedAt: iso(observed) };
}

function validPost(p) {
  if (p?.source !== 'nervos-talk' || !count(p.topicId) || !count(p.postNumber)
    || p.url !== link(p.topicId, p.postNumber) || !Number.isFinite(time(p.publishedAt))
    || !clean(p.text) || typeof p.context !== 'string' || typeof p.author !== 'string'
    || ![true, false, null].includes(p.isTopicAuthor) || count(p.engagement) !== p.engagement) return false;
  return p.postNumber === 1 ? p.id === key(p.topicId, 1) : /^nervos-talk:post:[1-9]\d{0,15}$/.test(p.id);
}

class InvalidSnapshot extends Error {}

async function readSnapshot(path, now) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > maxBytes) throw new Error('Expected a bounded Talk snapshot.');
  const data = JSON.parse(await readFile(path, 'utf8'));
  const observed = time(data?.collectedAt), from = time(data?.from);
  if (data?.version !== 1 || typeof data.complete !== 'boolean' || !Array.isArray(data.posts)
    || !(from <= observed && observed <= now + 60_000)
    || data.posts.some(p => !validPost(p) || time(p.publishedAt) < from || time(p.publishedAt) > observed + 60_000)
    || new Set(data.posts.map(p => p.id)).size !== data.posts.length) {
    throw new InvalidSnapshot('Invalid Talk snapshot.');
  }
  return data;
}

export async function resolveTalkPosts({ path, fetcher = fetch, start, stop, now = Date.now(), offline = false }) {
  if (!path && offline) return unavailable;
  const snapshot = path ? await readSnapshot(path, now) : null;
  // Replaying a supplied offline evidence set uses its own observation time.
  const anchor = offline && snapshot ? time(snapshot.collectedAt) : now;
  const since = Math.max(start, anchor - retention);
  if (since >= stop) return unavailable;
  const data = snapshot ?? await collect({ fetcher, start: since, stop, now });
  return {
    complete: since === start && data.complete && (!path || time(data.from) <= start && (!data.until || time(data.until) >= stop))
      && time(data.collectedAt) >= stop,
    collectedAt: data.collectedAt,
    posts: data.posts.filter(p => time(p.publishedAt) >= since && time(p.publishedAt) < stop),
  };
}

// Only retain older records outside the interval read this time. Overlap also
// removes posts that were visible on an earlier run and have since disappeared.
function mergePosts(previous, latest, start, since) {
  const posts = [...latest.posts];
  if (previous) {
    const seen = new Set(posts.map(p => p.id));
    const until = latest.complete ? since : Math.min(...posts.map(p => time(p.publishedAt)));
    for (const p of previous.posts) {
      const t = time(p.publishedAt);
      if (t >= start && t < until && !seen.has(p.id)) posts.push(p);
    }
  }
  return { version: 1, from: iso(start), ...latest, posts };
}

// Backfill the retention window on first run, with a short cache or after a gap.
// Otherwise refresh yesterday and today, plus both comparison weeks at UTC
// midnight. Older records roll off every hour without re-fetching every page.
export async function refreshTalkPosts({ previous, now = Date.now(), fetcher = fetch }) {
  const today = Math.floor(now / day) * day;
  const start = now - retention;
  const observed = time(previous?.collectedAt);
  const continuous = previous?.complete && !previous.until && time(previous.from) <= start && observed >= today - day;
  const since = continuous ? today - (observed >= today ? 1 : 14) * day : start;
  const latest = await collect({ start: since, stop: now + 1, now, fetcher });
  if (!latest.collectedAt || time(latest.collectedAt) < (time(previous?.collectedAt) || 0)) {
    throw new Error('No fresh forum stream. Kept the previous snapshot.');
  }
  return mergePosts(previous, latest, start, since);
}

async function save(path, data, replace) {
  const folder = await realpath(dirname(path));
  const root = await realpath(fileURLToPath(new URL('..', import.meta.url)));
  const inCheckout = import.meta.url.endsWith('/scripts/talk-posts.mjs') && (folder === root || folder.startsWith(root + '/'));
  if ((await lstat(folder)).mode & 0o077 || inCheckout) {
    throw new Error('Use a private directory outside the repository.');
  }
  const json = JSON.stringify(data) + '\n';
  if (Buffer.byteLength(json) > maxBytes) throw new Error('Oversized Talk snapshot.');
  const temp = replace ? path + '.' + randomUUID() : path;
  await writeFile(temp, json, { flag: 'wx', mode: 0o600 });
  if (replace) await rename(temp, path).catch(async err => { await unlink(temp); throw err; });
}

async function main() {
  const { values: { out, freeze, end, cache } } = parseArgs({ options: {
    out: { type: 'string' }, freeze: { type: 'string' }, end: { type: 'string' }, cache: { type: 'string' },
  } });
  const now = Date.now();
  if (!!out === !!freeze || out && (end || cache)) throw new Error('Use --out FILE or --freeze FILE --end YYYY-MM-DD [--cache FILE].');
  const path = out || cache || join(homedir(), 'Library/Application Support/Nervos Lens/Talk/posts.json');
  const previous = await readSnapshot(path, now).catch(error => {
    if (out && error.code !== 'ENOENT' && !(error instanceof SyntaxError || error instanceof InvalidSnapshot)) throw error;
    return null;
  });
  let data;
  if (out) {
    try {
      data = await refreshTalkPosts({ previous, now });
    } catch (error) {
      // Preserve the last observation on an outage, but do not keep expired text.
      const posts = previous?.posts.filter(p => time(p.publishedAt) >= now - retention);
      if (previous && posts.length !== previous.posts.length) {
        await save(out, { ...previous, posts, complete: false }, true);
      }
      throw error;
    }
  } else {
    const requested = time(end + 'T00:00:00Z') - 13 * day, stop = requested + 14 * day;
    if (!(stop <= now) || iso(stop - day).slice(0, 10) !== end) throw new Error('Expected a completed UTC date.');
    const start = Math.max(requested, now - retention);
    if (start >= stop) throw new Error('Talk data outside the retention window.');
    data = previous;
    if (!data?.complete || time(data.from) > start || time(data.collectedAt) < stop || data.until && time(data.until) < stop) {
      const fresh = await collect({ fetcher: fetch, start, stop, now });
      if (fresh.collectedAt) data = mergePosts(previous, fresh, start, start);
    }
    if (!data) throw new Error('No available Talk stream.');
    data = { ...data, from: iso(start), until: iso(stop), complete: requested === start && data.complete && time(data.from) <= start
        && time(data.collectedAt) >= stop && (!data.until || time(data.until) >= stop),
      posts: data.posts.filter(p => time(p.publishedAt) >= start && time(p.publishedAt) < stop) };
  }
  await save(out || freeze, data, !!out);
  const replies = data.posts.filter(p => p.postNumber > 1 && (!end || p.publishedAt.startsWith(end)));
  console.log(JSON.stringify({ collectedAt: data.collectedAt, complete: data.complete, posts: data.posts.length,
    replies: replies.length, authorReplies: replies.filter(p => p.isTopicAuthor).length,
    unknownAuthors: replies.filter(p => p.isTopicAuthor === null).length }));
  if (!data.complete) process.exitCode = 2;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(() => { console.error('Could not prepare the private Talk snapshot. Check input, network and file permissions.'); process.exitCode = 1; });
}
