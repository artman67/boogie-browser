// Version groups: copies of one artwork (other sizes, crops, photos, recolored scans) linked while
// each copy stays in its own folders. One group per item at most; each group has a best version,
// the one the user prefers (not always the biggest). Nothing here ever trashes or deletes an item.
//
// The groups live in boogie-versions.json at the library root (eagle/paths.ts VERSIONS_FILE), a
// file Eagle doesn't know and leaves alone, so they travel with the library folder. Pure: the
// file's shape, the edits, undo, and merging a sync service's conflicted copy.
import { isDeepStrictEqual } from 'node:util';

export interface VersionGroupRec {
  id: string;
  /** The preferred version. Always one of `items`. */
  best: string;
  /** Item ids, in the order they were linked. Ids of items not in the library (yet) are kept. */
  items: string[];
  [key: string]: unknown;
}

export interface VersionsFile {
  groups: VersionGroupRec[];
  /** Pairs someone said are not versions of each other, so suggestions leave them out. */
  notVersions: [string, string][];
  [key: string]: unknown;
}

/** An undo or merge that couldn't be done for one item or group (same shape as the journal's). */
export interface VersionConflict {
  id: string;
  field: string;
  reason: string;
}

const CHANGED_SINCE = 'changed since';

export const emptyVersions = (): VersionsFile => ({ groups: [], notVersions: [] });

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64;
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const pairKey = (a: string, b: string): string => (a < b ? `${a} ${b}` : `${b} ${a}`);

/**
 * Enforce the rules on whatever was read or edited: an item in one group only (the first one
 * listing it keeps it), groups of two or more, a best that is a member, pairs sorted and unique,
 * and no "not versions" pair inside one group (linking them since overrides it). Unknown keys stay.
 */
export function normalize(f: VersionsFile): void {
  const taken = new Set<string>();
  const ids = new Set<string>();
  const groups: VersionGroupRec[] = [];
  for (const g of Array.isArray(f.groups) ? f.groups : []) {
    if (!g || typeof g !== 'object' || !isId(g.id) || ids.has(g.id)) continue;
    const items = [...new Set(Array.isArray(g.items) ? g.items : [])].filter(
      (i) => isId(i) && !taken.has(i),
    );
    if (items.length < 2) continue;
    for (const i of items) taken.add(i);
    ids.add(g.id);
    g.items = items;
    if (!items.includes(g.best)) g.best = items[0]!;
    groups.push(g);
  }
  f.groups = groups.sort(byId);

  const groupOf = assignment(f);
  const pairs = new Map<string, [string, string]>();
  for (const p of Array.isArray(f.notVersions) ? f.notVersions : []) {
    if (!Array.isArray(p) || !isId(p[0]) || !isId(p[1]) || p[0] === p[1]) continue;
    const g = groupOf.get(p[0]);
    if (g !== undefined && g === groupOf.get(p[1])) continue;
    pairs.set(pairKey(p[0], p[1]), p[0] < p[1] ? [p[0], p[1]] : [p[1], p[0]]);
  }
  f.notVersions = [...pairs.keys()].sort().map((k) => pairs.get(k)!);
}

/** The file's text (or nothing) as a VersionsFile; anything unreadable is an empty one. */
export function parseVersions(text: string | null | undefined): VersionsFile {
  let v: unknown = null;
  try {
    v = text ? JSON.parse(text) : null;
  } catch {
    /* empty */
  }
  const f = (v && typeof v === 'object' && !Array.isArray(v) ? v : emptyVersions()) as VersionsFile;
  normalize(f);
  return f;
}

/** item id -> its group's id. */
export function assignment(f: VersionsFile): Map<string, string> {
  const out = new Map<string, string>();
  for (const g of f.groups) for (const i of g.items) if (!out.has(i)) out.set(i, g.id);
  return out;
}

/** item id -> its group. */
export function groupsByItem(f: VersionsFile): Map<string, VersionGroupRec> {
  const out = new Map<string, VersionGroupRec>();
  for (const g of f.groups) for (const i of g.items) if (!out.has(i)) out.set(i, g);
  return out;
}

