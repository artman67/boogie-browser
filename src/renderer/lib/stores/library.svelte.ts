// Current library, its folder tree, counts, tags, known libraries, status and settings.
// When a different library becomes the open one (however that happened: the Libraries dialog, the
// sidebar's library menu, the palette, or the main process), the view starts over: scope, filter,
// sort, back/forward, selection and the item cache belong to the old library.
import { api, on } from '../api';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type AppStatus,
  type Counts,
  type FolderNode,
  type KnownLibrary,
  type LibraryState,
  type Scope,
  type SmartFolderNode,
  type TagInfo,
} from '../../../shared/types';
import { items } from './items.svelte';
import { selection } from './selection.svelte';
import { tabs } from './tabs.svelte';
import { ui } from './ui.svelte';
import { view } from './view.svelte';

export interface FolderInfo {
  node: FolderNode;
  parentId: string | null;
  /** Names from the top level down to this folder. */
  path: string[];
}

class LibraryStore {
  #state = $state.raw<LibraryState | null>(null);
  counts = $state.raw<Counts | null>(null);
  tags = $state.raw<TagInfo[]>([]);
  known = $state.raw<KnownLibrary[]>([]);
  status = $state.raw<AppStatus | null>(null);
  /** The one copy of the app settings in this window. Change them with updateSettings. */
  settings = $state.raw<AppSettings>(DEFAULT_SETTINGS);
  error = $state<string | null>(null);

