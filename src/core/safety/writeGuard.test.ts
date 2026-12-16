import { mkdirSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { assertWritable, isWritable, setWritableRoots } from './writeGuard';

const tmp = resolve('.tmp/writeguard-test');

describe('writeGuard (the test and development fence)', () => {
  afterEach(() => setWritableRoots([]));

  it('allows everything when no fence is set', () => {
    setWritableRoots([]);
    expect(isWritable(join(homedir(), 'Pictures/A.library/mtime.json'))).toBe(true);
  });

  it('with a fence, allows only paths inside it, including not-yet-existing ones', () => {
    setWritableRoots([tmp]);
    expect(isWritable(join(tmp, 'a.library/images/X.info/metadata.json'))).toBe(true);
    expect(() => assertWritable(resolve(tmp, '..', 'elsewhere'))).toThrow(/writable roots/);
  });

  it('follows symlinks out of the fence', () => {
    mkdirSync(tmp, { recursive: true });
    const link = join(tmp, 'sneaky');
    try {
      symlinkSync(homedir(), link);
    } catch {
      /* exists from a previous run */
    }
    setWritableRoots([tmp]);
    expect(isWritable(join(link, 'x'))).toBe(false);
  });
});
