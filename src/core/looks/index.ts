// Search by what is in the picture: "horse in a field" finds paintings of horses in fields whatever
// they are named or tagged. Each picture is read once into a vector (a few hundred numbers saying what it
// shows); a search turns its words into a vector the same way and ranks pictures by closeness.
// Only the window's library is read in the background; searching works on any library.
// It is off until the user downloads the model in Settings: the model on disk is the switch.
import { readdir, rm, rmdir, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { PictureSearchState } from '../../shared/api';
import type { Library } from '../eagle';
import type { LibraryIndex } from '../index';
import type { MediaService } from '../media';
import type { JobManager } from '../service/jobs';
import {
  DIM,
  LooksModel,
  MODEL_SOURCE,
  SIDE,
  downloadModel,
  modelDir,
  modelFileBytes,
  modelReady,
  removeModelFiles,
  sourceBytes,
  type ModelSource,
} from './model';
import { LooksStore } from './store';

/** What a background pass needs from an open library. */
interface LooksSource {
  libraryId: string;
  index: LibraryIndex;
  lib: Library;
  /** Aborted when the library closes (unlike a cancel from the status strip). */
  closed: AbortSignal;
}

/** Pictures per model run. */
const BATCH = 8;
/**
 * Pictures count as looking like the words when they score this many standard deviations above
 * the average picture. Looser and "a dog" lists dogs, then things that are not dogs; tighter and
 * "young woman" in a portrait collection stops long before the young women do. Best first, so
 * the doubtful ones are at the end.
 */
const CUT_SD = 1.5;
/** The longest list a search returns. */
const MAX_RESULTS = 3000;
const TEXT_CACHE = 100;

const MB = (bytes: number) => Math.round(bytes / 1e6);
/** Job labels (the status strip adds the numbers; while downloading they are megabytes). */
const DOWNLOADING = 'Downloading picture search';
const READING = 'Reading pictures for search';
/** The vector stores' files (`<libraryId>.sqlite` and SQLite's side files): all delete removes. */
const STORE_FILE = /^[0-9a-f]+\.sqlite(-wal|-shm|-journal)?$/;

export class Looks {
  private readonly dir: string;
  private readonly storeDir: string;
  private readonly model: LooksModel;
  private readonly stores = new Map<string, LooksStore>();
  private readonly textCache = new Map<string, Float32Array>();
  private ready = false;
  /** The model is on disk but would not load (damaged files): search by words only until deleted. */
  private broken = false;
  /** Why the last download stopped, for Settings (until the next download or a delete). */
  private failure: string | null = null;
  /** The pass running now (one at a time, for the whole app). */
  private running: { libraryId: string; done: Promise<void> } | null = null;
  private downloading: { jobId: string; done: Promise<void> } | null = null;
  /** Set while delete runs, so nothing starts reading or searching files about to go. */
  private removing = false;
  /** Counts deletes, so a check that started before one can't turn picture search back on. */
  private removals = 0;
  /** The app is quitting: a download stopped now keeps what arrived. */
  private closing = false;
  /** The index's items version each library's last pass started from. */
  private readonly seen = new Map<string, number>();
  /** Libraries not to read again until the next start: the user stopped the pass, or it failed. */
  private readonly stopped = new Set<string>();
  /** Pictures done of all, per library: what Settings and the reading job both show. */
  private readonly counts = new Map<string, { read: number; total: number }>();

  constructor(
    private readonly cacheDir: string,
    private readonly jobs: JobManager,
    private readonly media: () => MediaService,
    /** Tests download from a fake. */
    private readonly source: ModelSource = MODEL_SOURCE,
  ) {
    this.dir = modelDir(cacheDir);
    this.storeDir = join(cacheDir, 'looks');
    this.model = new LooksModel(this.dir);
  }

  /** Picture search is on: the model is downloaded (and not being deleted). */
  async installed(): Promise<boolean> {
    if (this.removing) return false;
    if (!this.ready) {
      const at = this.removals;
      const ok = await modelReady(this.dir, this.source);
      if (at === this.removals) this.ready ||= ok;
    }
    return this.ready && !this.removing;
  }

  /** For Settings: installed or not, what is on disk, how far reading the window's library got. */
  async state(lib: { libraryId: string } | null): Promise<PictureSearchState> {
    const installed = await this.installed();
    return {
      installed,
      broken: installed && this.broken,
      failure: installed ? null : this.failure,
      sizeBytes: sourceBytes(this.source),
      usedBytes: await this.diskBytes(),
      pictures: installed && lib ? this.countsOf(lib) : null,
    };
  }

  /**
   * Download the model as a job (or return the one running). `onDone` runs once it is in place,
   * so reading starts without a restart. The user's cancel removes what had arrived; a failure or
   * quitting keeps it, so the next Download picks up where it stopped.
   */
  download(onDone: () => void): { jobId: string } {
    if (this.downloading) return { jobId: this.downloading.jobId };
    if (this.removing) throw new Error('Picture search is being deleted. Try again in a moment.');
    const total = MB(sourceBytes(this.source));
    this.failure = null;
    const { jobId, result } = this.jobs.launch('looks', DOWNLOADING, async (h) => {
      try {
        await downloadModel(this.dir, (b) => h.progress(MB(b), total), h.signal, this.source);
      } catch (e) {
        if (h.signal.aborted && !this.closing) await removeModelFiles(this.dir, this.source);
        else if (!h.signal.aborted) {
          this.failure = (e as Error).message;
          console.error('[boogie] picture search download', e);
        }
        throw e;
      }
    });
    const done = result.then(
      () => {
        this.ready = true;
        this.broken = false;
        this.seen.clear();
        this.stopped.clear();
        onDone();
      },
      () => undefined, // the job's progress says why
    );
    this.downloading = { jobId, done };
    void done.finally(() => {
      if (this.downloading?.done === done) this.downloading = null;
    });
    return { jobId };
  }

  /**
   * Turn picture search off: stop its jobs, then delete the model and every library's stored
   * vectors. Only those files, by name, under the app's cache: never a recursive delete.
   */
  async remove(): Promise<void> {
    this.removing = true;
    this.removals++;
    try {
      await this.stopJobs();
      await this.model.close();
      for (const s of this.stores.values()) s.close();
      this.stores.clear();
      this.textCache.clear();
      this.seen.clear();
      this.stopped.clear();
      this.counts.clear();
      this.ready = false;
      this.broken = false;
      this.failure = null;
      await removeModelFiles(this.dir, this.source);
      for (const name of await this.storeFiles())
        await rm(join(this.storeDir, name), { force: true });
      await rmdir(this.storeDir).catch(() => undefined);
    } finally {
      this.removing = false;
    }
  }

  /** Read the library's new and changed pictures, unless that is running or nothing changed. */
  keepUp(s: LooksSource): void {
    if (this.running || this.removing || this.stopped.has(s.libraryId) || s.closed.aborted) return;
    const version = s.index.versions().items;
    if (this.seen.get(s.libraryId) === version) return;
    this.seen.set(s.libraryId, version);
    const done = this.run(s);
    this.running = { libraryId: s.libraryId, done };
    void done.finally(() => {
      if (this.running?.done === done) this.running = null;
    });
  }

  /**
   * The pictures in `pool` that look like `text`, best first, leaving out `exclude` (what the
   * words already found). `pending`: pictures in the pool not read yet.
   */
  async rank(
    libraryId: string,
    text: string,
    pool: string[],
    exclude: ReadonlySet<string>,
  ): Promise<{ ids: string[]; pending: number }> {
    if (!pool.length || !(await this.installed())) return { ids: [], pending: 0 };
    if (this.broken) throw new Error('The picture search model could not be loaded.');
    const at = this.removals;
    const query = await this.ask(() => this.textVector(text));
    // Deleted while the words were being read: no store to open (it would leave a file behind).
    if (at !== this.removals || this.removing) throw new Error('Picture search was deleted.');
    return lookalikes(pool, this.store(libraryId).scores(query, pool), exclude);
  }

  /**
   * The library's stored picture vectors (the pictures read so far), for the version finder. Null
   * when picture search is off or won't load.
   */
  async table(libraryId: string): Promise<ReturnType<LooksStore['table']> | null> {
    if (!(await this.installed()) || this.broken) return null;
    return this.store(libraryId).table();
  }

  /**
   * Read these pictures now if they haven't been read yet or changed since (the version finder
   * needs them; the background pass only reads the window's library). Returns false when picture
   * search is off.
   */
  async readNow(
    s: Omit<LooksSource, 'closed'>,
    ids: readonly string[],
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (!(await this.installed()) || this.broken) return false;
    const want = new Set(ids);
    const store = this.store(s.libraryId);
    const have = store.stamps();
    const todo = s.index
      .liveFileStamps()
      .filter(([id, size, mtime]) => want.has(id) && have.get(id) !== `${size}:${mtime}`)
      .map(([id, size, mtime]) => ({ id, stamp: `${size}:${mtime}` }));
    for (let i = 0; i < todo.length; i += BATCH) {
      signal?.throwIfAborted();
      const batch = todo.slice(i, i + BATCH);
      const pics = await Promise.all(batch.map((r) => this.pixels(s, r.id)));
      const ok = pics.flatMap((p, k) => (p ? [k] : []));
      const pixels = new Uint8Array(ok.length * SIDE * SIDE * 3);
      ok.forEach((k, j) => pixels.set(pics[k]!, j * SIDE * SIDE * 3));
      const vectors = ok.length ? await this.ask(() => this.model.images(pixels, ok.length)) : null;
      const at = new Map(ok.map((k, j) => [k, j]));
      store.put(
        batch.map((r, k) => {
          const j = at.get(k);
          return {
            id: r.id,
            stamp: r.stamp,
            vector: j === undefined ? null : vectors!.subarray(j * DIM, (j + 1) * DIM),
          };
        }),
      );
    }
    return true;
  }

  /** On quit: stop reading, keep what a download had fetched, close the model and stores. */
  async close(): Promise<void> {
    this.closing = true;
    await this.stopJobs();
    await this.model.close();
    for (const s of this.stores.values()) s.close();
    this.stores.clear();
  }

  // ───────────────────────── internals ─────────────────────────

  private async stopJobs(): Promise<void> {
    for (const j of this.jobs.list())
      if (j.kind === 'looks' && j.state === 'running') this.jobs.cancel(j.jobId);
    await Promise.all([this.running?.done, this.downloading?.done]);
  }

  /**
   * Run something on the model. A failure that isn't a delete stopping it means the files on disk
   * won't load: picture search stays off (searches use words only) until the user deletes it.
   */
  private async ask<T>(work: () => Promise<T>): Promise<T> {
    const at = this.removals;
    try {
      return await work();
    } catch (e) {
      if (at === this.removals && !this.removing && !this.closing && !this.broken) {
        this.broken = true;
        console.error('[boogie] the picture search model could not be loaded', e);
      }
      throw e;
    }
  }

  /** Pictures done of all in the window's library, as the last plan and pass counted them. */
  private countsOf(lib: { libraryId: string }): { read: number; total: number } | null {
    const c = this.counts.get(lib.libraryId);
    return c ? { ...c } : null;
  }

  private store(libraryId: string): LooksStore {
    let s = this.stores.get(libraryId);
    if (!s) {
      s = new LooksStore(join(this.storeDir, `${libraryId}.sqlite`));
      this.stores.set(libraryId, s);
    }
    return s;
  }

  /** The store files that are there (none when the cache path isn't a full path: a bad setting). */
  private async storeFiles(): Promise<string[]> {
    if (!isAbsolute(this.cacheDir)) return [];
    const names = await readdir(this.storeDir).catch(() => [] as string[]);
    return names.filter((n) => STORE_FILE.test(n));
  }

  /** What delete frees: the model and the stored vectors. */
  private async diskBytes(): Promise<number> {
    let n = await modelFileBytes(this.dir, this.source);
    for (const name of await this.storeFiles())
      n += await stat(join(this.storeDir, name)).then(
        (s) => s.size,
        () => 0,
      );
    return n;
  }

  private async textVector(text: string): Promise<Float32Array> {
    const key = text.trim().toLowerCase();
    let v = this.textCache.get(key);
    if (!v) {
      v = await this.model.text(key);
      if (this.textCache.size >= TEXT_CACHE)
        this.textCache.delete(this.textCache.keys().next().value!);
      this.textCache.set(key, v);
    }
    return v;
  }

  /** A job only when there is something to do, so edits don't flash one in the status strip. */
  private async run(s: LooksSource): Promise<void> {
    if (!(await this.installed()) || this.broken) return;
    const todo = this.plan(s);
    if (!todo.length) return;
    const { result } = this.jobs.launch('looks', READING, (h) => this.pass(s, h, todo), {
      scope: s.libraryId,
    });
    try {
      await result;
    } catch (e) {
      // Closing the library stops a pass; it picks up where it left off next time.
      if (s.closed.aborted) this.seen.delete(s.libraryId);
      else {
        this.stopped.add(s.libraryId);
        if (!(e instanceof Error && e.name === 'AbortError'))
          console.error('[boogie] picture search reading failed', e);
      }
    }
  }

  /**
   * The live items whose picture hasn't been read, or has changed since. Newest first. Also counts
   * what is done, which the pass then keeps up to date.
   */
  private plan(s: LooksSource): { id: string; stamp: string }[] {
    const store = this.store(s.libraryId);
    store.keepOnly(new Set(s.index.allIds()));
    const have = store.stamps();
    const live = s.index.liveFileStamps();
    const todo = live
      .map(([id, size, mtime]) => ({ id, stamp: `${size}:${mtime}` }))
      .filter((r) => have.get(r.id) !== r.stamp);
    this.counts.set(s.libraryId, { read: live.length - todo.length, total: live.length });
    return todo;
  }

  private async pass(
    s: LooksSource,
    h: { signal: AbortSignal; progress(done: number, total: number): void },
    todo: { id: string; stamp: string }[],
  ): Promise<void> {
    const store = this.store(s.libraryId);
    // The job shows the same numbers as Settings: pictures done of all, not of this pass.
    const count = this.counts.get(s.libraryId)!;
    h.progress(count.read, count.total);

    const read = (batch: typeof todo) => Promise.all(batch.map((r) => this.pixels(s, r.id)));
    let next = read(todo.slice(0, BATCH));
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      const pics = await next;
      h.signal.throwIfAborted();
      // Decode the next batch while the model works on this one.
      next = read(todo.slice(i + BATCH, i + 2 * BATCH));
      const ok = pics.flatMap((p, k) => (p ? [k] : []));
      const pixels = new Uint8Array(ok.length * SIDE * SIDE * 3);
      ok.forEach((k, j) => pixels.set(pics[k]!, j * SIDE * SIDE * 3));
      const vectors = ok.length ? await this.ask(() => this.model.images(pixels, ok.length)) : null;
      const at = new Map(ok.map((k, j) => [k, j]));
      store.put(
        batch.map((r, k) => {
          const j = at.get(k);
          return {
            id: r.id,
            stamp: r.stamp,
            vector: j === undefined ? null : vectors!.subarray(j * DIM, (j + 1) * DIM),
          };
        }),
      );
      count.read = Math.min(count.read + batch.length, count.total);
      h.progress(count.read, count.total);
    }
  }

  /** The item's picture as SIDE x SIDE RGB (Eagle's thumbnail when it has one), or null. */
  private async pixels(s: Omit<LooksSource, 'closed'>, id: string): Promise<Uint8Array | null> {
    try {
      const rec = s.index.getRecord(id);
      if (!rec) return null;
      const path = (await s.lib.locateThumbnail(id, rec)) ?? (await s.lib.locateOriginal(id, rec));
      return path ? await this.media().rgb(path, SIDE, SIDE) : null;
    } catch {
      return null;
    }
  }
}

/**
 * The pool's pictures that score CUT_SD standard deviations above the pool's average, best first,
 * without `exclude`. `scores` as LooksStore.scores gives them: NaN = not read yet (counted in
 * `pending`), -Infinity = couldn't be read.
 */
export function lookalikes(
  pool: string[],
  scores: Float64Array,
  exclude: ReadonlySet<string>,
): { ids: string[]; pending: number } {
  let n = 0;
  let sum = 0;
  let sq = 0;
  let pending = 0;
  for (const x of scores) {
    if (Number.isNaN(x)) pending++;
    else if (Number.isFinite(x)) {
      n++;
      sum += x;
      sq += x * x;
    }
  }
  if (n < 2) return { ids: [], pending };
  const mean = sum / n;
  const cut = mean + CUT_SD * Math.sqrt(Math.max(0, sq / n - mean * mean));
  const hits: number[] = [];
  for (let i = 0; i < pool.length; i++) if (scores[i] >= cut && !exclude.has(pool[i])) hits.push(i);
  hits.sort((a, b) => scores[b] - scores[a]);
  return { ids: hits.slice(0, MAX_RESULTS).map((i) => pool[i]), pending };
}
