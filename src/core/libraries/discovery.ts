// First-run suggestions for the library list. Only reads, and only guesses: the user can always
// add any folder by hand. Three generic places: Eagle's recent libraries in a Wine prefix (when
// Eagle was run under Wine), the Dropbox folders Dropbox itself reports, and home one level deep.
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { KnownLibrary } from '../../shared/types';
import { dirNames, eagleSettingsFiles, winePathToLinux, winePrefixes } from '../wine';

export interface DiscoveryOptions {
  /** Everything is looked up under this folder. Tests point it at a made-up home. */
  home?: string;
}

interface Discovered {
  path: string;
  source: KnownLibrary['source'];
}

const isLibrary = (name: string) => /\.library$/i.test(name);

/** Eagle's Settings file keeps the open library and its recent ones, as Windows paths. */
async function fromEagleSettings(home: string, found: string[]): Promise<void> {
  for (const prefix of await winePrefixes(home)) {
    for (const file of await eagleSettingsFiles(prefix)) {
      let data: { libraryHistory?: unknown; rootDir?: unknown } | null;
      try {
        data = JSON.parse(await readFile(file, 'utf8'));
      } catch {
        continue;
      }
      if (!data || typeof data !== 'object') continue; // `null`, a number: not Eagle's settings
      const history = Array.isArray(data.libraryHistory) ? data.libraryHistory : [];
      for (const entry of [...history, data.rootDir]) {
        const linux = typeof entry === 'string' ? winePathToLinux(entry) : null;
        if (linux && isLibrary(linux)) found.push(linux);
      }
    }
  }
}

/** Dropbox writes where its folders are (personal and team) to ~/.dropbox/info.json. */
async function dropboxFolders(home: string): Promise<string[]> {
  try {
    const info = JSON.parse(await readFile(join(home, '.dropbox/info.json'), 'utf8'));
    return Object.values(info as Record<string, { path?: unknown } | null>)
      .map((account) => account?.path)
      .filter((p): p is string => typeof p === 'string' && p.startsWith('/'));
  } catch {
    return [];
  }
}

/** Libraries sitting in `dir` or one folder down. Hidden folders are skipped. */
async function scan(dir: string, found: string[]): Promise<void> {
  for (const name of await dirNames(dir)) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    if (isLibrary(name)) found.push(full);
    else
      for (const child of await dirNames(full)) if (isLibrary(child)) found.push(join(full, child));
  }
}

/** A slow network or cloud mount in home must not hold up the first screen. */
const LOOK_MS = 2000;

/**
 * Unique by path, Eagle's own list first. Does not check that the folders are libraries. Gives up
 * after LOOK_MS with whatever it found by then.
 */
export async function discoverLibraries(opts: DiscoveryOptions = {}): Promise<Discovered[]> {
  const home = opts.home ?? homedir();
  const eagle: string[] = [];
  const scanned: string[] = [];
  const work = Promise.all([
    fromEagleSettings(home, eagle),
    dropboxFolders(home).then((dirs) => Promise.all([home, ...dirs].map((d) => scan(d, scanned)))),
  ]).catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([work, new Promise((r) => (timer = setTimeout(r, LOOK_MS)))]);
  clearTimeout(timer);
  const all: Discovered[] = [
    ...eagle.map((path) => ({ path, source: 'eagle-settings' as const })),
    ...scanned.map((path) => ({ path, source: 'user' as const })),
  ];
  const seen = new Set<string>();
  return all.filter((d) => (seen.has(d.path) ? false : (seen.add(d.path), true)));
}
