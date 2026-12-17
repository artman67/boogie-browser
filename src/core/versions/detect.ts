// Finding versions. A fingerprint match (dHash, the duplicate finder's perceptual hash) is a copy
// of the same picture: near-certain. A picture search match (the vectors behind looks_like) also
// catches crops, details and other photos of a painting, but also different paintings that merely
// look alike, so those are only candidates someone confirms. Nothing here links anything.
//
// The cut-offs were measured on real artworks and copies made of them: other sizes, recompressions
// and color shifts were within 5 bits of 64 for 90% (at most 10); different artworks' nearest
// fingerprint was 13 or more for 90%. Crops, frames and other photos of one painting scored a
// picture similarity of 0.88 to 0.99; different paintings of one series reached 0.95. 99% of real
// artworks' fingerprints have 19 to 46 bits set; blank or one-color pictures have almost none.
import type { VersionLink, VersionSuggestion } from '../../shared/types';
import { MAX_THRESHOLD, clusterHashesInSlices, hamming } from '../dupes/cluster';
import { DIM } from '../looks/model';
import { pairKey } from './model';

/** dHash distance (of 64 bits) for a near-certain match. */
export const FINGERPRINT_MAX = 6;
/** Picture similarity for a suggestion over a whole library or folder. */
export const PICTURE_MIN = 0.93;
/** Picture similarity for one item's candidates (someone looks at each one). */
export const PICTURE_MIN_ONE = 0.88;
/** An item's picture matches: only its best few count, so one crowded style can't flood the list. */
const PICTURE_TOP = 3;
/** A suggestion bigger than this is a crowd of look-alikes, not versions of one artwork. */
export const MAX_SUGGESTION = 20;
/** A fingerprint cluster bigger than this is blank or solid pictures (the duplicate finder's rule). */
const MAX_CLUSTER = 50;
/** Fingerprints with fewer bits set than this (or more than 64 minus it) say too little to compare. */
const MIN_DETAIL = 8;

/** Whether a fingerprint has enough in it to compare: blank and one-color pictures all look alike. */
export function detailed(hash: string): boolean {
  let bits = 0;
  for (const c of hash) for (let v = parseInt(c, 16); v; v >>= 1) bits += v & 1;
  return bits >= MIN_DETAIL && bits <= 64 - MIN_DETAIL;
}

/** Picture search vectors of one library (looks/store.ts): DIM signed bytes per row, and a scale. */
export interface VectorTable {
  row: ReadonlyMap<string, number>;
  q: Int8Array;
  scale: Float32Array;
}

// ───────────────────────── fingerprints ─────────────────────────

/**
 * Fingerprint links among `hashes` (item id -> dHash) with at least one end in `scope` (null: all).
 * Pictures with almost no detail are left out (picture search can still match them), and so are
 * clusters of more than MAX_CLUSTER, which are counted.
 */
export async function fingerprintLinks(
  hashes: ReadonlyMap<string, string>,
  scope: ReadonlySet<string> | null,
  max = FINGERPRINT_MAX,
  signal?: AbortSignal,
): Promise<{ links: VersionLink[]; crowded: number }> {
  const ids = [...hashes.keys()].filter((id) => detailed(hashes.get(id)!));
  const list = ids.map((id) => hashes.get(id)!);
  const clusters = await clusterHashesInSlices(list, Math.min(max, MAX_THRESHOLD), signal);
  const links: VersionLink[] = [];
  let crowded = 0;
  for (const c of clusters) {
    if (scope && !c.some((k) => scope.has(ids[k]!))) continue;
    if (c.length > MAX_CLUSTER) {
      crowded++;
      continue;
    }
    for (let x = 0; x < c.length; x++)
      for (let y = x + 1; y < c.length; y++) {
        const [a, b] = [ids[c[x]!]!, ids[c[y]!]!];
        if (scope && !scope.has(a) && !scope.has(b)) continue;
        const d = hamming(list[c[x]!]!, list[c[y]!]!);
        if (d <= max) links.push({ a, b, reason: 'fingerprint', score: d });
      }
  }
  return { links, crowded };
}

