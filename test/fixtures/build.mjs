#!/usr/bin/env node
// Builds the small test libraries in test/fixtures/libraries/ that the tests use. Made with
// Boogie's own createLibrary and import of plain generated gradients: no real pictures or names.
// The three sample items keep fixed ids and times, because the tests know them.
// Two of them (LT24XY3DPJFLK, MKG8VYYQTA5SW) are then put in the shape Eagle writes, so tests
// that edit a record prove Boogie keeps what Eagle wrote, not only what Boogie wrote.
//
// Rebuild (normally never needed, the output is committed; needs `magick`):
//   node test/fixtures/build.mjs
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = join(ROOT, 'test/fixtures/libraries');
const TAG = 'Atelier Sam';
const SAMPLE = [
  { id: 'LT24XY3DPJFLK', name: '0051', lm: 1768535137009, from: '#c8b890', to: '#4a3a24' },
  {
    id: 'MKG8VYYQTA5SW',
    name: "Sam's prank at the studio",
    lm: 1768535175732,
    from: '#e8ece4',
    to: '#383c38',
  },
  {
    id: 'MKGA0LUUPY9BM',
    name: "Alex's pranks at the Studio",
    lm: 1768531649367,
    from: '#9c9286',
    to: '#46332e',
  },
];
const EMPTY_ROOT = {
  applicationVersion: '4.0.0',
  folders: [],
  smartFolders: [],
  quickAccess: [],
  tagsGroups: [],
  modificationTime: 1768529105282,
};
// A root as Eagle writes it, with the per-folder fields Boogie itself leaves out.
const SAMPLE_ROOT = {
  ...EMPTY_ROOT,
  folders: [
    {
      id: 'MCMAU0FCY6HY9',
      name: 'Sketches',
      description: '',
      children: [],
      modificationTime: 1751481450411,
      tags: [],
      extendTags: [],
      pinyin: 'Sketches',
      password: '',
      passwordTips: '',
      orderBy: 'NAME',
      sortIncrease: true,
    },
  ],
  modificationTime: 1768535326568,
};
const PICTURES = [
  'red-navy',
  'gold-olive',
  'teal-white',
  'plum-pink',
  'gray-black',
  'orange-brown',
];

process.env.BOOGIE_PICTURE_SEARCH = 'off';
mkdirSync(join(ROOT, '.tmp'), { recursive: true });
const work = mkdtempSync(join(ROOT, '.tmp', 'fixtures-'));
const pics = join(work, 'pics');
const config = join(work, 'home/config');
mkdirSync(pics, { recursive: true });
mkdirSync(config, { recursive: true });
const magick = (...args) => execFileSync('magick', args);

// Fixed "added" dates (2026-01-16), so a test that filters by "Today" or sorts by date gets the
// same answer on any day the fixtures were built.
const ADDED = 1768535300000;
function setAdded(rec, t) {
  rec.modificationTime = t;
  rec.btime = rec.mtime = Math.floor(t / 1000) * 1000;
}

// An item record as Eagle leaves it after a later save: `lastModified` moved to the end (after
// `palettes` and `order`), and its editor's `$$hashKey` in the palette swatches (on all but the
// last, as in a record Eagle wrote).
function eagleShape(rec, firstKey) {
  const { lastModified, ...rest } = rec;
  const palettes = rest.palettes.map((sw, i, all) =>
    i < all.length - 1 ? { ...sw, $$hashKey: `object:${firstKey + i}` } : sw,
  );
  return { ...rest, palettes, lastModified };
}
const EAGLE_SHAPED = { LT24XY3DPJFLK: 4210, MKG8VYYQTA5SW: 5340 };

// Vite loads the TypeScript core, the same way `npm run dev:web` does.
const vite = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  optimizeDeps: { noDiscovery: true }, // else it crawls the whole folder for browser deps
  server: { middlewareMode: true, hmr: false, watch: null },
});
const { createCoreHost } = await vite.ssrLoadModule('/src/core/service/index.ts');
const host = await createCoreHost({
  paths: {
    config,
    cache: join(work, 'home/cache'),
    data: join(work, 'home/data'),
    tmp: join(work, 'home/cache/tmp'),
  },
  deps: {
    eagleMonitor: { check: async () => ({ running: false, openLibraryPath: null }) },
    dropbox: { check: async () => ({ state: 'idle', detail: 'Up to date' }) },
  },
  discovery: { home: join(work, 'no-home') },
});

