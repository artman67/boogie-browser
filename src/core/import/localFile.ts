// Which files on this computer a local caller (an agent, a script on the web API) may hand us by
// path. One rule for every way in, so no route is looser than another.
import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import type { CoreHost } from '../contracts';
import { pathExists } from '../libraries/fsutil';

/** Why a path was refused, written to be shown to the caller as is. */
export class LocalFileError extends Error {}

/** A folder never read from, and what it is, for the refusal message. */
export interface Blocked {
  path: string;
  what: string;
}

const inside = (child: string, parent: string) =>
  child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/**
 * Folders never read from: libraries (their files belong to items already), Boogie's own folders
 * (the config folder holds the API token) and the usual secret folders.
 */
export async function blockedRoots(host: CoreHost, ...libraries: string[]): Promise<Blocked[]> {
  const known = (await host.api.listLibraries()).map((l) => l.path);
  const { config, cache, data } = host.paths;
  const list: Blocked[] = [
    ...[...libraries, ...known].map((path) => ({ path, what: 'a library' })),
    ...[config, cache, data].map((path) => ({ path, what: "Boogie's own folders" })),
    ...['.ssh', '.gnupg', '.aws'].map((d) => ({ path: join(homedir(), d), what: `~/${d}` })),
  ];
  const real = await Promise.all(
    list.map(async (b) => ({ ...b, path: await realpath(b.path).catch(() => b.path) })),
  );
  return [...list, ...real];
}

/** Inside a library folder: a `*.library` with a metadata.json (a folder only named so is not). */
async function inLibrary(file: string): Promise<boolean> {
  for (let dir = dirname(file); dirname(dir) !== dir; dir = dirname(dir)) {
    if (/\.library$/i.test(basename(dir)) && (await pathExists(join(dir, 'metadata.json'))))
      return true;
  }
  return false;
}

/** A plain file by absolute path, outside every blocked folder and every library (after symlinks). */
export async function checkLocalFile(
  path: string,
  blocked: Blocked[],
): Promise<{ path: string; size: number }> {
  if (!isAbsolute(path)) throw new LocalFileError(`${path}: use an absolute path.`);
  const real = await realpath(path).catch(() => null);
  if (!real) throw new LocalFileError(`${path}: file not found.`);
  const st = await stat(real);
  if (!st.isFile())
    throw new LocalFileError(`${path}: not a regular file. Folders can't be added, only files.`);
  const what =
    blocked.find((b) => inside(real, b.path))?.what ?? ((await inLibrary(real)) && 'a library');
  if (what) throw new LocalFileError(`${path}: refused. Files in ${what} can't be added.`);
  return { path, size: st.size };
}
