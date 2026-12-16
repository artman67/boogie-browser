// The engine against the REAL index module (openIndex + sync) on a real library: a read-only
// reflinked copy of the art-archive sample library in private/research/sandbox/templates (5.4k items). Nothing is written
// to the library; the sqlite index goes to .tmp/query/. Every answer is checked against a plain JS
// brute force over the parsed records, so a mismatch between the index's rows and what the engine
// assumes shows up here.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  EagleFolderRecord,
  EagleItemRecord,
  EagleRootRecord,
  Scope,
} from '../../../shared/types';
import { markWords } from '../../../shared/match';
import type { EagleLibrary } from '../../contracts';
import { openIndex } from '../open';
import type { SqliteLibraryIndex } from '../libraryIndex';
import { queryEngines } from './index';
import { urls } from './testUtil';

const TEMPLATE = resolve(
  import.meta.dirname,
  '../../../../private/research/sandbox/templates/art-archive.library',
);
const SCRATCH = resolve(import.meta.dirname, '../../../../.tmp/query/integration');

/** The five read methods sync() uses, straight from disk, read-only. */
function readOnlyLibrary(root: string): EagleLibrary {
  const lib = {
    root,
    readOnly: true,
    async readRoot() {
      const text = readFileSync(join(root, 'metadata.json'), 'utf8');
      return { value: JSON.parse(text), text };
    },
    async listItemIds() {
      return readdirSync(join(root, 'images'))
        .filter((n) => n.endsWith('.info'))
        .map((n) => n.slice(0, -5))
        .filter((id) => id.length === 13 || id.length === 36);
    },
    async readItem(id: string) {
      try {
        const text = readFileSync(join(root, 'images', `${id}.info`, 'metadata.json'), 'utf8');
        return { value: JSON.parse(text), text };
      } catch {
        return null;
      }
    },
    async readMtimeIndex() {
      try {
        return JSON.parse(readFileSync(join(root, 'mtime.json'), 'utf8'));
      } catch {
        return {};
      }
    },
    itemDir: (id: string) => join(root, 'images', `${id}.info`),
    async close() {},
  };
  return lib as unknown as EagleLibrary;
}

const haveTemplate = existsSync(TEMPLATE);

