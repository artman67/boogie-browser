// Shared domain types used by the core (main process) and the renderer.

// ───────────────────────── Eagle on-disk records (raw) ─────────────────────────
// These mirror Eagle's files. Unknown keys must survive a round trip,
// so records are always handled as the parsed object (key order preserved), never rebuilt.

export interface Palette {
  color: [number, number, number];
  ratio: number;
  [key: string]: unknown; // tolerate "$$hashKey"
}

export interface ItemRecord {
  id: string;
  name: string;
  size: number;
  btime: number;
  mtime: number;
  ext: string;
  tags: string[];
  folders: string[];
  isDeleted: boolean;
  url: string;
  annotation: string;
  modificationTime: number | string; // "date added"; 2 real items hold a string
  lastModified?: number;
  star?: number;
  width?: number;
  height?: number;
  noThumbnail?: true;
  noPreview?: true;
  palettes?: Palette[];
  deletedTime?: number;
  order?: Record<string, string>; // folderId -> decimal string, compare as STRINGS
  processingPalette?: true;
  customThumbnail?: true;
  duration?: number;
  comments?: ItemComment[];
  [key: string]: unknown;
}

interface ItemComment {
  id: string;
  annotation: string;
  lastModified: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  duration?: number;
  [key: string]: unknown;
}

export interface FolderRecord {
  id: string;
  name: string;
  description: string;
  children: FolderRecord[];
  modificationTime: number;
  tags: string[]; // auto-tags
  icon?: string;
  iconColor?: FolderColor;
  password: string;
  passwordTips: string;
  coverId?: string;
  orderBy?: OrderBy;
  sortIncrease?: boolean;
  [key: string]: unknown;
}

export interface SmartFolderRecord {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  iconColor?: FolderColor;
  modificationTime: number;
  conditions: SmartCondition[];
  children?: SmartFolderRecord[];
  orderBy?: OrderBy;
  sortIncrease?: boolean;
  [key: string]: unknown;
}

export interface SmartCondition {
  rules: SmartRule[];
  match: 'AND' | 'OR';
  boolean?: 'TRUE' | 'FALSE';
  [key: string]: unknown;
}

export interface SmartRule {
  property: string;
  method: string;
  value: unknown;
  unit?: string;
  [key: string]: unknown;
}

export interface TagGroupRecord {
  id: string;
  name: string;
  tags: string[];
  color?: string;
  description?: string;
  [key: string]: unknown;
}

export interface QuickAccessEntry {
  type: 'folder' | 'smartFolder';
  id: string;
  [key: string]: unknown;
}

export interface LibraryRecord {
  folders: FolderRecord[];
  smartFolders: SmartFolderRecord[];
  quickAccess: QuickAccessEntry[];
  tagsGroups: TagGroupRecord[];
  modificationTime: number;
  applicationVersion: string;
  [key: string]: unknown;
}

export type FolderColor =
  'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'purple' | 'pink';

export const FOLDER_COLORS: Record<FolderColor, string> = {
  red: '#ff5f57',
  orange: '#ff9f40',
  yellow: '#f5c518',
  green: '#3fbf6a',
  aqua: '#2bc0d6',
  blue: '#2f80f7',
  purple: '#a472f7',
  pink: '#f25fa8',
};

export type OrderBy =
  | 'IMPORT'
  | 'NAME'
  | 'EXT'
  | 'RESOLUTION'
  | 'FILESIZE'
  | 'RATING'
  | 'DURATION'
  | 'BTIME'
  | 'MTIME'
  | 'TAGS'
  | 'MANUAL'
  | 'RANDOM';

// ───────────────────────── Libraries ─────────────────────────

export interface LibraryRef {
  /** Stable id for OUR caches: first 16 hex of sha256(realpath). Not an Eagle concept. */
  id: string;
  path: string; // absolute path to the `.library` folder
  name: string; // folder name without `.library`
}

