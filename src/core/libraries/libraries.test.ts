import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { discoverLibraries } from './discovery';
import { winePathToLinux } from '../wine';
import { createKnownStore } from './known';
import { createSettingsStore } from './settings';
import { DEFAULT_SETTINGS } from '../../shared/types';

const base = resolve('.tmp/service');
let dir: string;

beforeAll(() => {
  mkdirSync(base, { recursive: true });
  dir = mkdtempSync(join(base, 'libraries-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function fakeLibrary(path: string): void {
  mkdirSync(join(path, 'images'), { recursive: true });
  writeFileSync(join(path, 'metadata.json'), '{}');
}

/** A Wine path for a real folder on this machine: Z:\ plus the path with backslashes. */
const toWine = (p: string) => 'Z:' + p.replace(/\//g, '\\');

describe('winePathToLinux', () => {
  it('turns Z: paths into Linux paths and skips other drives', () => {
    expect(winePathToLinux('Z:\\home\\user\\Pictures\\A\\A.library')).toBe(
      '/home/user/Pictures/A/A.library',
    );
    expect(winePathToLinux('z:/home/user/x.library/')).toBe('/home/user/x.library');
    expect(winePathToLinux('C:\\Users\\user\\Eagle\\Local.library')).toBeNull();
    expect(winePathToLinux('/already/posix.library')).toBe('/already/posix.library');
    expect(winePathToLinux('not a path')).toBeNull();
  });
});

describe('settings', () => {
  it('starts from the defaults, keeps good values, and drops bad ones from a hand-edited file', async () => {
    const cfg = join(dir, 'settings-a');
    mkdirSync(cfg, { recursive: true });
    writeFileSync(
      join(cfg, 'settings.json'),
      JSON.stringify({ layout: 'grid', thumbSize: 'huge', mcpPort: 41999, nonsense: 1 }),
    );
    const store = createSettingsStore(cfg);
    const s = await store.load();
    expect(s).toEqual({ ...DEFAULT_SETTINGS, layout: 'grid', mcpPort: 41999 });
  });

  it('a settings.json from an older build (removed settings) loads, and the next save drops them', async () => {
    const cfg = join(dir, 'settings-old');
    mkdirSync(cfg, { recursive: true });
    const old = { writableRoots: ['/x'], allowProtectedWrites: true, theme: 'light' };
    writeFileSync(join(cfg, 'settings.json'), JSON.stringify({ layout: 'grid', ...old }));
    const store = createSettingsStore(cfg);
    expect(await store.load()).toEqual({ ...DEFAULT_SETTINGS, layout: 'grid' });
    await store.update({ thumbSize: 200 });
    const saved = JSON.parse(readFileSync(join(cfg, 'settings.json'), 'utf8'));
    expect(Object.keys(saved)).not.toContain('theme');
    expect(saved).toEqual({ ...DEFAULT_SETTINGS, layout: 'grid', thumbSize: 200 });
  });

  it('rejects bad values from the UI and clamps numbers', async () => {
    const store = createSettingsStore(join(dir, 'settings-b'));
    await store.load();
    await expect(store.update({ layout: 'purple' as never })).rejects.toThrow(/layout/);
    expect((await store.update({ thumbSize: 5000 })).thumbSize).toBe(1000);
  });

  it('two saves that overlap both land, in memory and on disk', async () => {
    const cfg = join(dir, 'settings-c');
    const store = createSettingsStore(cfg);
    await store.load();
    await Promise.all([store.update({ thumbSize: 300 }), store.update({ showNames: false })]);
    const want = { ...DEFAULT_SETTINGS, thumbSize: 300, showNames: false };
    expect(store.get()).toEqual(want);
    expect(JSON.parse(readFileSync(join(cfg, 'settings.json'), 'utf8'))).toEqual(want);
  });
});

describe('the read-only tick', () => {
  it('is remembered per library in the known list', async () => {
    const cfg = join(dir, 'cfg-ro');
    const discovery = { home: join(dir, 'none') };
    const a = join(dir, 'ro', 'A.library');
    const b = join(dir, 'ro', 'B.library');
    const known = createKnownStore({ configDir: cfg, discovery });
    expect(await known.add(a, 'user')).toMatchObject({ readOnly: false });
    await known.add(b, 'user');
    await known.setOptions(a, { readOnly: true });
    const reread = createKnownStore({ configDir: cfg, discovery });
    expect(await reread.find(a)).toMatchObject({ readOnly: true });
    expect(await reread.find(b)).toMatchObject({ readOnly: false });
  });
});

describe('discovery and the known list', () => {
  it("finds libraries in a Wine Eagle's Settings (Z: only), Dropbox's own folder, and home one level deep", async () => {
    const home = join(dir, 'home-a');
    const farLib = join(home, 'Work', 'Old', 'Projects', 'Far.library'); // only Eagle knows it
    const sharedLib = join(home, 'Dropbox', 'References', 'References.library'); // only via info.json
    const looseLib = join(home, 'Loose.library');
    const localLib = join(home, 'Art', 'Mine.library');
    const hiddenLib = join(home, '.cache', 'Hidden.library');
    for (const p of [farLib, sharedLib, looseLib, localLib, hiddenLib]) fakeLibrary(p);
    writeFileSync(join(home, 'Dropbox', '.dropbox'), '{}');
    mkdirSync(join(home, '.dropbox'));
    const info = { personal: { path: join(home, 'Dropbox') } };
    writeFileSync(join(home, '.dropbox', 'info.json'), JSON.stringify(info));
    const eagle = join(home, '.var/app/com.usebottles.bottles/data/bottles/bottles/Art');
    const roaming = join(eagle, 'drive_c/users/sam/AppData/Roaming/Eagle');
    mkdirSync(roaming, { recursive: true });
    writeFileSync(
      join(roaming, 'Settings'),
      JSON.stringify({
        rootDir: toWine(localLib),
        libraryHistory: [toWine(farLib), 'C:\\Users\\sam\\Documents\\Windows.library'],
      }),
    );

    const found = await discoverLibraries({ home });
    expect(found.map((f) => f.path).sort()).toEqual([farLib, sharedLib, looseLib, localLib].sort());
    expect(found.find((f) => f.path === localLib)?.source).toBe('eagle-settings');

    const known = createKnownStore({ configDir: join(dir, 'cfg-a'), home });
    const list = await known.list();
    expect(list).toHaveLength(4);
    const byName = Object.fromEntries(list.map((k) => [k.name, k]));
    // Nothing is shared until the user says so, Dropbox or not.
    expect(byName['References']).toMatchObject({ shared: false, exists: true });
    expect(byName['Mine']).toMatchObject({ shared: false, source: 'eagle-settings' });
  });

  it('sorts by last opened then name, forgets, and does not rediscover a non-empty list', async () => {
    const home = join(dir, 'home-b');
    const [a, b, c] = ['Alpha', 'Bravo', 'Charlie'].map((n) => join(home, 'libs', `${n}.library`));
    for (const p of [a, b, c]) fakeLibrary(p);
    const known = createKnownStore({
      configDir: join(dir, 'cfg-b'),
      home,
      discovery: { home: join(home, 'none') },
    });
    for (const p of [a, b, c]) await known.add(p, 'user');
    expect((await known.list()).map((k) => k.name)).toEqual(['Alpha', 'Bravo', 'Charlie']);

    await known.touch(c);
    await new Promise((r) => setTimeout(r, 5));
    await known.touch(b);
    expect((await known.list()).map((k) => k.name)).toEqual(['Bravo', 'Charlie', 'Alpha']);

    await known.setOptions(a, { shared: true, sharedWith: ' Sam ' });
    await known.forget(b);
    // A second store reading the same file sees the saved state.
    const reread = createKnownStore({
      configDir: join(dir, 'cfg-b'),
      home,
      discovery: { home: join(home, 'none') },
    });
    const list = await reread.list();
    expect(list.map((k) => k.name)).toEqual(['Charlie', 'Alpha']);
    expect(list.find((k) => k.name === 'Alpha')).toMatchObject({
      shared: true,
      sharedWith: 'Sam',
      theyUseEagle: false,
    });
  });

  it('a list from an older build: a shared library keeps its name and gets the Eagle checks', async () => {
    const cfg = join(dir, 'cfg-old');
    mkdirSync(cfg, { recursive: true });
    const [a, b, c] = ['Alpha', 'Bravo', 'Charlie'].map((n) => join(dir, 'old', `${n}.library`));
    writeFileSync(
      join(cfg, 'libraries.json'),
      JSON.stringify([
        { path: a, source: 'user', shared: true, partnerName: 'Sam' },
        { path: b, source: 'user', shared: false },
        // Already migrated with the tick off, then saved by an older build: stays off.
        { path: c, source: 'user', shared: true, theyUseEagle: false, partnerName: 'Alex' },
      ]),
    );
    const known = createKnownStore({ configDir: cfg, discovery: { home: join(dir, 'none') } });
    expect(await known.find(a)).toMatchObject({
      shared: true,
      sharedWith: 'Sam',
      theyUseEagle: true,
    });
    expect(await known.find(b)).toMatchObject({
      shared: false,
      sharedWith: null,
      theyUseEagle: false,
    });
    expect(await known.find(c)).toMatchObject({ sharedWith: 'Alex', theyUseEagle: false });
    expect(readFileSync(join(cfg, 'libraries.json'), 'utf8')).not.toContain('partnerName');
  });

  it('shows a library whose folder is gone as not existing', async () => {
    const home = join(dir, 'home-c');
    const gone = join(home, 'libs', 'Gone.library');
    const known = createKnownStore({
      configDir: join(dir, 'cfg-c'),
      home,
      discovery: { home: join(home, 'none') },
    });
    await known.add(gone, 'user');
    expect((await known.list())[0]).toMatchObject({ name: 'Gone', exists: false });
  });
});
