import { describe, expect, it } from 'vitest';
import { mmcqPalette } from './mmcq';

/** w x h RGBA filled by `pixel(x, y)`. */
function image(
  w: number,
  h: number,
  pixel: (x: number, y: number) => [number, number, number, number],
): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(pixel(x, y), (y * w + x) * 4);
  return out;
}

describe('mmcq palette (synthetic)', () => {
  it('two flat colors 70/30 give two entries with whole-number ratios, biggest first', () => {
    const rgba = image(100, 10, (x) => (x < 70 ? [200, 40, 40, 255] : [30, 60, 220, 255]));
    const p = mmcqPalette(rgba, 100, 10);
    expect(p.map((e) => e.ratio)).toEqual([70, 30]);
    // bin centers of the 5-bit quantization, truncated (200>>3=25 -> 204, 40>>3=5 -> 44)
    expect(p[0].color).toEqual([204, 44, 44]);
    expect(Object.keys(p[0])).toEqual(['color', 'ratio']);
  });

  it('skips pixels with alpha below 170 and returns [] when nothing is left', () => {
    const half = image(20, 10, (x) => (x < 10 ? [255, 0, 0, 255] : [0, 0, 255, 169]));
    expect(mmcqPalette(half, 20, 10)).toEqual([{ color: [252, 4, 4], ratio: 100 }]);
    expect(
      mmcqPalette(
        image(4, 4, () => [1, 2, 3, 0]),
        4,
        4,
      ),
    ).toEqual([]);
  });
});
