// Run from the publisher checkout. Only the public editions and index are copied.
// Git review, commits and pushes belong to the calling task.
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, lstat, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { PDFDocument, PageSizes } from 'pdf-lib';
import { siteArchiveLimit } from '../lib/briefing-archive.ts';
import { isCommunitySentiment } from '../lib/community-sentiment.ts';
import { isEditionActivity } from '../lib/developer-activity.ts';
import { siteOrigin } from '../lib/site-origins.ts';

const formats = ['pdf', 'md', 'json'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const stem = day => 'Nervos-Today-' + day;
const weeklyStem = end => 'Nervos-Weekly-' + end;
const folder = day => day.slice(0, 4) + '/' + day.slice(5, 7) + '/' + day;
const nextDay = day => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
const shortDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const month = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });

function validDate(day) {
  return typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day))
    && new Date(day).toISOString().slice(0, 10) === day;
}

function publishedDates(bytes, through) {
  const data = JSON.parse(bytes);
  const { dates, editionSha256 = {} } = data ?? {};
  if (data?.version !== 1 || !Array.isArray(dates) || dates.length < 1 || dates.length > siteArchiveLimit
    || new Set(dates).size !== dates.length || !dates.every(validDate)) throw new Error('Invalid briefing index.');
  if (!editionSha256 || typeof editionSha256 !== 'object' || Array.isArray(editionSha256)
    || Object.entries(editionSha256).some(([day, hash]) => !dates.includes(day)
      || typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) throw new Error('Invalid briefing index hashes.');
  return { days: dates.filter(day => through === undefined || day <= through).sort().reverse(), editionSha256 };
}

async function download(fetcher, path, type, limit = 1024 * 1024) {
  const res = await fetcher(siteOrigin + path, {
    signal: AbortSignal.timeout(45_000), redirect: 'error', cache: 'no-store',
  });
  if (res.status !== 200 || ![type].flat().includes(res.headers.get('content-type')?.split(';')[0]) || !res.body) {
    throw new Error('Unexpected response for ' + path + ' (' + res.status + ').');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > limit) throw new Error('Oversized download for ' + path);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const fields = (item, keys) => !!item && typeof item === 'object' && !Array.isArray(item)
  && Object.keys(item).every(k => keys.split(' ').includes(k));
const strings = values => Array.isArray(values) && values.every(s => typeof s === 'string');
const story = x => fields(x, 'headline category title detail urls') && strings(x.urls)
  && [x.headline, x.title, x.category, x.detail].every(v => v === undefined || typeof v === 'string');

function checkPublicText(value) {
  if (/\b(?:fromId|chatId|userId|senderId|messageId|rawMessages?|botToken|apiKey|authorization|password|secret|privateKey|accessToken|refreshToken|sessionId)\b["'*`\s]*[:=]|(?:file:\/\/|\/Users\/|t\.me\/c\/|<!|\0)/i.test(
    value.replaceAll(/[\\_-]/g, ''),
  )) throw new Error('Possible private data in briefing.');
}

function checkTexts(day, bytes, markdown) {
  const md = new TextDecoder('utf-8', { fatal: true }).decode(markdown);
  const date = shortDate.format(Date.parse(day));
  if (!md.startsWith('# ' + date + ' Daily Briefing\n\nReporting window (UTC): ' + date + '\n')
    || !md.includes('\n## Ecosystem Digest\n')) throw new Error('Wrong or incomplete Markdown for ' + day);
  checkPublicText(md);

  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const { market, telegram, downloads } = data ?? {};
  if (!fields(data, 'publication reportingDate windowStart windowEnd generatedAt url sources market topStory highlights sentiment telegram developerActivity downloads')
    || data.publication !== 'Nervos Lens' || data.reportingDate !== day
    || !strings([data.windowStart, data.windowEnd, data.generatedAt])
    || Date.parse(data.windowStart) !== Date.parse(day) || Date.parse(data.windowEnd) !== Date.parse(nextDay(day))
    || !Number.isFinite(Date.parse(data.generatedAt)) || !strings(data.sources)
    || data.url !== siteOrigin + '/?view=digest&day=' + nextDay(day)
    || !fields(downloads, 'markdown pdf jpg json') || !strings(Object.values(downloads))
    || downloads.pdf !== siteOrigin + '/editions/' + stem(day) + '.pdf'
    || downloads.markdown !== siteOrigin + '/api/briefings?day=' + nextDay(day)
    || ['jpg', 'json'].some(ext => ext in downloads && downloads[ext] !== siteOrigin + '/editions/' + stem(day) + '.' + ext)
    || (market !== null && (!fields(market, 'closeUsd marketCapUsd hashRatePhs')
      || Object.values(market).some(v => v !== null && !Number.isFinite(v))))
    || (data.topStory !== null && !story(data.topStory))
    || !Array.isArray(data.highlights) || !data.highlights.every(story)
    || (data.sentiment !== null && !isCommunitySentiment(data.sentiment, day))
    || (data.developerActivity != null && !isEditionActivity(data.developerActivity, Date.parse(data.windowEnd)))
    || (telegram !== null && (!fields(telegram, 'date messageCount participantCount paragraphs')
      || telegram.date !== day || !strings(telegram.paragraphs)
      || !Number.isSafeInteger(telegram.messageCount) || !Number.isSafeInteger(telegram.participantCount)))) {
    throw new Error('Unexpected public JSON fields or reporting date for ' + day);
  }
  checkPublicText(JSON.stringify(data));
  return data;
}

async function checkPdf(day, bytes, title = 'Nervos Today · ' + day) {
  if (!bytes.toString('ascii', 0, 5).startsWith('%PDF-') || !bytes.subarray(-32).toString().trim().endsWith('%%EOF')) {
    throw new Error('Invalid PDF for ' + day);
  }
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const [page] = pdf.getPages();
  const [w, h] = PageSizes.A4;
  // Chromium rounds paper dimensions to device pixels.
  if (pdf.getPageCount() !== 1 || Math.abs(page.getWidth() - w) > 2 || Math.abs(page.getHeight() - h) > 2
    || pdf.getTitle() !== title) throw new Error('Expected one dated A4 page for ' + day);
}

// Only inspect file names for older editions. Do not reread years of PDF data.
async function inventory(root, weekly = false) {
  if (!(await lstat(root)).isDirectory()) throw new Error('Unsafe archive directory.');
  const found = new Map();
  const analysis = new Set();
  let hasWeekly = false;
  async function visit(path, depth, prefix) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const name = entry.name;
      const child = join(path, name);
      if (entry.isSymbolicLink()) throw new Error('Unsafe link in archive: ' + child);
      if (entry.isFile() && name === '.DS_Store') continue;
      if (!depth && !weekly && name === 'weekly' && entry.isDirectory()) {
        hasWeekly = true;
        continue;
      }
      if (!depth && (name === '.git' || (entry.isFile() && ['README.md', 'LICENSE', '.gitignore', '.gitattributes'].includes(name)))) continue;
      if (depth === 3) {
        if (entry.isFile() && name === 'analysis.json') {
          analysis.add(prefix);
          continue;
        }
        const type = formats.find(ext => name === (weekly ? weeklyStem : stem)(prefix) + '.' + ext);
        if (!entry.isFile() || !type) throw new Error('Unexpected archive filename: ' + child);
        found.get(prefix).add(type);
        continue;
      }
      const ok = depth === 0 ? /^\d{4}$/.test(name) : depth === 1 ? /^(0[1-9]|1[0-2])$/.test(name)
        : validDate(name) && name.startsWith(prefix) && (!weekly || new Date(name).getUTCDay() === 0);
      if (!entry.isDirectory() || !ok) throw new Error('Unexpected archive path: ' + child);
      if (depth === 2) found.set(name, new Set());
      await visit(child, depth + 1, depth === 2 ? name : prefix + name + '-');
    }
  }
  await visit(root, 0, '');
  return { found, analysis, hasWeekly };
}

