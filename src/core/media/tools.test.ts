import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { missingTools } from './tools';

const dir = resolve('.tmp/first/tools');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it('names each tool with a program missing from PATH, and what it costs', () => {
  const [a, b] = [join(dir, 'a'), join(dir, 'b')];
  mkdirSync(a, { recursive: true });
  mkdirSync(b, { recursive: true });
  const fake = (folder: string, name: string, mode = 0o755) => {
    writeFileSync(join(folder, name), '#!/bin/sh\n');
    chmodSync(join(folder, name), mode);
  };
  // libvips is split over two folders and complete; ffprobe is there but not runnable.
  fake(a, 'vips');
  fake(b, 'vipsheader');
  fake(b, 'vipsthumbnail');
  fake(a, 'ffmpeg');
  fake(a, 'ffprobe', 0o644);

  const missing = missingTools([a, join(dir, 'nope'), b].join(delimiter));
  expect(missing.map((t) => t.name)).toEqual(['ffmpeg', 'ImageMagick 7']);
  expect(missing[0].costs).toMatch(/video/);
  expect(missingTools('')).toHaveLength(3);
});
