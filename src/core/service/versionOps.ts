// Version groups in an open library: reading boogie-versions.json, the edits (each one undoable
// History entry), what the grid and agents see of a group, and finding versions. Nothing here
// trashes or deletes an item, and no item file is written: only boogie-versions.json.
import type {
  Actor,
  Item,
  ItemBrief,
  MutationResult,
  QueryResult,
  Scope,
  VersionCandidate,
  VersionGroupInfo,
  VersionMatches,
  VersionScanOptions,
  VersionScanResult,
} from '../../shared/types';
import { hamming, isDhash } from '../dupes/cluster';
import { IMAGE_EXTS, pictureHashes, type ScanSource } from '../dupes';
import { guid } from '../eagle/ids';
import type { Looks } from '../looks';
import {
  FINGERPRINT_MAX,
  PICTURE_MIN,
  PICTURE_MIN_ONE,
  assignment,
  buildSuggestions,
  detailed,
  dissolve,
  emptyVersions,
  extraVersions,
  fingerprintLinks,
  groupsByItem,
  inSlices,
  link,
  pairKey,
  parseVersions,
  pictureLinks,
  pictureScores,
  reject,
  rejectedPairs,
  setBest,
  unlink,
  type VersionGroupRec,
  type VersionsFile,
} from '../versions';
import { ensureWritable, runGroup, settleSharedFile, toResult } from './group';
import { quoted } from './labels';
import { isSlowStorage } from './storage';
import type { Session } from './types';
import { plural } from './util';

const FILE = 'boogie-versions.json';
/** A folder's pictures that picture search hasn't read are read during a scan, up to this many. */
const READ_NOW_MAX = 2000;

export function versionsOf(s: Session): VersionsFile {
  return s.versions ?? emptyVersions();
}

/** item id -> group, worked out once per version of the file (the grid asks on every scroll). */
const byItemCache = new WeakMap<VersionsFile, Map<string, VersionGroupRec>>();
function byItemOf(s: Session): Map<string, VersionGroupRec> {
  const f = versionsOf(s);
  let m = byItemCache.get(f);
  if (!m) byItemCache.set(f, (m = groupsByItem(f)));
  return m;
}

/** Every member of a group that differs between two versions of the file (their counts changed). */
function changedItems(a: VersionsFile, b: VersionsFile): string[] {
  const key = (g: VersionGroupRec) => `${g.best}|${g.items.join(',')}`;
  const ka = new Map(a.groups.map((g) => [g.id, key(g)]));
  const kb = new Map(b.groups.map((g) => [g.id, key(g)]));
  const out = new Set<string>();
  for (const [f, other] of [
    [a, kb],
    [b, ka],
  ] as const)
    for (const g of f.groups) if (other.get(g.id) !== key(g)) g.items.forEach((i) => out.add(i));
  return [...out];
}

/** Take a fresh copy of the file; the items whose groups changed are told to the UI. */
function remember(s: Session, text: string | null, source: 'self' | 'external'): void {
  const before = versionsOf(s);
  s.versions = parseVersions(text);
  const ids = changedItems(before, s.versions);
  if (ids.length && !s.closed) s.env.emit('itemsChanged', { ids, source });
}

/** Read boogie-versions.json into the session (when the library opens, and when it changes on disk). */
export async function loadVersions(s: Session): Promise<void> {
  let text: string | null;
  try {
    text = (await s.lib.readVersions())?.text ?? null;
  } catch (e) {
    // Half-synced or damaged: keep what we had; it is never written over (the adapter refuses).
    if (!s.closed) console.error('[boogie] could not read boogie-versions.json', e);
    return;
  }
  remember(s, text, 'external');
}

// ───────────────────────── what a group looks like ─────────────────────────

/** Which members of these groups exist, and which of those are in the trash. */
function membersStatus(s: Session, groups: readonly VersionGroupRec[]) {
  const ids = groups.flatMap((g) => g.items);
  return { exist: s.index.existingIds(ids), trash: s.index.trashedIds(ids) };
}

function info(
  g: VersionGroupRec,
  st: { exist: Set<string>; trash: Set<string> },
): VersionGroupInfo {
  const itemIds = g.items.filter((i) => st.exist.has(i) && !st.trash.has(i));
  return {
    id: g.id,
    bestId: itemIds.includes(g.best) ? g.best : (itemIds[0] ?? g.best),
    itemIds,
    trashedIds: g.items.filter((i) => st.trash.has(i)),
  };
}

