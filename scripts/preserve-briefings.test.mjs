import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PDFDocument, PageSizes } from 'pdf-lib';
import { preserveBriefings, preserveWeekly } from './preserve-briefings.mjs';

const origin = 'https://nervoslens.top';
const older = '2026-12-31';
const newest = '2027-01-01';
const next = day => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
const path = day => join(day.slice(0, 4), day.slice(5, 7), day);
const name = day => 'Nervos-Today-' + day;
const file = (repo, day, ext) => join(repo, path(day), name(day) + '.' + ext);

async function checkout(t) {
  const dir = await mkdtemp(join(tmpdir(), 'nervos-archive-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function source(dates, options = {}) {
  const calls = [];
  const edition = day => ({
    publication: 'Nervos Lens', reportingDate: day, windowStart: day + 'T00:00:00Z',
    windowEnd: next(day) + 'T00:00:00Z', generatedAt: next(day) + 'T02:00:00Z',
    url: origin + '/?view=digest&day=' + next(day), sources: ['x'],
    downloads: { markdown: origin + '/api/briefings?day=' + next(day), pdf: origin + '/editions/' + name(day) + '.pdf' },
    market: null, topStory: null, highlights: [], telegram: null, sentiment: null,
    ...options.json, ...options.revisions?.[day],
  });
  const editionSha256 = options.hashed ? Object.fromEntries(dates.map(day => [
    day, createHash('sha256').update(JSON.stringify(edition(day), null, 2) + '\n').digest('hex'),
  ])) : options.editionSha256;
  const fetcher = async (url, init) => {
    assert.equal(init.redirect, 'error');
    const { origin: host, pathname, search } = new URL(url);
    assert.equal(host, origin);
    calls.push(pathname + search);
    if (pathname === '/editions/briefings.json') return Response.json({ version: 1, dates, editionSha256 });
    const day = dates.find(day => pathname.startsWith('/editions/' + name(day) + '.') || search === '?day=' + next(day));
    assert.ok(day, url);
    if (pathname === '/api/briefings') {
      const label = new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'medium' });
      const md = '# ' + label + ' Daily Briefing\n\nReporting window (UTC): ' + label + '\n\n## Ecosystem Digest\n';
      return new Response(options.markdown ?? md + (options.append ?? ''), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
    }
    if (pathname.endsWith('.json')) return Response.json(edition(day));
    assert.equal(pathname, '/editions/' + name(day) + '.pdf');
    const pdf = await PDFDocument.create();
    pdf.setTitle('Nervos Today · ' + (options.pdfDate ?? day));
    pdf.setSubject(options.pdfStamp ?? 'Initial version');
    pdf.addPage(options.size ?? PageSizes.A4);
    if (options.secondPage) pdf.addPage();
    return new Response(await pdf.save(), { headers: { 'Content-Type': 'application/pdf' } });
  };
  return { fetcher, calls };
}

test('archives by UTC reporting day across years, then indexes daily statistics offline', async t => {
  const repo = await checkout(t);
  const { fetcher, calls } = source([older, newest]);
  assert.deepEqual(await preserveBriefings(repo, fetcher), { archived: 2, latest: newest, changed: [newest, older] });
  assert.ok(calls.includes('/api/briefings?day=2027-01-01'));
  assert.equal(calls.length, 7);
  for (const day of [older, newest]) {
    assert.equal(JSON.parse(await readFile(file(repo, day, 'json'))).reportingDate, day);
    assert.match(await readFile(file(repo, day, 'md'), 'utf8'), /Daily Briefing/);
    assert.equal((await PDFDocument.load(await readFile(file(repo, day, 'pdf')))).getPageCount(), 1);
  }
  const readme = join(repo, 'README.md');
  const initial = await readFile(readme, 'utf8');
  assert.ok(initial.indexOf('### 2027') < initial.indexOf('### 2026'));
  assert.match(initial, /permanently archived/);
  assert.match(initial, /Every Monday at 03:00 UTC/);
  assert.match(initial, /latest 17 editions of each publication/);
  assert.match(initial, /\[Methodology\]\(https:\/\/nervoslens\.top\/\?view=methodology\)/);
  assert.ok(!initial.includes('[Analysis]'));
  await writeFile(join(repo, path(older), 'analysis.json'), '{}');
  await preserveBriefings(repo, () => assert.fail('index-only used network'), true);
  assert.ok((await readFile(readme, 'utf8')).includes('[Analysis](2026/12/2026-12-31/analysis.json)'));
});

test('weekly sync accepts legacy and unavailable boards, refreshes recovered activity and rejects other days or raw fields', async t => {
  const repo = await checkout(t);
  const day = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const board = { asOf: next(day) + 'T01:00:00.000Z', day: { projects: [], people: ['alice'] }, news: [] };
  const sync = json => preserveBriefings(repo, source([day], { hashed: true, json, pdfStamp: JSON.stringify(json) }).fetcher, false, day);
  await sync({});
  await sync({ developerActivity: null });
  const before = await readFile(file(repo, day, 'pdf'));
  assert.deepEqual((await sync({ developerActivity: board })).changed, [day]);
  assert.notDeepEqual(await readFile(file(repo, day, 'pdf')), before);
  for (const developerActivity of [{ ...board, asOf: day + 'T01:00:00.000Z' }, { ...board, month: {} },
    { ...board, day: { ...board.day, events: [] } }]) {
    await assert.rejects(sync({ developerActivity }), /Unexpected public JSON fields/);
  }
  assert.deepEqual(JSON.parse(await readFile(file(repo, day, 'json'))).developerActivity, board);
});

test('checks only the newest complete issue, backfills holes and never prunes old editions', async t => {
  const repo = await checkout(t);
  await preserveBriefings(repo, source([older, newest]).fetcher);
  const oldPdf = await readFile(file(repo, older, 'pdf'));
  const initialPdf = await readFile(file(repo, newest, 'pdf'));
  const check = source([newest, older], { pdfStamp: 'Random browser timestamp' });
  assert.deepEqual((await preserveBriefings(repo, check.fetcher)).changed, []);
  assert.equal(check.calls.length, 3);
  assert.ok(!check.calls.some(url => url.endsWith('.pdf')));
  assert.deepEqual(await readFile(file(repo, newest, 'pdf')), initialPdf);
  await rm(file(repo, older, 'md'));
  const repair = source([newest, older], { pdfStamp: 'Rebuild' });
  assert.deepEqual((await preserveBriefings(repo, repair.fetcher)).changed, [older]);
  assert.ok(!repair.calls.some(url => url.endsWith('.pdf')));
  const revision = source([newest], { append: 'Correction', pdfStamp: 'Correction' });
  assert.deepEqual((await preserveBriefings(repo, revision.fetcher)).changed, [newest]);
  assert.notDeepEqual(await readFile(file(repo, newest, 'pdf')), initialPdf);
  assert.deepEqual((await preserveBriefings(repo, source([newest], {
    append: 'Correction', json: { sources: ['reddit'] },
  }).fetcher)).changed, [newest]);
  assert.ok((await readFile(join(repo, 'README.md'), 'utf8')).includes(older));
  assert.deepEqual(await readFile(file(repo, older, 'pdf')), oldPdf);
});

test('weekly cutoff includes Sunday and older gaps, skips future issues, preserves other editions and detects corrections', async t => {
  const repo = await checkout(t);
  const sunday = '2027-01-03';
  const week = ['2026-12-28', '2026-12-29', '2026-12-30', older, newest, '2027-01-02', sunday];
  const gap = '2026-12-23';
  const untouched = '2026-11-08';
  const future = '2027-01-05';
  const dates = [future, ...week, next(sunday), gap];
  await preserveBriefings(repo, source([untouched, older, future]).fetcher);
  const initial = source(dates, { hashed: true });
  const result = await preserveBriefings(repo, initial.fetcher, false, sunday);
  assert.deepEqual(result.changed, [...week.filter(day => day !== older).reverse(), gap]);
  assert.equal(result.archived, 10);
  assert.equal(initial.calls.length, 1 + 7 * 3);
  assert.ok(initial.calls.includes('/api/briefings?day=2027-01-04'));
  assert.ok(initial.calls.every(url => !url.includes(name(next(sunday))) && !url.includes(name(future))));
  assert.match(await readFile(join(repo, 'README.md'), 'utf8'), /Reporting day \| PDF \| Markdown \| JSON/);
  for (const day of [future, untouched]) assert.ok((await readFile(join(repo, 'README.md'), 'utf8')).includes(day));

  for (const hashed of [true, false]) {
    const check = source(dates, { hashed });
    assert.deepEqual((await preserveBriefings(repo, check.fetcher, false, sunday)).changed, []);
    assert.deepEqual(check.calls, ['/editions/briefings.json']);
  }
  const revised = source(dates, { hashed: true, revisions: { [gap]: { sources: ['reddit'] }, [future]: { sources: ['reddit'] } } });
  assert.deepEqual((await preserveBriefings(repo, revised.fetcher, false, sunday)).changed, [gap]);
  assert.equal(revised.calls.length, 4);
  assert.deepEqual(JSON.parse(await readFile(file(repo, gap, 'json'))).sources, ['reddit']);
  assert.deepEqual(JSON.parse(await readFile(file(repo, future, 'json'))).sources, ['x']);
});

test('through rejects unsafe dates, inconsistent manifests and edition races without changing the archive', async t => {
  const repo = await checkout(t);
  const noFetch = () => assert.fail('invalid date made a request');
  for (const value of ['', '../escape', '2026-02-29', '2027-01-01T00:00:00Z', null]) {
    await assert.rejects(preserveBriefings(repo, noFetch, false, value), /through/);
  }
  const beyond = source([newest]);
  assert.deepEqual(await preserveBriefings(repo, beyond.fetcher, false, older), { archived: 0, latest: null, changed: [] });
  assert.equal(beyond.calls.length, 1);
  for (const editionSha256 of [[], null, { [older]: 'not-a-hash' }, { [newest]: '0'.repeat(64) }, { [older]: '0'.repeat(64) }]) {
    await assert.rejects(preserveBriefings(repo, source([older], { editionSha256 }).fetcher, false, older), /index/);
  }
  assert.deepEqual(await readdir(repo), []);
});

test('invalid index, unexpected fields and mismatched or incomplete downloads leave no partial updates', async t => {
  const repo = await checkout(t);
  await writeFile(join(repo, 'README.md'), 'original');
  for (const dates of [[], ['../escape'], ['2026-11-31'], [older, older], Array.from({ length: 18 }, (_, i) => '2026-10-' + String(i + 1).padStart(2, '0'))]) {
    await assert.rejects(preserveBriefings(repo, source(dates).fetcher), /index/);
  }
  for (const bad of [
    { json: { reportingDate: newest } }, { json: { rawMessages: [] } },
    { json: { telegram: { date: older, paragraphs: [], messageCount: 7, participantCount: 1, senderId: 'private' } } },
    { markdown: '# Jan 1, 2027 Daily Briefing' }, { append: 'chat_id: 123' }, { append: 'file:///private/output' },
    { pdfDate: newest }, { secondPage: true }, { size: PageSizes.Letter },
  ]) {
    await assert.rejects(preserveBriefings(repo, source([older], bad).fetcher));
  }
  const ok = source([newest, older]).fetcher;
  await assert.rejects(preserveBriefings(repo, (url, init) =>
    url.endsWith(older + '.pdf') ? new Response('', { status: 404 }) : ok(url, init)), /404/);
  assert.deepEqual(await readdir(repo), ['README.md']);
  assert.equal(await readFile(join(repo, 'README.md'), 'utf8'), 'original');
});

test('rejects links and unexpected file names before writing or fetching', async t => {
  const repo = await checkout(t);
  const other = await checkout(t);
  const noFetch = () => assert.fail('unexpected request');
  await symlink(other, join(repo, '2026'));
  await assert.rejects(preserveBriefings(repo, noFetch), /Unsafe/);
  await assert.rejects(preserveBriefings(join(repo, '2026'), noFetch), /Unsafe/);
  await rm(join(repo, '2026'));
  await mkdir(join(repo, path(older)), { recursive: true });
  const pdf = file(repo, older, 'pdf');
  await symlink(join(other, 'leak'), pdf);
  await assert.rejects(preserveBriefings(repo, noFetch), /Unsafe/);
  await rm(pdf);
  await writeFile(file(repo, older, 'html'), 'bad');
  await assert.rejects(preserveBriefings(repo, noFetch), /filename/);
  assert.deepEqual(await readdir(other), []);
});

function weeklySource(dates, options = {}) {
  const calls = [];
  const weekly = new Map(dates.map(end => {
    const fromEnd = offset => new Date(Date.parse(end) + offset * 86_400_000).toISOString().slice(0, 10);
    const start = fromEnd(-6);
    const base = origin + '/weekly/Nervos-Weekly-' + end;
    const days = Array.from({ length: 7 }, (_, i) => ({ date: fromEnd(i - 6), archive: fromEnd(i - 5),
      x: 1, topics: 2, replies: 3, messages: 4, sample: 10, mood: null }));
    const label = 'Nervos Weekly · ' + new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' })
      .formatRange(new Date(start), new Date(end)).replace(/\s*–\s*/, '–');
    const json = JSON.stringify({ publication: 'Nervos Lens', edition: 'Nervos Weekly', start, end,
      generatedAt: next(end) + 'T03:00:00Z', lead: { headline: 'A story' }, highlights: [], telegram: ['News'],
      coverage: 'Partial', downloads: { pdf: base + '.pdf', jpg: base + '.jpg', markdown: base + '.md' },
      metrics: { days, participants: 4, sentiment: { start, end, sample: 10, mood: null, sources: ['x'], topics: [] } },
      ...options.json });
    const md = '# ' + label + '\n\nReporting window (UTC) · ' + start + ' to ' + end + ' inclusive\n'
      + '\n## A story\n\n## Community Sentiment\n\n## Ecosystem Digest\n';
    return [end, { json, label, md }];
  }));
  const editionSha256 = Object.fromEntries([...weekly].map(([end, { json }]) =>
    [end, options.hash ?? createHash('sha256').update(json).digest('hex')]));
  async function fetcher(url) {
    assert.ok(url.startsWith(origin + '/weekly/'));
    calls.push(url);
    if (url.endsWith('/briefings.json')) return Response.json({ version: 1, dates, editionSha256 });
    const [, end, ext] = url.match(/Nervos-Weekly-(\d{4}-\d\d-\d\d)\.(json|md|pdf)$/);
    const { json, label, md } = weekly.get(end);
    if (ext === 'md') return new Response(options.markdown ?? md, { headers: { 'Content-Type': 'text/plain' } });
    if (ext === 'json') return new Response(json, { headers: { 'Content-Type': 'application/json' } });
    const pdf = await PDFDocument.create();
    pdf.setTitle(options.title ?? label);
    pdf.addPage(PageSizes.A4);
    return new Response(await pdf.save(), { headers: { 'Content-Type': 'application/pdf' } });
  }
  return { fetcher, calls };
}

test('Weekly preserves the Sunday bundle, catches gaps and revisions, and coexists with Daily', async t => {
  const repo = await checkout(t);
  const first = '2026-12-27', later = '2027-01-03';
  const dir = join(repo, 'weekly', path(first));
  await preserveBriefings(repo, source([older]).fetcher);
  const daily = await readFile(file(repo, older, 'json'));
  const initial = weeklySource([later, first]);
  assert.deepEqual((await preserveWeekly(repo, initial.fetcher, first)).changed, [first]);
  assert.equal(initial.calls.length, 4);
  const json = await readFile(join(dir, 'Nervos-Weekly-' + first + '.json'));
  const analysis = JSON.parse(await readFile(join(dir, 'analysis.json')));
  assert.equal(analysis.editionSha256, createHash('sha256').update(json).digest('hex'));
  assert.equal(analysis.participants, 4);
  const repeat = weeklySource([first]);
  assert.deepEqual((await preserveWeekly(repo, repeat.fetcher, first)).changed, []);
  assert.equal(repeat.calls.length, 1);
  await rm(join(dir, 'analysis.json'));
  assert.deepEqual((await preserveWeekly(repo, weeklySource([later, first]).fetcher, later)).changed, [later, first]);
  const correction = weeklySource([first], { json: { coverage: 'Updated' } });
  assert.deepEqual((await preserveWeekly(repo, correction.fetcher, later)).changed, [first]);
  assert.equal(JSON.parse(await readFile(join(dir, 'analysis.json'))).coverage, 'Updated');
  const weeklyReadme = await readFile(join(repo, 'weekly/README.md'), 'utf8');
  assert.match(weeklyReadme, /2027\/01\/2027-01-03/);
  assert.match(weeklyReadme, /Monday through Sunday in UTC/);
  assert.match(weeklyReadme, /distinct Telegram participants across the week/);
  assert.match(weeklyReadme, /\[Daily archive\]\(\.\.\/\)/);
  await preserveBriefings(repo, () => assert.fail(), true);
  assert.match(await readFile(join(repo, 'README.md'), 'utf8'), /\[Browse Nervos Weekly\]\(weekly\/\)/);
  assert.deepEqual(await readFile(file(repo, older, 'json')), daily);
});

test('Weekly rejects mismatched dates, checksums, private data, and unsafe output folders', async t => {
  const repo = await checkout(t);
  const date = '2026-12-27';
  for (const options of [{ hash: '0'.repeat(64) }, { title: 'Another week' }, { json: { start: date } },
    { json: { rawMessages: [] } }, { json: { telegram: ['chat_id: 123'] } }, { markdown: '# Wrong issue' }]) {
    await assert.rejects(preserveWeekly(repo, weeklySource([date], options).fetcher, date));
  }
  await assert.rejects(preserveWeekly(repo, weeklySource(['2026-12-26']).fetcher, date));
  assert.deepEqual(await readdir(repo), []);
  await symlink(await checkout(t), join(repo, 'weekly'));
  await assert.rejects(preserveWeekly(repo, () => assert.fail(), date), /Unsafe/);
});