export function rejectedPairs(f: VersionsFile): Set<string> {
  return new Set(f.notVersions.map(([a, b]) => pairKey(a, b)));
}

// ───────────────────────── edits ─────────────────────────

export interface LinkOptions {
  /** Make this one the best (it must be one of the linked items). */
  best?: string;
  /** A new group's id. */
  newId: () => string;
  /** The best of a new group, when `best` isn't given (the service picks the most pixels). */
  pickBest: (ids: string[]) => string;
}

/**
 * Put `ids` in one group. When some are already in groups, those groups become one: the biggest
 * (then the lowest id) keeps its id and its best, unless `best` says otherwise. Returns the group.
 */
export function link(f: VersionsFile, ids: readonly string[], o: LinkOptions): VersionGroupRec {
  const wanted = [...new Set(ids)].filter(isId);
  const byItem = groupsByItem(f);
  const touched = [
    ...new Set(wanted.map((id) => byItem.get(id)).filter((g): g is VersionGroupRec => !!g)),
  ].sort((a, b) => b.items.length - a.items.length || byId(a, b));
  let target = touched[0];
  if (!target) {
    if (wanted.length < 2) throw new Error('Pick two or more items to link as versions.');
    target = { id: o.newId(), best: o.best ?? o.pickBest(wanted), items: [...wanted] };
    f.groups.push(target);
  } else {
    for (const g of touched.slice(1)) {
      target.items.push(...g.items);
      f.groups.splice(f.groups.indexOf(g), 1);
    }
    for (const id of wanted) if (!target.items.includes(id)) target.items.push(id);
  }
  if (o.best !== undefined) {
    if (!wanted.includes(o.best) && !target.items.includes(o.best))
      throw new Error('The best version must be one of the linked items.');
    target.best = o.best;
  }
  normalize(f);
  return target;
}

/** Take these items out of their groups. A group left with one item ends. */
export function unlink(f: VersionsFile, ids: readonly string[]): void {
  const gone = new Set(ids);
  for (const g of f.groups) g.items = g.items.filter((i) => !gone.has(i));
  normalize(f);
}

export function setBest(f: VersionsFile, id: string): void {
  const g = groupsByItem(f).get(id);
  if (!g) throw new Error('That item is not linked to any versions.');
  g.best = id;
}

/** End a group: its items stay where they are, just no longer linked. */
export function dissolve(f: VersionsFile, groupId: string): void {
  f.groups = f.groups.filter((g) => g.id !== groupId);
}

/** Every pair among `ids` is "not versions" (pairs already linked are left alone). */
export function reject(f: VersionsFile, ids: readonly string[]): void {
  const list = [...new Set(ids)].filter(isId);
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) f.notVersions.push([list[i]!, list[j]!]);
  normalize(f);
}

// ───────────────────────── undo and merging copies ─────────────────────────

const bestsOf = (f: VersionsFile) => new Map(f.groups.map((g) => [g.id, g.best]));

/**
 * Rebuild `f`'s groups from an item -> group assignment and the groups' bests. Items keep their
 * places from the `hints` (the current file first), so an undo or merge doesn't reshuffle groups.
 */
function rebuild(
  f: VersionsFile,
  assigned: Map<string, string>,
  bests: Map<string, string>,
  hints: VersionsFile[],
): void {
  const order = new Map<string, string[]>();
  const placed = new Set<string>();
  const place = (gid: string, id: string) => {
    if (placed.has(id) || assigned.get(id) !== gid) return;
    placed.add(id);
    const list = order.get(gid);
    if (list) list.push(id);
    else order.set(gid, [id]);
  };
  for (const h of hints) for (const g of h.groups) for (const id of g.items) place(g.id, id);
  for (const [id, gid] of assigned) place(gid, id);
  const recs = new Map<string, VersionGroupRec>();
  for (const h of [...hints].reverse()) for (const g of h.groups) recs.set(g.id, g);
  f.groups = [...order].map(([id, items]) => ({
    ...structuredClone(recs.get(id) ?? {}),
    id,
    items,
    best: bests.get(id) ?? items[0]!,
  }));
  normalize(f);
}

