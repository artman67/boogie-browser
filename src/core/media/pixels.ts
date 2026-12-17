// Turning vips raw output into pixels we can work with.

import type { MediaContext } from './context';
import { vipsThumbnailArgs } from './vips';

/**
 * Decode an image upright at exactly w x h into raw bytes with 1-4 bands. `vips thumbnail`
 * rotates by EXIF, converts to sRGB and keeps alpha; the band count isn't printed, but it is
 * the output length divided by w*h.
 */
export async function decodeRaw(
  ctx: MediaContext,
  path: string,
  w: number,
  h: number,
): Promise<{ data: Buffer; bands: number }> {
  const { stdout } = await ctx.runner.run('vips', vipsThumbnailArgs(path, '.raw', w, h, 'force'), {
    timeoutMs: ctx.imageTimeoutMs,
  });
  const bands = stdout.length / (w * h);
  if (!Number.isInteger(bands) || bands < 1 || bands > 4)
    throw new Error(`unexpected raw size ${stdout.length} for ${w}x${h}`);
  return { data: stdout, bands };
}

/** The picture squeezed to exactly w x h as RGB bytes, transparency flattened onto white. */
export async function decodeRgb(
  ctx: MediaContext,
  path: string,
  w: number,
  h: number,
): Promise<Uint8Array> {
  const { data, bands } = await decodeRaw(ctx, path, w, h);
  const rgba = toRgba(data, bands, w * h);
  const out = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(rgba[i * 4 + c] * a + 255 * (1 - a));
  }
  return out;
}

/** 1 band = gray, 2 = gray + alpha, 3 = RGB, 4 = RGBA; always returned as RGBA. */
export function toRgba(data: Uint8Array, bands: number, pixels: number): Uint8Array {
  if (bands === 4) return data instanceof Uint8Array ? data : new Uint8Array(data);
  const out = new Uint8Array(pixels * 4);
  for (let i = 0; i < pixels; i++) {
    const o = i * 4;
    if (bands === 3) {
      out[o] = data[i * 3];
      out[o + 1] = data[i * 3 + 1];
      out[o + 2] = data[i * 3 + 2];
      out[o + 3] = 255;
    } else {
      out[o] = out[o + 1] = out[o + 2] = data[i * bands];
      out[o + 3] = bands === 2 ? data[i * 2 + 1] : 255;
    }
  }
  return out;
}
