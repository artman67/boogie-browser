// Shared shapes for the service files: what is open (Session), what a mutation touched
// (Touch), and what the session needs from the host that owns it (Env).
import type { BoogieEventName, BoogieEvents } from '../../shared/api';
import type { Sharing } from '../../shared/sharing';
import type {
  AppSettings,
  ConflictFile,
  LibraryRecord,
  HistoryEntry,
  LibraryRef,
  LibraryState,
  MutationResult,
} from '../../shared/types';
import type { ScanSource } from '../dupes';
import type { Library, SavedFilterEntry } from '../eagle';
import type { Importer } from '../import';
import type { LibraryIndex } from '../index';
import type { QueryEngine, UrlBuilder } from '../index/query';
import type { Journal } from '../journal';
import type { MediaService } from '../media';
import type { AppPaths } from '../paths';
import type { DropboxStatus, EagleMonitor, LibraryWatcher } from '../sync';
import type { JobManager } from './jobs';
import type { EagleProtection } from './protection';
import type { Mutex } from './util';
import type { VersionsFile } from '../versions/model';

export interface Env {
  /** Seams: tests hand in fakes (the machine running them may have a real Eagle or Dropbox). */
  eagleMonitor: EagleMonitor;
  dropbox: DropboxStatus;
  paths: AppPaths;
  jobs: JobManager;
  settings(): AppSettings;
  /** The shared media service (subprocess pool), created on first use. */
  media(): MediaService;
  emit<K extends BoogieEventName>(event: K, payload: BoogieEvents[K]): void;
  hasListener(event: BoogieEventName): boolean;
  /** Something the status strip shows changed. */
  statusChanged(): void;
  setLastExternal(entry: HistoryEntry): void;
  /** The session of a library Boogie has open now (the window's or an agent's), else null. */
  findOpen(libraryId: string): Session | null;
  /** The user's read-only tick for the library at this path (remembered in the library list). */
  userReadOnly(path: string): Promise<boolean>;
}

export type ReadOnlyKind = NonNullable<LibraryState['readOnlyKind']>;

/** A library opened only to read it (other libraries in a duplicate scan). */
export type OpenSource = ScanSource & {
  /** Another open session's lib and index, lent for a scan: closing the scan must not close them. */
  borrowed?: boolean;
};

export interface Session {
  env: Env;
  ref: LibraryRef;
  lib: Library;
  index: LibraryIndex;
  query: QueryEngine;
  journal: Journal;
  importer: Importer;
  watcher: LibraryWatcher;
  urls: UrlBuilder;
  /** The root metadata.json as last written or read. Folder names for labels, auto-tags, etc. */
  root: LibraryRecord;

  /** What the service enforces. */
  readOnly: boolean;
  readOnlyReason: string | null;
  readOnlyKind: ReadOnlyKind | null;
  /** Set when the library's Eagle version is unsupported (never changes while open). */
  versionReason: string | null;

  /** The library's sharing mode (shared/sharing.ts); null when nobody else edits it. */
  sharing: Sharing | null;
  /** The checks for the other person's Eagle: only while shared with "They use Eagle" ticked. */
  protection: EagleProtection | null;

  indexing: { done: number; total: number } | null;
  syncPromise: Promise<void> | null;
  /** A watcher event arrived while the index was still syncing: sync once more afterwards. */
  needsResync: boolean;
  /** Items we wrote while a sync was running; re-read afterwards in case the scan raced us. */
  dirtyDuringSync: Set<string>;
  /** Conflicted copies at the library root (from the watcher). */
  conflicts: ConflictFile[];
  /** Conflicted copies inside item folders, by item id (only items that have some). */
  itemConflicts: Map<string, ConflictFile[]>;

  /** Serializes mutations and external-change handling. */
  lock: Mutex;
  /** Keeps each actor's own actions in the order asked (see group.ts inOrder). */
  actorQueues: Map<string, Mutex>;
  abort: AbortController;
  /** The background verify pass (catches edits that never raised mtime.json), while it runs. */
  verifying: { stop: AbortController; done: Promise<void> } | null;
  dupeSources: OpenSource[];
  closed: boolean;

  /** tags.json as last read or written (undefined until the first read, null when it has none). */
  tagsFile?: { starred: string[]; recent: string[] } | null;
  /** saved-filters.json entries as last read or written (same). Converted for the UI on each state build. */
  savedFilterEntries?: SavedFilterEntry[] | null;
  /** boogie-versions.json as last read or written (undefined until the first read). */
  versions?: VersionsFile;
}

/** What one mutation touched. Filled in by the operation, read by runGroup. */
export interface Touch {
  changed: Set<string>;
  added: Set<string>;
  removed: Set<string>;
  /** The root metadata.json was written. */
  root: boolean;
  skipped: MutationResult['skipped'];
  warning?: string;
  /** Items the change is about whose own files it didn't write (a version link): History lists them. */
  about?: string[];
  /** Final history label, when it depends on what actually happened. */
  label?: string;
  /** Overrides the default `changed` count of the MutationResult. */
  count?: number;
  /** Inside a locked group: let queued work (other edits, outside changes) run, then continue. */
  pause(): Promise<void>;
}
