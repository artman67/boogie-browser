// What the grid shows: scope (sidebar), filter (search/filter bar), sort, and the query result.
// Also the display prefs (read from the app settings), back/forward history of scopes, and the
// last place you were in each library (kept per library in local storage).
import { api, on } from '../api';
import { readJSON, writeJSON } from '../storage';
import type { FilterSpec, QueryResult, Scope, SortSpec } from '../../../shared/types';
import { library } from './library.svelte';

/** The longest a background refresh waits for a burst of changes to end. */
const REFRESH_MAX_WAIT = 1500;

function sameScope(a: Scope, b: Scope): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const isFiltered = (f: FilterSpec) =>
  Object.values(f).some(
    (v) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0),
  );

type FolderView = 'icons' | 'details';

/** A place in the back/forward history: where you were and what you had searched for there. */
interface Visit {
  scope: Scope;
  filter: FilterSpec;
}

class ViewStore {
  scope = $state<Scope>({ kind: 'all' });
  filter = $state<FilterSpec>({});
  sort = $state<SortSpec | null>(null);
  /** Raw: 85k ids must not become a deep proxy. Replace, never mutate. */
  result = $state.raw<QueryResult | null>(null);
  loading = $state(false);
  /**
   * The result may be missing items: it was asked for while the library's first scan was still
   * running (a newer one is on its way once the scan ends). Empty then doesn't mean empty.
   */
  partial = $state(false);
  error = $state<string | null>(null);

  get layout() {
    return library.settings.layout;
  }
  get thumbSize() {
    return library.settings.thumbSize;
  }
  get showNames() {
    return library.settings.showNames;
  }
  get showMeta() {
    return library.settings.showMeta;
  }
  get showSubfolderContents() {
    return library.settings.showSubfolderContents;
  }
  /** "Keep filter when changing folders" (the lock in the filter bar). This session only. */
  keepFilter = $state(false);
  /** Icons or Details, as picked for each folder of the open library. Kept on this computer. */
  folderViews = $state<Record<string, FolderView>>({});
  /** Grayscale thumbnails for value checks (Ctrl+Alt+G in the grid). This session only. */
  grayscale = $state(false);
  /** A checkerboard behind thumbnails, to see transparency. Kept on this computer. */
  checker = $state(readJSON<boolean>('gridChecker', false) === true);
  /** Each version group once: its best version. Kept on this computer. */
  oneVersion = $state(readJSON<boolean>('oneVersion', false) === true);

  /**
   * Picture search for the search in `key`: every picture (`all`), or each folder's best few and
   * a stack for the rest, with the stacks in `open` opened. A new search starts folded again.
   */
  looks = $state.raw<{ key: string; all: boolean; open: string[] }>({
    key: '',
    all: false,
    open: [],
  });

  back = $state.raw<Visit[]>([]);
  forward = $state.raw<Visit[]>([]);

  /** True when the filter has anything in it. */
  filtered = $derived(isFiltered(this.filter));

  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The pending run is for something the user did, not a background refresh. */
  private userRun = false;
  /** When the first of the background refreshes now waiting was asked for. */
  private waitingSince = 0;
  /** The open library's first scan is running (from the last 'library' event). */
  private scanning = false;
  private subscribed = false;

  /** The open library, for remembering where you were in it. */
  private libraryId: string | null = null;

  /**
   * A different library opened: start over, unfiltered and with no history, where you last were
   * in that library, if `valid` says that place still exists; else at All.
   */
  reset(libraryId: string | null = null, valid: (s: Scope) => boolean = () => true): void {
    this.libraryId = libraryId;
    this.folderViews = libraryId ? readJSON(`folderViews.${libraryId}`, {}) : {};
    const last = libraryId ? readJSON<Scope | null>(`lastScope.${libraryId}`, null) : null;
    this.scope =
      last && typeof last === 'object' && valid(last)
        ? last.kind === 'folder'
          ? { ...last, includeSubfolders: this.showSubfolderContents }
          : last
        : { kind: 'all' };
    this.filter = {};
    this.keepFilter = false; // the old library's folders and tags are not this one's
    this.sort = null;
    this.back = [];
    this.forward = [];
    this.result = null;
    this.partial = false;
    this.scanning = false; // the new library's own 'library' events say whether it is scanning
    this.error = null;
    this.run(0);
  }

  /** Go to `scope`. The filter goes too, unless it is kept (the lock, or `keepFilter`). */
  setScope(scope: Scope, opts: { keepFilter?: boolean; unfiltered?: boolean } = {}): void {
    if (sameScope(scope, this.scope)) return;
    this.back = [...this.back, this.here()].slice(-50);
    this.forward = [];
    this.scope = scope;
    if (opts.unfiltered || !(opts.keepFilter ?? this.keepFilter)) this.put({});
    this.sort = null;
    this.remember();
    this.run(0);
  }

  /**
   * Go to `scope` with nothing filtered, even if that is where you already are (then the search
   * you were in is a step back too, so Back returns to the results).
   */
  showUnfiltered(scope: Scope): void {
    if (!sameScope(scope, this.scope)) return this.setScope(scope, { unfiltered: true });
    if (!this.filtered) return;
    this.back = [...this.back, this.here()].slice(-50);
    this.forward = [];
    this.clearFilter();
  }