export function getVersionGroup(s: Session, id: string): VersionGroupInfo | null {
  const g = byItemOf(s).get(id);
  return g ? info(g, membersStatus(s, [g])) : null;
}

export function listVersionGroups(s: Session): VersionGroupInfo[] {
  const groups = versionsOf(s).groups;
  const st = membersStatus(s, groups);
  return groups.map((g) => info(g, st)).filter((g) => g.itemIds.length > 0);
}

/** Briefs with their version counts (the grid's badge). */
export function withVersionCounts(s: Session, briefs: ItemBrief[]): ItemBrief[] {
  const byItem = byItemOf(s);
  const groups = [...new Set(briefs.flatMap((b) => byItem.get(b.id) ?? []))];
  if (!groups.length) return briefs;
  const st = membersStatus(s, groups);
  const live = new Map(groups.map((g) => [g.id, info(g, st).itemIds.length]));
  for (const b of briefs) {
    const n = live.get(byItem.get(b.id)?.id ?? '') ?? 0;
    if (n >= 2) b.versions = n;
  }
  return briefs;
}

/** Items with their version group (the inspector, agents). */
export function withVersionInfo(s: Session, items: Item[]): Item[] {
  const byItem = byItemOf(s);
  const groups = [...new Set(items.flatMap((i) => byItem.get(i.id) ?? []))];
  const st = groups.length ? membersStatus(s, groups) : null;
  const infos = new Map(groups.map((g) => [g.id, info(g, st!)]));
  for (const item of items) {
    const g = infos.get(byItem.get(item.id)?.id ?? '');
    item.versionGroup = g
      ? { id: g.id, isBest: g.bestId === item.id, count: g.itemIds.length }
      : null;
  }
  return items;
}

/** The result with each version group shown once (QueryRequest.oneVersion). */
export function oneVersionEach(s: Session, r: QueryResult): QueryResult {
  const byItem = byItemOf(s);
  if (!byItem.size) return r;
  const drop = extraVersions(r.ids, (id) => byItem.get(id));
  if (!drop.size) return r;
  const gone = [...drop].sort((a, b) => a - b);
  const before = (at: number) => {
    let n = 0;
    while (n < gone.length && gone[n]! < at) n++;
    return n;
  };
  const keep = (_: unknown, k: number) => !drop.has(k);
  const looksFrom = r.sections?.find((x) => x.kind === 'looks')?.start;
  const stacks = r.looksStacks && { ...r.looksStacks };
  for (const k of gone) if (stacks) delete stacks[r.ids[k]!];
  return {
    ...r,
    total: r.total - before(r.total),
    ids: r.ids.filter(keep),
    aspects: r.aspects.filter(keep),
    ...(r.sections && {
      sections: r.sections.map((x) => ({ ...x, start: x.start - before(x.start) })),
    }),
    ...(r.looksTotal !== undefined &&
      looksFrom !== undefined && { looksTotal: r.looksTotal - (gone.length - before(looksFrom)) }),
    ...(stacks && { looksStacks: stacks }),
  };
}

// ───────────────────────── edits ─────────────────────────

/**
 * One boogie-versions.json write as one History entry. `mutate` returns how many items it changed;
 * History lists the items whose groups changed.
 */
async function edit(
  s: Session,
  actor: Actor,
  label: string,
  mutate: (f: VersionsFile) => number,
): Promise<MutationResult> {
  ensureWritable(s);
  const { entry, t } = await runGroup(s, actor, label, 'other', async (ctx, t) => {
    await settleSharedFile(s, FILE);
    let n = 0;
    const before = versionsOf(s);
    const done = await s.lib.updateVersions((f) => {
      n = mutate(f);
    }, ctx);
    if (done) {
      remember(s, done.after, 'self');
      t.about = changedItems(before, versionsOf(s));
    }
    t.count = done ? n : 0;
  });
  return toResult(entry, t);
}

/** How many items are in a different group (or none) after `fn`. */
function moved(f: VersionsFile, fn: () => void): number {
  const a = assignment(f);
  fn();
  const b = assignment(f);
  let n = 0;
  for (const id of new Set([...a.keys(), ...b.keys()])) if (a.get(id) !== b.get(id)) n++;
  return n;
}

/** Ids that are items of this library, each once. Anything else is an error, never half done. */
function knownIds(s: Session, raw: readonly string[]): string[] {
  const ids = [...new Set(raw)];
  const known = s.index.existingIds(ids);
  const bad = ids.filter((id) => !known.has(id));
  if (bad.length)
    throw new Error(
      `Not in this library: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ' and more' : ''}`,
    );
  return ids;
}

