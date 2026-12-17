// Version groups, pure: the edits, undo, merging a conflicted copy, and the detection cut-offs.
import { describe, expect, it } from 'vitest';
import { quantize } from '../looks/store';
import { DIM } from '../looks/model';
import {
  buildSuggestions,
  fingerprintLinks,
  inSlices,
  link,
  mergeVersions,
  parseVersions,
  pictureLinks,
  undoVersions,
  unlink,
  type VectorTable,
  type VersionConflict,
  type VersionsFile,
} from '.';

const file = (groups: [string, string, string[]][], notVersions: [string, string][] = []) =>
  parseVersions(
    JSON.stringify({
      groups: groups.map(([id, best, items]) => ({ id, best, items })),
      notVersions,
    }),
  );
const groups = (f: VersionsFile) => f.groups.map((g) => [g.id, g.best, g.items]);
let n = 0;
const opts = { newId: () => `N${++n}`, pickBest: (ids: string[]) => ids[ids.length - 1]! };

describe('editing version groups', () => {
  it('links into the biggest group, merging the others, and ends a group left with one item', () => {
    const f = file([
      ['G1', 'A', ['A', 'B']],
      ['G2', 'C', ['C', 'D', 'E']],
    ]);
    link(f, ['A', 'C', 'X'], opts);
    expect(groups(f)).toEqual([['G2', 'C', ['C', 'D', 'E', 'A', 'B', 'X']]]);
    unlink(f, ['A', 'B', 'C', 'D', 'X']);
    expect(f.groups).toEqual([]);
  });

  it('drops a "not versions" pair once the two are linked', () => {
    const f = file([], [['A', 'B']]);
    link(f, ['B', 'A'], opts);
    expect(f.notVersions).toEqual([]);
  });
});

describe('undo', () => {
  it('splits a merge back into the two groups it made one, bests included', () => {
    const before = file([
      ['G1', 'A', ['A', 'B']],
      ['G2', 'D', ['C', 'D']],
    ]);
    const after = structuredClone(before);
    link(after, ['A', 'C'], { ...opts, best: 'C' });
    const cur = structuredClone(after);
    const conflicts: VersionConflict[] = [];
    expect(undoVersions(cur, before, after, conflicts)).toBe(true);
    expect(groups(cur)).toEqual(groups(before));
    expect(conflicts).toEqual([]);
  });

  it('leaves alone, and reports, an item someone moved since', () => {
    const before = file([]);
    const after = file([['G1', 'A', ['A', 'B', 'C']]]);
    const cur = file([
      ['G1', 'A', ['A', 'B']],
      ['G9', 'C', ['C', 'Z']],
    ]);
    const conflicts: VersionConflict[] = [];
    undoVersions(cur, before, after, conflicts);
    expect(groups(cur)).toEqual([['G9', 'C', ['C', 'Z']]]);
    expect(conflicts).toEqual([{ id: 'C', field: 'version group', reason: 'changed since' }]);
  });
});

describe("merging the other side's conflicted copy", () => {
  it("keeps every link from both sides and the library's best, even when group ids clash", () => {
    const live = file([
      ['G1', 'A', ['A', 'B']],
      ['G7', 'M', ['M', 'N']],
    ]);
    const copy = file([
      ['G1', 'B', ['B', 'C']], // the other side added C and made B best
      ['G7', 'X', ['X', 'Y']], // same id, other items
    ]);
    expect(mergeVersions(live, copy, () => 'NEW')).toBe(true);
    expect(groups(live)).toEqual([
      ['G1', 'A', ['A', 'B', 'C']],
      ['G7', 'M', ['M', 'N']],
      ['NEW', 'X', ['X', 'Y']],
    ]);
  });
});

describe('finding versions', () => {
  it('links fingerprints at most 6 bits apart, never 7, and never blank pictures', async () => {
    const hashes = new Map([
      ['A', '0f0f0f0f0f0f0f0f'],
      ['B', '0f0f0f0f0f0f0f30'], // 6 bits from A
      ['C', '33333333cccccccc'],
      ['D', '33333333ccccccb3'], // 7 bits from C
      ['E', '0000000000000000'], // blank pictures all look the same
      ['F', '0000000000000001'],
    ]);
    const { links } = await fingerprintLinks(hashes, null);
    expect(links).toEqual([{ a: 'A', b: 'B', reason: 'fingerprint', score: 6 }]);
  });

  it('links pictures at 0.93 or more, but not a merely similar one at 0.9', async () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const unit = (v: number[]) => {
      const len = Math.hypot(...v);
      return v.map((x) => x / len);
    };
    const base = unit(Array.from({ length: DIM }, rand));
    // A vector at exactly `cos` from base: base plus a random direction orthogonal to it.
    const near = (cos: number) => {
      const r = Array.from({ length: DIM }, rand);
      const along = r.reduce((s, x, k) => s + x * base[k]!, 0);
      const w = unit(r.map((x, k) => x - along * base[k]!));
      return base.map((x, k) => cos * x + Math.sqrt(1 - cos * cos) * w[k]!);
    };
    const vecs = {
      A: base,
      B: near(0.95),
      C: near(0.9),
      D: unit(Array.from({ length: DIM }, rand)),
    };
    const ids = Object.keys(vecs);
    const t: VectorTable = {
      row: new Map(ids.map((id, i) => [id, i])),
      q: new Int8Array(ids.length * DIM),
      scale: new Float32Array(ids.length),
    };
    Object.values(vecs).forEach((v, i) => {
      const { q, scale } = quantize(Float32Array.from(v));
      t.q.set(q, i * DIM);
      t.scale[i] = scale;
    });
    const links = await inSlices(pictureLinks(t, ids, null));
    expect(links.map((l) => [l.a, l.b, l.reason])).toEqual([['A', 'B', 'picture']]);
    expect(links[0]!.score).toBeCloseTo(0.95, 2);
  });

  it('turns links into suggestions: same picture is high, look-alikes are checked, rejected pairs are gone', () => {
    const groupOf = new Map([
      ['G1a', 'G1'],
      ['G1b', 'G1'],
      ['G2a', 'G2'],
    ]);
    const { suggestions } = buildSuggestions(
      [
        { a: 'A', b: 'B', reason: 'fingerprint', score: 2 },
        { a: 'B', b: 'C', reason: 'picture', score: 0.95 },
        { a: 'P', b: 'Q', reason: 'picture', score: 0.97 }, // said not to be versions
        { a: 'G1a', b: 'X', reason: 'fingerprint', score: 1 },
        { a: 'G1b', b: 'G2a', reason: 'fingerprint', score: 0 }, // would join two groups
      ],
      groupOf,
      new Set(['P Q']),
    );
    const view = suggestions.map((x) => [x.itemIds.sort().join(), x.confidence, x.sure]);
    expect(view).toEqual([
      ['G1a,G1b,G2a,X', 'high', false],
      ['A,B,C', 'check', false],
    ]);
  });
});
