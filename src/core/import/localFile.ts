// Which files on this computer a local caller (an agent, a script on the web API) may hand us by
// path. One rule for every way in, so no route is looser than another.
import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, sep } from 'node:path';
import type { CoreHost } from '../contracts';

/** Why a path was refused, written to be shown to the caller as is. */
export class LocalFileError extends Error {}

const inside = (child: string, parent: string) =>
  child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/**
 * Folders never read from: libraries (their files belong to items already), Boogie's own folders
 * (the config folder holds the API token) and the usual secret folders.
 */
export async function blockedRoots(host: CoreHost, ...libraries: string[]): Promise<string[]> {
  const known = (await host.api.listLibraries()).map((l) => l.path);
  const { config, cache, data } = host.paths;
  const secrets = ['.ssh', '.gnupg', '.aws'].map((d) => `${homedir()}${sep}${d}`);
  const roots = [...libraries, ...known, config, cache, data, ...secrets];
  const real = await Promise.all(roots.map((r) => realpath(r).catch(() => r)));
  return [...new Set([...roots, ...real])];
}

/** A plain file by absolute path, outside every blocked root and every `.library` (after symlinks). */
export async function checkLocalFile(
  path: string,
  blocked: string[],
): Promise<{ path: string; size: number }> {
  if (!isAbsolute(path)) throw new LocalFileError(`${path}: use an absolute path.`);
  const real = await realpath(path).catch(() => null);
  if (!real) throw new LocalFileError(`${path}: file not found.`);
  const st = await stat(real);
  if (!st.isFile())
    throw new LocalFileError(`${path}: not a regular file. Folders can't be added, only files.`);
  if (/\.library(\/|$)/i.test(real) || blocked.some((b) => inside(real, b)))
    throw new LocalFileError(
      `${path}: refused. Files inside a library or Boogie's own folders can't be added.`,
    );
  return { path, size: st.size };
}