export interface KnownLibrary extends LibraryRef {
  lastOpenedAt: number | null;
  exists: boolean;
  /** Where we found it: added by the user, created in Boogie, or read from Eagle's Settings. */
  source: 'user' | 'created' | 'eagle-settings';
  /** Other people edit it too. Set by hand, default false (shared/sharing.ts). */
  shared: boolean;
  /** Their name, optional (trimmed, never ''): who History names for outside changes. */
  sharedWith: string | null;
  /** The other person uses Eagle: the extra checks run. Only acts while shared; default false. */
  theyUseEagle: boolean;
  /** The user set it read-only (Libraries, the library's menu). Only the UI changes it. */
  readOnly: boolean;
}

export interface LibraryState {
  ref: LibraryRef;
  readOnly: boolean;
  readOnlyReason: string | null; // plain-English banner text
  /**
   * Why it is read-only, for code: the user set it, Eagle has it open here, a newer Eagle saved
   * it, or the folder can't be written (the system says no, or the test fence).
   */
  readOnlyKind?: 'user' | 'eagle' | 'version' | 'folder' | null;
  applicationVersion: string;
  modificationTime: number;
  folders: FolderNode[];
  smartFolders: SmartFolderNode[];
  quickAccess: QuickAccessEntry[];
  tagGroups: TagGroup[];
  indexing: { done: number; total: number } | null; // null when the index is ready
  /** From the library's tags.json (travels with the library). */
  starredTags?: string[];
  recentTags?: string[]; // historyTags, newest first
  /** From saved-filters.json, in file order. */
  savedFilters?: SavedFilterInfo[];
}

export interface SavedFilterInfo {
  index: number; // position in saved-filters.json (entries have no ids)
  name: string;
  filter: FilterSpec;
  /** Parts of Eagle's rule Boogie can't apply (kept untouched in the file), plain English. */
  unsupported: string[];
  /** Fingerprint of the entry as it is in the file: pass it back as `expectKey` so an edit finds
   *  this entry even after Eagle reordered the list, and never lands on a look-alike. */
  key?: string;
}

export interface FolderNode {
  id: string;
  name: string;
  description: string;
  children: FolderNode[];
  tags: string[]; // own auto-tags
  icon: string | null;
  iconColor: FolderColor | null;
  coverId: string | null;
  orderBy: OrderBy | null;
  sortIncrease: boolean | null;
  hasPassword: boolean;
  modificationTime: number;
}

export interface SmartFolderNode {
  id: string;
  name: string;
  description: string;
  icon: string | null;
  iconColor: FolderColor | null;
  conditions: SmartCondition[];
  children: SmartFolderNode[];
  orderBy: OrderBy | null;
  sortIncrease: boolean | null;
  modificationTime?: number;
}

export interface TagGroup {
  id: string;
  name: string;
  tags: string[];
  color: string | null;
  description: string;
}

export interface TagInfo {
  name: string;
  count: number; // live (non-trashed) items carrying the tag
  groupIds: string[];
}

export interface Counts {
  all: number;
  uncategorized: number;
  untagged: number;
  trash: number;
  /**
   * own = items directly in the folder; deep = folder plus all descendants (distinct items);
   * only = of the deep ones, those in no folder outside this subtree (deleting it leaves them in
   * no folder).
   */
  folders: Record<string, { own: number; deep: number; only: number }>;
  smartFolders: Record<string, number>;
  /** Total bytes of live (non-trashed) items. */
  totalSize?: number;
}

// ───────────────────────── Items as the UI sees them ─────────────────────────

