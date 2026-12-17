// One open library: everything wired together (adapter, index, query, journal, watcher, importer)
// plus how it opens, decides whether it may be edited, syncs its index, and closes.
import { constants } from 'node:fs';
import { access, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileUrl, previewUrl, thumbUrl } from '../../shared/api';
import { sharingOf } from '../../shared/sharing';
import type { ItemRecord, KnownLibrary, LibraryRef } from '../../shared/types';
import { childPath, openLibrary, probeLibrary, type Library } from '../eagle';
import { Importer } from '../import';
import { openIndex, type LibraryIndex, type ScanProgress } from '../index';
import { QueryEngine, type UrlBuilder } from '../index/query';
import { createJournal } from '../journal';
import { createWatcher } from '../sync';
import { pathExists } from '../libraries/fsutil';
import { libraryRef } from '../libraryId';
import { whyNotWritable } from '../safety/writeGuard';
import { runConflictPass } from './conflicts';
import { applyDelta, handleItemsHint, handleRootHint, startVerify } from './external';
import { hugeImageLookup } from './files';
import { currentCounts } from './group';
import { quoted } from './labels';
import { EagleProtection } from './protection';
import { buildLibraryState, loadLibraryFiles } from './state';
import type { Env, OpenSource, ReadOnlyKind, Session } from './types';
import { Mutex, throttle } from './util';

const REASONS = {
  // Each reason reads well on its own (the banner) and after the UI's "Read-only: " (tooltips).
  user: 'You set this library to read-only in Libraries.',
  folder: "The system doesn't let Boogie write to this library's folder.",
  fence: 'This library is outside BOOGIE_WRITABLE_ROOTS.', // tests and development only
  eagle: "Eagle has this library open on this computer, so Boogie won't change it.",
} as const;

export function versionReason(version: string | null): string {
  return version
    ? `This library was saved by a newer Eagle (${version}), so Boogie won't change it.`
    : "This library doesn't say which version saved it, so Boogie won't change it.";
}

/**
 * First matching reason wins, in this order: the user's read-only tick, a folder we can't write,
 * Eagle open here, a newer Eagle's library.
 */
export async function decideReadOnly(
  env: Env,
  ref: LibraryRef,
  versionReason: string | null,
): Promise<{ kind: ReadOnlyKind | null; reason: string | null }> {
  if (await env.userReadOnly(ref.path)) return { kind: 'user', reason: REASONS.user };
  if (whyNotWritable(ref.path)) return { kind: 'folder', reason: REASONS.fence };
  if (!(await canWrite(ref.path))) return { kind: 'folder', reason: REASONS.folder };
  const eagle = await env.eagleMonitor.check().catch(() => null);
  if (
    eagle?.running &&
    eagle.openLibraryPath &&
    libraryRef(eagle.openLibraryPath).path === ref.path
  ) {
    return { kind: 'eagle', reason: REASONS.eagle };
  }
  if (versionReason) return { kind: 'version', reason: versionReason };
  return { kind: null, reason: null };
}

/** A read-only mount or a folder owned by someone else says no here (EROFS, EACCES). */
async function canWrite(dir: string): Promise<boolean> {
  return access(dir, constants.W_OK).then(
    () => true,
    () => false,
  );
}

/**
 * Longest base name for a new file. Fixed, not a setting: it keeps paths short enough for a
 * library that is also opened on Windows, where long paths fail.
 */
export const NAME_MAX_CHARS = 120;

/** The index lives under our own cache folder (paths.cache), so a test or a second profile never shares one. */
export function indexDir(env: Env): string {
  return join(env.paths.cache, 'index');
}

export function makeUrls(env: Env, libraryId: string, index?: LibraryIndex): UrlBuilder {
  const huge = index ? hugeImageLookup(index) : () => false;
  return {
    thumb: (id, v) => thumbUrl(libraryId, id, v),
    file: (id, v) => fileUrl(libraryId, id, v),
    // Formats a browser can show as they are are served from the original, unless the picture
    // is too big for the browser (service/files isHugeImage): that gets a smaller rendition.
    preview: (id, ext, v) =>
      env.media().isBrowserViewable(ext) && !huge(id)
        ? fileUrl(libraryId, id, v)
        : previewUrl(libraryId, id, v),
  };
}

/**
 * Where an item's original should be: `<name>.<ext>` inside its folder. The record comes from the
 * library (someone else's, a downloaded one), so a name or ext that would leave the folder
 * (`jpg/../../x`) gives the folder itself instead.
 */
export function filePathOf(dir: string, rec: Pick<ItemRecord, 'name' | 'ext'> | null): string {
  if (!rec) return dir;
  try {
    return childPath(dir, `${rec.name}.${rec.ext}`);
  } catch {
    return dir;
  }
}

