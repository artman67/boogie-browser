// Ext tables: which ones Chromium can show, which ones get bigger thumbnails, which ones Boogie
// or Eagle can draw. What kind of file an ext is lives in shared/fileTypes.ts.

import { kindOfExt } from '../../shared/fileTypes';

export { kindOfExt, type MediaKind } from '../../shared/fileTypes';

/** Eagle's fixed sizes for types with no pixels of their own. */
export const AUDIO_SIZE = { width: 280, height: 140 };
export const FONT_SIZE = { width: 600, height: 600 };

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

const VIEWABLE = set(
  'jpg jpeg jfif png gif webp avif bmp svg ico mp4 m4v webm mov mp3 wav ogg m4a flac aac',
);

/** Formats Chromium shows directly in <img>/<video>/<audio> (h264, vp9 and av1 for video). */
export function isBrowserViewable(ext: string): boolean {
  return VIEWABLE.has(ext.replace(/^\./, '').toLowerCase());
}

/** Eagle's thumbnail size S: 320 unless the type is listed here. */
const S480 = set(
  `pdf 3mf 3ds dae ifc ply stl fbx obj glb xmind mindnode xd ai indd indt idml af afpub afphoto afdesign sketch graffle
   fig eps hdr exr dds doc docx xls xlsx ppt pptx potx key numbers pages cr3`,
);
const S512 = set('ico icns');

/**
 * What Eagle on Windows can draw a thumbnail for.
 * Anything else is an icon-only (`noPreview`) item there, and a "regenerate
 * thumbnail" there strips the thumbnail, size and palette of any item we had drawn one for. So we
 * do what Eagle does: no thumbnail for these either, even where vips could make one (kra, ai,
 * eps, woff2, keynote...). Our viewer still shows them through `preview()`.
 */
const EAGLE_PREVIEWS = set(
  `afx eva vap 360 avif url html mhtml png jpg jfif jxl jpe insp gif tiff tif jpeg psd psdt psb pdf svg bmp icns ico txt
   xd ps webp mp3 wav ogg flac aac m4a ts 3gp mp4 mkv mpg mov m4v webm avi mts wmv flv m2ts f4v potx pptx ppt glb fbx obj
   3ds 3mf dae ifc ply stl hdr exr cdr skp dwg c4d clip blend af afpub afdesign afphoto ttf otf ttc woff tga indd indt
   idml dds heic heif hif xmind doc docx xls xlsx arw cr2 cr3 crw dng raf rw2 orf nef nrw raw 3fr erf srw sr2 pef x3f mrw
   eddx emmx`,
);

export function eagleCanPreview(ext: string): boolean {
  return EAGLE_PREVIEWS.has(ext.toLowerCase());
}

/** Documents vips draws as pictures (their first page). */
export const VECTOR_EXTS = new Set(['pdf', 'ai', 'eps']);

/**
 * Types Boogie can draw a picture of itself (media.preview: vips, the kra's own flattened image,
 * ffmpeg, a font specimen), used for icon-only items so the grid shows more than an icon. That
 * picture lives in our cache, never in the library. Clip Studio files have no readable picture.
 */
export function canRenderLocally(ext: string): boolean {
  const e = ext.toLowerCase();
  if (e === 'clip') return false;
  const kind = kindOfExt(e);
  return kind === 'image' || kind === 'video' || kind === 'font' || VECTOR_EXTS.has(e);
}

export function thumbnailSizeFor(ext: string): number {
  const e = ext.toLowerCase();
  return S480.has(e) ? 480 : S512.has(e) ? 512 : 320;
}

/**
 * A picture Chromium can't show in reasonable time or memory: above 100 MP (a 713 MP, 215 MB
 * JPEG never appeared in 120 s). Its preview is a cached, smaller rendition. Only the pixel count
 * decides: a big file of modest size (a layered PNG export) is fine in Chromium, and its
 * rendition would lose its transparency.
 */
export const HUGE_IMAGE = { pixels: 100e6 } as const;