  private here(): Visit {
    return {
      scope: $state.snapshot(this.scope) as Scope,
      filter: $state.snapshot(this.filter) as FilterSpec,
    };
  }

  private visit(v: Visit): void {
    this.scope = v.scope;
    // With the lock on, a place you were in before any filter gets the kept one.
    this.put(this.keepFilter && !isFiltered(v.filter) ? this.filter : v.filter);
    this.sort = null;
    this.remember();
    this.run(0);
  }

  setFolderView(folderId: string, mode: FolderView): void {
    this.folderViews = { ...this.folderViews, [folderId]: mode };
    if (this.libraryId) writeJSON(`folderViews.${this.libraryId}`, this.folderViews);
  }

  private remember(): void {
    if (this.libraryId) writeJSON(`lastScope.${this.libraryId}`, $state.snapshot(this.scope));
  }

  goBack(): void {
    const prev = this.back.at(-1);
    if (!prev) return;
    this.forward = [this.here(), ...this.forward];
    this.back = this.back.slice(0, -1);
    this.visit(prev);
  }

  goForward(): void {
    const next = this.forward[0];
    if (!next) return;
    this.back = [...this.back, this.here()];
    this.forward = this.forward.slice(1);
    this.visit(next);
  }

  setFilter(patch: Partial<FilterSpec>): void {
    const next = { ...$state.snapshot(this.filter), ...patch } as FilterSpec;
    for (const k of Object.keys(next) as (keyof FilterSpec)[])
      if (next[k] === undefined) delete next[k];
    this.put(next);
    this.run();
  }

  /** Replace the whole filter (a saved filter). */
  applyFilter(filter: FilterSpec): void {
    this.put(filter);
    this.run(0);
  }

  clearFilter(): void {
    this.put({});
    this.run(0);
  }

  /** Every filter change goes through here: clearing the filter lifts the lock, it keeps nothing. */
  private put(filter: FilterSpec): void {
    if (this.filtered && !isFiltered(filter)) this.keepFilter = false;
    this.filter = filter;
  }

  setSort(sort: SortSpec | null): void {
    this.sort = sort;
    this.run(0);
  }

  /** Show all of a folder's pictures where its stack was. */
  openStack(folderId: string): void {
    this.looks = { ...this.looks, open: [...this.looks.open, folderId] };
    this.run(0);
  }

  /** Picture search shows every picture, or each folder's best few and a stack for the rest. */
  showAllLooks(all: boolean): void {
    this.looks = { ...this.looks, all, open: [] };
    this.run(0);
  }

  /** Re-run the query for something the user did (debounced; stale responses are dropped). */
  run(delay = 120): void {
    clearTimeout(this.timer);
    this.userRun = true;
    this.timer = setTimeout(() => void this.exec(), delay);
  }

  /**
   * Re-run the query because the library changed. A burst of changes is merged into one query
   * `delay` ms after the last of them, but a long burst never holds it back more than
   * REFRESH_MAX_WAIT: a first scan sends news every 250 ms for minutes, and the grid should fill
   * in while it runs instead of staying empty until the end.
   */
  refresh(delay: number): void {
    if (this.timer !== undefined && this.userRun) return; // that query will see the change too
    const now = Date.now();
    if (this.timer === undefined) this.waitingSince = now;
    clearTimeout(this.timer);
    const wait = Math.max(0, Math.min(delay, this.waitingSince + REFRESH_MAX_WAIT - now));
    this.timer = setTimeout(() => void this.exec(), wait);
  }

  /** The result for the scope, filter and sort set now: runs a query that is still waiting or out. */
  async settled(): Promise<QueryResult | null> {
    if (this.timer === undefined && !this.loading) return this.result;
    clearTimeout(this.timer);
    await this.exec();
    return this.result;
  }

  private async exec(): Promise<void> {
    this.timer = undefined;
    this.userRun = false;
    const seq = ++this.seq;
    const scanning = this.scanning;
    this.loading = true;
    const scope = $state.snapshot(this.scope) as Scope;
    const filter = $state.snapshot(this.filter) as FilterSpec;
    const key = JSON.stringify([scope, filter]);
    if (this.looks.key !== key) this.looks = { key, all: false, open: [] };
    try {
      const res = await api.query({
        scope,
        filter,
        sort: this.sort ? ($state.snapshot(this.sort) as SortSpec) : null,
        elsewhere: true,
        looksLike: this.filter.keywords,
        looksByFolder: !this.looks.all,
        looksOpen: this.looks.open,
        oneVersion: this.oneVersion,
      });
      if (seq !== this.seq) return;
      this.result = res;
      this.partial = scanning;
      this.error = null;
    } catch (e) {
      if (seq === this.seq) this.error = e instanceof Error ? e.message : String(e);
    } finally {
      if (seq === this.seq) this.loading = false;
    }
  }

  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    // Adds/removes/edits can change membership and order; re-query quietly.
    on('itemsAdded', () => this.refresh(400));
    on('itemsRemoved', () => this.refresh(400));
    on('itemsChanged', () => this.refresh(600));
    on('library', (s) => {
      const ended = this.scanning && !s.indexing;
      this.scanning = !!s.indexing;
      this.refresh(ended ? 0 : 400); // the scan just ended: show everything now
    });
  }
}

export const view = new ViewStore();
