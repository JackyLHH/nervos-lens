// Keep the newest edition independent of the public media mirror. Older
// downloads can be served from it only after the edition inputs match.
import { mkdir, readdir, rename, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { readArchiveIndex } from './edition-archive.mjs';
import { describeAsset, editionKey } from './edition-assets.mjs';

export async function publishedMedia(fetcher = fetch, now = Date.now()) {
  try {
    const response = await fetcher('https://jackylhh.github.io/nervos-lens/editions/archive-index.json',
      { signal: AbortSignal.timeout(8000), redirect: 'error', cache: 'no-store' });
    if (response.status !== 200) return [];
    const data = await response.text();
    if (data.length > 262144) return [];
    return readArchiveIndex(JSON.parse(data), now).entries;
  } catch {
    console.warn('No validated media mirror. Serving local files.');
    return [];
  }
}

export function matchPublishedMedia(entry, latest, key, art, mirror) {
  const { day, home, pdf, jpg } = entry.files;
  if (home || day === latest || !entry.archiveInput) return false;
  const item = mirror.find(candidate => candidate.day === day);
  if (!item || item.key !== editionKey(entry, key, art)) return false;
  return [pdf, jpg].every(path => item.files.some(file => file.path === path))
    && (!art || item.files.some(file => file.path === art.path && file.sha256 === art.sha256));
}

export async function prepareCovers(editions, versions) {
  const covers = {};
  for (const { files } of editions) {
    if (files.home) continue;
    const src = '/editions/' + files.name + '-' + versions[files.jpg] + '.webp';
    await sharp('public' + files.jpg).resize({ width: 460, withoutEnlargement: true })
      .webp({ quality: 81 }).toFile('public' + src);
    covers[files.jpg] = src;
  }
  const keep = new Set(Object.values(covers));
  for (const name of await readdir('public/editions')) {
    if (/^Nervos-Today-\d{4}-\d\d-\d\d-[a-f0-9]{12}\.webp$/.test(name) && !keep.has('/editions/' + name)) {
      await unlink('public/editions/' + name);
    }
  }
  return covers;
}

// Only trim a disposable Vercel build after all full-resolution print work.
// Never modify the publisher's artwork, preview checkout or GitHub Pages source.
export async function offload(editions, key, latest) {
  if (process.env.VERCEL !== '1' || !['production', 'preview'].includes(process.env.VERCEL_ENV)
      || !/^\/vercel\/path\d+(\/|$)/.test(process.cwd())) return [];
  const mirror = await publishedMedia();
  const downloads = [];
  const keep = new Set();
  for (const entry of editions) {
    const art = entry.artwork && await describeAsset(entry.artwork);
    if (matchPublishedMedia(entry, latest, key, art, mirror)) {
      downloads.push(entry.files.pdf, entry.files.jpg);
    } else if (art) keep.add(art.path);
  }
  const dir = 'node_modules/.cache/lens-build-inputs';
  await mkdir(dir, { recursive: true });
  let saved = 0;
  for (const path of downloads) {
    saved += (await stat('public' + path)).size;
    await rename('public' + path, join(dir, path.split('/').at(-1)));
  }
  for (const name of await readdir('public/press')) {
    const path = '/press/' + name;
    if (!/^(?:lead-\d{4}-\d\d-\d\d|ckb-full-nodes|ckb-signing-gear|fiber-payment-channel)\.png$/.test(name) || keep.has(path)) continue;
    const original = join(dir, name);
    await rename('public' + path, original);
    saved += (await stat(original)).size;
    if (editions.some(e => e.artwork === path)) {
      // A screen-sized copy keeps past articles usable during a Pages outage.
      const info = await sharp(original).resize({ width: 1000, withoutEnlargement: true })
        .png({ palette: true, effort: 3 }).toFile('public' + path);
      saved -= info.size;
    }
  }
  console.log('Archived downloads:', downloads.length, 'Deployment bytes saved:', saved);
  return downloads;
}