// ───────────────────────── pictures ─────────────────────────

/** Dimensions of the cheap first look. */
const PROJ = 64;
/**
 * How far below the cut the first look may score and still get the full comparison. For two
 * pictures at 0.93 the first look's error is about 0.02, so this misses practically nothing.
 */
const MARGIN = 0.08;

/** A fixed random projection (the same every run), DIM -> PROJ. */
function projection(): Float32Array {
  let s = 0x9e3779b9;
  const rand = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const m = new Float32Array(PROJ * DIM);
  for (let i = 0; i < m.length; i++)
    m[i] = Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
  return m;
}

function dot8(q: Int8Array, a: number, b: number): number {
  let d = 0;
  for (let k = 0; k < DIM; k++) d += q[a + k]! * q[b + k]!;
  return d;
}

/**
 * Picture links with at least one end in `scope` (null: all), each item keeping its PICTURE_TOP
 * best. Every pair is first compared on a cheap PROJ-number summary, and only the close ones in
 * full, so a whole library takes minutes, not an hour. Yields (the share done, 0 to 1) so the
 * caller can let the app breathe and stop it.
 */
export function* pictureLinks(
  t: VectorTable,
  ids: readonly string[],
  scope: ReadonlySet<string> | null,
  min = PICTURE_MIN,
  out: VersionLink[] = [],
): Generator<number, VersionLink[]> {
  const rows = ids.filter((id) => t.row.has(id));
  const n = rows.length;
  const r = rows.map((id) => t.row.get(id)! * DIM);
  const sc = rows.map((id) => t.scale[t.row.get(id)!]!);
  const inScope = rows.map((id) => !scope || scope.has(id));

  const m = projection();
  const p = new Float32Array(n * PROJ);
  for (let i = 0; i < n; i++) {
    let norm = 0;
    for (let d = 0; d < PROJ; d++) {
      let v = 0;
      const md = d * DIM;
      for (let k = 0; k < DIM; k++) v += t.q[r[i]! + k]! * m[md + k]!;
      p[i * PROJ + d] = v;
      norm += v * v;
    }
    norm = Math.sqrt(norm) || 1;
    for (let d = 0; d < PROJ; d++) p[i * PROJ + d]! /= norm;
    if ((i & 255) === 255) yield 0;
  }

  const best: { j: number; s: number }[][] = Array.from({ length: n }, () => []);
  const keep = (i: number, j: number, s: number) => {
    const list = best[i]!;
    if (list.length === PICTURE_TOP && list[PICTURE_TOP - 1]!.s >= s) return;
    list.push({ j, s });
    list.sort((x, y) => y.s - x.s);
    if (list.length > PICTURE_TOP) list.pop();
  };
  const first = min - MARGIN;
  for (let i = 0; i < n; i++) {
    if (!inScope[i]) continue;
    const pi = i * PROJ;
    for (let j = 0; j < n; j++) {
      if (j === i || (inScope[j] && j < i)) continue;
      const pj = j * PROJ;
      let d0 = 0;
      let d1 = 0;
      for (let d = 0; d < PROJ; d += 2) {
        d0 += p[pi + d]! * p[pj + d]!;
        d1 += p[pi + d + 1]! * p[pj + d + 1]!;
      }
      if (d0 + d1 < first) continue;
      const s = dot8(t.q, r[i]!, r[j]!) * sc[i]! * sc[j]!;
      if (s < min) continue;
      keep(i, j, s);
      keep(j, i, s);
    }
    yield i / n;
  }

  const seen = new Set<string>();
  for (let i = 0; i < n; i++)
    for (const { j, s } of best[i]!) {
      const key = pairKey(rows[i]!, rows[j]!);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ a: rows[i]!, b: rows[j]!, reason: 'picture', score: Math.round(s * 1000) / 1000 });
    }
  return out;
}

