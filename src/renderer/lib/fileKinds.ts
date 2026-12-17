// What kind of file an extension is, for badges, placeholder icons, hover previews, the viewer and
// the inspector. It is the core's table (shared/fileTypes.ts), split a little finer for display
// (pdf out of doc, archives out of other), with one deliberate difference: `.ts` is not a video
// here. In real libraries it is TypeScript source far more often than an MPEG transport stream,
// and a video player for source code helps nobody.

import { kindOfExt } from '../../shared/fileTypes';

export type FileKind =
  'image' | 'video' | 'audio' | 'font' | 'pdf' | 'doc' | '3d' | 'archive' | 'other';

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

const ARCHIVE = set('zip rar 7z tar gz tgz bz2 xz');

/** Containers Chromium can open in <video>. If the codec inside isn't supported it errors and callers fall back. */
const PLAYABLE = set('mp4 m4v webm mov mkv ogv 3gp');
/** Everyday picture formats that need no badge on a tile; everything else says what it is. */
const PLAIN = set('jpg jpeg jpe jfif png webp avif bmp svg ico tif tiff heic heif');

export function fileKind(ext: string): FileKind {
  const e = ext.replace(/^\./, '').toLowerCase();
  if (e === 'pdf') return 'pdf';
  if (e === 'ts') return 'other';
  if (ARCHIVE.has(e)) return 'archive';
  return kindOfExt(e);
}

/**
 * Documents Boogie draws a picture of itself (the first page, through vips), as the core does
 * (media/formats.ts VECTOR_EXTS, besides PDF, which has its own view).
 */
const DRAWN = set('ai eps');
/** Pictures nothing can draw: Clip Studio files have no readable image in them. */
const UNDRAWABLE = set('clip');

/** How the viewer shows a file: a picture, a player, a PDF, a font sample, or a file panel. */
type ViewKind = 'image' | 'video' | 'audio' | 'pdf' | 'font' | 'other';

export function viewKind(ext: string): ViewKind {
  const e = ext.replace(/^\./, '').toLowerCase();
  if (DRAWN.has(e)) return 'image';
  if (UNDRAWABLE.has(e)) return 'other';
  const k = fileKind(e);
  return k === 'doc' || k === '3d' || k === 'archive' ? 'other' : k;
}

export function canPlayVideo(ext: string): boolean {
  return PLAYABLE.has(ext.toLowerCase());
}

export function wantsBadge(ext: string): boolean {
  return !PLAIN.has(ext.toLowerCase());
}
