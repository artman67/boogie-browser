// A library's sharing mode and the words about the other person, in one place for core and UI.
// Off: nobody else edits it. Shared: other people do (named or not). "They use Eagle": the other
// person's Eagle needs the extra checks in core/service/protection.
import type { Actor, KnownLibrary } from './types';

export interface Sharing {
  /** Their name, or null when the user didn't give one. */
  with: string | null;
  /** They use Eagle: the protection runs. */
  eagle: boolean;
}

/** The actor History shows for an outside change in a shared library with no name given. */
export const SOMEONE_ELSE = 'Someone else';
export const OUTSIDE_BOOGIE = 'Outside Boogie';

/** The entry's mode; null when sharing is off. */
export function sharingOf(
  k: Pick<KnownLibrary, 'shared' | 'sharedWith' | 'theyUseEagle'> | null | undefined,
): Sharing | null {
  if (!k?.shared) return null;
  return { with: k.sharedWith?.trim() || null, eagle: !!k.theyUseEagle };
}

/** "Sam" / "the other person"; capital: "The other person". */
export function who(name: string | null, capital = false): string {
  return name ?? (capital ? 'The other person' : 'the other person');
}

/** "Sam’s" / "the other person’s"; capital: "The other person’s". */
export function whose(name: string | null, capital = false): string {
  return name ? `${name}’s` : capital ? 'The other person’s' : 'the other person’s';
}

/** "Shared with Sam" / "Shared". */
export function shareBadge(name: string | null): string {
  return name ? `Shared with ${name}` : 'Shared';
}

/** Names older journals hold for nobody in particular. */
const STAND_INS = new Set([
  SOMEONE_ELSE,
  OUTSIDE_BOOGIE,
  'Your partner',
  'Dropbox',
  'Boogie on another computer',
]);

/** The person an outside History entry names, or null for a stand-in (current and older ones). */
export function personName(actor: Actor): string | null {
  if (actor.kind !== 'external') return null;
  const name = actor.name.trim();
  return name && !STAND_INS.has(name) ? name : null;
}

/** Folder, tag group and quick access edits (Eagle mode only). */
export function rootEditWarning(m: Sharing | null): string | undefined {
  if (!m?.eagle) return undefined;
  return `If ${who(m.with)} has the library open, they won’t see this until they reopen it, and their copy may undo it.`;
}

/** Starred tags (Eagle mode only). */
export function tagsFileWarning(m: Sharing | null): string | undefined {
  if (!m?.eagle) return undefined;
  return `If ${who(m.with)} has the library open, they won’t see this until they reopen it, and may put their own list back.`;
}

/** Deleting for good (any shared library). */
export function deleteWarning(m: Sharing | null): string | undefined {
  if (!m) return undefined;
  const base = `${who(m.with, true)} loses these items too once the library syncs. Undo brings them back.`;
  return m.eagle
    ? `${base} If they have it open, they may keep seeing them until they reopen it.`
    : base;
}
