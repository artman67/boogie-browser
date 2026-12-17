// What kind of file an ext is. The core uses it for thumbnails and the records it writes, the
// interface (renderer/lib/fileKinds.ts) for badges, icons and the viewer.

export type MediaKind = 'image' | 'video' | 'audio' | 'font' | 'doc' | '3d' | 'other';

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

/** Camera raw. Many are TIFF inside, which is why sniff.ts keeps a raw ext instead of calling them tif. */
const RAW_EXTS = set(
  'cr2 cr3 crw nef nrw arw sr2 srf dng raf orf rw2 pef srw 3fr iiq erf kdc mef mos mrw x3f raw rwl dcr',
);

const IMAGE_EXTS = set(
  `jpg jpeg jpe jfif png gif webp avif heic heif hif bmp tif tiff psd psb psdt svg ico icns jxl tga dds exr hdr kra clip`,
);
const VIDEO_EXTS = set(
  'mp4 m4v mov webm mkv avi wmv flv mpg mpeg mpe 3gp 3g2 ts m2ts mts ogv f4v asf vob rm rmvb mxf divx',
);
const AUDIO_EXTS = set('mp3 wav flac ogg oga opus m4a m4b aac wma aiff aif mid midi ape amr');
const FONT_EXTS = set('ttf otf ttc woff woff2');
const MODEL_EXTS = set('3mf 3ds dae ifc ply stl fbx obj glb gltf blend skp dwg c4d');
const DOC_EXTS = set(
  `pdf ai eps doc docx xls xlsx ppt pptx potx key numbers pages odt ods odp rtf txt md epub xd sketch fig af afpub afphoto
   afdesign indd indt idml graffle xmind mindnode cdr html mhtml`,
);

export function kindOfExt(ext: string): MediaKind {
  const e = ext.toLowerCase();
  if (IMAGE_EXTS.has(e) || RAW_EXTS.has(e)) return 'image';
  if (VIDEO_EXTS.has(e)) return 'video';
  if (AUDIO_EXTS.has(e)) return 'audio';
  if (FONT_EXTS.has(e)) return 'font';
  if (MODEL_EXTS.has(e)) return '3d';
  if (DOC_EXTS.has(e)) return 'doc';
  return 'other';
}