export interface ItemBrief {
  id: string;
  name: string;
  ext: string;
  width: number | null;
  height: number | null;
  star: number; // 0 = unrated
  size: number;
  duration: number | null;
  isDeleted: boolean;
  noPreview: boolean;
  tagCount: number;
  thumbUrl: string; // boogie://thumb/... (or /__dev/files/... in web dev)
  version: number; // lastModified, for cache busting
  /** No thumbnail in the library (Eagle can't draw this type), but thumbUrl serves Boogie's own cached preview. */
  localThumb?: boolean;
  animated?: boolean; // GIF/WebP/APNG with more than one frame, when known
  /** Linked versions of this artwork not in the trash, itself included (only when 2 or more). */
  versions?: number;
}

export interface Item {
  id: string;
  name: string;
  ext: string;
  size: number;
  width: number | null;
  height: number | null;
  star: number;
  tags: string[];
  folders: string[];
  url: string;
  annotation: string;
  isDeleted: boolean;
  deletedTime: number | null;
  importedAt: number; // modificationTime coerced to number
  modifiedAt: number; // lastModified (0 if absent)
  btime: number;
  mtime: number;
  duration: number | null;
  palettes: { color: [number, number, number]; ratio: number }[];
  noThumbnail: boolean;
  noPreview: boolean;
  comments: ItemComment[];
  order: Record<string, string>;
  thumbUrl: string;
  fileUrl: string; // the original file
  previewUrl: string; // large browser-viewable rendition (== fileUrl for web formats)
  filePath: string; // absolute path of the original on disk
  version: number;
  /** Its version group, when it is in one: the group's id, whether it is the best version, and
   *  how many versions are not in the trash (itself included). */
  versionGroup?: { id: string; isBest: boolean; count: number } | null;
}

// ───────────────────────── Query ─────────────────────────

export type Scope =
  | { kind: 'all' }
  | { kind: 'uncategorized' }
  | { kind: 'untagged' }
  | { kind: 'trash' }
  | { kind: 'random'; seed: number }
  | { kind: 'folder'; id: string; includeSubfolders: boolean }
  | { kind: 'smartFolder'; id: string }
  | { kind: 'tag'; name: string }
  | { kind: 'ids'; ids: string[] }; // explicit set (e.g. "show the 12 items someone else added")

export type Shape =
  'square' | 'portrait' | 'panoramic-portrait' | 'landscape' | 'panoramic-landscape';

export interface RangeFilter {
  min?: number;
  max?: number;
}

export interface FilterSpec {
  /** Eagle keyword grammar: space = AND, -word excludes, OR / ||, "quoted phrases", ( ). */
  keywords?: string;
  tags?: { mode: 'any' | 'all' | 'exact'; include: string[]; exclude: string[] };
  folders?: { include: string[]; exclude: string[] }; // include = in any of these
  color?: { rgb: [number, number, number]; tolerance: 'similar' | 'close'; minRatio?: number };
  shapes?: Shape[];
  aspect?: { w: number; h: number; tolerance?: number };
  rating?: number[]; // allowed star values, 0 = unrated
  types?: { include: string[]; exclude: string[] }; // extensions, or groups: image video audio font doc 3d
  importedAt?: RangeFilter; // ms
  /** Eagle's "Date modified": the original file's mtime, falling back to import time. NOT Item.modifiedAt (lastModified). */
  modifiedAt?: RangeFilter;
  /** Rolling windows ("last 7 days") so a saved filter stays current. */
  importedWithinDays?: number;
  modifiedWithinDays?: number;
  width?: RangeFilter;
  height?: RangeFilter;
  fileSize?: RangeFilter; // bytes
  duration?: RangeFilter; // seconds
  hasUrl?: boolean;
  hasNote?: boolean;
  urlContains?: string;
  noteContains?: string;
  noTags?: boolean; // items with no tags (Eagle "tag.no")
  unfiled?: boolean; // items in no folder (Eagle pseudo-folder NoFolders)
  grayscale?: boolean; // Eagle color filter "gray"
  hasComments?: boolean; // Eagle region comments (its rule key is "annotation")
  commentContains?: string;
}