/**
 * Undo the change `before` -> `after` on the current file `cur`, item by item: an item goes back to
 * its old group only if it is still where the change put it; a best goes back only if it is still
 * the change's. What changed since is left alone and reported. Returns true if `cur` changed.
 */
export function undoVersions(
  cur: VersionsFile,
  before: VersionsFile,
  after: VersionsFile,
  conflicts: VersionConflict[],
): boolean {
  const snapshot = structuredClone(cur);
  const [B, A, C] = [assignment(before), assignment(after), assignment(cur)];
  const next = new Map(C);
  for (const id of new Set([...B.keys(), ...A.keys()])) {
    const b = B.get(id);
    const a = A.get(id);
    if (b === a) continue;
    if (C.get(id) !== a) {
      conflicts.push({ id, field: 'version group', reason: CHANGED_SINCE });
      continue;
    }
    if (b === undefined) next.delete(id);
    else next.set(id, b);
  }
  const [bB, bA, bC] = [bestsOf(before), bestsOf(after), bestsOf(cur)];
  const bests = new Map(bC);
  const sizes = new Map<string, number>();
  for (const gid of next.values()) sizes.set(gid, (sizes.get(gid) ?? 0) + 1);
  for (const gid of new Set([...bB.keys(), ...bA.keys()])) {
    const b = bB.get(gid);
    if (b === bA.get(gid)) continue;
    if (bC.get(gid) === bA.get(gid)) {
      if (b === undefined) bests.delete(gid);
      else bests.set(gid, b);
    } else if ((sizes.get(gid) ?? 0) >= 2)
      conflicts.push({ id: gid, field: 'best version', reason: CHANGED_SINCE });
  }
  rebuild(cur, next, bests, [cur, before]);

  const pairs = new Map(cur.notVersions.map((p) => [pairKey(...p), p] as const));
  const keysOf = (f: VersionsFile) => new Set(f.notVersions.map((p) => pairKey(...p)));
  const [kB, kA] = [keysOf(before), keysOf(after)];
  for (const p of after.notVersions) if (!kB.has(pairKey(...p))) pairs.delete(pairKey(...p));
  for (const p of before.notVersions) if (!kA.has(pairKey(...p))) pairs.set(pairKey(...p), p);
  cur.notVersions = [...pairs.values()];
  normalize(cur);
  return !isDeepStrictEqual(snapshot, cur);
}

/**
 * Take what a conflicted copy (the other side's file) adds to `live`: everything linked on either
 * side stays linked (groups that share an item become one, the library's best wins), and "not
 * versions" pairs from both are kept. An unlink made on the other side in the same moment is not
 * taken, so it may need doing again: losing a link would be worse. Returns true if `live` changed.
 */
export function mergeVersions(
  live: VersionsFile,
  copy: VersionsFile,
  newId: () => string,
): boolean {
  const snapshot = structuredClone(live);
  const ids = new Set(live.groups.map((g) => g.id));
  for (const g of copy.groups)
    link(live, g.items, {
      newId: () => (ids.has(g.id) ? newId() : g.id),
      pickBest: () => g.best,
    });
  live.notVersions.push(...copy.notVersions);
  normalize(live);
  return !isDeepStrictEqual(snapshot, live);
}

// ───────────────────────── showing groups ─────────────────────────

/**
 * Of a result list, the positions to leave out so each group shows once: its best when the best is
 * in the list, else the first of its items that is. Items in no group always stay.
 */
export function extraVersions(
  ids: readonly string[],
  groupOf: (id: string) => VersionGroupRec | undefined,
): Set<number> {
  const present = new Set(ids);
  const shown = new Set<string>();
  const drop = new Set<number>();
  ids.forEach((id, k) => {
    const g = groupOf(id);
    if (!g) return;
    const keep = present.has(g.best) ? id === g.best : !shown.has(g.id);
    if (keep && !shown.has(g.id)) shown.add(g.id);
    else drop.add(k);
  });
  return drop;
}