  /** id -> folder info, rebuilt whenever the tree changes. */
  folders = $derived(indexFolders(this.#state?.folders ?? []));
  smartFolders = $derived(indexSmart(this.#state?.smartFolders ?? []));
  readOnly = $derived(this.#state?.readOnly ?? true);

  private subscribed = false;
  /** The settings as last saved, and changes still waiting to be (see updateSettings). */
  private savedSettings = DEFAULT_SETTINGS;
  private unsaved: Partial<AppSettings> = {};
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** False until init() has loaded the first state; that one starts the view itself. */
  private started = false;

  get state(): LibraryState | null {
    return this.#state;
  }

  set state(next: LibraryState | null) {
    const prev = this.#state;
    this.#state = next;
    if (!this.started || !next) return;
    if (next.ref.id !== prev?.ref.id) {
      // The viewer, the tabs and the pickers hold the old library's item ids.
      tabs.load(next.ref.id);
      ui.closeOverlay();
      selection.clear();
      items.clear();
      this.counts = null;
      this.tags = [];
      view.reset(next.ref.id, (s) => this.exists(s));
      // However it was opened (here, the Eagle API's library switch, an agent), load its tags.
      void this.reloadMeta().catch(() => {});
    } else if ((prev.indexing && !next.indexing) || !this.counts) {
      // The first scan just finished: the tags asked for while it ran were not all there yet. Or
      // they never loaded: something reopened this library while init was asking (see init).
      void this.reloadMeta().catch(() => {});
    }
  }

  /** Resolves once init() has opened the first library and started the view. */
  readonly ready: Promise<void>;
  private markReady!: () => void;

  constructor() {
    this.ready = new Promise((r) => (this.markReady = r));
  }

  async init(): Promise<void> {
    this.subscribe();
    const [known, settings, status, state] = await Promise.all([
      api.listLibraries(),
      api.getSettings(),
      api.getStatus(),
      api.getLibraryState(),
    ]);
    this.known = known;
    // Before the first query, so nothing lays out at the defaults.
    this.settings = this.savedSettings = settings;
    this.status = status;
    // Start in the library that was open last time (the list is most recent first).
    // If it can't open now, the Libraries dialog shows instead.
    const last = state ? null : known.find((k) => k.exists && k.lastOpenedAt);
    const first = last ? await api.openLibrary(last.path).catch(() => null) : state;
    // A library opened while we were asking (an agent, the Eagle API) arrived as a 'library'
    // event and is newer than the answers above: don't overwrite it with "nothing open".
    if (!this.#state) this.state = first;
    this.started = true;
    if (this.state) {
      view.reset(this.state.ref.id, (s) => this.exists(s));
      tabs.load(this.state.ref.id);
    }
    this.markReady();
    // Opening the library that is already open reloads it (an agent, the web API, or a test doing
    // so as the app starts), and while it reloads nothing is open: the 'library' event that comes
    // after asks again (see the state setter).
    if (this.state) await this.reloadMeta().catch(() => {});
  }

  /**
   * A pop-out viewer window: follows the library the main window has open (its settings, tags and
   * read-only state), but leaves choosing one, and the grid's view, to the main window.
   */
  async attach(): Promise<void> {
    this.subscribe();
    const [settings, status, state] = await Promise.all([
      api.getSettings(),
      api.getStatus(),
      api.getLibraryState(),
    ]);
    this.settings = this.savedSettings = settings;
    this.status = status;
    if (!this.#state) this.#state = state;
    this.markReady();
    // A failure here (the library reloading, see init) must not stop the window showing its item.
    if (this.#state) await this.reloadMeta().catch(() => {});
  }

  async open(path: string): Promise<void> {
    try {
      this.error = null;
      this.state = await api.openLibrary(path);
      this.known = await api.listLibraries();
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      throw e;
    }
  }

  async create(parentDir: string, name: string): Promise<void> {
    this.state = await api.createLibrary(parentDir, name);
    this.known = await api.listLibraries();
  }

  async reloadMeta(): Promise<void> {
    const [counts, tags] = await Promise.all([api.getCounts(), api.listTags()]);
    this.counts = counts;
    this.tags = tags;
  }

  /**
   * Change settings: shown at once, then saved, together with any change still waiting (a slider
   * waits `debounceMs` for you to stop). If the save fails the saved values come back and a toast
   * says why. Resolves to whether it saved; a waiting change resolves at once.
   */
  async updateSettings(
    patch: Partial<AppSettings>,
    { debounceMs = 0 }: { debounceMs?: number } = {},
  ): Promise<boolean> {
    this.settings = { ...this.settings, ...patch };
    this.unsaved = { ...this.unsaved, ...patch };
    clearTimeout(this.saveTimer);
    if (debounceMs) {
      this.saveTimer = setTimeout(() => void this.updateSettings({}), debounceMs);
      return true;
    }
    const sending = this.unsaved;
    this.unsaved = {};
    try {
      this.savedSettings = await api.setSettings(sending);
      return true;
    } catch (e) {
      ui.toast(`Couldn’t save the settings. ${e instanceof Error ? e.message : String(e)}`, {
        kind: 'error',
      });
      return false;
    } finally {
      // Changes made while this was saving stay on screen; they save on their own.
      this.settings = { ...this.savedSettings, ...this.unsaved };
    }
  }

  folder(id: string): FolderInfo | undefined {
    return this.folders.get(id);
  }

  /** The open library as the known-libraries list has it (with its sharing mode). */
  get current(): KnownLibrary | undefined {
    const path = this.#state?.ref.path;
    return path ? this.known.find((k) => k.path === path) : undefined;
  }

  /** Whether a place to look still exists in this library (a folder may be gone since). */
  exists(s: Scope): boolean {
    if (s.kind === 'folder') return this.folders.has(s.id);
    if (s.kind === 'smartFolder') return this.smartFolders.has(s.id);
    return s.kind !== 'ids';
  }

  private subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    on('library', (s) => (this.state = s));
    on('counts', (c) => (this.counts = c));
    on('status', (s) => (this.status = s));
    let tagTimer: ReturnType<typeof setTimeout> | undefined;
    const refreshTags = () => {
      clearTimeout(tagTimer);
      tagTimer = setTimeout(async () => (this.tags = await api.listTags()), 300);
    };
    on('itemsChanged', refreshTags);
    on('itemsAdded', refreshTags);
    on('itemsRemoved', refreshTags);
  }
}

function indexFolders(roots: FolderNode[]): Map<string, FolderInfo> {
  const map = new Map<string, FolderInfo>();
  const walk = (nodes: FolderNode[], parentId: string | null, path: string[]) => {
    for (const node of nodes) {
      const p = [...path, node.name];
      map.set(node.id, { node, parentId, path: p });
      walk(node.children, node.id, p);
    }
  };
  walk(roots, null, []);
  return map;
}

function indexSmart(roots: SmartFolderNode[]): Map<string, SmartFolderNode> {
  const map = new Map<string, SmartFolderNode>();
  const walk = (nodes: SmartFolderNode[]) =>
    nodes.forEach((n) => (map.set(n.id, n), walk(n.children)));
  walk(roots);
  return map;
}

export const library = new LibraryStore();