export interface SortSpec {
  by: OrderBy;
  ascending: boolean;
  /** Seed for RANDOM order; a new seed reshuffles. */
  seed?: number;
}

export interface QueryRequest {
  scope: Scope;
  filter: FilterSpec;
  sort: SortSpec | null; // null = the scope's own sort (folder orderBy, else IMPORT desc)
  /**
   * A keyword search inside a folder, smart folder, tag, Uncategorized or Untagged also lists the
   * matches from the rest of the library, after the scope's own, grouped by folder (see sections).
   */
  elsewhere?: boolean;
  /**
   * Also list the pictures that look like these words (picture search), best first, after
   * everything else. Without keywords, those pictures are the whole result.
   */
  looksLike?: string;
  /**
   * Picture search shows each folder's best LOOKS_PER_FOLDER pictures; the folder's next one
   * stands for the rest of them (QueryResult.looksStacks), so one big pack can't fill the results.
   */
  looksByFolder?: boolean;
  /** With looksByFolder: folders whose pictures are all shown, together, where their stack was. */
  looksOpen?: string[];
  /** One item per version group: its best version, or the first of its versions that matched. */
  oneVersion?: boolean;
}

/** Picture search pictures shown per folder before the rest of the folder becomes one stack. */
export const LOOKS_PER_FOLDER = 3;

/** A run of QueryResult.ids under one heading. */
export interface ResultSection {
  /** Index in ids of the first item; the section runs to the next section's start. */
  start: number;
  /**
   * 'here': the scope's own matches. 'folder': matches elsewhere, filed under folderId. 'none':
   * elsewhere, in no folder. 'looks': pictures in the scope that look like the words (looksLike).
   */
  kind: 'here' | 'folder' | 'none' | 'looks';
  folderId?: string;
}

export interface QueryResult {
  /** Matches in the scope itself: ids.length, less the matches elsewhere when there are sections. */
  total: number;
  ids: string[]; // in display order
  /** width / height per id, same order; 1 when unknown. Enough to lay out the whole grid. */
  aspects: number[];
  sort: SortSpec; // the sort actually applied
  elapsedMs: number;
  /** Only when the request asked for `elsewhere` and something outside the scope matched. */
  sections?: ResultSection[];
  /** A keyword search with no sort asked for: best matches first (`sort` only breaks ties). */
  bestMatch?: boolean;
  /** No word started with a keyword, so the keywords matched inside words instead (Eagle's way). */
  partialKeywords?: boolean;
  /** With looksLike: pictures in the scope that picture search hasn't read yet. */
  looksPending?: number;
  /** With looksLike: every picture that looks like the words, folded away or not. */
  looksTotal?: number;
  /**
   * With looksByFolder: the closed stacks, by the id of the picture shown for each. `count` is how
   * many pictures opening it shows (that one included).
   */
  looksStacks?: Record<string, { folderId: string; count: number }>;
}

// ───────────────────────── Mutations ─────────────────────────

export interface Actor {
  kind: 'user' | 'agent' | 'external' | 'system';
  name: string; // "You", "Claude (mcp)", "Sam", "Boogie"
}

export interface ItemPatch {
  name?: string; // single item only
  addTags?: string[];
  removeTags?: string[];
  setTags?: string[];
  star?: number; // 0 removes the rating
  annotation?: string;
  url?: string;
  addFolders?: string[]; // also applies the folders' auto-tags (own + ancestors)
  removeFolders?: string[];
  setFolders?: string[];
}

export interface FolderPatch {
  name?: string;
  description?: string;
  iconColor?: FolderColor | null;
  icon?: string | null;
  tags?: string[]; // auto-tags
  coverId?: string | null;
  orderBy?: OrderBy | null;
  sortIncrease?: boolean;
}