type SharingEntry = Pick<KnownLibrary, 'shared' | 'sharedWith' | 'theyUseEagle'>;

/**
 * Put the library entry's sharing mode into effect: the Eagle checks exist only while shared with
 * "They use Eagle" ticked, so off and generic sharing cost nothing. When those checks turn on or
 * off, the journal's pending list is cleared (bookkeeping, not history): nothing waits for an Eagle
 * that is no longer watched, and months-old bases are never reused.
 */
export function applySharing(s: Session, entry: SharingEntry): void {
  const wasEagle = !!s.sharing?.eagle;
  s.sharing = sharingOf(entry);
  const eagle = !!s.sharing?.eagle;
  if (eagle !== wasEagle) s.journal.clearAllPartnerPending(s.ref.id);
  if (!eagle && s.protection) {
    s.protection.stop();
    s.protection = null;
  } else if (eagle && !s.protection) {
    s.protection = new EagleProtection(s, {
      refreshAndLog: async (ids) => {
        const delta = await s.index.refresh(s.lib, { ids });
        await applyDelta(s, delta, { journal: !delta.firstScan, quiet: !!delta.firstScan });
      },
      readAgain: (ids) => handleItemsHint(s, { ids, listDir: false }),
    });
  }
  s.env.statusChanged();
}

export async function openSession(env: Env, path: string, entry: SharingEntry): Promise<Session> {
  const ref = libraryRef(path);
  if (!(await pathExists(join(ref.path, 'metadata.json')))) {
    throw new Error(
      `${quoted(ref.name)} doesn't look like a library (there is no metadata.json in it).`,
    );
  }
  const probe = await probeLibrary(ref.path);
  const version = probe.ok ? null : versionReason(probe.applicationVersion);
  const decision = await decideReadOnly(env, ref, version);
  const nameMaxChars = NAME_MAX_CHARS;

  const journal = createJournal({ dir: join(env.paths.data, 'journal') });
  let lib: Library | undefined;
  let index: LibraryIndex | undefined;
  try {
    const openedLib = (lib = await openLibrary(ref.path, {
      readOnly: decision.reason !== null,
      journal,
      nameMaxChars,
    }));
    const root = (await openedLib.readRoot()).value;
    const openedIndex = (index = openIndex(ref, { dir: indexDir(env) }));
    const urls = makeUrls(env, ref.id, openedIndex);
    const query = new QueryEngine(openedIndex, urls, (id) =>
      filePathOf(openedLib.itemDir(id), openedIndex.getRecord(id)),
    );
    await mkdir(env.paths.tmp, { recursive: true });
    const importer = new Importer({
      lib: openedLib,
      index: openedIndex,
      media: env.media(),
      tmpDir: env.paths.tmp,
      nameMaxChars,
    });
    const counts = openedIndex.counts();
    const session: Session = {
      env,
      ref,
      lib: openedLib,
      index: openedIndex,
      query,
      journal,
      importer,
      watcher: createWatcher(),
      urls,
      root,
      readOnly: decision.reason !== null,
      readOnlyReason: decision.reason,
      readOnlyKind: decision.kind,
      adapterReadOnly: decision.reason !== null,
      versionReason: version,
      // As saved: applySharing below sees no change, so the journal's pending list is kept.
      sharing: sharingOf(entry),
      protection: null,
      // A cached index is usable at once; only a fresh one shows "indexing".
      indexing: counts.all + counts.trash === 0 ? { done: 0, total: 0 } : null,
      syncPromise: null,
      needsResync: false,
      dirtyDuringSync: new Set(),
      conflicts: [],
      itemConflicts: new Map(),
      lock: new Mutex(),
      actorQueues: new Map(),
      abort: new AbortController(),
      verifying: null,
      dupeSources: [],
      closed: false,
    };
    applySharing(session, entry);
    return session;
  } catch (e) {
    await lib?.close().catch(() => undefined);
    index?.close();
    journal.close();
    // A root file we can't read at all (Dropbox mid-sync, a damaged copy) can't be shown, even read-only:
    // say that in plain English instead of the adapter's technical message.
    if (!probe.ok && probe.applicationVersion === null && probe.reason)
      throw new Error(probe.reason);
    throw e;
  }
}

