// Closing a library in the middle of its first scan, then opening it again. Its own file because
// it slows item reads and shrinks the index batches for every test in it.
import { expect, it, vi } from 'vitest';
import { openSandbox } from './testSandbox';

const ctl = vi.hoisted(() => ({ reads: 0, stopAt: 6, onStop: () => {} }));

vi.mock('../eagle', async (importOriginal) => {
  const real = await importOriginal<typeof import('../eagle')>();
  return {
    ...real,
    openLibrary: async (...args: Parameters<typeof real.openLibrary>) => {
      const lib = await real.openLibrary(...args);
      return new Proxy(lib, {
        get(t, k) {
          if (k === 'readItem')
            return async (id: string) => {
              if (++ctl.reads === ctl.stopAt) ctl.onStop();
              await new Promise((r) => setTimeout(r, 2));
              return t.readItem(id);
            };
          const v = Reflect.get(t, k) as unknown;
          return typeof v === 'function' ? (v as () => unknown).bind(t) : v;
        },
      });
    },
  };
});

vi.mock('../index', async (importOriginal) => {
  const real = await importOriginal<typeof import('../index')>();
  return {
    ...real,
    openIndex: (ref: Parameters<typeof real.openIndex>[0], o?: { dir?: string }) =>
      real.openIndex(ref, { ...o, batchSize: 2, concurrency: 1 }),
  };
});

it('an interrupted first scan is finished on the next open without being logged as outside changes', async () => {
  const s = await openSandbox({ area: 'first-scan', open: false });
  try {
    const stopped = new Promise<void>((resolve) => {
      ctl.onStop = () => void s.host.api.closeLibrary().then(resolve);
    });
    await s.host.api.openLibrary(s.libPath);
    await stopped;
    ctl.stopAt = -1;
    await s.host.api.openLibrary(s.libPath);
    await s.host.api.refresh({ full: true });
    expect((await s.host.api.getCounts()).all).toBe(11);
    expect(await s.host.api.listHistory()).toEqual([]);
  } finally {
    await s.close();
  }
});
