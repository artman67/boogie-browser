// The system programs Boogie runs, and what stops working without each. Checked once at startup
// so a missing one is named plainly instead of showing up as blank thumbnails and raw errors.
// Also used, but not checked: `pdfinfo` (poppler; without it PDF sizes come from vips and can be
// off by a point) and `dropbox-cli` (only for Dropbox sync status).
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

interface MissingTool {
  /** What to install, e.g. "ffmpeg". */
  name: string;
  /** What will not work, in a few words. */
  costs: string;
}

const TOOLS: { name: string; programs: string[]; costs: string }[] = [
  {
    name: 'libvips tools',
    programs: ['vips', 'vipsheader', 'vipsthumbnail'],
    costs: 'thumbnails and sizes of pictures, colors, duplicate search',
  },
  {
    name: 'ffmpeg',
    programs: ['ffmpeg', 'ffprobe'],
    costs: 'video and audio thumbnails, video sizes and durations',
  },
  { name: 'ImageMagick 7', programs: ['magick'], costs: 'font previews' },
];

function onPath(program: string, dirs: string[]): boolean {
  return dirs.some((dir) => {
    try {
      accessSync(join(dir, program), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

/** Tools with at least one program not found on `path`. */
export function missingTools(path = process.env.PATH ?? ''): MissingTool[] {
  const dirs = path.split(delimiter).filter(Boolean);
  return TOOLS.filter((t) => t.programs.some((p) => !onPath(p, dirs))).map(({ name, costs }) => ({
    name,
    costs,
  }));
}
