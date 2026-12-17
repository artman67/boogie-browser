// Small pure helpers for the status strip (kept out of the component so they can be tested).
import { personName, who, whose } from '../../../shared/sharing';
import type { AppStatus, HistoryEntry } from '../../../shared/types';

type SyncState = NonNullable<AppStatus['sync']['state']>;

// The core only sends a state for a shared library in a Dropbox folder, so these are Dropbox's.
const SYNC_WORDS: Record<SyncState, string> = {
  idle: 'Synced with Dropbox',
  syncing: 'Syncing…',
  offline: 'Dropbox is offline',
  unknown: 'Dropbox status unknown',
};

/** The core's plain-English detail wins; the fixed words are the fallback. */
export function syncText(sync: { state: SyncState; detail?: string }): string {
  return sync.detail?.trim() || SYNC_WORDS[sync.state];
}

/**
 * "Sam added 12 items to “Prix de Rome versions”". A person's name is put in front when the
 * label doesn't already start with it; the core's stand-ins ("Someone else") never are.
 */
export function externalText(e: HistoryEntry): string {
  const name = personName(e.actor);
  if (!name || e.label.startsWith(name)) return e.label;
  return `${name} ${e.label.charAt(0).toLowerCase()}${e.label.slice(1)}`;
}

/** One line per thing that is listening, or why nothing is. */
export function portLines(ports: AppStatus['ports'] | null): string[] {
  if (!ports) return ['Connections unknown'];
  const lines: string[] = [];
  if (ports.eagleApi) lines.push(`Browser extension API on ${ports.eagleApi}`);
  if (ports.extension) lines.push(`Extension link on ${ports.extension}`);
  if (ports.mcp) lines.push(`MCP on ${ports.mcp}`);
  if (ports.reason) lines.push(ports.reason);
  if (!lines.length) lines.push('Nothing is listening');
  return lines;
}

/**
 * "Sam has it open · 3 of your changes not picked up yet" ("They use Eagle" only). Null when
 * there's nothing worth saying (they don't have it open and nothing of yours is waiting).
 */
export function protectionText(p: AppStatus['protection'], name: string | null): string | null {
  if (!p || (!p.active && !p.pending)) return null;
  const parts = [`${who(name, true)} ${p.active ? 'has it open' : 'doesn’t have it open'}`];
  if (p.pending) parts.push(`${p.pending.toLocaleString()} of your changes not picked up yet`);
  return parts.join(' · ');
}

/**
 * "3 of your changes may have been overwritten by Sam". Null when there are none. Each counts
 * until you decide it in History ("Put my change back" or "Keep theirs"), or for 7 days. The
 * words are calm: Boogie can't be sure it was an old copy rather than their own edit.
 */
export function oldCopiesText(p: AppStatus['protection'], name: string | null): string | null {
  const n = p?.oldCopies ?? 0;
  if (n <= 0) return null;
  return `${n.toLocaleString()} of your changes may have been overwritten by ${who(name)}`;
}

/**
 * The warning while Dropbox isn't syncing a shared library: edits made now can clash with the
 * other person's later (that is what makes conflicted copies). Null when there is nothing to warn
 * about: no Dropbox state (not shared, or not in Dropbox), Dropbox is fine or can't be asked, or
 * the library can't be edited anyway.
 */
export function offlineWarning(
  sync: AppStatus['sync'] | null,
  readOnly: boolean,
  name: string | null,
): string | null {
  if (readOnly || sync?.state !== 'offline') return null;
  return `Dropbox isn’t syncing. Anything you change now may clash with ${whose(name)} changes later.`;
}
