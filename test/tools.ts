// Optional system programs some unit tests run. Where one is missing (GitHub's Ubuntu runner has no
// ImageMagick 7, for one) those tests skip and name it instead of failing:
//   it('...', ({ skip }) => { needs(skip, 'magick', 'vips'); ... });
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { TestContext } from 'vitest';

const PROGRAMS: Record<string, string[]> = {
  vips: ['vips', 'vipsheader', 'vipsthumbnail'],
  ffmpeg: ['ffmpeg', 'ffprobe'],
};

/** True when every program of these tools ('vips' and 'ffmpeg' stand for their families) is on PATH. */
export const installed = (...tools: string[]): boolean =>
  tools.every((t) =>
    (PROGRAMS[t] ?? [t]).every((program) =>
      (process.env.PATH ?? '').split(delimiter).some((dir) => {
        try {
          accessSync(join(dir, program), constants.X_OK);
          return true;
        } catch {
          return false;
        }
      }),
    ),
  );

/** Skips the running test, saying which tools are missing. */
export function needs(skip: TestContext['skip'], ...tools: string[]): void {
  const absent = tools.filter((t) => !installed(t));
  if (absent.length) skip(`needs ${absent.join(' and ')}, which is not installed`);
}