function readme(days, analysis, hasWeekly) {
  const latest = days[0];
  const analysisLink = day => '[Analysis](' + folder(day) + '/analysis.json)';
  const links = formats.map((ext, i) => '[' + ['PDF', 'Markdown', 'JSON'][i] + ']('
    + folder(latest) + '/' + stem(latest) + '.' + ext + ')');
  if (analysis.has(latest)) links.push(analysisLink(latest));
  const lines = [
    '# Nervos Lens Archive', '',
    '[Browse Nervos Weekly](' + (hasWeekly ? 'weekly/' : siteOrigin + '/?view=digest&edition=weekly') + ') · [Latest daily issue](' + siteOrigin + ') · [Live analysis](' + siteOrigin + '/?view=analysis) · [Methodology](' + siteOrigin + '/?view=methodology)', '',
    '**Nervos Today** and **Nervos Weekly** are permanently archived here. Each issue has a PDF, Markdown, the published JSON and a separate `analysis.json` with public statistics. Git history preserves earlier revisions.', '',
    'Every Monday at 03:00 UTC, the archive checks the previous Monday through Sunday for seven daily issues and one weekly issue. It also checks the [website archive](' + siteOrigin + '/?view=digest) for late issues and revisions while they remain among the latest ' + siteArchiveLimit + ' editions of each publication.', '',
    '## Nervos Today · ' + days.length + (days.length === 1 ? ' issue' : ' issues'), '',
    '**Latest archived issue · ' + latest + '**  —  ' + links.join(' · '), '',
    'Select a UTC reporting day to open its folder. The last column links to that day’s statistics. Check `coverage` for gaps. A count of `0` means no items were recorded. A `null` count means the total was unknown. Live figures can change after archiving as more posts are verified.', '',
  ];
  for (const [year, issues] of Object.entries(Object.groupBy(days, day => day.slice(0, 4))).reverse()) {
    lines.push('### ' + year, '');
    const groups = Object.groupBy(issues, day => day.slice(0, 7));
    for (const dates of Object.values(groups)) {
      lines.push('<details' + (dates[0] === latest ? ' open' : '') + '>', '<summary>'
        + month.format(Date.parse(dates[0])) + ' ' + year + ' · ' + dates.length
        + (dates.length === 1 ? ' issue' : ' issues') + '</summary>', '',
        '| Reporting day | PDF | Markdown | JSON | Daily statistics |', '| --- | --- | --- | --- | --- |');
      for (const day of dates) {
        const links = formats.map((ext, i) => '[' + ['PDF', 'Markdown', 'JSON'][i] + ']('
          + folder(day) + '/' + stem(day) + '.' + ext + ')');
        lines.push('| [' + day + '](' + folder(day) + '/) | ' + links.join(' | ') + ' | '
          + (analysis.has(day) ? analysisLink(day) : '—') + ' |');
      }
      lines.push('', '</details>', '');
    }
  }
  return lines.join('\n');
}

