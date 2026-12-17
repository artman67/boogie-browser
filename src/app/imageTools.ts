// Turning odd image formats into PNG for the clipboard, through the core's media service (system
// `vips`; never sharp in this process). Plain Node (no electron import).
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { kindOfExt } from '../core/media/formats';
import type { CoreHost } from '../core/service';

type Shrink = CoreHost['shrinkImage'];

const MAX_CLIPBOARD_BYTES = 150_000_000;

/** Extensions that will never make a picture; skip the conversion attempt. */
const notPicture = (e: string) =>
  ['video', 'audio', 'font'].includes(kindOfExt(e)) || e === 'zip' || e === 'txt';

/**
 * PNG bytes for an original file, or null when it is not a picture. PNGs are used as they are;
 * everything else goes through vips, shrunk to 8192 px so a huge scan can't stall the copy.
 */
export async function pngBytesForFile(
  shrink: Shrink,
  path: string,
  ext: string,
): Promise<Buffer<ArrayBuffer> | null> {
  const e = (ext || extname(path).slice(1)).toLowerCase();
  if (notPicture(e)) return null;
  // A 900 MB PSD or a huge scan would stall Ctrl+C for a minute. The file still copies as a file.
  if ((await stat(path)).size > MAX_CLIPBOARD_BYTES) return null;
  if (e === 'png') return readFile(path);
  return shrink(path, { maxEdge: 8192, format: 'png' }).catch(() => null);
}

/** Any image bytes (from the clipboard) to PNG bytes. vips reads files, so they go to one first. */
export async function pngBytesFromBytes(
  shrink: Shrink,
  bytes: Uint8Array,
  tmpDir: string,
): Promise<Buffer<ArrayBuffer> | null> {
  await mkdir(tmpDir, { recursive: true });
  const dir = await mkdtemp(join(tmpDir, 'clip-'));
  try {
    const src = join(dir, 'in');
    await writeFile(src, bytes);
    return await shrink(src, { maxEdge: 16384, format: 'png' });
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