async function build(name, files, tags) {
  const lib = join(OUT, `${name}.library`);
  if (existsSync(lib)) rmSync(lib, { recursive: true }); // our own generated output
  mkdirSync(OUT, { recursive: true });
  await host.api.createLibrary(OUT, name);
  const { jobId } = await host.api.importPaths(files, { tags, onDuplicate: 'keep-both' });
  for (let i = 0; ; i++) {
    const job = (await host.api.listJobs()).find((j) => j.jobId === jobId);
    if (job && job.state !== 'running') break;
    if (i > 3000) throw new Error('import did not finish');
    await new Promise((r) => setTimeout(r, 20));
  }
  await host.api.closeLibrary();
  return lib;
}

// sample: three pictures big enough to get a thumbnail, tagged, in no folder, plus one folder.
const sampleFiles = SAMPLE.map((s) => {
  const f = join(pics, `${s.name}.jpg`);
  magick('-size', '900x1100', `gradient:${s.from}-${s.to}`, '-quality', '70', f);
  return f;
});
const sample = await build('sample', sampleFiles, [TAG]);
// Its root and backups as Eagle leaves them (one folder; the backup from before it was made).
writeFileSync(join(sample, 'metadata.json'), JSON.stringify(SAMPLE_ROOT));
const backups = join(sample, 'backup');
for (const f of readdirSync(backups)) rmSync(join(backups, f)); // ours, just made by createLibrary
writeFileSync(join(backups, 'backup-2026-01-15 18.08.01.280.json'), JSON.stringify(EMPTY_ROOT));
writeFileSync(join(backups, 'backup-2026-01-15 19.49.04.483.json'), JSON.stringify(SAMPLE_ROOT));
const images = join(sample, 'images');
for (const dir of readdirSync(images)) {
  const meta = join(images, dir, 'metadata.json');
  const rec = JSON.parse(readFileSync(meta, 'utf8'));
  const s = SAMPLE.find((x) => x.name === rec.name);
  rec.id = s.id;
  rec.lastModified = s.lm;
  setAdded(rec, ADDED + SAMPLE.indexOf(s));
  if (s.id === SAMPLE[0].id) rec.order = { LSWHRPBU3BR11: '1708903185351.5' }; // a folder it no longer has
  const out = s.id in EAGLE_SHAPED ? eagleShape(rec, EAGLE_SHAPED[s.id]) : rec;
  writeFileSync(meta, JSON.stringify(out));
  renameSync(join(images, dir), join(images, `${s.id}.info`));
}
writeFileSync(join(sample, 'mtime.json'), '{}'); // Eagle leaves it empty until something changes
writeFileSync(join(sample, 'tags.json'), JSON.stringify({ historyTags: [TAG], starredTags: [] }));

// pictures: small untagged jpgs (shown without a thumbnail file, like Eagle does), all different.
const pictureFiles = PICTURES.flatMap((pair, i) =>
  ['jpg', 'jpeg'].map((ext, j) => {
    const f = join(pics, `${pair} ${i}${j ? ' b' : ''}.${ext}`);
    magick('-size', `${64 + i * 8}x${48 + j * 16}`, `gradient:${pair}`, f);
    return f;
  }),
);
const pictures = await build('pictures', pictureFiles, []);
await host.close();
await vite.close();
const pictureRecs = readdirSync(join(pictures, 'images')).map((dir) => {
  const meta = join(pictures, 'images', dir, 'metadata.json');
  return { meta, rec: JSON.parse(readFileSync(meta, 'utf8')) };
});
const firstAdded = Math.min(...pictureRecs.map((p) => p.rec.modificationTime));
// Ids and write times come from the fixed "added" date too, so a rebuild gives the same bytes.
const WRITTEN = ADDED + 120_000;
const mtimes = {};
pictureRecs.sort((a, b) => a.rec.modificationTime - b.rec.modificationTime);
for (const [i, { meta, rec }] of pictureRecs.entries()) {
  setAdded(rec, ADDED + 60_000 + rec.modificationTime - firstAdded); // after sample, same order
  const id = `${rec.modificationTime.toString(36).toUpperCase()}PIC${String(i).padStart(2, '0')}`;
  rec.id = id;
  rec.lastModified = mtimes[id] = WRITTEN + i;
  writeFileSync(meta, JSON.stringify(rec));
  renameSync(join(meta, '..'), join(pictures, 'images', `${id}.info`));
}
writeFileSync(join(pictures, 'mtime.json'), JSON.stringify({ ...mtimes, all: pictureRecs.length }));
const picturesRoot = JSON.parse(readFileSync(join(pictures, 'metadata.json'), 'utf8'));
writeFileSync(
  join(pictures, 'metadata.json'),
  JSON.stringify({ ...picturesRoot, modificationTime: WRITTEN }),
);
rmSync(work, { recursive: true, force: true }); // our own scratch under .tmp
const made = readdirSync(join(pictures, 'images')).length;
if (made !== pictureFiles.length) throw new Error(`pictures has ${made} items`);
console.log(`Built ${sample} and ${pictures}`);
