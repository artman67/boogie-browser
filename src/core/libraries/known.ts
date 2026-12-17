// The list of libraries Boogie knows about: <config>/libraries.json.
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { KnownLibrary } from '../../shared/types';
import { libraryRef } from '../libraryId';
import { discoverLibraries, type DiscoveryOptions } from './discovery';
import { pathExists, readJsonFile, writeFileAtomic } from './fsutil';

export interface KnownOptions {
  shared?: boolean;
  sharedWith?: string | null;
  theyUseEagle?: boolean;
  readOnly?: boolean;
}

export interface KnownStore {
  /** Sorted: most recently opened first, then by name. `exists` is checked fresh. */
  list(): Promise<KnownLibrary[]>;
  find(path: string): Promise<KnownLibrary | undefined>;
  /** Adds the library if new (does not touch an existing entry). */
  add(path: string, source: KnownLibrary['source']): Promise<KnownLibrary>;
  /** Marks a library as just opened (adding it first if needed). */
  touch(path: string, source?: KnownLibrary['source']): Promise<KnownLibrary>;
  forget(path: string): Promise<void>;
  setOptions(path: string, opts: KnownOptions): Promise<KnownLibrary | undefined>;
  /** Point the entry at `newPath` in place: new id, path and name; everything else is kept. */
  relocate(path: string, newPath: string): Promise<KnownLibrary>;
}

interface KnownStoreOptions {
  configDir: string;
  home?: string;
  discovery?: DiscoveryOptions;
}

export function createKnownStore(opts: KnownStoreOptions): KnownStore {
  const file = join(opts.configDir, 'libraries.json');
  const home = opts.home ?? homedir();
  let entries: KnownLibrary[] | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  // One operation at a time: the list is tiny and this keeps load/save races impossible.
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn);
    queue = run.catch(() => undefined);
    return run;
  };

  const make = (path: string, source: KnownLibrary['source']): KnownLibrary => ({
    ...libraryRef(path),
    lastOpenedAt: null,
    exists: false,
    source,
    shared: false,
    sharedWith: null,
    theyUseEagle: false,
    readOnly: false,
  });

  const save = () => writeFileAtomic(file, JSON.stringify(entries, null, 2) + '\n');

  async function load(): Promise<KnownLibrary[]> {
    if (entries) return entries;
    const raw = await readJsonFile(file);
    entries = [];
    let migrated = false;
    if (Array.isArray(raw)) {
      for (const e of raw as (Partial<KnownLibrary> & { partnerName?: string | null })[]) {
        if (!e || typeof e.path !== 'string') continue;
        // id/path/name come from the real path every time: caches are keyed by it.
        const entry = { ...make(e.path, e.source ?? 'user'), ...e, ...libraryRef(e.path) };
        // An older list: "shared" meant shared with someone using Eagle, named by partnerName.
        if (!('theyUseEagle' in e)) entry.theyUseEagle = !!e.shared;
        if ('partnerName' in e) {
          entry.sharedWith = e.sharedWith || e.partnerName || null;
          delete entry.partnerName;
        }
        migrated ||= !('theyUseEagle' in e) || 'partnerName' in e;
        entries.push(entry);
      }
    }
    if (entries.length === 0) {
      for (const d of await discoverLibraries({ home, ...opts.discovery })) {
        const entry = make(d.path, d.source);
        if (!entries.some((x) => x.id === entry.id)) entries.push(entry);
      }
      migrated = true;
    }
    // An unwritable config folder must not fail the first call: the list works from memory.
    if (migrated)
      await save().catch((e: unknown) =>
        console.error('[boogie] saving the library list failed', e),
      );
    return entries;
  }

  const findIn = (list: KnownLibrary[], path: string) => {
    const id = libraryRef(path).id;
    return list.find((e) => e.id === id);
  };

  return {
    list: () =>
      serial(async () => {
        const all = await load();
        const checked = await Promise.all(
          all.map(async (e) => ({ ...e, exists: await pathExists(join(e.path, 'metadata.json')) })),
        );
        return checked.sort(
          (a, b) =>
            (b.lastOpenedAt ?? -1) - (a.lastOpenedAt ?? -1) ||
            a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
        );
      }),

    find: (path) => serial(async () => findIn(await load(), path)),

    add: (path, source) =>
      serial(async () => {
        const all = await load();
        const existing = findIn(all, path);
        if (existing) return existing;
        const entry = make(path, source);
        all.push(entry);
        await save();
        return entry;
      }),

    touch: (path, source = 'user') =>
      serial(async () => {
        const all = await load();
        let entry = findIn(all, path);
        if (!entry) all.push((entry = make(path, source)));
        entry.lastOpenedAt = Date.now();
        await save();
        return entry;
      }),

    forget: (path) =>
      serial(async () => {
        const all = await load();
        const id = libraryRef(path).id;
        const next = all.filter((e) => e.id !== id);
        if (next.length === all.length) return;
        entries = next;
        await save();
      }),

    setOptions: (path, o) =>
      serial(async () => {
        const entry = findIn(await load(), path);
        if (!entry) return undefined;
        if (o.shared !== undefined) entry.shared = o.shared;
        if (o.sharedWith !== undefined) entry.sharedWith = o.sharedWith?.trim() || null;
        if (o.theyUseEagle !== undefined) entry.theyUseEagle = o.theyUseEagle;
        if (o.readOnly !== undefined) entry.readOnly = o.readOnly;
        await save();
        return entry;
      }),

    relocate: (path, newPath) =>
      serial(async () => {
        const all = await load();
        const entry = findIn(all, path);
        if (!entry) throw new Error('That library is not in the list.');
        const ref = libraryRef(newPath);
        if (ref.id === entry.id) return entry;
        if (findIn(all, ref.path)) throw new Error('That library is already in the list.');
        Object.assign(entry, ref);
        await save();
        return entry;
      }),
  };
}
