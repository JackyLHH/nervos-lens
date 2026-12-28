import { execFileSync } from 'node:child_process';
import { rename, writeFile } from 'node:fs/promises';

const day = 86400000;
const iso = ms => new Date(ms).toISOString().slice(0, 10);

export function lastCompleteWeek(now = Date.now()) {
  const today = Math.floor(now / day) * day;
  const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * day;
  return Array.from({ length: 7 }, (_, i) => iso(monday + (i - 7) * day));
}

// Look across the full stored date range. A missed week or an unavailable
// back issue must stay visible until all four files for that date exist.
export function auditWeek(tracked, through) {
  const first = '2026-12-14'; // first published Nervos Today issue
  const expected = Array.from({ length: 7 }, (_, i) => iso(Date.parse(through) - (6 - i) * day));
  const paths = new Set(tracked);
  const missing = [];
  for (let date = first; date <= through; date = iso(Date.parse(date) + day)) {
    const prefix = date.slice(0, 4) + '/' + date.slice(5, 7) + '/' + date + '/';
    if (!['analysis.json', ...['json', 'md', 'pdf'].map(ext => 'Nervos-Today-' + date + '.' + ext)]
      .every(file => paths.has(prefix + file))) missing.push(date);
  }
  const missingWeeks = [];
  for (let end = '2026-12-27'; end <= through; end = iso(Date.parse(end) + 7 * day)) {
    const prefix = 'weekly/' + end.slice(0, 4) + '/' + end.slice(5, 7) + '/' + end + '/';
    if (!['analysis.json', ...['json', 'md', 'pdf'].map(ext => 'Nervos-Weekly-' + end + '.' + ext)]
      .every(file => paths.has(prefix + file))) missingWeeks.push(end);
  }
  return { from: expected[0], through, archivedThisWeek: expected.filter(d => d >= first && !missing.includes(d)).length, missing, missingWeeks };
}

if (import.meta.main) {
  const [repo, end, report] = process.argv.slice(2);
  if (!repo) console.log(lastCompleteWeek().at(-1));
  else {
    if (!end || !report || !/^\d{4}-\d\d-\d\d$/.test(end) || iso(Date.parse(end)) !== end) throw new Error('Invalid reporting cutoff.');
    const files = execFileSync('git', ['-C', repo, 'ls-tree', '-r', '--name-only', 'HEAD'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const result = auditWeek(files.trim().split('\n'), end);
    const log = JSON.stringify({ checkedAt: new Date().toISOString(), ...result });
    await writeFile(report + '.tmp', log + '\n');
    await rename(report + '.tmp', report);
    console.log(log);
    if (result.missing.length || result.missingWeeks.length) {
      console.error('Missing days or weeks. Recheck the public indexes on the next run and investigate older gaps.');
      process.exitCode = 2;
    }
  }
}
