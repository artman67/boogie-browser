import { describe, expect, it } from 'vitest';
import { mapLimit } from './pool';

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('mapLimit', () => {
  it('after a failure starts nothing new, lets running items finish, then throws the first error', async () => {
    const started: number[] = [];
    const settled: number[] = [];
    const run = mapLimit([0, 1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      started.push(n);
      try {
        if (n === 1) {
          await tick(5);
          throw new Error('first');
        }
        if (n === 2) {
          await tick(15);
          throw new Error('second');
        }
        await tick(30);
        return n;
      } finally {
        settled.push(n);
      }
    });
    await expect(run).rejects.toThrow('first');
    // Item 1 fails at 5 ms, while 0 and 2 run: no later item ever starts, and 0 and 2 are done.
    expect(started.sort()).toEqual([0, 1, 2]);
    expect(settled.sort()).toEqual([0, 1, 2]);
  });

  it('returns the results when an abort comes after the last item started', async () => {
    const stop = new AbortController();
    const out = await mapLimit(
      [1, 2],
      2,
      async (n) => {
        await tick(5);
        stop.abort();
        return n * 10;
      },
      stop.signal,
    );
    expect(out).toEqual([10, 20]);
  });

  it('returns an empty list even when already aborted', async () => {
    expect(await mapLimit([], 4, async () => 1, AbortSignal.abort())).toEqual([]);
  });
});