export interface MutationResult {
  groupId: string | null; // history group (null if nothing changed)
  changed: number; // items/records actually written
  /** `kind: 'unchanged'` = nothing to change (not worth warning about). */
  skipped: { id: string; reason: string; kind?: 'unchanged' | 'missing' | 'other' }[];
  /** Plain-English caveat for the UI to show (e.g. tag groups won't reach a running Eagle). */
  warning?: string;
}

// ───────────────────────── History / undo ─────────────────────────

export interface HistoryEntry {
  groupId: string;
  libraryId: string;
  actor: Actor;
  label: string; // plain English: "Tagged 48 items Portraits"
  at: number; // ms
  itemIds: string[]; // items touched (may be truncated to 500)
  itemCount: number;
  kind:
    'items' | 'folders' | 'import' | 'trash' | 'delete' | 'merge' | 'external' | 'undo' | 'other';
  undoable: boolean;
  undoneBy: string | null; // groupId of the undo, if undone
  /** For an undo group: the groupId it reversed (so the UI never parses the label). */
  undoOf?: string | null;
  /** External group where the other person's Eagle may have written an old copy over your change;
   *  undo = "Put my change back". */
  staleOverwrite?: boolean;
  /** A stale-overwrite entry resolved by keeping their version (keepTheirs). */
  keptTheirs?: boolean;
}

export interface UndoResult {
  groupId: string | null; // the new "undo" group
  reverted: number;
  conflicts: { id: string; field: string; reason: string }[]; // left alone because they changed since
}

// ───────────────────────── Jobs (import, scan, dupes) ─────────────────────────

export interface JobProgress {
  jobId: string;
  kind: 'import' | 'dupes' | 'thumbnails' | 'export' | 'looks' | 'versions';
  label: string;
  done: number;
  total: number;
  state: 'running' | 'done' | 'failed' | 'cancelled';
  error: string | null;
  result?: unknown; // kind-specific, e.g. ImportResult or DuplicateGroup[]
  /** Import jobs: the options they started with, so a retry can reuse them. */
  options?: ImportOptions;
}

export interface ImportOptions {
  folderId?: string | null;
  tags?: string[];
  star?: number;
  annotation?: string;
  url?: string;
  /** What to do when the same file content already exists in the library. */
  onDuplicate?: 'ask' | 'skip' | 'keep-both' | 'use-existing';
  /** For folder paths: recreate the folder hierarchy as Eagle folders. */
  keepFolderStructure?: boolean;
  /** Extra folders to file the new items in (besides folderId), in one history entry. */
  folderIds?: string[];
  /** Item name override; only used when exactly one file is imported. */
  name?: string;
  /** "Date added" override in ms (Eagle API's modificationTime); default now. */
  modificationTime?: number;
}

export interface ImportResult {
  added: string[];
  duplicates: { source: string; existingId: string }[]; // when onDuplicate is 'ask' or 'skip'
  failed: { source: string; reason: string }[];
  /** Added, but with a caveat (a file named like a picture that can't be read: an icon-only item). */
  warnings?: { source: string; reason: string }[];
  /** Sources never reached because the job was cancelled. */
  skipped?: string[];
  /** History group of the import, when anything was added. */
  groupId?: string | null;
  /** Batch imports (CoreApi.importBatch): the item each entry became, in entry order (null = none). */
  entryIds?: (string | null)[];
}

/** One source of a batch import (CoreApi.importBatch): exactly one of path, url, bytes or bookmark. */
export interface ImportEntry {
  path?: string; // a file on this computer (not a folder)
  url?: string; // http(s) or data: URL
  referer?: string; // for url
  headers?: Record<string, string>; // for url
  bytes?: Uint8Array; // raw file bytes, named by fileName
  fileName?: string;
  bookmark?: string; // a web page saved as a bookmark item
  title?: string; // the bookmark's name
  thumbnailPng?: Uint8Array; // the bookmark's screenshot
  /** This entry's own options (name, tags, folders, ...). */
  opts?: ImportOptions;
}