/** The version with the most pixels (then the biggest file): the default best of a new group. */
function mostPixels(s: Session, ids: string[]): string {
  const facts = (id: string) => s.index.fileFacts(id);
  const px = (id: string) => (facts(id)?.width ?? 0) * (facts(id)?.height ?? 0);
  return [...ids].sort(
    (a, b) => px(b) - px(a) || (facts(b)?.size ?? 0) - (facts(a)?.size ?? 0),
  )[0]!;
}

export function linkVersions(
  s: Session,
  actor: Actor,
  rawSets: string[][],
  opts: { bestId?: string } = {},
): Promise<MutationResult> {
  const sets = rawSets.map((set) => knownIds(s, set)).filter((set) => set.length >= 2);
  if (!sets.length) throw new Error('Pick two or more items to link as versions.');
  if (opts.bestId !== undefined && sets.length !== 1)
    throw new Error('A best version can only be given for one group at a time.');
  const label =
    sets.length === 1
      ? `Linked ${plural(sets[0]!.length, 'item')} as versions`
      : `Linked ${plural(sets.length, 'group')} of versions`;
  return edit(s, actor, label, (f) =>
    moved(f, () => {
      const taken = new Set(f.groups.map((g) => g.id));
      const newId = () => {
        let id = guid();
        while (taken.has(id)) id = guid();
        taken.add(id);
        return id;
      };
      for (const set of sets)
        link(f, set, { best: opts.bestId, newId, pickBest: (ids) => mostPixels(s, ids) });
    }),
  );
}

export function unlinkVersions(s: Session, actor: Actor, raw: string[]): Promise<MutationResult> {
  const ids = [...new Set(raw)];
  return edit(s, actor, `Unlinked ${plural(ids.length, 'item')} from their versions`, (f) =>
    moved(f, () => unlink(f, ids)),
  );
}

export function setBestVersion(s: Session, actor: Actor, id: string): Promise<MutationResult> {
  const name = s.index.getRecord(id)?.name;
  if (name === undefined) throw new Error('No item with that id in this library.');
  return edit(s, actor, `Made ${quoted(name)} the best version`, (f) => {
    const was = groupsByItem(f).get(id)?.best;
    setBest(f, id);
    return was === id ? 0 : 1;
  });
}

export function dissolveVersionGroup(
  s: Session,
  actor: Actor,
  groupId: string,
): Promise<MutationResult> {
  const g = versionsOf(s).groups.find((x) => x.id === groupId);
  if (!g) throw new Error('That version group no longer exists.');
  return edit(s, actor, `Unlinked a group of ${plural(g.items.length, 'version')}`, (f) =>
    moved(f, () => dissolve(f, groupId)),
  );
}

export function rejectVersions(s: Session, actor: Actor, raw: string[]): Promise<MutationResult> {
  const ids = knownIds(s, raw);
  if (ids.length < 2) throw new Error('Pick two or more items.');
  return edit(
    s,
    actor,
    `Marked ${plural(ids.length, 'item')} as not versions of each other`,
    (f) => {
      const before = JSON.stringify(f.notVersions);
      reject(f, ids);
      return JSON.stringify(f.notVersions) === before ? 0 : ids.length;
    },
  );
}

// ───────────────────────── finding versions ─────────────────────────

function source(s: Session): ScanSource {
  return { ref: s.ref, lib: s.lib, index: s.index, urls: s.urls };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * One item's group, and items that may be versions of it: fingerprint matches (against the
 * fingerprints made so far, plus its own) and, with picture search on, pictures that look like it.
 */