describe.skipIf(!haveTemplate)('engine on the real index, Art Archive template', () => {
  let ix: SqliteLibraryIndex;
  let eng: ReturnType<typeof queryEngines.create>;
  let root: EagleRootRecord;
  let recs: EagleItemRecord[] = [];
  const folderName = new Map<string, string>();
  const parent = new Map<string, string | null>();

  beforeAll(async () => {
    rmSync(SCRATCH, { recursive: true, force: true });
    mkdirSync(SCRATCH, { recursive: true });
    const lib = readOnlyLibrary(TEMPLATE);
    root = (await lib.readRoot()).value;
    for (const id of await lib.listItemIds()) {
      const d = await lib.readItem(id);
      if (d) recs.push(d.value);
    }
    const walk = (nodes: EagleFolderRecord[], p: string | null) =>
      nodes.forEach((n) => {
        folderName.set(n.id, n.name);
        parent.set(n.id, p);
        walk(n.children ?? [], n.id);
      });
    walk(root.folders, null);
    ix = openIndex({ id: 'query-it', path: TEMPLATE, name: 'Art Archive' }, { dir: SCRATCH });
    await ix.sync(lib);
    eng = queryEngines.create(ix, urls, (id) => `/x/${id}`);
  }, 180_000);

  afterAll(() => {
    ix?.close();
  });

  const live = () => recs.filter((r) => !r.isDeleted);
  const idsOf = (scope: Scope, filter = {}) =>
    new Set(eng.query({ scope, filter, sort: null }).ids);
  const same = (got: Set<string>, want: EagleItemRecord[], label: string) =>
    expect([...got].sort(), label).toEqual(want.map((r) => r.id).sort());
  const known = (r: EagleItemRecord) => (r.folders ?? []).filter((f) => folderName.has(f));
  const ancestorsOf = (id: string) => {
    const out = [id];
    for (let p = parent.get(id); p; p = parent.get(p)) out.push(p);
    return out;
  };

  it('scopes agree with a brute force over the records', () => {
    expect(recs.length).toBeGreaterThan(1000);
    same(idsOf({ kind: 'all' }), live(), 'all');
    same(
      idsOf({ kind: 'trash' }),
      recs.filter((r) => r.isDeleted),
      'trash',
    );
    same(
      idsOf({ kind: 'uncategorized' }),
      live().filter((r) => known(r).length === 0),
      'uncategorized',
    );
    same(
      idsOf({ kind: 'untagged' }),
      live().filter((r) => (r.tags ?? []).length === 0),
      'untagged',
    );
    same(idsOf({ kind: 'random', seed: 5 }), live(), 'random');
    // the index's own counts() must say the same
    const c = ix.counts();
    expect([c.all, c.uncategorized, c.untagged, c.trash]).toEqual([
      live().length,
      live().filter((r) => known(r).length === 0).length,
      live().filter((r) => (r.tags ?? []).length === 0).length,
      recs.length - live().length,
    ]);
  });

  it('folder scopes: own and with subfolders, for every folder, equal counts()', () => {
    const counts = ix.counts().folders;
    let checked = 0;
    for (const id of folderName.keys()) {
      const own = live().filter((r) => (r.folders ?? []).includes(id));
      const deep = live().filter((r) =>
        (r.folders ?? []).some((f) => folderName.has(f) && ancestorsOf(f).includes(id)),
      );
      expect(
        eng.query({
          scope: { kind: 'folder', id, includeSubfolders: false },
          filter: {},
          sort: null,
        }).total,
        `own ${id}`,
      ).toBe(own.length);
      expect(
        eng.query({
          scope: { kind: 'folder', id, includeSubfolders: true },
          filter: {},
          sort: null,
        }).total,
        `deep ${id}`,
      ).toBe(deep.length);
      expect([counts[id].own, counts[id].deep]).toEqual([own.length, deep.length]);
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('keyword search matches what a scan for word starts over each field finds', () => {
    // fields the grammar searches, each matched on its own (like FTS columns), both Unicode forms
    // tried; a term has to start a word (markWords puts a mark before every word)
    const fields = (r: EagleItemRecord) =>
      [
        r.name,
        ...(r.tags ?? []),
        r.annotation,
        r.url,
        r.ext,
        ...known(r).map((f) => folderName.get(f)!),
      ].filter((s) => typeof s === 'string');
    const hits = (term: string) => (r: EagleItemRecord) => {
      const forms = [...new Set([term.normalize('NFC'), term.normalize('NFD')])].map(markWords);
      return fields(r).some((f) => forms.some((t) => markWords(f).includes(t)));
    };
    const words = new Map<string, number>();
    for (const r of live())
      for (const w of `${r.name} ${(r.tags ?? []).join(' ')} ${r.annotation}`
        .toLowerCase()
        .split(/[^a-z]+/))
        if (w.length >= 3) words.set(w, (words.get(w) ?? 0) + 1);
    const common = [...words].sort((x, y) => y[1] - x[1]).map(([w]) => w);
    const [w1, w2, w3] = [common[0], common[5], common[20]];
    const short = w1.slice(0, 2); // 2 letters: the LIKE path
    const kw = (keywords: string) => idsOf({ kind: 'all' }, { keywords });

    same(kw(w1), live().filter(hits(w1)), w1);
    same(kw(w1.toUpperCase()), live().filter(hits(w1)), 'upper ' + w1);
    same(kw(short), live().filter(hits(short)), 'short ' + short);
    same(kw('jpg'), live().filter(hits('jpg')), 'jpg');
    same(
      kw(`${w1} ${w2}`),
      live().filter((r) => hits(w1)(r) && hits(w2)(r)),
      'AND',
    );
    same(
      kw(`${w1} -${w2}`),
      live().filter((r) => hits(w1)(r) && !hits(w2)(r)),
      'exclude',
    );
    same(
      kw(`${w1} OR ${w3}`),
      live().filter((r) => hits(w1)(r) || hits(w3)(r)),
      'OR',
    );
    same(
      kw(`(${w1} || ${w2}) -${w3}`),
      live().filter((r) => (hits(w1)(r) || hits(w2)(r)) && !hits(w3)(r)),
      'parens',
    );
    // names with accents, in whichever Unicode form the library stored them
    const accented = live().find((r) => /[À-ſ]/.test(r.name.normalize('NFC')));
    if (accented) {
      const bit = accented.name
        .normalize('NFC')
        .match(/\S*[À-ſ]\S*/)![0]
        .slice(0, 6);
      expect(kw(bit).has(accented.id), `accented ${bit}`).toBe(true);
      expect(kw(bit.normalize('NFD')).has(accented.id), `accented NFD ${bit}`).toBe(true);
    }
  });
});