export interface DuplicateMember {
  libraryId: string;
  libraryName: string;
  id: string;
  name: string;
  ext: string;
  size: number;
  width: number | null;
  height: number | null;
  folders: string[];
  tags: string[];
  star: number;
  importedAt: number;
  thumbUrl: string;
  distance: number; // 0 = identical bytes; perceptual Hamming distance otherwise
}

export interface DuplicateGroup {
  key: string; // content hash, or a cluster id for near-duplicates
  kind: 'exact' | 'similar';
  members: DuplicateMember[];
  suggestedKeeperId: string;
}

export interface DupeScanOptions {
  mode: 'exact' | 'similar';
  /** Hamming distance threshold for 'similar' (0-64 on a 64-bit hash). Default 6. */
  threshold?: number;
  /** Other library paths to compare against (cross-library). Opened read-only. */
  otherLibraries?: string[];
  scope?: Scope; // limit to part of the current library
}

export interface DupeScanStats {
  candidates: number; // files considered for hashing (same-size files, or images)
  hashed: number; // hashes computed by this scan
  cached: number; // hashes reused from the index
  failed: number; // files that couldn't be read (missing original, unreadable, size changed)
  skippedClusters: number; // similar mode: clusters over MAX_CLUSTER members, left out
}

// ───────────────────────── Version groups ─────────────────────────

/** Versions of one artwork (other sizes, crops, photos), each item still in its own folders. */
export interface VersionGroupInfo {
  id: string;
  /** The best version: the one chosen, or while that one is in the trash, the first other. */
  bestId: string;
  /** Not in the trash, in the group's order. */
  itemIds: string[];
  /** Still linked; restoring one brings it back. */
  trashedIds: string[];
}

/** Why two items look like versions: the same picture (fingerprint), or a look-alike (picture). */
export type VersionReason = 'fingerprint' | 'picture';

export interface VersionLink {
  a: string;
  b: string;
  reason: VersionReason;
  /** fingerprint: bits that differ of 64 (0 = the same picture). picture: similarity 0 to 1. */
  score: number;
}

export interface VersionCandidate {
  id: string;
  reason: VersionReason;
  score: number;
  /** Its own version group, if it has one. */
  groupId: string | null;
}

/** One item's versions: its group, and items that may be versions of it, closest first. */
export interface VersionMatches {
  group: VersionGroupInfo | null;
  candidates: VersionCandidate[];
  /** Pictures in the library without a fingerprint yet (a version scan makes them). */
  notFingerprinted: number;
  /** Picture search is on (else only fingerprints were compared). */
  pictureSearch: boolean;
  /** Pictures picture search hasn't read yet, so they couldn't be compared by looks. */
  picturesNotRead: number;
}

/** A group of items that may be versions of one artwork. */
export interface VersionSuggestion {
  key: string;
  itemIds: string[];
  /** 'high': the same picture (fingerprints). 'check': tied by a look-alike, someone should look. */
  confidence: 'high' | 'check';
  links: VersionLink[];
  /** Version groups some of these items are in already: linking makes them one. */
  joins: string[];
  /** Near-certain and joining at most one existing group: fine to link with the others like it. */
  sure: boolean;
}

export interface VersionScanOptions {
  /** Find versions of these items (in the whole library). Default: every item. */
  scope?: Scope;
}

/**
 * A version scan's job result. It only suggests: linking is always a separate, explicit step
 * (linkVersions), and `sure` says which suggestions are safe to link all at once.
 */
export interface VersionScanResult {
  suggestions: VersionSuggestion[];
  pictureSearch: boolean;
  picturesNotRead: number;
  /** Look-alike crowds too big to be versions of one artwork, left out. */
  crowded: number;
}

