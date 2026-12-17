// What an outside change to the root metadata.json did, in a few words for History
// ("added folder “Hands”", "renamed folder “A” to “B”", "deleted tag group “Poses”").
import type { LibraryRecord } from '../../shared/types';
import { quoted } from './labels';

/** Children are their own records; the rest are Eagle's runtime keys, which its first root save drops. */
const IGNORED = new Set(['children', 'extendTags', 'pinyin', 'isExpand']);

/**
 * The value with keys sorted at every level (and IGNORED keys left out), so two records that
 * differ only in key order compare equal: Eagle writes every folder back in its own key order.
 */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(o)
      .filter((k) => !IGNORED.has(k))
      .sort()
      .map((k) => [k, canonical(o[k])]),
  );
}

interface Node {
  id: string;
  name: string;
  parent: string | null;
  own: string; // the record without its children
}

function flatten(list: unknown, parent: string | null = null, out = new Map<string, Node>()) {
  if (!Array.isArray(list)) return out;
  for (const f of list as Record<string, unknown>[]) {
    if (!f || typeof f !== 'object' || typeof f.id !== 'string') continue;
    const own = JSON.stringify(canonical(f));
    out.set(f.id, { id: f.id, name: String(f.name ?? ''), parent, own });
    flatten(f.children, f.id, out);
  }
  return out;
}

function describe(kind: string, before: Map<string, Node>, after: Map<string, Node>): string[] {
  const added = [...after.values()].filter((n) => !before.has(n.id));
  const removed = [...before.values()].filter((n) => !after.has(n.id));
  const renamed: [Node, Node][] = [];
  const moved: Node[] = [];
  const changed: Node[] = [];
  for (const a of after.values()) {
    const b = before.get(a.id);
    if (!b) continue;
    if (b.name !== a.name) renamed.push([b, a]);
    else if (b.parent !== a.parent) moved.push(a);
    else if (b.own !== a.own) changed.push(a);
  }
  const some = (verb: string, list: Node[]) =>
    list.length === 1
      ? `${verb} ${kind} ${quoted(list[0]!.name)}`
      : `${verb} ${list.length} ${kind}s`;
  const parts: string[] = [];
  if (added.length) parts.push(some('added', added));
  if (removed.length) parts.push(some('deleted', removed));
  if (renamed.length === 1)
    parts.push(`renamed ${kind} ${quoted(renamed[0]![0].name)} to ${quoted(renamed[0]![1].name)}`);
  else if (renamed.length) parts.push(`renamed ${renamed.length} ${kind}s`);
  if (moved.length) parts.push(some('moved', moved));
  if (changed.length) parts.push(some('changed', changed));
  // Only the order changed (a reorder moves no record and renames nothing).
  if (!parts.length && [...before.keys()].join() !== [...after.keys()].join())
    parts.push(`reordered ${kind}s`);
  return parts;
}

/** Empty when nothing a person would call a change happened (say only modificationTime moved). */
export function rootChangeParts(
  before: LibraryRecord | null,
  after: LibraryRecord | null,
): string[] {
  const b = (before ?? {}) as Partial<LibraryRecord>;
  const a = (after ?? {}) as Partial<LibraryRecord>;
  const parts = [
    ...describe('folder', flatten(b.folders), flatten(a.folders)),
    ...describe('smart folder', flatten(b.smartFolders), flatten(a.smartFolders)),
    ...describe('tag group', flatten(b.tagsGroups), flatten(a.tagsGroups)),
  ];
  if (
    JSON.stringify(canonical(b.quickAccess ?? [])) !==
    JSON.stringify(canonical(a.quickAccess ?? []))
  )
    parts.push('changed quick access');
  return parts;
}
