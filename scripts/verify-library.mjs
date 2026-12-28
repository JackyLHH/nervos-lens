// Inspect the Git index so an untracked file or local edit cannot count as a published edition.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const [root, expected] = process.argv.slice(2);
if (!root) throw new Error('Pass the staged archive checkout.');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 32 * 1024 * 1024 });
const tracked = git('ls-files', '--stage', '-z').toString().split('\0').filter(Boolean);
const files = new Set();
const dates = new Set();
const weeks = new Set();
for (const row of tracked) {
  const [mode, file] = row.split('\t');
  if (!mode.startsWith('100644 ') || !file || row.split('\t').length !== 2) throw new Error('Unexpected file mode or name.');
  files.add(file);
  if (file === 'README.md' || file === 'weekly/README.md') continue;
  const weekly = file.startsWith('weekly/');
  const date = file.split('/')[weekly ? 3 : 2];
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date
    || (weekly && new Date(date).getUTCDay() !== 0)) {
    throw new Error('Unexpected publication path.');
  }
  const folder = (weekly ? 'weekly/' : '') + date.slice(0, 4) + '/' + date.slice(5, 7) + '/' + date + '/';
  const stem = weekly ? 'Nervos-Weekly-' : 'Nervos-Today-';
  if (!['analysis.json', ...['md', 'pdf', 'json'].map(ext => stem + date + '.' + ext)]
    .some(name => file === folder + name)) throw new Error('Unexpected archive filename.');
  (weekly ? weeks : dates).add(date);
}
if (!dates.size || files.size !== 4 * (dates.size + weeks.size) + 1 + Number(weeks.size > 0)
  || !files.has('README.md') || (weeks.size > 0 && !files.has('weekly/README.md'))
  || (expected && !dates.has(expected))) throw new Error('Missing a required report or file.');
const changed = git('diff', '--cached', '--no-renames', '--name-status').toString().trim().split('\n').filter(Boolean);
const verify = new Set(expected ? [expected] : []);
const verifyWeeks = new Set();
for (const change of changed) {
  const [status, file] = change.split('\t');
  if (!['A', 'M'].includes(status) || !files.has(file)) throw new Error('No deletions or renames allowed.');
  if (file === 'README.md' || file === 'weekly/README.md') continue;
  if (file.startsWith('weekly/')) verifyWeeks.add(file.split('/')[3]);
  else verify.add(file.split('/')[2]);
}
for (const date of verify) {
  const prefix = ':' + date.slice(0, 4) + '/' + date.slice(5, 7) + '/' + date + '/';
  const edition = git('show', prefix + 'Nervos-Today-' + date + '.json');
  const analysis = JSON.parse(git('show', prefix + 'analysis.json'));
  if (JSON.parse(edition).reportingDate !== date || analysis.reportingDate !== date ||
    analysis.editionSha256 !== createHash('sha256').update(edition).digest('hex')) {
    throw new Error('Analysis and edition do not match for ' + date);
  }
}
for (const date of verifyWeeks) {
  const prefix = ':weekly/' + date.slice(0, 4) + '/' + date.slice(5, 7) + '/' + date + '/';
  const edition = git('show', prefix + 'Nervos-Weekly-' + date + '.json');
  const data = JSON.parse(edition);
  const analysis = JSON.parse(git('show', prefix + 'analysis.json'));
  if (data.edition !== 'Nervos Weekly' || data.end !== date || analysis.end !== date || analysis.start !== data.start ||
    analysis.editionSha256 !== createHash('sha256').update(edition).digest('hex')) {
    throw new Error('Weekly analysis and edition do not match for ' + date);
  }
}
console.log(JSON.stringify({ editions: dates.size, latest: [...dates].sort().at(-1), checked: [...verify],
  weeks: weeks.size, latestWeek: [...weeks].sort().at(-1), checkedWeeks: [...verifyWeeks] }));
