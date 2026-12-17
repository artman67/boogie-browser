// Eagle has no Linux build, so on Linux it runs under Wine. These find Wine prefixes and turn the
// Windows paths Eagle saves back into Linux ones. Library discovery and the Eagle monitor both
// use them, so they live here rather than inside either.
import { readdir } from 'node:fs/promises';
import { join, posix } from 'node:path';

/**
 * Wine `Z:\home\user\Art\A.library` becomes `/home/user/Art/A.library`. Z: is the Linux root in
 * Wine; other drive letters point at Wine's own C: (no libraries we can use) and give null. A
 * path that is already POSIX is returned as it is.
 */
export function winePathToLinux(p: string): string | null {
  const raw = p.trim();
  if (raw.startsWith('/')) return posix.normalize(raw);
  const m = /^([a-zA-Z]):[\\/](.*)$/.exec(raw);
  if (!m || m[1].toLowerCase() !== 'z') return null;
  const linux = posix.normalize('/' + m[2].replace(/\\/g, '/'));
  return linux.length > 1 ? linux.replace(/\/+$/, '') : linux;
}

/** Names of the folders in `dir`, or none when it can't be read. */
export async function dirNames(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
}

/** The usual Wine prefixes: plain Wine, and every bottle of Bottles (native and Flatpak). */
export async function winePrefixes(home: string): Promise<string[]> {
  const bottleDirs = [
    join(home, '.local/share/bottles/bottles'),
    join(home, '.var/app/com.usebottles.bottles/data/bottles/bottles'),
  ];
  const bottles = await Promise.all(
    bottleDirs.map(async (d) => (await dirNames(d)).map((b) => join(d, b))),
  );
  return [join(home, '.wine'), ...bottles.flat()];
}

/** Every Windows user's Eagle Settings file in a prefix (it may not exist). */
export async function eagleSettingsFiles(prefix: string): Promise<string[]> {
  const users = join(prefix, 'drive_c/users');
  return (await dirNames(users)).map((u) => join(users, u, 'AppData/Roaming/Eagle/Settings'));
}