/** How much each of `ids` looks like `id` (both must have a vector; the others are left out). */
export function pictureScores(
  t: VectorTable,
  id: string,
  ids: readonly string[],
): [id: string, score: number][] {
  const r = t.row.get(id);
  if (r === undefined) return [];
  const out: [string, number][] = [];
  for (const other of ids) {
    const o = t.row.get(other);
    if (o === undefined || other === id) continue;
    const s = dot8(t.q, r * DIM, o * DIM) * t.scale[r]! * t.scale[o]!;
    out.push([other, Math.round(s * 1000) / 1000]);
  }
  return out;
}

/** Run a generator like pictureLinks in slices of about `sliceMs`, letting the event loop run. */
export async function inSlices<T>(
  run: Generator<number, T>,
  signal?: AbortSignal,
  onProgress?: (share: number) => void,
  sliceMs = 15,
): Promise<T> {
  let start = performance.now();
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
    if (performance.now() - start < sliceMs) continue;
    if (step.value > 0) onProgress?.(step.value);
    await new Promise<void>((resolve) => setImmediate(resolve));
    signal?.throwIfAborted();
    start = performance.now();
  }
}

// ───────────────────────── suggestions ─────────────────────────

function unionFind() {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  const join = (a: string, b: string) => {
    const [x, y] = [find(a), find(b)];
    if (x !== y) parent.set(y, x);
  };
  return { find, join };
}

/**
 * Turn links into suggestions: items tied together by links (items already in a version group
 * count as their group) become one suggestion. Links inside one group, or between items someone
 * said are not versions, are left out. Near-certain ones first.
 */
export function buildSuggestions(
  links: readonly VersionLink[],
  groupOf: ReadonlyMap<string, string>,
  rejected: ReadonlySet<string>,
  max = MAX_SUGGESTION,
): { suggestions: VersionSuggestion[]; crowded: number } {
  const byPair = new Map<string, VersionLink>();
  for (const l of links) {
    const key = pairKey(l.a, l.b);
    if (l.a === l.b || rejected.has(key)) continue;
    const g = groupOf.get(l.a);
    if (g !== undefined && g === groupOf.get(l.b)) continue;
    const had = byPair.get(key);
    if (!had || (had.reason === 'picture' && l.reason === 'fingerprint')) byPair.set(key, l);
  }
  const node = (id: string) => (groupOf.has(id) ? `g:${groupOf.get(id)}` : `i:${id}`);
  const all = unionFind();
  const sure = unionFind();
  for (const l of byPair.values()) {
    all.join(node(l.a), node(l.b));
    if (l.reason === 'fingerprint') sure.join(node(l.a), node(l.b));
  }
  const parts = new Map<string, VersionLink[]>();
  for (const l of byPair.values()) {
    const root = all.find(node(l.a));
    const list = parts.get(root);
    if (list) list.push(l);
    else parts.set(root, [l]);
  }
  const suggestions: VersionSuggestion[] = [];
  let crowded = 0;
  for (const list of parts.values()) {
    const itemIds = [...new Set(list.flatMap((l) => [l.a, l.b]))];
    if (itemIds.length > max) {
      crowded++;
      continue;
    }
    const roots = new Set(itemIds.map((id) => sure.find(node(id))));
    const joins = [...new Set(itemIds.flatMap((id) => groupOf.get(id) ?? []))];
    const confidence = roots.size === 1 ? 'high' : 'check';
    suggestions.push({
      key: [...itemIds].sort().join(','),
      itemIds,
      confidence,
      links: list.sort((x, y) => strength(y) - strength(x)),
      joins,
      // Joining two groups someone made is left to a person, even for the same picture.
      sure: confidence === 'high' && joins.length <= 1,
    });
  }
  const top = (s: VersionSuggestion) => strength(s.links[0]!);
  suggestions.sort(
    (x, y) =>
      Number(y.confidence === 'high') - Number(x.confidence === 'high') ||
      top(y) - top(x) ||
      (x.key < y.key ? -1 : 1),
  );
  return { suggestions, crowded };
}

/** One number to rank links: fingerprints above pictures, closer above farther. */
function strength(l: VersionLink): number {
  return l.reason === 'fingerprint' ? 2 - l.score / 64 : l.score;
}