/** Start watching, the first index sync, then the slow verify pass (all in the background). */
export function startSession(s: Session): void {
  const report = (what: string) => (e: unknown) => {
    if (!s.closed) console.error(`[boogie] ${what} failed`, e);
  };
  s.watcher.start(s.lib, {
    items: (hint) => void handleItemsHint(s, hint).catch(report('reading an outside change')),
    root: () => void handleRootHint(s).catch(report('reading an outside folder change')),
    conflicts: (files) => {
      s.conflicts = files;
      s.env.statusChanged();
      void runConflictPass(s); // (waits for the first index scan to finish: see ready() there)
    },
    rootFiles: (which) =>
      void loadLibraryFiles(s, which).catch(report('reading tags.json or saved-filters.json')),
    // Their Eagle is running ("They use Eagle" only): its rewrite may have undone our raises.
    foreignMtime: (info) => s.protection?.onForeignMtime(info),
  });
  void loadLibraryFiles(s).catch(report('reading tags.json or saved-filters.json'));
  void startSync(s).then(() => {
    if (s.closed) return;
    void startVerify(s);
    void runConflictPass(s); // copies the watcher found while the first scan was running
  });
}

// ───────────────────────── index sync ─────────────────────────

/** Sync the index with the files on disk now (or join the sync already running). */
export function startSync(s: Session): Promise<void> {
  if (s.syncPromise) return s.syncPromise;
  const run = async () => {
    try {
      do {
        s.needsResync = false;
        await syncPass(s);
      } while (s.needsResync && !s.closed);
    } catch (e) {
      s.indexing = null;
      if (!s.closed) {
        console.error('[boogie] index sync failed', e);
        s.env.emit('library', buildLibraryState(s));
      }
    }
  };
  const p = run();
  s.syncPromise = p;
  void p.then(() => {
    if (s.syncPromise === p) s.syncPromise = null;
  });
  return p;
}

async function syncPass(s: Session): Promise<void> {
  // Only for showing "indexing": whether this is a first scan is the index's call (delta.firstScan).
  const before = s.index.counts();
  const fresh = before.all + before.trash === 0;
  s.dirtyDuringSync.clear();
  let shown = fresh; // did the UI see an "indexing" state that we now have to clear?
  if (fresh) s.indexing = { done: 0, total: 0 };

  const sendState = throttle(() => s.env.emit('library', buildLibraryState(s)), 250);
  // The sidebar's All count, the item count and the library size climb with the grid.
  const sendCounts = throttle(() => {
    if (!s.closed && s.env.hasListener('counts')) s.env.emit('counts', currentCounts(s));
  }, 1000);
  const onProgress = (p: ScanProgress) => {
    if (s.closed || !(fresh || p.total >= 500)) return;
    s.indexing = { done: p.done, total: p.total };
    shown = true;
    sendState();
    sendCounts();
  };
  const rootBefore = s.index.getRoot(); // outside folder changes while we were closed get logged
  const delta = await s.index.sync(s.lib, onProgress, s.abort.signal);
  sendState.cancel();
  sendCounts.cancel();
  if (s.closed) return;
  s.indexing = null;

  await s.lock.run(async () => {
    if (s.closed) return;
    // Anything we wrote while the scan ran may have been read from an older copy: read it again.
    if (s.dirtyDuringSync.size) {
      await s.index.refresh(s.lib, { ids: [...s.dirtyDuringSync] });
      s.dirtyDuringSync.clear();
    }
    // A first scan (even one resumed after a quit) is the library as it is, not outside changes.
    await applyDelta(s, delta, {
      journal: !delta.firstScan,
      quiet: !!delta.firstScan,
      rootBefore,
    });
    if (shown && !delta.rootChanged) s.env.emit('library', buildLibraryState(s));
  });
}

// ───────────────────────── close ─────────────────────────

export function closeDupeSources(s: Session): void {
  for (const src of s.dupeSources.splice(0)) closeSource(src);
}

export function closeSource(src: OpenSource): void {
  if (src.borrowed) return;
  void src.lib.close().catch(() => undefined);
  src.index.close();
}

/**
 * Never throws: whatever fails (a mtime.json that won't parse, say), the index and journal are
 * released, so the library can always be closed, switched away from, or quit. With "They use
 * Eagle", items whose raise couldn't be written stay pending and are touched again when their
 * Eagle is next seen running.
 */
export async function closeSession(s: Session): Promise<void> {
  if (s.closed) return;
  s.closed = true;
  const step = async (what: string, fn: () => unknown) => {
    try {
      await fn();
    } catch (e) {
      console.error(`[boogie] ${what} failed while closing the library`, e);
    }
  };
  await step('stopping the watcher', () => s.watcher.stop());
  s.protection?.stop();
  s.abort.abort();
  await step('stopping jobs', () => s.env.jobs.cancelScope(s.ref.id));
  await step('the index sync', () => s.syncPromise);
  await step('the check pass', () => s.verifying?.done);
  await step('waiting for edits', () => s.lock.idle());
  await step('closing other libraries', () => closeDupeSources(s));
  await step('writing mtime.json', () => s.lib.flushMtime());
  await step('closing the library files', () => s.lib.close());
  await step('closing the index', () => s.index.close());
  await step('closing the journal', () => s.journal.close());
}
