// Picture bytes for get_thumbnail: Eagle's own thumbnail when it is small and in a format agents
// can read, otherwise a shrunk JPEG made by the media service.
import { readFile, stat } from 'node:fs/promises';
import type { Item } from '../../shared/types';
import { sniffHeader } from '../media/sniff';
import type { Call } from './kit';
import { UserError } from './errors';

const MAX_IMAGE_BYTES = 1_000_000;

const SENDABLE: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
};

export async function thumbnailBytes(
  call: Call,
  libraryId: string,
  item: Item,
): Promise<{ data: Buffer; mime: string }> {
  // Only paths the core located inside the item's folder. Never item.filePath: it is built from
  // the record's name and ext, which a library can craft to point anywhere.
  const resolved =
    (await call.host.resolveFile('thumb', libraryId, item.id)) ??
    (await call.host.resolveFile('file', libraryId, item.id));
  const path = resolved?.path;
  if (!path)
    throw new UserError(
      `Item ${item.id} has no thumbnail or original file on disk that I can send.`,
    );

  const size = (await stat(path).catch(() => null))?.size;
  if (size === undefined)
    throw new UserError(
      `The thumbnail file for item ${item.id} is missing on disk. It may still be syncing.`,
    );

  if (size <= MAX_IMAGE_BYTES) {
    const data = await readFile(path);
    const mime = SENDABLE[sniffHeader(data) ?? ''];
    if (mime) return { data, mime };
  }

  // Too big, or a format like TIFF/AVIF/PSD: shrink to a JPEG.
  for (const [maxEdge, quality] of [
    [1024, 80],
    [640, 70],
    [384, 60],
  ] as const) {
    let data: Buffer;
    try {
      data = await call.host.shrinkImage(path, { maxEdge, format: 'jpg', quality, srgb: true });
    } catch (e) {
      if ((e as { reason?: string }).reason === 'spawn')
        throw new UserError('The vips tool is not installed, so large pictures cannot be shrunk.');
      throw new UserError(
        `No picture can be made for this ${item.ext || 'file'} item (${item.id}). Use get_item for its details instead.`,
      );
    }
    if (data.length <= MAX_IMAGE_BYTES) return { data, mime: 'image/jpeg' };
  }
  throw new UserError('The picture is still over 1 MB after shrinking it.');
}
