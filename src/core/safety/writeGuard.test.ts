import { mkdirSync, rmSync, rmdirSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertWritable, setWritableRoots, whyNotWritable } from './writeGuard';

const tmp = resolve('.tmp/writeguard-test');
const outside = resolve('.tmp/writeguard-outside'); // outside the fence these tests set

// These tests set the fence themselves, so they lift the suite's own (vitest.config.ts) meanwhile.
const envRoots = process.env.BOOGIE_WRITABLE_ROOTS;
beforeEach(() => {
  delete process.env.BOOGIE_WRITABLE_ROOTS;
});
afterEach(() => {
  if (envRoots === undefined) delete process.env.BOOGIE_WRITABLE_ROOTS;
  else process.env.BOOGIE_WRITABLE_ROOTS = envRoots;
  setWritableRoots([]);
});

describe('writeGuard (the test and development fence)', () => {
  it('allows everything when no fence is set', () => {
    setWritableRoots([]);
    expect(whyNotWritable(join(outside, 'A.library/mtime.json'))).toBeNull();
  });

  it('with a fence, allows only paths inside it, including not-yet-existing ones', () => {
    setWritableRoots([tmp]);
    expect(whyNotWritable(join(tmp, 'a.library/images/X.info/metadata.json'))).toBeNull();
    expect(() => assertWritable(join(outside, 'x'))).toThrow(/writable roots/);
  });

  it('follows symlinks out of the fence', () => {
    mkdirSync(tmp, { recursive: true });
    mkdirSync(outside, { recursive: true });
    const link = join(tmp, 'sneaky');
    rmSync(link, { force: true }); // a link left by an interrupted run
    symlinkSync(outside, link);
    try {
      setWritableRoots([tmp]);
      expect(whyNotWritable(join(link, 'x'))).not.toBeNull();
    } finally {
      rmSync(link);
      rmdirSync(outside);
    }
  });
});
