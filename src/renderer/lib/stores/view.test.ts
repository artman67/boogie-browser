import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type LibraryState,
  type QueryResult,
} from '../../../shared/types';

// The core, faked: the index grows by 1,000 items per query while a scan runs.
const handlers = new Map<string, (payload: unknown) => void>();
let indexed = 0;
let queries = 0;
const disk = { ...DEFAULT_SETTINGS };
const saves: Partial<AppSettings>[] = [];
let failSave = false;
vi.mock('../api', () => ({
  on: (name: string, fn: (payload: unknown) => void) => (handlers.set(name, fn), () => {}),
  api: {
    query: async () => {
      queries++;
      const ids = Array.from({ length: indexed }, (_, i) => `I${i}`);
      return { total: ids.length, ids, aspects: ids.map(() => 1) } as unknown as QueryResult;
    },
    setSettings: async (patch: Partial<AppSettings>) => {
      if (failSave) throw new Error('Disk full');
      saves.push(patch);
      return { ...Object.assign(disk, patch) };
    },
  },
}));

const { view } = await import('./view.svelte');
const { library } = await import('./library.svelte');
const { setThumbSize } = await import('../prefs');
view.subscribe();
const libraryEvent = (indexing: LibraryState['indexing']) =>
  handlers.get('library')!({ indexing } as LibraryState);

describe('view refresh while the library changes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    indexed = 0;
    queries = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('fills in during a first scan instead of waiting for its end, then catches up at once', async () => {
    view.reset('lib');
    await vi.advanceTimersByTimeAsync(10);
    expect(view.result?.total).toBe(0);
    // A scan sends news every 250 ms for 10 s.
    const seen: number[] = [];
    for (let t = 0; t < 10_000; t += 250) {
      indexed += 25;
      libraryEvent({ done: indexed, total: 1000 });
      await vi.advanceTimersByTimeAsync(250);
      seen.push(view.result?.total ?? 0);
    }
    // The grid refreshed every ~1.5 s: never more than 1.75 s behind (7 events).
    const firstShown = seen.findIndex((n) => n > 0);
    expect(firstShown).toBeGreaterThanOrEqual(0);
    expect(firstShown).toBeLessThanOrEqual(7);
    expect(queries).toBeGreaterThanOrEqual(6);
    expect(queries).toBeLessThanOrEqual(10);
    expect(view.partial).toBe(true); // asked for mid-scan: empty would not mean empty
    // The scan ends: the full result comes right away, not after another wait.
    libraryEvent(null);
    await vi.advanceTimersByTimeAsync(5);
    expect(view.result?.total).toBe(1000);
    expect(view.partial).toBe(false);
  });

  it('merges a short burst of edits into one query', async () => {
    view.reset('lib');
    await vi.advanceTimersByTimeAsync(10);
    queries = 0;
    for (let i = 0; i < 4; i++) {
      handlers.get('itemsChanged')!({ ids: ['I1'] });
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(queries).toBe(1);
  });
});

describe('back and forward', () => {
  it('a jump from a search to a folder goes back to the search, even from the same folder', () => {
    const folder = { kind: 'folder', id: 'F1', includeSubfolders: true } as const;
    view.reset('lib');
    view.setFilter({ keywords: 'sam' });
    view.showUnfiltered(folder);
    expect(view.scope).toEqual(folder);
    expect(view.filter).toEqual({});
    view.goBack();
    expect(view.scope).toEqual({ kind: 'all' });
    expect(view.filter).toEqual({ keywords: 'sam' });

    // Searching inside the folder and jumping to that same folder clears the search, one step.
    view.setScope(folder);
    view.setFilter({ keywords: 'alex' });
    view.showUnfiltered(folder);
    expect(view.filter).toEqual({});
    view.goBack();
    expect(view.scope).toEqual(folder);
    expect(view.filter).toEqual({ keywords: 'alex' });
    view.goForward();
    expect(view.filter).toEqual({});
  });

  it('the lock keeps a filter across folders, but a jump to where an item lives clears it', () => {
    const a = { kind: 'folder', id: 'A', includeSubfolders: false } as const;
    view.reset('lib');
    view.setFilter({ keywords: 'sam' });
    view.keepFilter = true;
    view.setScope(a);
    expect(view.filter).toEqual({ keywords: 'sam' });
    view.showUnfiltered({ ...a, id: 'B' });
    expect(view.filter).toEqual({});
    expect(view.keepFilter).toBe(false); // nothing left to keep
    view.setFilter({ keywords: 'alex' });
    view.setScope(a);
    expect(view.filter).toEqual({});
  });
});

describe('settings', () => {
  it('a change made while the zoom waits to save keeps the zoom; a failed save goes back', async () => {
    vi.useFakeTimers();
    setThumbSize(300);
    expect(view.thumbSize).toBe(300);
    expect(await library.updateSettings({ showNames: false })).toBe(true);
    expect(saves).toEqual([{ thumbSize: 300, showNames: false }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves).toHaveLength(1);
    expect(view.thumbSize).toBe(300);

    failSave = true;
    expect(await library.updateSettings({ layout: 'grid' })).toBe(false);
    expect(view.layout).toBe('justified');
    vi.useRealTimers();
  });
});
