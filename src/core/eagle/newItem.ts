// The record for a brand-new item. Pure: no I/O.
import type { ItemRecord, Palette } from '../../shared/types';
import { normalizeTags } from './edits';

/** What `Library.createItem` takes for a new item. */
export interface NewItemInit {
  sourcePath: string; // file to copy in (never moved unless moveSource)
  moveSource?: boolean; // true for our own temp files (downloads, clipboard)
  name: string; // desired base name; the library sanitizes + caps it
  ext: string; // sniffed, lowercase, no dot
  size: number;
  btime: number; // ms, whole seconds
  mtime: number; // ms, whole seconds; the copy's file mtime is set to this
  width?: number;
  height?: number;
  duration?: number;
  tags?: string[];
  folders?: string[];
  url?: string;
  annotation?: string;
  star?: number;
  palettes?: Palette[];
  noThumbnail?: boolean;
  noPreview?: boolean;
  thumbnailBytes?: Uint8Array; // WebP bytes (Eagle rules) when !noThumbnail
  modificationTime?: number; // date added; default now (unique within a batch)
  extra?: Record<string, unknown>; // type-specific keys (resolutionWidth, animated, ...), appended in order
}

const MAX_URL = 2000;

export const wholeSecond = (ms: number) => Math.floor(Number(ms) / 1000) * 1000;

/** Eagle's palette analyzer needs a size, and skips images taller than this many times their width. */
const MAX_PALETTE_ASPECT = 30_000_000 / 480 ** 2;

/** Keys `createItem` sets itself, so `init.extra` may not override them. */
const OWN_KEYS = new Set([
  'id',
  'name',
  'size',
  'btime',
  'mtime',
  'ext',
  'tags',
  'folders',
  'isDeleted',
  'url',
  'annotation',
  'modificationTime',
  'star',
  'height',
  'width',
  'duration',
  'noThumbnail',
  'noPreview',
  'processingPalette',
  'lastModified',
  'palettes',
]);

/**
 * `id, name, size, btime, mtime, ext, tags, folders, isDeleted, url, annotation, modificationTime,
 * [star], height, width, [duration], [extra...], [noThumbnail], [noPreview], [processingPalette],
 * lastModified, [palettes], [comments]` for every type. Eagle does not mind key order, except that
 * `id` must come first and the top-level `lastModified` before any nested one: its cache reader
 * takes the first match of each. So `comments` (each has its own `lastModified`) goes last.
 */
export function buildItemRecord(
  id: string,
  name: string,
  ext: string,
  init: NewItemInit,
  now = Date.now(),
): ItemRecord {
  const rec: Record<string, unknown> = {
    id,
    name,
    size: Math.trunc(init.size),
    btime: wholeSecond(init.btime),
    mtime: wholeSecond(init.mtime),
    ext,
    tags: normalizeTags(init.tags ?? []),
    folders: [...new Set(init.folders ?? [])],
    isDeleted: false,
    url: String(init.url ?? '').slice(0, MAX_URL),
    annotation: String(init.annotation ?? ''),
    modificationTime: Number.isFinite(init.modificationTime) ? init.modificationTime : now,
  };
  const star = Math.trunc(Number(init.star));
  if (star >= 1 && star <= 5) rec.star = star;
  if (Number.isFinite(init.height)) rec.height = Math.trunc(init.height!);
  if (Number.isFinite(init.width)) rec.width = Math.trunc(init.width!);
  if (typeof init.duration === 'number' && Number.isFinite(init.duration))
    rec.duration = init.duration;
  const { comments, ...extra } = init.extra ?? {};
  for (const [k, v] of Object.entries(extra)) if (!OWN_KEYS.has(k) && v !== undefined) rec[k] = v;
  if (init.noThumbnail) rec.noThumbnail = true;
  if (init.noPreview) rec.noPreview = true;
  const hasPalette = Array.isArray(init.palettes) && init.palettes.length > 0;
  // No palette yet: Eagle computes it when it next opens the library (a Windows-side rewrite, but
  // it works). Only where Eagle's analyzer can: it needs a size (no txt, audio without a waveform,
  // icon-only items) and skips very tall images. Anywhere else the flag would just make Eagle
  // rewrite the item once to drop it.
  const { width: w, height: h } = rec as { width?: number; height?: number };
  const analyzable = !!w && !!h && w > 0 && h > 0 && h / w <= MAX_PALETTE_ASPECT;
  if (!hasPalette && !init.noPreview && analyzable) rec.processingPalette = true;
  rec.lastModified = now;
  if (hasPalette) rec.palettes = init.palettes;
  if (comments !== undefined) rec.comments = comments;
  return rec as ItemRecord;
}