export interface MergeOptions {
  keeperId: string;
  otherIds: string[]; // same library only; cross-library members are reported, not merged
  keepName?: 'keeper' | string; // or an explicit name
  unionTags?: boolean; // default true
  unionFolders?: boolean; // default true
  mergeNotes?: boolean; // default true (append distinct notes)
  keepUrl?: 'keeper' | 'first-nonempty'; // default first-nonempty
  keepStar?: 'keeper' | 'max'; // default max
}

// ───────────────────────── App status ─────────────────────────

export interface AppStatus {
  sync: {
    /** Dropbox's state: only for a shared library inside a Dropbox folder with the tool installed. */
    state?: 'idle' | 'syncing' | 'offline' | 'unknown';
    detail?: string; // plain English
    conflicts: ConflictFile[];
  };
  eagle: {
    running: boolean; // Wine Eagle on this machine
    openLibraryPath: string | null;
  };
  ports: {
    eagleApi: number | null; // 41595 when we own it
    extension: number | null; // 41593
    mcp: number | null;
    reason: string | null; // e.g. "Another app is using port(s) 41595"
  };
  agents: AgentActivity[];
  lastExternal: HistoryEntry | null;
  /** Items in the open library whose metadata.json couldn't be read (half-synced or damaged). */
  unreadableItems?: number;
  /** System tools that are not installed, and what each costs. Absent when all are there. */
  missingTools?: { name: string; costs: string }[];
  /** Plain English while something keeps other apps from seeing your edits: Boogie's background
   *  writes to the open library failing (mtime.json), or, with "They use Eagle", their clock far
   *  behind or changes they keep not picking up. Show it as a warning banner; absent when fine. */
  writeProblem?: string;
  /** The other person's Eagle as seen through the shared files ("They use Eagle" only). */
  protection?: {
    active: boolean; // wrote to the library recently
    lastSeen: number | null; // ms
    pending: number; // your changes it may not have shown yet
    /** Outside writes of the last 7 days that may have put an old copy over a change of yours,
     *  not resolved yet (each is a History entry: "Put my change back" or "Keep theirs"). */
    oldCopies?: number;
  };
}

export interface ConflictFile {
  path: string; // relative to the library root
  kind: 'root' | 'item' | 'mtime' | 'tags' | 'versions' | 'thumbnail' | 'other';
  itemId: string | null;
  detectedAt: number;
  /** What differs from the library and couldn't be merged with certainty.
   *  The library keeps its own value until resolveConflict says otherwise. Absent: not compared
   *  (a read-only library, or a kind Boogie doesn't merge). */
  questions?: ConflictQuestion[];
}

/** One difference between a conflicted copy and the library that needs a person. */
export interface ConflictQuestion {
  id: string; // unique within the copy, e.g. "name", "tag:Blue", a folder id
  label: string; // plain English, e.g. "Name", "Tag “Blue”", "Folder “Hands”"
  live: string; // what the library has now, as short text ("(none)" when absent)
  copy: string; // what the conflicted copy has
}

export interface AgentActivity {
  name: string;
  label: string; // "Tagging Portraits from notes"
  done: number;
  total: number;
  paused: boolean;
}

export interface AppSettings {
  layout: 'justified' | 'masonry' | 'grid' | 'list';
  thumbSize: number; // row height / column width in px
  showNames: boolean;
  showMeta: boolean;
  showSubfolderContents: boolean;
  doubleClickAction: 'detail' | 'reference' | 'open';
  eagleCompatApi: boolean; // serve 41595/41593 for the browser extension
  mcpEnabled: boolean;
  mcpPort: number;
  bulkConfirmThreshold: number;
}

/** A first run's settings. The interface shows these until the saved ones arrive. */
export const DEFAULT_SETTINGS: AppSettings = {
  layout: 'justified',
  thumbSize: 190,
  showNames: true,
  showMeta: true,
  showSubfolderContents: false,
  doubleClickAction: 'detail',
  eagleCompatApi: true,
  mcpEnabled: true,
  mcpPort: 41597,
  bulkConfirmThreshold: 500,
};
