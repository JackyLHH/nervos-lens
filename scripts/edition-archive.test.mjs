import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readArchiveIndex, stageArchive, verifyFile } from './edition-archive.mjs';

const now = Date.parse('2026-12-19T22:00:00Z');
const day = age => new Date(now - age * 86_400_000).toISOString().slice(0, 10);
const samples = {
  jpg: Buffer.from('ffd8ff010203ffd9', 'hex'),
  pdf: Buffer.from('%PDF-1.7\nArchive\n%%EOF\n'),
  png: Buffer.from('89504e470d0a1a0a0000000d494844520000000049454e44ae426082', 'hex'),
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function metadata(path, data = samples[path.slice(-3)]) {
  return { path, size: data.length, sha256: sha(data) };
}
function edition(age, illustration) {
  const date = day(age);
  const files = ['jpg', 'pdf'].map(type => metadata('/editions/Nervos-Today-' + date + '.' + type));
  if (illustration) files.push(metadata('/press/' + illustration + '.png'));
  return { day: date, key: sha(date), layout: { columns: [[0, 2], [1]], split: 48 }, files };
}
const index = (...entries) => ({ version: 1, entries });

test('limit website media to 17 issues, including gaps between reporting dates', () => {
  const current = Array.from({ length: 17 }, (_, i) => edition(i === 16 ? 60 : i + 1));
  assert.deepEqual(readArchiveIndex(index(...current, edition(61)), now), index(...current));
  assert.throws(() => readArchiveIndex(index(...current, edition(31)), now), /Too many/);
  for (const value of [index(), index(edition(61)), index(edition(0)), index(edition(-1)),
    index(edition(1), edition(1)), index({ ...edition(1), day: '2026-11-31' })]) {
    assert.throws(() => readArchiveIndex(value, now));
  }
});

test('reject paths outside the dated allowlist and malformed, duplicate or incomplete editions', () => {
  const bad = mutation => {
    const row = edition(1);
    mutation(row);
    assert.throws(() => readArchiveIndex(index(row), now));
  };
  for (const path of ['../../.env', 'https://nervoslens.top/editions/latest.json', '/editions/../private.jpg',
    '/editions/%2e%2e/private.jpg', '/editions/Nervos-Today-' + day(1) + '-home.jpg',
    '/editions/Nervos-Today-' + day(2) + '.jpg', '/editions/Nervos-Today-' + day(1) + '.jpg?q=1']) {
    bad(entry => { entry.files[0].path = path; });
  }
  bad(entry => { entry.key = 'A'.repeat(64); });
  bad(entry => { entry.files[1].size = 1.5; });
  bad(entry => { entry.files[0].sha256 = 'invalid'; });
  bad(entry => { entry.files[1] = entry.files[0]; });
  bad(entry => { entry.files[1] = metadata('/press/ckb-signing-gear.png'); });
  bad(entry => { entry.files.push(metadata('/press/lead-' + day(2) + '.png')); });
  bad(entry => { entry.layout.columns = [[0], [0]]; });
  bad(entry => { entry.layout.private = 'do not publish'; });
  bad(entry => { entry.files[0].other = 'do not publish'; });
});

test('signature, completeness, size and digest checks are independent', () => {
  for (const file of edition(1, 'lead-' + day(1)).files) {
    const bytes = samples[file.path.slice(-3)];
    assert.equal(verifyFile(file, bytes), bytes);
    assert.throws(() => verifyFile(file, bytes.subarray(1)), /size/);
    assert.throws(() => verifyFile({ ...file, sha256: sha('different') }, bytes), /SHA/);
    for (const invalid of [Buffer.from('<html>'), bytes.subarray(0, bytes.length - 3)]) {
      assert.throws(() => verifyFile(metadata(file.path, invalid), invalid), /format/);
    }
  }
});

test('count shared assets once, require consistent metadata and enforce the total byte limit', () => {
  const rows = [edition(2, 'ckb-full-nodes'), edition(1, 'ckb-full-nodes')];
  for (const row of rows) row.files[2].size = 500_000_000;
  assert.doesNotThrow(() => readArchiveIndex(index(...rows), now));
  rows[1].files[2].size++;
  assert.throws(() => readArchiveIndex(index(...rows), now), /Conflicting/);
  rows[1].files[2].path = '/press/fiber-payment-channel.png';
  assert.throws(() => readArchiveIndex(index(...rows), now), /975,000,000/);
});

async function fixture(t, entries) {
  const root = await mkdtemp(join(tmpdir(), 'edition-archive-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, 'public');
  for (const folder of ['editions', 'press']) await mkdir(join(dir, folder), { recursive: true });
  await writeFile(join(dir, 'editions/archive-index.json'), JSON.stringify(index(...entries)));
  for (const { files } of entries) {
    for (const file of files) await writeFile(join(dir, file.path), samples[file.path.slice(-3)]);
  }
  return { root, dir, out: join(root, 'dist-archive') };
}

test('the Pages artifact contains only validated files and a trimmed index, never home or private files', async t => {
  const retained = [edition(1, 'ckb-signing-gear'), edition(2, 'ckb-signing-gear'), edition(60)];
  const { root, dir, out } = await fixture(t, [...retained, edition(61, 'lead-' + day(61))]);
  await writeFile(join(dir, 'editions/latest.json'), '{}');
  await writeFile(join(dir, 'editions/Nervos-Today-' + day(1) + '-home.pdf'), samples.pdf);
  await writeFile(join(dir, 'press/private.png'), samples.png);
  const stats = await stageArchive(root, now);
  assert.equal(stats.editions, 3);
  assert.equal(stats.assets, 7);
  const manifest = await readFile(join(out, 'editions/archive-index.json'));
  assert.deepEqual(JSON.parse(manifest), index(...retained));
  assert.deepEqual((await readdir(out)).sort(), ['editions', 'press']);
  assert.deepEqual(await readdir(join(out, 'press')), ['ckb-signing-gear.png']);
  assert.equal((await readdir(join(out, 'editions'))).length, 7);
  assert.equal(stats.bytes, manifest.length + samples.png.length + 3 * (samples.pdf.length + samples.jpg.length));
  await assert.rejects(stageArchive(root, now));
  assert.deepEqual(await readFile(join(out, 'editions/archive-index.json')), manifest);
});

test('a missing, corrupt or linked asset aborts before a deployable directory exists', async t => {
  const row = edition(1);
  const { root, dir, out } = await fixture(t, [row]);
  const file = join(dir, row.files[1].path);
  await writeFile(file, Buffer.alloc(samples.pdf.length));
  await assert.rejects(stageArchive(root, now), /format/);
  await rm(file);
  await assert.rejects(stageArchive(root, now), /ENOENT/);
  const target = join(root, 'private-file.pdf');
  await writeFile(target, samples.pdf);
  await symlink(target, file);
  await assert.rejects(stageArchive(root, now), /Unsafe/);
  await assert.rejects(readdir(out), /ENOENT/);
  assert.deepEqual((await readdir(root)).sort(), ['private-file.pdf', 'public']);
});
