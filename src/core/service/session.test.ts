import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EXTENSION_ACTOR } from '../http/context';
import { filePathOf } from './session';
import { openSandbox, type Sandbox } from './testSandbox';

describe("an item's file path from its record", () => {
  const dir = join('/lib', 'images', 'LT24XY3DPJFLK.info');

  it('is <name>.<ext> inside the item folder', () => {
    expect(filePathOf(dir, { name: 'Study (1)', ext: 'jpg' })).toBe(join(dir, 'Study (1).jpg'));
  });

  it("never leaves the folder, whatever a partner's or downloaded record says", () => {
    for (const rec of [
      { name: 'x', ext: 'jpg/../../../escaped' },
      { name: '../../x', ext: 'jpg' },
      { name: 'a\\b', ext: 'png' },
      { name: '.', ext: '' },
    ])
      expect(filePathOf(dir, rec)).toBe(dir);
    expect(filePathOf(dir, null)).toBe(dir);
  });
});

describe('read-only', () => {
  let sb: Sandbox | null = null;
  afterEach(async () => {
    await sb?.close();
    sb = null;
  });

  it("the user's tick holds for the window and agents, and only the user changes it", async () => {
    const s = (sb = await openSandbox({ area: 'session' }));
    const [a] = s.itemIds;
    const agent = { kind: 'agent', name: 'Claude (mcp)' } as const;
    for (const actor of [agent, EXTENSION_ACTOR]) {
      const api = s.host.as(actor);
      await expect(api.setLibraryOptions(s.libPath, { readOnly: true })).rejects.toThrow(
        /Only you/,
      );
      await expect(api.forgetLibrary(s.libPath)).rejects.toThrow(/Only you/); // would drop the tick
    }

    await s.host.api.setLibraryOptions(s.libPath, { readOnly: true });
    expect(await s.host.api.getLibraryState()).toMatchObject({
      readOnly: true,
      readOnlyKind: 'user',
    });
    await expect(s.host.api.updateItems([a], { star: 5 })).rejects.toThrow(/read-only/);
    // An agent opening it on its own gets it read-only too.
    await s.host.api.closeLibrary();
    const bg = await s.host.forLibrary(s.libPath, agent);
    expect((await bg.api.getLibraryState())?.readOnlyKind).toBe('user');
    bg.release();

    await s.host.api.openLibrary(s.libPath);
    await s.host.api.setLibraryOptions(s.libPath, { readOnly: false });
    expect(await s.host.api.getLibraryState()).toMatchObject({
      readOnly: false,
      readOnlyKind: null,
    });
    expect((await s.host.api.updateItems([a], { star: 3 })).changed).toBe(1);
  });

  // Root writes anywhere, so chmod can't make a folder unwritable (most containers run as root).
  it.skipIf(process.getuid?.() === 0)(
    "a folder the system won't let Boogie write opens read-only, and says so",
    async () => {
      const s = (sb = await openSandbox({ area: 'session', open: false }));
      chmodSync(s.libPath, 0o555);
      try {
        expect(await s.host.api.openLibrary(s.libPath)).toMatchObject({
          readOnly: true,
          readOnlyKind: 'folder',
          readOnlyReason: "The system doesn't let Boogie write to this library's folder.",
        });
      } finally {
        chmodSync(s.libPath, 0o755);
      }
    },
  );
});
