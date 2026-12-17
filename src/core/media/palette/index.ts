// palette(imagePath): shrink to the analysis width, then run the quantizer. Eagle only reads
// `palettes` as data, so ours need to be good, not identical to Eagle's.

import type { Palette } from '../../../shared/types';
import type { MediaContext } from '../context';
import { kindOfExt } from '../../../shared/fileTypes';
import { decodeRaw, toRgba } from '../pixels';
import { sniffFile } from '../sniff';
import { vipsHeader } from '../vips';
import { mmcqPalette } from './mmcq';

/** Eagle skips palettes when height/width exceeds 30,000,000 / 480^2 (about 130). */
const MAX_ASPECT = 30_000_000 / (480 * 480);
const ANALYSIS_WIDTH = 360;

/** `dims` is the upright size when the caller knows it (the importer does), saving a vips run. */
export async function paletteOf(
  ctx: MediaContext,
  path: string,
  dims?: { width: number; height: number },
): Promise<Palette[] | null> {
  const { ext } = await sniffFile(path);
  if (kindOfExt(ext) === 'audio') return null;

  try {
    const header = dims?.width && dims.height ? dims : await vipsHeader(ctx, path);
    if (!header || header.height / header.width > MAX_ASPECT) return null;
    const { width: w, height: h } = header;

    const W = Math.min(w, ANALYSIS_WIDTH);
    const H = Math.max(1, Math.round(h / (w / W)));
    const raw = await decodeRaw(ctx, path, W, H);
    const palette = mmcqPalette(toRgba(raw.data, raw.bands, W * H), W, H);
    return palette.length ? palette : null;
  } catch (e) {
    if ((e as { reason?: string }).reason === 'closed') throw e;
    return null;
  }
}
