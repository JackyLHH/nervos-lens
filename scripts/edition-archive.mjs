// Only copy verified, public edition files into the GitHub Pages artifact.
// Never publish public/ wholesale or carry files over from an older build.
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { digestWidths } from '../lib/digest-layout.ts';
import { siteArchiveLimit } from '../lib/briefing-archive.ts';
import { discussionSummaryArchiveDays, discussionSummaryCategories } from '../lib/discussion-summary-categories.ts';

const dayMs = 86_400_000;
const maxArchiveBytes = 975_000_000;
const indexPath = 'editions/archive-index.json';
const artwork = ['/press/ckb-full-nodes.png', '/press/ckb-signing-gear.png', '/press/fiber-payment-channel.png'];

function exact(value, fields) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function hash(value) {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

function dateOf(day) {
  const time = typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) ? Date.parse(day) : NaN;
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== day) throw new Error('Invalid archive date.');
  return time;
}

function validLayout(layout) {
  if (!exact(layout, ['columns', 'split']) || !digestWidths.includes(layout.split)
    || !Array.isArray(layout.columns) || layout.columns.length > 2
    || !layout.columns.every(column => Array.isArray(column) && column.length)) return false;
  const indices = layout.columns.flat();
  return indices.length <= discussionSummaryCategories.length
    && indices.every((_, i) => indices.includes(i));
}

function checkMetadata(file) {
  if (!exact(file, ['path', 'size', 'sha256']) || !hash(file.sha256) || typeof file.path !== 'string'
    || !Number.isSafeInteger(file.size) || file.size < 1 || file.size >= maxArchiveBytes) {
    throw new Error('Invalid archive file metadata.');
  }
  if (artwork.includes(file.path)) return;
  const dated = /^\/editions\/Nervos-Today-(\d{4}-\d\d-\d\d)\.(jpg|pdf)$/.exec(file.path)
    ?? /^\/press\/lead-(\d{4}-\d\d-\d\d)\.png$/.exec(file.path);
  if (!dated) throw new Error('Unexpected archive file path.');
  dateOf(dated[1]);
  return dated[1];
}

function archiveFiles(index) {
  const files = new Map();
  for (const { files: entries } of index.entries) {
    for (const file of entries) {
      const prior = files.get(file.path);
      if (prior && (prior.sha256 !== file.sha256 || prior.size !== file.size)) {
        throw new Error('Conflicting metadata for shared archive file.');
      }
      files.set(file.path, file);
    }
  }
  return [...files.values()];
}

export function readArchiveIndex(value, now = Date.now()) {
  if (!exact(value, ['version', 'entries']) || value.version !== 1 || !Array.isArray(value.entries)
    || !Number.isFinite(now)) throw new Error('Invalid archive index.');
  const today = Math.floor(now / dayMs) * dayMs;
  const seen = new Set();
  const entries = value.entries.filter(entry => {
    if (!exact(entry, ['day', 'key', 'layout', 'files']) || !hash(entry.key) || !validLayout(entry.layout)
      || !Array.isArray(entry.files) || ![2, 3].includes(entry.files.length)) throw new Error('Invalid archive entry.');
    const day = dateOf(entry.day);
    if (day >= today || seen.has(day)) throw new Error('Expected unique completed UTC days.');
    seen.add(day);
    const types = new Set();
    for (const file of entry.files) {
      const fileDay = checkMetadata(file);
      if (fileDay && fileDay !== entry.day) throw new Error('Archive file date does not match its edition.');
      types.add(file.path.slice(-3));
    }
    if (!types.has('jpg') || !types.has('pdf') || types.size !== entry.files.length) {
      throw new Error('Expected one JPG, one PDF and at most one illustration per edition.');
    }
    // Filenames use reporting dates. Their archive URL uses the following UTC day.
    return day >= today - discussionSummaryArchiveDays * dayMs;
  });
  if (!entries.length) throw new Error('Refusing to publish an empty archive.');
  if (entries.length > siteArchiveLimit) throw new Error('Too many editions for the website.');
  const index = { version: 1, entries };
  const total = archiveFiles(index).reduce((bytes, file) => bytes + file.size, Buffer.byteLength(JSON.stringify(index)) + 1);
  if (total >= maxArchiveBytes) throw new Error('Archive must be smaller than 975,000,000 bytes.');
  return index;
}

export function verifyFile(file, bytes) {
  checkMetadata(file);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== file.size) throw new Error('Archive file size mismatch.');
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const valid = file.path.endsWith('.pdf')
    ? data.toString('latin1', 0, 5) === '%PDF-' && data.subarray(-32).toString('latin1').trimEnd().endsWith('%%EOF')
    : file.path.endsWith('.jpg')
      ? data.toString('hex', 0, 3) === 'ffd8ff' && data.subarray(-2).toString('hex') === 'ffd9'
      : data.toString('hex', 0, 16) === '89504e470d0a1a0a0000000d49484452'
        && data.subarray(-12).toString('hex') === '0000000049454e44ae426082';
  if (!valid) throw new Error('Invalid archive file format: ' + file.path);
  if (createHash('sha256').update(data).digest('hex') !== file.sha256) {
    throw new Error('Archive SHA-256 mismatch: ' + file.path);
  }
  return bytes;
}

async function readPublic(dir, name, limit) {
  const path = join(dir, name);
  const info = await lstat(path);
  if (!info.isFile() || info.nlink !== 1 || info.size > limit) throw new Error('Unsafe or oversized archive input.');
  return readFile(path);
}

export async function stageArchive(root = process.cwd(), now = Date.now()) {
  const source = join(root, 'public');
  for (const folder of [source, join(source, 'editions')]) {
    if (!(await lstat(folder)).isDirectory()) throw new Error('Invalid public archive directory.');
  }
  const index = readArchiveIndex(JSON.parse(await readPublic(source, indexPath, 256 * 1024)), now);
  const files = archiveFiles(index);
  const hasArt = files.some(file => file.path.startsWith('/press/'));
  if (hasArt && !(await lstat(join(source, 'press'))).isDirectory()) throw new Error('Invalid artwork directory.');

  const staging = await mkdtemp(join(root, '.stage-archive-'));
  try {
    await mkdir(join(staging, 'editions'));
    if (hasArt) await mkdir(join(staging, 'press'));
    let bytes = 0;
    for (const file of files) {
      const name = file.path.slice(1);
      const data = verifyFile(file, await readPublic(source, name, file.size));
      await writeFile(join(staging, name), data, { flag: 'wx' });
      bytes += data.length;
    }
    const json = JSON.stringify(index) + '\n';
    await writeFile(join(staging, indexPath), json, { flag: 'wx' });
    // A nonempty destination makes the rename fail. The deployment job uses a clean checkout.
    await rename(staging, join(root, 'dist-archive'));
    return { editions: index.entries.length, assets: files.length, bytes: bytes + Buffer.byteLength(json) };
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await stageArchive()));
}
