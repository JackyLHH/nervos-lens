// Inspect the Git index so an untracked file or local edit cannot count as a published edition.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const [root, expected] = process.argv.slice(2);
if (!root) throw new Error('Pass the staged archive checkout.');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 32 * 1024 * 1024 });
const tracked = git('ls-files', '--stage', '-z').toString().split('\0').filter(Boolean);
const files = new Set();
const dates = new Set();
for (const row of tracked) {
  const [mode, file] = row.split('\t');
  if (!mode.startsWith('100644 ') || !file || row.split('\t').length !== 2) throw new Error('Unexpected file mode or name.');
  files.add(file);
  if (file === 'README.md') continue;
  const date = file.split('/')[2];
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new Error('Unexpected publication path.');
  }
  const folder = date.slice(0, 4) + '/' + date.slice(5, 7) + '/' + date + '/';
  if (!['analysis.json', ...['md', 'pdf', 'json'].map(ext => 'Nervos-Today-' + date + '.' + ext)]
    .some(name => file === folder + name)) throw new Error('Unexpected archive filename.');
  dates.add(date);
}
if (!dates.size || files.size !== 4 * dates.size + 1 || !files.has('README.md')
  || (expected && !dates.has(expected))) throw new Error('Missing a required report or file.');
const changed = git('diff', '--cached', '--no-renames', '--name-status').toString().trim().split('\n').filter(Boolean);
const verify = new Set(expected ? [expected] : []);
for (const change of changed) {
  const [status, file] = change.split('\t');
  if (!['A', 'M'].includes(status) || !files.has(file)) throw new Error('No deletions or renames allowed.');
  if (file !== 'README.md') verify.add(file.split('/')[2]);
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
console.log(JSON.stringify({ editions: dates.size, latest: [...dates].sort().at(-1), checked: [...verify] }));
