import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { JobProgress } from '../../shared/types';
import type { MediaService } from '../media';
import { appPaths } from '../paths';
import { JobManager } from '../service/jobs';
import { byFolder } from '../service/looksQuery';
import { openSandbox } from '../service/testSandbox';
import { Looks, lookalikes } from './index';
import {
  DIM,
  LooksModel,
  MODEL_SOURCE,
  SIDE,
  fileUrl,
  modelDir,
  modelReady,
  removeModelFiles,
  type ModelSource,
} from './model';
import { LooksStore } from './store';

const SCRATCH = resolve(import.meta.dirname, '../../../.tmp/looks-test');
mkdirSync(SCRATCH, { recursive: true });
const dir = mkdtempSync(join(SCRATCH, 'store-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A unit vector pointing mostly along axis `k`. */
function unit(k: number, noise = 0.1): Float32Array {
  const v = new Float32Array(DIM).map((_, i) => (i === k ? 1 : noise * Math.sin(i * 7 + k)));
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
}
const dot = (a: Float32Array, b: Float32Array) => a.reduce((s, x, i) => s + x * b[i], 0);

describe('LooksStore', () => {
  it('scores what was stored, tells unread from unreadable, and keeps it across opens', () => {
    const file = join(dir, 'a.sqlite');
    const s = new LooksStore(file);
    const a = unit(1);
    const b = unit(2);
    s.put([
      { id: 'A', stamp: '1:1', vector: a },
      { id: 'B', stamp: '2:2', vector: b },
      { id: 'X', stamp: '3:3', vector: null },
    ]);
    const got = s.scores(a, ['A', 'B', 'X', 'NEW']);
    expect(got[0]).toBeCloseTo(1, 2); // signed bytes lose a little, not the order
    expect(got[1]).toBeCloseTo(dot(a, b), 2);
    expect(got[2]).toBe(-Infinity);
    expect(got[3]).toBeNaN();
    s.close();

    const again = new LooksStore(file);
    expect(again.stamps()).toEqual(
      new Map([
        ['A', '1:1'],
        ['B', '2:2'],
        ['X', '3:3'],
      ]),
    );
    again.keepOnly(new Set(['B']));
    expect([...again.stamps().keys()]).toEqual(['B']);
    expect(again.scores(a, ['A'])[0]).toBeNaN();
    again.close();
  });
});

describe('lookalikes', () => {
  it('keeps the clear winners best first, leaves out what the words found, counts the unread', () => {
    const pool = Array.from({ length: 100 }, (_, i) => `I${i}`);
    // An even spread of ordinary pictures, three clear matches, two not read yet, one unreadable.
    const scores = Float64Array.from(pool, (_, i) => (i % 10) / 100);
    scores[40] = 0.5;
    scores[41] = 0.7;
    scores[42] = 0.6;
    scores[50] = NaN;
    scores[51] = NaN;
    scores[60] = -Infinity;
    const { ids, pending } = lookalikes(pool, scores, new Set(['I42']));
    expect(ids).toEqual(['I41', 'I40']);
    expect(pending).toBe(2);
  });
});

describe('byFolder', () => {
  // Best first: a big pack (P), a small folder (S), pictures in no folder (-).
  const ids = ['P1', 'S1', 'P2', 'n1', 'P3', 'P4', 'S2', 'P5', 'n2', 'P6', 'S3', 'S4'];
  const folderOf = new Map(
    ids.filter((id) => id[0] !== 'n').map((id) => [id, id[0] === 'P' ? 'pack' : 'small']),
  );

  it("shows each folder's best 3, then its next as a stack of the rest, where it ranks", () => {
    const { ids: shown, stacks } = byFolder(ids, folderOf, new Set());
    expect(shown).toEqual(['P1', 'S1', 'P2', 'n1', 'P3', 'P4', 'S2', 'n2', 'S3', 'S4']);
    // S4 is the only one left of its folder: a stack of one is just the picture.
    expect(stacks).toEqual({ P4: { folderId: 'pack', count: 3 } });
  });

  it('opens a stack: the whole rest of the folder, together, where the stack was', () => {
    const { ids: shown, stacks } = byFolder(ids, folderOf, new Set(['pack']));
    expect(shown).toEqual(['P1', 'S1', 'P2', 'n1', 'P3', 'P4', 'P5', 'P6', 'S2', 'n2', 'S3', 'S4']);
    expect(stacks).toEqual({});
  });
});

describe('picture search on and off', () => {
  // A stand-in for the model's host: two small files, the bigger one sent in chunks (slowly when
  // `slow`, so a cancel lands half way), from where a Range asks. No test here goes near the real
  // download.
  const BIG = 3_000_000;
  let slow = false;
  const ranges: (string | undefined)[] = [];
  let server: Server;
  let source: ModelSource;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/tok.json') return res.end('x'.repeat(1000));
      if (req.url !== '/onnx/model.onnx') return void res.writeHead(404).end();
      ranges.push(req.headers.range);
      let sent = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? '')?.[1] ?? 0);
      res.writeHead(sent ? 206 : 200, { 'content-length': BIG - sent });
      const step = () => {
        if (res.destroyed) return;
        if (sent >= BIG) return res.end();
        const n = Math.min(100_000, BIG - sent);
        res.write(Buffer.alloc(n, 1));
        sent += n;
        setTimeout(step, slow ? 100 : 2);
      };
      step();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    source = {
      base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
      files: [
        { name: 'tok.json', path: 'tok.json', size: 1000 },
        { name: 'model.onnx', path: 'onnx/model.onnx', size: BIG },
      ],
    };
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  function setup() {
    const cache = mkdtempSync(join(SCRATCH, 'cache-'));
    const events: JobProgress[] = [];
    const jobs = new JobManager((p) => events.push(p));
    const noMedia = (): MediaService => {
      throw new Error('nothing is read in these tests');
    };
    const looks = new Looks(cache, jobs, noMedia, source);
    const finished = async (jobId: string) => {
      await jobs.whenIdle();
      return jobs.list().find((j) => j.jobId === jobId)!;
    };
    return { cache, events, jobs, looks, finished };
  }

  it('downloads with progress in MB, then is on and says so once', async () => {
    const { cache, events, looks, finished } = setup();
    expect((await looks.state(null)).installed).toBe(false);
    const onDone = vi.fn();
    const { jobId } = looks.download(onDone);
    expect(looks.download(onDone).jobId).toBe(jobId); // a second click joins the running one
    expect((await finished(jobId)).state).toBe('done');
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    const last = events.filter((e) => e.jobId === jobId).at(-1)!;
    expect([last.done, last.total]).toEqual([3, 3]);
    const state = await looks.state(null);
    expect(state).toMatchObject({ installed: true, sizeBytes: BIG + 1000, usedBytes: BIG + 1000 });
    rmSync(cache, { recursive: true, force: true });
  });

  it('a cancelled download leaves nothing behind, and can start again', async () => {
    const { cache, jobs, looks, finished } = setup();
    slow = true;
    const { jobId } = looks.download(() => {});
    const dir = modelDir(cache);
    await vi.waitFor(() => expect(existsSync(join(dir, 'model.onnx.part'))).toBe(true));
    jobs.cancel(jobId);
    expect((await finished(jobId)).state).toBe('cancelled');
    expect(existsSync(dir)).toBe(false);
    expect((await looks.state(null)).installed).toBe(false);
    slow = false;
    const again = looks.download(() => {});
    expect((await finished(again.jobId)).state).toBe('done');
    expect((await looks.state(null)).installed).toBe(true);
    rmSync(cache, { recursive: true, force: true });
  });

  it('quitting mid-download keeps what arrived, and the next download continues from it', async () => {
    const { cache, looks } = setup();
    slow = true;
    looks.download(() => {});
    const part = join(modelDir(cache), 'model.onnx.part');
    await vi.waitFor(() => expect(existsSync(part) && statSync(part).size).toBeGreaterThan(0));
    await looks.close();
    const kept = statSync(part).size;
    expect(kept).toBeGreaterThan(0);
    slow = false;
    ranges.length = 0;
    // The next start.
    const jobs = new JobManager(() => {});
    const next = new Looks(cache, jobs, () => ({}) as MediaService, source);
    const { jobId } = next.download(() => {});
    await jobs.whenIdle();
    expect(jobs.list().find((j) => j.jobId === jobId)?.state).toBe('done');
    expect(ranges).toEqual([`bytes=${kept}-`]);
    expect((await next.state(null)).installed).toBe(true);
    rmSync(cache, { recursive: true, force: true });
  });

  it('builds file addresses under a base with or without its trailing slash', () => {
    for (const base of ['https://mirror.example', 'https://mirror.example/'])
      expect(fileUrl(base, 'onnx/m.onnx')).toBe('https://mirror.example/onnx/m.onnx');
    expect(fileUrl('https://h.example/x/main', 'a.json')).toBe('https://h.example/x/main/a.json');
  });

  it('delete removes the model and the stored pictures, and nothing else', async () => {
    const { cache, looks, finished } = setup();
    expect((await finished(looks.download(() => {}).jobId)).state).toBe('done');
    const store = new LooksStore(join(cache, 'looks', '0123abcd.sqlite'));
    store.put([{ id: 'A', stamp: '1:1', vector: unit(1) }]);
    store.close();
    const others = ['looks/notes.txt', 'models/other/x.onnx', 'media/y.jpg', 'settings.json'];
    for (const p of [...others, `${modelDir('')}/mine.txt`]) {
      mkdirSync(join(cache, p, '..'), { recursive: true });
      writeFileSync(join(cache, p), 'keep');
    }
    expect((await looks.state(null)).usedBytes).toBeGreaterThan(BIG);

    await looks.remove();
    expect((await looks.state(null)).installed).toBe(false);
    expect(readdirSync(modelDir(cache))).toEqual(['mine.txt']);
    expect(readdirSync(join(cache, 'looks'))).toEqual(['notes.txt']);
    for (const p of others) expect(existsSync(join(cache, p))).toBe(true);
    rmSync(cache, { recursive: true, force: true });
  });

  it('refuses to delete from a path that is not a full path', async () => {
    await expect(removeModelFiles('models/x', source)).rejects.toThrow();
    const looks = new Looks('cache', new JobManager(() => {}), () => ({}) as MediaService, source);
    await expect(looks.remove()).rejects.toThrow();
  });

  it('without the model a search is the plain keyword search, and nothing downloads', async () => {
    const sb = await openSandbox({ area: 'looks-test' });
    try {
      const name = (await sb.host.api.getItem(sb.itemIds[0]))!.name;
      const word = name.split(/\W+/).find((w) => w.length > 2)!;
      const req = { scope: { kind: 'all' as const }, filter: { keywords: word }, sort: null };
      const plain = await sb.host.api.query(req);
      const looked = await sb.host.api.query({ ...req, looksLike: word, looksByFolder: true });
      expect(plain.ids.length).toBeGreaterThan(0);
      expect({ ...looked, elapsedMs: 0 }).toEqual({ ...plain, elapsedMs: 0 });
      expect((await sb.host.api.listJobs()).filter((j) => j.kind === 'looks')).toEqual([]);
      expect(await sb.host.api.getPictureSearch()).toMatchObject({
        installed: false,
        pictures: null,
      });
    } finally {
      await sb.close();
    }
  });

  it('a model of the right size that will not load: searches use the words, Settings says so', async () => {
    const sb = await openSandbox({ area: 'looks-test' });
    try {
      // Damaged files: the right sizes, nothing a model can load (sparse, so no disk is used).
      const dir = modelDir(join(sb.dir, 'home/cache'));
      mkdirSync(dir, { recursive: true });
      for (const f of MODEL_SOURCE.files) {
        writeFileSync(join(dir, f.name), 'not a model');
        truncateSync(join(dir, f.name), f.size);
      }
      const name = (await sb.host.api.getItem(sb.itemIds[0]))!.name;
      const word = name.split(/\W+/).find((w) => w.length > 2)!;
      const req = { scope: { kind: 'all' as const }, filter: { keywords: word }, sort: null };
      const plain = await sb.host.api.query(req);
      for (let i = 0; i < 2; i++) {
        const looked = await sb.host.api.query({ ...req, looksLike: word });
        expect({ ...looked, elapsedMs: 0 }).toEqual({ ...plain, elapsedMs: 0 });
      }
      expect(await sb.host.api.getPictureSearch()).toMatchObject({ installed: true, broken: true });
    } finally {
      await sb.close();
    }
  });
});

// The real model, when this test's app folder has it (BOOGIE_HOME, or the usual cache folder).
const real = modelDir(appPaths().cache);
describe.skipIf(!(await modelReady(real)))('the model', () => {
  it('tells a red picture from a blue one by the words', async () => {
    const model = new LooksModel(real);
    try {
      const px = new Uint8Array(2 * SIDE * SIDE * 3);
      for (let p = 0; p < SIDE * SIDE; p++) {
        px[p * 3] = 220; // the first picture is red
        px[(SIDE * SIDE + p) * 3 + 2] = 220; // the second is blue
      }
      const v = await model.images(px, 2);
      const red = v.subarray(0, DIM);
      const blue = v.subarray(DIM, 2 * DIM);
      expect(dot(red, red)).toBeCloseTo(1, 4); // unit vectors
      const saysRed = await model.text('a red square');
      const saysBlue = await model.text('a blue square');
      expect(dot(red, saysRed)).toBeGreaterThan(dot(red, saysBlue));
      expect(dot(blue, saysBlue)).toBeGreaterThan(dot(blue, saysRed));
    } finally {
      await model.close();
    }
  });
});