export async function findVersions(
  s: Session,
  looks: Looks,
  id: string,
  o: { maxDistance?: number; minSimilarity?: number; limit?: number } = {},
): Promise<VersionMatches> {
  if (!s.index.getRecord(id)) throw new Error('No item with that id in this library.');
  const v = versionsOf(s);
  const byItem = groupsByItem(v);
  const g = byItem.get(id);
  const same = new Set(g?.items ?? []).add(id);
  const rejected = rejectedPairs(v);
  const maxDistance = clamp(Math.floor(o.maxDistance ?? FINGERPRINT_MAX), 0, 16);
  const minSimilarity = clamp(o.minSimilarity ?? PICTURE_MIN_ONE, 0.5, 1);
  const live = s.index.liveSizes({ previewableExts: IMAGE_EXTS });
  const found = new Map<string, VersionCandidate>();
  const add = (other: string, reason: VersionCandidate['reason'], score: number) => {
    if (same.has(other) || rejected.has(pairKey(id, other)) || found.has(other)) return;
    found.set(other, { id: other, reason, score, groupId: byItem.get(other)?.id ?? null });
  };

  // A cached fingerprint counts while the file's size still matches (sync services change file
  // times, so the time is no guide here).
  const own = (await pictureHashes(source(s), s.env.media(), { ids: [id] })).get(id);
  const sizes = new Map(live.map((r) => [r.id, r.size]));
  const hashes = new Map<string, string>();
  for (const r of s.index.getHashes())
    if (isDhash(r.dhash) && sizes.get(r.id) === r.size) hashes.set(r.id, r.dhash);
  if (own && detailed(own))
    for (const [other, h] of hashes) {
      const d = hamming(own, h);
      if (d <= maxDistance) add(other, 'fingerprint', d);
    }

  let picturesNotRead = 0;
  const on = await looks.readNow({ libraryId: s.ref.id, index: s.index, lib: s.lib }, [id]);
  const table = on ? await looks.table(s.ref.id) : null;
  if (table) {
    const ids = live.map((r) => r.id);
    picturesNotRead = ids.filter((x) => !table.row.has(x)).length;
    const scored = pictureScores(table, id, ids).filter(([, sc]) => sc >= minSimilarity);
    for (const [other, sc] of scored.sort((a, b) => b[1] - a[1])) add(other, 'picture', sc);
  }

  const rank = (c: VersionCandidate) => (c.reason === 'fingerprint' ? 2 - c.score / 64 : c.score);
  return {
    group: g ? info(g, membersStatus(s, [g])) : null,
    candidates: [...found.values()]
      .sort((a, b) => rank(b) - rank(a))
      .slice(0, clamp(o.limit ?? 20, 1, 100)),
    notFingerprinted: live.filter((r) => !hashes.has(r.id) && r.id !== id).length,
    pictureSearch: !!table,
    picturesNotRead,
  };
}

/** The ids a scope covers, through the query engine (so it hides what the grid hides); null = all. */
function scopeIds(s: Session, scope: Scope | undefined): Set<string> | null {
  if (!scope || scope.kind === 'all') return null;
  return new Set(s.query.query({ scope, filter: {}, sort: null }).ids);
}

/**
 * The version scan, as a job: fingerprints every picture (kept for next time), compares them, and
 * with picture search on, compares how the pictures look. It only suggests.
 */
export function suggestVersions(
  s: Session,
  looks: Looks,
  opts: VersionScanOptions = {},
): { jobId: string } {
  const jobId = s.env.jobs.start(
    'versions',
    'Looking for versions',
    async (h): Promise<VersionScanResult> => {
      if (s.syncPromise) {
        h.label('Waiting for the library to finish indexing');
        await s.syncPromise;
      }
      const scope = scopeIds(s, opts.scope);
      h.label('Reading fingerprints');
      const hashes = await pictureHashes(
        { ...source(s), slow: await isSlowStorage(s.ref.path) },
        s.env.media(),
        { onProgress: (p) => h.progress(p.done, p.total), signal: h.signal },
      );
      h.label('Comparing fingerprints');
      h.progress(0, 0);
      const fp = await fingerprintLinks(hashes, scope, FINGERPRINT_MAX, h.signal);
      const links = fp.links;
      const crowded = fp.crowded;

      let picturesNotRead = 0;
      if (scope && scope.size <= READ_NOW_MAX) {
        h.label('Reading pictures');
        await looks.readNow(
          { libraryId: s.ref.id, index: s.index, lib: s.lib },
          [...scope],
          h.signal,
        );
      }
      const table = await looks.table(s.ref.id);
      if (table) {
        const ids = s.index.liveSizes({ previewableExts: IMAGE_EXTS }).map((r) => r.id);
        picturesNotRead = ids.filter((x) => !table.row.has(x)).length;
        h.label('Comparing pictures');
        await inSlices(pictureLinks(table, ids, scope, PICTURE_MIN, links), h.signal, (x) =>
          h.progress(Math.round(x * ids.length), ids.length),
        );
      }

      const v = versionsOf(s);
      const built = buildSuggestions(links, assignment(v), rejectedPairs(v));
      h.label('Looked for versions');
      return {
        suggestions: built.suggestions,
        pictureSearch: !!table,
        picturesNotRead,
        crowded: crowded + built.crowded,
      };
    },
    { scope: s.ref.id },
  );
  return { jobId };
}
