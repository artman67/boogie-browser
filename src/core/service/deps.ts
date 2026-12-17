// The other core modules the service is built from, as factories (defaultDeps.ts makes the real
// ones), so a test can swap one out, like the Eagle monitor. Small pure helpers (an error class,
// the conflicted-copy scan) are imported directly where they are used.
import type {
  DropboxStatus,
  DupeFinder,
  EagleLibraryFactory,
  EagleMonitor,
  ImporterFactory,
  IndexFactory,
  Journal,
  LibraryWatcher,
  MediaService,
  QueryEngineFactory,
} from '../contracts';
import type {
  FolderRecord,
  ItemRecord,
  LibraryRecord,
  TagGroupRecord,
  FolderColor,
  FolderPatch,
  OrderBy,
  QuickAccessEntry,
  SmartCondition,
} from '../../shared/types';

/**
 * Eagle's pure record rules (from src/core/eagle: edits.ts, root.ts, order.ts), in the shape
 * the service wants. All of them edit the object they are given, in place.
 */
interface RecordEdits {
  setStar(rec: ItemRecord, stars: number): void; // 0 deletes the key
  trash(rec: ItemRecord, now: number): void;
  restore(rec: ItemRecord): void;
  addTags(rec: ItemRecord, tags: string[]): void;
  removeTags(rec: ItemRecord, tags: string[]): void;
  setTags(rec: ItemRecord, tags: string[]): void;
  addFolders(rec: ItemRecord, ids: string[], autoTags: string[]): void;
  removeFolders(rec: ItemRecord, ids: string[]): void;
  setFolders(rec: ItemRecord, ids: string[]): void;
  setAnnotation(rec: ItemRecord, text: string): void;
  setUrl(rec: ItemRecord, url: string): void;
  /** The item's manual position in one folder (`order[folderId]`). */
  setOrder(rec: ItemRecord, folderId: string, key: string): void;
}

interface TreeEdits {
  findFolder(root: LibraryRecord, id: string): FolderRecord | null;
  /** The folder's own auto-tags plus every ancestor's. */
  autoTagsFor(root: LibraryRecord, id: string): string[];
  /** The folder's id plus all descendant ids. */
  descendantIds(root: LibraryRecord, id: string): string[];
  addFolder(
    root: LibraryRecord,
    init: { name: string; parentId: string | null; iconColor?: FolderColor },
  ): string;
  updateFolder(root: LibraryRecord, id: string, patch: FolderPatch): void;
  moveFolder(root: LibraryRecord, id: string, parentId: string | null, index: number): void;
  /** Returns the removed ids (the folder and its descendants). */
  removeFolder(root: LibraryRecord, id: string): string[];
  addSmartFolder(
    root: LibraryRecord,
    init: { name: string; conditions: SmartCondition[]; parentId: string | null },
  ): string;
  updateSmartFolder(
    root: LibraryRecord,
    id: string,
    patch: {
      name?: string;
      conditions?: SmartCondition[];
      iconColor?: FolderColor | null;
      orderBy?: OrderBy | null;
    },
  ): void;
  removeSmartFolder(root: LibraryRecord, id: string): void;
  setQuickAccess(root: LibraryRecord, entries: QuickAccessEntry[]): void;
  upsertTagGroup(
    root: LibraryRecord,
    group: Partial<TagGroupRecord> & { name: string; tags: string[] },
  ): string;
  removeTagGroup(root: LibraryRecord, id: string): void;
  renameTagInGroups(root: LibraryRecord, from: string, to: string): void;
  removeTagFromGroups(root: LibraryRecord, tag: string): void;
}

interface OrderEdits {
  /** The item's manual-order key in a folder (its own entry, else String(modificationTime)). */
  orderKey(rec: ItemRecord, folderId: string): string;
  /** String comparison, as Eagle does it. */
  compareOrder(a: string, b: string): number;
  /**
   * Keys for `count` items dropped between the neighbor shown just `above` and the one shown just
   * `below` (null at an edge). Returned in display order. `descending`: the folder shows the
   * largest key first (Eagle's MANUAL default). Throws when there is no room between the two.
   */
  placeBetween(
    above: string | null,
    below: string | null,
    count: number,
    opts?: { descending?: boolean },
  ): string[];
  /** Make equal keys distinct. `keys` are in display order; the result keeps that order. */
  spreadDuplicates(keys: string[], opts?: { descending?: boolean }): string[];
}

export interface EagleHelpers {
  edits: RecordEdits;
  tree: TreeEdits;
  order: OrderEdits;
}

export interface CoreDeps {
  eagle: EagleLibraryFactory;
  indexes: IndexFactory;
  queries: QueryEngineFactory;
  createJournal(opts: { dir: string }): Journal;
  createMedia(opts: { cacheDir: string }): MediaService;
  createWatcher(): LibraryWatcher;
  eagleMonitor: EagleMonitor;
  dropbox: DropboxStatus;
  importers: ImporterFactory;
  dupes: DupeFinder;
  helpers: EagleHelpers;
}
