// The picture search model (Google's SigLIP 2, base size, ONNX export) and the worker thread that
// runs it. Downloaded into the app cache only when the user asks for it, never into a library.
import { availableParallelism } from 'node:os';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, rmdir, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Worker } from 'node:worker_threads';
import type { WorkerReply, WorkerRequest } from './worker';

export const MODEL_NAME = 'siglip2-base-patch16-224';
export const DIM = 768;
export const SIDE = 224;

/** Where the model comes from: each file's `path` under `base`, with sizes from the repository (a
 *  size mismatch means a broken download). */
export interface ModelSource {
  base: string;
  files: { name: string; path: string; size: number }[];
}

export const MODEL_SOURCE: ModelSource = {
  // BOOGIE_MODEL_URL serves the same files from somewhere else (trying the download without the
  // 690 MB trip to the internet).
  base:
    process.env.BOOGIE_MODEL_URL ||
    'https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/main/',
  files: [
    { name: 'tokenizer_config.json', path: 'tokenizer_config.json', size: 47_240 },
    { name: 'tokenizer.json', path: 'tokenizer.json', size: 34_363_039 },
    {
      name: 'text_model_quantized.onnx',
      path: 'onnx/text_model_quantized.onnx',
      size: 283_438_275,
    },
    { name: 'vision_model.onnx', path: 'onnx/vision_model.onnx', size: 371_807_752 },
  ],
};

export const sourceBytes = (src: ModelSource) => src.files.reduce((n, f) => n + f.size, 0);

/** The worker goes away after this long without work (it holds about 1 GB). */
const IDLE_MS = 5 * 60_000;

export function modelDir(cacheDir: string): string {
  return join(cacheDir, 'models', MODEL_NAME);
}

/**
 * Delete the model's own files (finished and half-downloaded) and then the folder if that left it
 * empty. Never a recursive delete: whatever else is in there, or wherever a bad setting points,
 * only these named files can go.
 */
export async function removeModelFiles(dir: string, src: ModelSource): Promise<void> {
  if (!isAbsolute(dir)) throw new Error(`Not removing the picture search model from ${dir}.`);
  for (const f of src.files) {
    await rm(join(dir, f.name), { force: true });
    await rm(join(dir, `${f.name}.part`), { force: true });
  }
  await rmdir(dir).catch(() => undefined);
}

/** Bytes of the model's files on disk (finished and half-downloaded). */
export async function modelFileBytes(dir: string, src: ModelSource): Promise<number> {
  let n = 0;
  for (const f of src.files)
    for (const p of [join(dir, f.name), join(dir, `${f.name}.part`)])
      n += Math.max(0, await sizeOf(p));
  return n;
}

async function sizeOf(path: string): Promise<number> {
  return stat(path).then(
    (s) => s.size,
    () => -1,
  );
}

export async function modelReady(dir: string, src = MODEL_SOURCE): Promise<boolean> {
  for (const f of src.files) if ((await sizeOf(join(dir, f.name))) !== f.size) return false;
  return true;
}

/** A file's address under `base`, which may end in a slash or not. */
export function fileUrl(base: string, path: string): string {
  return new URL(path, base.endsWith('/') ? base : `${base}/`).href;
}

/** Why a download stopped and what to do, for the user (the raw error goes to the log). */
function stopped(why: string, cause: unknown, next = 'Click Download to continue.'): Error {
  return new Error(`The download stopped: ${why}. ${next}`, { cause });
}

/**
 * Fetch what is missing. `progress` gets bytes done of all the files. What arrived before (a quit,
 * a lost connection) is kept in `<name>.part` and continued from where it stopped.
 */
