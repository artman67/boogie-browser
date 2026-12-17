// Version groups on the REAL core against copies of the sample library under .tmp/versions-core/:
// the file they live in, undo, the trash, one per group in results, and a conflicted copy.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openSandbox, type Sandbox } from './testSandbox';

let sb: Sandbox | null = null;
afterEach(async () => {
  await sb?.close();
  sb = null;
});
const open = async (opts: Parameters<typeof openSandbox>[0] = {}) =>
  (sb = await openSandbox({ area: 'versions-core', ...opts }));

const versionsFile = (s: Sandbox) => join(s.libPath, 'boogie-versions.json');
const itemFiles = (s: Sandbox, ids: string[]) =>
  ids.map((id) => readFileSync(join(s.libPath, 'images', `${id}.info`, 'metadata.json'), 'utf8'));

describe('version groups in a library', () => {
  it('live in their own file, never touch item files, and come back when the library reopens', async () => {
    const s = await open();
    const { api } = s.host;
    const [a, b, c] = s.itemIds;
    const before = [
      ...itemFiles(s, [a!, b!, c!]),
      readFileSync(join(s.libPath, 'mtime.json'), 'utf8'),
    ];

    const r = await api.linkVersions([[a!, b!, c!]], { bestId: b });
    expect(r.changed).toBe(3);
    const saved = JSON.parse(readFileSync(versionsFile(s), 'utf8'));
    expect(saved.groups).toEqual([{ id: expect.any(String), best: b, items: [a, b, c] }]);
    expect([
      ...itemFiles(s, [a!, b!, c!]),
      readFileSync(join(s.libPath, 'mtime.json'), 'utf8'),
    ]).toEqual(before);
    expect((await api.getBriefs([a!]))[0]!.versions).toBe(3);
    expect((await api.getItem(b!))!.versionGroup).toMatchObject({ isBest: true, count: 3 });

    await api.closeLibrary();
    await api.openLibrary(s.libPath);
    // The library's own files are read just after it opens.
    let group = await api.getVersionGroup(c!);
    for (let i = 0; !group && i < 100; i++) {
      await new Promise((r) => setTimeout(r, 20));
      group = await api.getVersionGroup(c!);
    }
    expect(group?.itemIds).toEqual([a, b, c]);
  });

  it('undoes a link and redoes it', async () => {
    const s = await open();
    const { api } = s.host;
    const [a, b] = s.itemIds;
    const r = await api.linkVersions([[a!, b!]]);
    await api.undo(r.groupId!);
    expect(await api.getVersionGroup(a!)).toBeNull();
    expect(JSON.parse(readFileSync(versionsFile(s), 'utf8')).groups).toEqual([]);
    await api.redo();
    expect((await api.getVersionGroup(a!))?.itemIds).toEqual([a, b]);
  });

  it('keeps a trashed version linked but out of the count, with the next one standing in as best', async () => {
    const s = await open();
    const { api } = s.host;
    const [a, b, c] = s.itemIds;
    await api.linkVersions([[a!, b!, c!]], { bestId: a });
    await api.trashItems([a!]);
    expect(await api.getVersionGroup(b!)).toMatchObject({
      bestId: b,
      itemIds: [b, c],
      trashedIds: [a],
    });
    expect((await api.getBriefs([c!]))[0]!.versions).toBe(2);
    await api.restoreItems([a!]);
    expect(await api.getVersionGroup(b!)).toMatchObject({ bestId: a, itemIds: [a, b, c] });
  });

  it('shows each group once when asked: the best one, wherever it sorts', async () => {
    const s = await open();
    const { api } = s.host;
    const [a, b, c] = s.itemIds;
    await api.linkVersions([[a!, b!, c!]], { bestId: c });
    const all = { scope: { kind: 'all' } as const, filter: {}, sort: null };
    const one = await api.query({ ...all, oneVersion: true });
    expect(one.ids).toEqual(s.itemIds.filter((id) => id !== a && id !== b));
    expect(one.total).toBe(s.itemIds.length - 2);
  });

  it("merges the other person's conflicted copy and moves it out of the library", async () => {
    const s = await open({ shared: true, sharedWith: 'Sam' });
    const { api } = s.host;
    const [a, b, c, d] = s.itemIds;
    await api.linkVersions([[a!, b!]]);
    const copy = join(s.libPath, "boogie-versions (Sam's conflicted copy 2026-12-17).json");
    writeFileSync(
      copy,
      JSON.stringify({
        groups: [{ id: 'SAMGROUP12345', best: c, items: [c, d] }],
        notVersions: [],
      }),
    );
    await api.refresh({ full: true });
    await s.waitFor(() => !existsSync(copy), 10_000);
    const groups = JSON.parse(readFileSync(versionsFile(s), 'utf8')).groups;
    expect(groups.map((g: { items: string[] }) => g.items)).toEqual(
      expect.arrayContaining([
        [a, b],
        [c, d],
      ]),
    );
  });
});