export async function preserveBriefings(repo, fetcher = fetch, indexOnly = false, through) {
  if (through !== undefined && !validDate(through)) throw new Error('Expected --through YYYY-MM-DD (UTC).');
  const root = resolve(repo);
  const { found, analysis, hasWeekly } = await inventory(root);
  const { days, editionSha256 } = indexOnly ? { days: [] }
    : publishedDates(await download(fetcher, '/editions/briefings.json', 'application/json'), through);
  const complete = day => found.get(day)?.size === formats.length;
  for (const [day, files] of found) {
    if (!files.size || (through && day > through && !complete(day))) found.delete(day);
    else if (!complete(day) && !days.includes(day)) throw new Error('Incomplete historical issue: ' + day);
  }
  const pending = [];
  for (const day of days) {
    // The weekly job also catches older gaps and corrections still in the live
    // index. Legacy indexes have no hashes, so only fill gaps in weekly mode.
    if (!complete(day) || (!through && day === days[0])) pending.push(day);
    else if (through && editionSha256[day]) {
      const local = await readFile(join(root, folder(day), stem(day) + '.json'));
      if (sha(local) !== editionSha256[day]) pending.push(day);
    }
  }
  if (through && !indexOnly && !days.length && !found.size) return { archived: 0, latest: null, changed: [] };

  // Stage and validate every pending edition before touching any existing files.
  const stage = await mkdtemp(join(root, '.preserve-'));
  const changes = new Map();
  try {
    for (const day of pending) {
      const name = stem(day);
      const dest = join(root, folder(day));
      const [json, md] = await Promise.all([
        download(fetcher, '/editions/' + name + '.json', 'application/json'),
        download(fetcher, '/api/briefings?day=' + nextDay(day), 'text/markdown'),
      ]);
      const data = checkTexts(day, json, md);
      const pretty = JSON.stringify(data, null, 2) + '\n';
      if (editionSha256[day] && sha(pretty) !== editionSha256[day]) {
        throw new Error('Briefing JSON does not match the published index for ' + day);
      }
      const old = found.get(day);
      const mdChanged = old?.has('md') && !(await readFile(join(dest, name + '.md'))).equals(md);
      const jsonChanged = old?.has('json') && !isDeepStrictEqual(JSON.parse(await readFile(join(dest, name + '.json'))), data);
      if (complete(day) && !mdChanged && !jsonChanged) continue;

      // Re-rendered PDFs have new timestamps. Preserve the original unless
      // the public content changed or the file itself is missing.
      const files = {};
      if (!old?.has('pdf') || mdChanged || jsonChanged) {
        files.pdf = await download(fetcher, '/editions/' + name + '.pdf', 'application/pdf', 25 * 1024 * 1024);
        await checkPdf(day, files.pdf);
      }
      if (!old?.has('md') || mdChanged) files.md = md;
      if (!old?.has('json') || jsonChanged) files.json = pretty;
      for (const [ext, bytes] of Object.entries(files)) {
        await writeFile(join(stage, name + '.' + ext), bytes, { flag: 'wx' });
      }
      changes.set(day, Object.keys(files));
    }
    const all = [...new Set([...found.keys(), ...days])].sort().reverse();
    if (!all.length) throw new Error('No complete editions to index.');
    await writeFile(join(stage, 'README.md'), readme(all, analysis, hasWeekly), { flag: 'wx' });
    for (const [day, extensions] of changes) {
      const dest = join(root, folder(day));
      await mkdir(dest, { recursive: true });
      for (const ext of extensions) {
        const file = stem(day) + '.' + ext;
        await rename(join(stage, file), join(dest, file));
      }
    }
    await rename(join(stage, 'README.md'), join(root, 'README.md'));
    return { archived: all.length, latest: all[0], changed: [...changes.keys()] };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

const weekLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const weekStart = end => new Date(Date.parse(end) - 6 * 86_400_000).toISOString().slice(0, 10);
const weekPeriod = end => weekLabel.formatRange(new Date(weekStart(end)), new Date(end)).replace(/\s*–\s*/, '–');

function weeklyAnalysis(end, json, markdown) {
  const text = new TextDecoder('utf-8', { fatal: true });
  const data = JSON.parse(text.decode(json));
  const md = text.decode(markdown);
  const { start, metrics, coverage, downloads } = data ?? {};
  const base = siteOrigin + '/weekly/' + weeklyStem(end);
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const mood = value => value === null || (fields(value, 'positive neutral negative')
    && [value.positive, value.neutral, value.negative].every(count) && value.positive + value.neutral + value.negative === 100);
  if (!fields(data, 'publication edition start end generatedAt metrics coverage downloads weekAhead telegram lead highlights number url marketFigures topicDays developerActivity artwork layout thumbnail')
    || data.publication !== 'Nervos Lens' || data.edition !== 'Nervos Weekly'
    || start !== weekStart(end) || data.end !== end || !(Date.parse(data.generatedAt) >= Date.parse(nextDay(end)))
    || !fields(downloads, 'pdf markdown jpg json') || downloads.pdf !== base + '.pdf' || downloads.markdown !== base + '.md'
    || downloads.jpg !== base + '.jpg' || (downloads.json && downloads.json !== base + '.json')
    || !strings(data.telegram) || !data.lead?.headline || !Array.isArray(data.highlights) || typeof coverage !== 'string'
    || !fields(metrics, 'days participants sentiment') || !count(metrics.participants)
    || !Array.isArray(metrics.days) || metrics.days.length !== 7
    || !metrics.days.every((day, i) => fields(day, 'date archive x topics replies messages mood sample')
      && Date.parse(day.date) === Date.parse(start) + i * 86_400_000 && day.archive === nextDay(day.date)
      && [day.x, day.topics, day.replies, day.messages, day.sample].every(count) && mood(day.mood))
    || !fields(metrics.sentiment, 'start end days sources sample topics mood market ecosystem note')
    || metrics.sentiment.start !== start || metrics.sentiment.end !== end || !mood(metrics.sentiment.mood)
    || !count(metrics.sentiment.sample) || !strings(metrics.sentiment.sources) || !Array.isArray(metrics.sentiment.topics)
    || !metrics.sentiment.topics.every(topic => fields(topic, 'name trend') && typeof topic.name === 'string')) {
    throw new Error('Invalid public weekly data or period for ' + end);
  }
  if (!md.startsWith('# Nervos Weekly · ' + weekPeriod(end) + '\n\nReporting window (UTC) · ' + start + ' to ' + end + ' inclusive\n')
    || !md.includes('\n## Ecosystem Digest\n') || !md.includes('\n## Community Sentiment\n')
    || !md.includes('\n## ' + data.lead.headline + '\n')) throw new Error('Wrong or incomplete weekly Markdown for ' + end);
  checkPublicText(JSON.stringify(data));
  checkPublicText(md);
  return { version: 1, editionSha256: sha(json), start, end, timeZone: 'UTC', coverage, ...metrics };
}

function weeklyReadme(weeks) {
  const lines = ['# Nervos Weekly', '',
    '[Read the latest issue](' + siteOrigin + '/?edition=weekly) · [Weekly archive on the website](' + siteOrigin + '/?view=digest&edition=weekly) · [Daily archive](../) · [Methodology](' + siteOrigin + '/?view=methodology)', '',
    'Each issue covers Monday through Sunday in UTC. The folder name is the Sunday date. **The Week Ahead** covers the following week. Developer rankings come from a rolling seven-day [CKB Pulse](https://pulse.lusocryptolabs.com/digest?p=week&lang=en) snapshot with its own cutoff.', '',
    'The weekly JSON includes the stories, sources and developer activity. The separate `analysis.json` records daily figures, weekly sentiment, distinct Telegram participants across the week and any coverage gaps. A person who participates on multiple days counts once for the week.', '',
    '| Reporting week | PDF | Markdown | JSON | Weekly statistics |', '| --- | --- | --- | --- | --- |'];
  for (const end of weeks) {
    const dir = folder(end) + '/';
    const links = formats.map((ext, i) => '[' + ['PDF', 'Markdown', 'JSON'][i] + '](' + dir + weeklyStem(end) + '.' + ext + ')');
    lines.push('| [' + weekPeriod(end) + '](' + dir + ') | ' + links.join(' | ') + ' | [Analysis](' + dir + 'analysis.json) |');
  }
  return lines.join('\n') + '\n';
}

// Independent of the daily feed and analysis fetches. Only complete Sunday bundles
// are indexed. Keep earlier issues even after they leave the site's rolling index.
export async function preserveWeekly(repo, fetcher = fetch, through, source) {
  if (!validDate(through)) throw new Error('Expected --through YYYY-MM-DD (UTC).');
  const root = resolve(repo);
  const library = join(root, 'weekly');
  const daily = await inventory(root);
  const { found, analysis } = daily.hasWeekly ? await inventory(library, true) : { found: new Map(), analysis: new Set() };
  async function get(file, type, limit = 1024 * 1024) {
    if (!source) return download(fetcher, '/weekly/' + file, type, limit);
    const path = join(source, file);
    const info = await lstat(path);
    if (!info.isFile() || info.size > limit) throw new Error('Invalid weekly source: ' + file);
    return readFile(path);
  }
  const { days, editionSha256 } = publishedDates(await get('briefings.json', 'application/json'), through);
  const complete = day => found.get(day)?.size === formats.length && analysis.has(day);
  for (const end of found.keys()) {
    if (!complete(end) && !days.includes(end)) throw new Error('Incomplete historical week: ' + end);
  }
  const weeks = [...new Set([...found.keys(), ...days])].sort().reverse();
  if (!weeks.length) return { archived: 0, latest: null, changed: [] };
  const stage = await mkdtemp(join(root, '.weekly-'));
  const changes = [];
  try {
    for (const end of days) {
      if (new Date(end).getUTCDay() !== 0 || !editionSha256[end]) throw new Error('Invalid weekly index for ' + end);
      const stem = weeklyStem(end);
      const previous = join(library, folder(end));
      if (complete(end) && sha(await readFile(join(previous, stem + '.json'))) === editionSha256[end]
        && JSON.parse(await readFile(join(previous, 'analysis.json'))).editionSha256 === editionSha256[end]) continue;
      const json = await get(stem + '.json', 'application/json');
      if (sha(json) !== editionSha256[end]) throw new Error('Weekly JSON does not match the published index for ' + end);
      const md = await get(stem + '.md', ['text/markdown', 'text/plain', 'application/octet-stream']);
      const stats = weeklyAnalysis(end, json, md);
      const pdf = await get(stem + '.pdf', 'application/pdf', 25 * 1024 * 1024);
      await checkPdf(end, pdf, 'Nervos Weekly · ' + weekPeriod(end));
      const dest = join(stage, end);
      await mkdir(dest);
      for (const [ext, content] of Object.entries({ pdf, md, json })) await writeFile(join(dest, stem + '.' + ext), content);
      await writeFile(join(dest, 'analysis.json'), JSON.stringify(stats, null, 2) + '\n');
      changes.push(end);
    }
    await writeFile(join(stage, 'weekly.md'), weeklyReadme(weeks));
    const dates = [...daily.found.keys()].sort().reverse();
    if (dates.length) await writeFile(join(stage, 'README.md'), readme(dates, daily.analysis, true));
    for (const end of changes) {
      const dest = join(library, folder(end));
      await mkdir(dest, { recursive: true });
      for (const name of await readdir(join(stage, end))) await rename(join(stage, end, name), join(dest, name));
    }
    await rename(join(stage, 'weekly.md'), join(library, 'README.md'));
    if (dates.length) await rename(join(stage, 'README.md'), join(root, 'README.md'));
    return { archived: weeks.length, latest: weeks[0], changed: changes };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    repo: { type: 'string' }, 'index-only': { type: 'boolean' }, through: { type: 'string' },
    'weekly-only': { type: 'boolean' }, 'weekly-source': { type: 'string' },
  } });
  if (!values.repo) throw new Error('Usage: node scripts/preserve-briefings.mjs --repo <archive-checkout> [--through YYYY-MM-DD] [--index-only]');
  if (values['weekly-source'] && !values['weekly-only']) throw new Error('Use --weekly-source with --weekly-only.');
  const result = values['weekly-only'] ? await preserveWeekly(values.repo, fetch, values.through, values['weekly-source'])
    : await preserveBriefings(values.repo, fetch, values['index-only'], values.through);
  console.log(JSON.stringify(result));
}