export async function downloadModel(
  dir: string,
  progress: (done: number) => void,
  signal: AbortSignal,
  src = MODEL_SOURCE,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  let done = 0;
  for (const f of src.files) {
    const dest = join(dir, f.name);
    if ((await sizeOf(dest)) === f.size) {
      done += f.size;
      progress(done);
      continue;
    }
    const part = `${dest}.part`;
    let have = Math.max(0, await sizeOf(part));
    if (have >= f.size) {
      await rm(part, { force: true });
      have = 0;
    }
    const res = await fetch(fileUrl(src.base, f.path), {
      signal,
      headers: have ? { range: `bytes=${have}-` } : {},
    }).catch((e: unknown) => {
      throw signal.aborted ? e : stopped('no connection', e);
    });
    if (!res.ok || !res.body)
      throw stopped(
        `the download site answered with an error (${res.status})`,
        null,
        'Try again later.',
      );
    if (res.status !== 206) have = 0; // the whole file came: start it again
    const before = done;
    done += have;
    progress(done);
    const body = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
    body.on('data', (chunk: Buffer) => {
      done += chunk.length;
      progress(done);
    });
    try {
      await pipeline(body, createWriteStream(part, { flags: have ? 'a' : 'w' }), { signal });
    } catch (e) {
      if (signal.aborted) throw e;
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC')
        throw stopped('the disk is full', e, 'Free some space, then click Download to continue.');
      throw stopped('the connection dropped', e);
    }
    if ((await sizeOf(part)) !== f.size) {
      await rm(part, { force: true });
      throw stopped('a file arrived damaged', null, 'Click Download to try again.');
    }
    await rename(part, dest);
    done = before + f.size;
  }
}

/**
 * The worker's file: next to this one in the source tree (tests, dev server), `looksWorker.js`
 * next to the bundle in the built app (electron.vite.config.ts builds it).
 */
function workerUrl(): URL {
  const here = import.meta.url;
  return new URL(/\.ts$/.test(here) ? './worker.ts' : './looksWorker.js', here);
}

type Pending = { resolve: (v: Float32Array) => void; reject: (e: Error) => void };

/** One worker thread for the whole app; requests run one at a time, in order. */
export class LooksModel {
  private worker: Worker | null = null;
  private next = 1;
  private readonly pending = new Map<number, Pending>();
  private idle: NodeJS.Timeout | null = null;

  constructor(private readonly dir: string) {}

  /** Unit vectors, DIM floats per picture. `pixels`: count pictures of SIDE x SIDE RGB bytes. */
  images(pixels: Uint8Array, count: number): Promise<Float32Array> {
    return this.ask({ kind: 'images', pixels, count }, [pixels.buffer as ArrayBuffer]);
  }

  text(text: string): Promise<Float32Array> {
    return this.ask({ kind: 'text', text });
  }

  async close(): Promise<void> {
    if (this.idle) clearTimeout(this.idle);
    const w = this.worker;
    this.worker = null;
    await w?.terminate();
  }

  private ask(
    req: Omit<Extract<WorkerRequest, { kind: 'images' }>, 'id'> | { kind: 'text'; text: string },
    transfer: ArrayBuffer[] = [],
  ): Promise<Float32Array> {
    const w = this.start();
    const id = this.next++;
    if (this.idle) clearTimeout(this.idle);
    return new Promise<Float32Array>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ ...req, id } as WorkerRequest, transfer);
    });
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(workerUrl(), {
      workerData: { dir: this.dir, threads: Math.max(1, Math.floor(availableParallelism() / 2)) },
    });
    w.unref();
    w.on('message', (msg: WorkerReply) => {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if ('error' in msg) p.reject(new Error(msg.error));
      else p.resolve(msg.vectors);
      if (!this.pending.size) this.idle = setTimeout(() => void this.close(), IDLE_MS).unref();
    });
    const fail = (e: Error) => {
      if (this.worker === w) this.worker = null;
      for (const p of this.pending.values()) p.reject(e);
      this.pending.clear();
    };
    w.on('error', fail);
    w.on('exit', () => fail(new Error('The picture search model stopped.')));
    this.worker = w;
    return w;
  }
}
