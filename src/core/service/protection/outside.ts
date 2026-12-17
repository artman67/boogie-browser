// Outside item writes with "They use Eagle" on: which of them put back a change of ours their Eagle
// may not have shown (judge.ts). Those are logged as "may have written an old copy", each resolved
// later by the user: "Put my change back" (undo of the entry) or "Keep theirs" (service/undo.ts
// keepTheirs). Nothing is ever repaired by itself.
import { who } from '../../../shared/sharing';
import type { Actor, HistoryEntry } from '../../../shared/types';
import type { IndexDelta } from '../../contracts';
import { itemsText, quoted } from '../labels';
import type { Session } from '../types';
import { judgeOutsideWrite } from './judge';

export interface OutsideSort {
  /** Writes that put back a pending change of ours: id -> the base it was judged on. */
  judged: Map<string, string>;
  /** Pending ids their Eagle saved: it holds some version of them now. */
  delivered: string[];
  /** Their save stamps (Eagle's Date.now()), for "their Eagle is running" and their clock. */
  stamps: number[];
}

function parse(text: string | null | undefined): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Sort an outside delta's item writes (see judge.ts). */
export function sortOutside(s: Session, delta: IndexDelta): OutsideSort {
  const out: OutsideSort = { judged: new Map(), delivered: [], stamps: [] };
  const stamp = (rec: Record<string, unknown> | null) => {
    if (typeof rec?.lastModified === 'number') out.stamps.push(rec.lastModified);
  };
  const texts = new Set(delta.changedText.map((c) => c.id));
  for (const id of delta.added)
    if (!texts.has(id)) stamp(s.index.getRecord(id) as Record<string, unknown> | null);
  for (const c of delta.changedText) {
    const theirs = parse(c.after);
    if (!theirs) continue;
    stamp(theirs);
    const state = s.journal.partnerPendingState?.(s.ref.id, c.id);
    if (!state) continue;
    out.delivered.push(c.id);
    const ours = parse(c.before);
    if (!ours || state.base === null) continue;
    if (judgeOutsideWrite({ base: parse(state.base), ours, theirs }) === 'stale')
      out.judged.set(c.id, state.base);
  }
  return out;
}

/** One "may have written an old copy" entry for the judged writes, so it is one decision. */
export function recordStale(
  s: Session,
  delta: IndexDelta,
  judged: Map<string, string>,
  actor: Actor,
): HistoryEntry | null {
  if (!judged.size) return null;
  const ids = [...judged.keys()];
  const changes = delta.changedText
    .filter((c) => judged.has(c.id))
    .map((c) => ({
      itemId: c.id,
      relPath: `images/${c.id}.info/metadata.json`,
      before: c.before,
      after: c.after,
    }));
  const one = ids.length === 1 ? s.index.getRecord(ids[0]!)?.name : undefined;
  const what =
    one !== undefined
      ? `your change to ${quoted(one)}`
      : `your changes to ${itemsText(ids.length)}`;
  const label = `${who(s.sharing?.with ?? null, true)} may have written an old copy over ${what}`;
  return s.journal.recordExternal(s.ref.id, actor, changes, label, {
    staleBases: Object.fromEntries(judged),
  });
}
