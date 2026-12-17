// What you can do to items, for every place that offers it: the grid (the selection), the viewer
// (the item on screen), the inspector and triage. The read-only rule, confirms and toasts come from
// lib/edit; each place only says how it wants to hear about a change (ActOpts).
import { api } from './api';
import { confirmDeleteForever } from './appCommands/library';
import { canEdit, confirmBulk, editItems, fail, mutate } from './edit';
import { currentFolderId } from './files';
import { leaveFolders } from './folders';
import { plural } from './format';
import { items } from './stores/items.svelte';
import { view } from './stores/view.svelte';
import type { MutationResult } from '../../shared/types';

export interface ActOpts {
  /**
   * How a change is announced. 'count' (the default) says how many items changed, and ratings stay
   * quiet because the stars on the tiles show them. 'short' speaks of the one item on screen and
   * announces ratings too (the viewer hides the tiles). 'none': the caller says it (triage's log).
   */
  toast?: 'count' | 'short' | 'none';
  /** Items that left the view: trashed, deleted, restored, or removed from this folder. */
  onGone?: (ids: string[]) => void;
  /** After any change went through (the inspector shows the result at once). */
  after?: (ids: string[]) => unknown;
}

type Result = Promise<MutationResult | null>;

export const isTrashed = (id: string): boolean =>
  items.brief(id)?.isDeleted ?? items.full(id)?.isDeleted ?? false;

const say = (o: ActOpts, count: string, short = count) =>
  o.toast === 'none' ? undefined : o.toast === 'short' ? short : count;

async function finish(r: MutationResult | null, ids: string[], o: ActOpts, gone = true) {
  if (gone && r?.changed) o.onGone?.(ids);
  if (r) await o.after?.(ids);
  return r;
}

export async function rate(ids: string[], star: number, o: ActOpts = {}): Result {
  const n = plural(ids.length, 'item');
  const short = star ? `Rated ${plural(star, 'star')}` : 'Rating cleared';
  const r = await editItems(
    ids,
    { star },
    {
      what: `${star ? `set the rating to ${plural(star, 'star')} on` : 'clear the rating on'} ${n}`,
      done: o.toast === 'short' ? short : undefined,
    },
  );
  return finish(r, ids, o, false);
}

export async function trash(ids: string[], o: ActOpts = {}): Result {
  const n = plural(ids.length, 'item');
  if (
    !ids.length ||
    !canEdit() ||
    !(await confirmBulk(ids.length, { what: `move ${n} to the trash` }))
  )
    return null;
  const r = await mutate(
    () => api.trashItems(ids),
    say(o, `Moved ${n} to the trash`, 'Moved to the trash'),
  );
  return finish(r, ids, o);
}

export async function deleteForever(ids: string[], o: ActOpts = {}): Result {
  if (!ids.length || !canEdit()) return null;
  const one = ids.length === 1;
  const ok = await confirmDeleteForever(
    one ? 'Delete this item permanently?' : `Delete ${plural(ids.length, 'item')} permanently?`,
    `${one ? 'It leaves' : 'They leave'} the library. Boogie keeps a recoverable copy outside it.`,
    'Delete',
  );
  if (!ok) return null;
  const r = await mutate(
    () => api.deletePermanently(ids),
    say(o, `Deleted ${plural(ids.length, 'item')}`),
  );
  return finish(r, ids, o);
}

export async function restore(ids: string[], o: ActOpts = {}): Result {
  if (!ids.length || !canEdit()) return null;
  const r = await mutate(
    () => api.restoreItems(ids),
    say(o, `Restored ${plural(ids.length, 'item')}`),
  );
  return finish(r, ids, o);
}

/** Out of the folder you're viewing, and out of the subfolders it shows, so they leave the view. */
export async function removeFromFolder(ids: string[], o: ActOpts = {}): Result {
  const leave = leaveFolders(view.scope, '');
  if (!leave.length) return null;
  const n = plural(ids.length, 'item');
  const r = await editItems(
    ids,
    { removeFolders: leave },
    {
      what: `remove ${n} from this folder`,
      done: say(o, `Removed ${n} from this folder`, 'Removed from this folder'),
    },
  );
  return finish(r, ids, o);
}

// ── thumbnails and covers ──

/** A job (the strip shows its progress); this resolves when it's done. */
export async function refreshThumbnails(ids: string[]): Promise<void> {
  if (!ids.length || !canEdit()) return;
  await mutate(() => api.refreshThumbnails(ids), `Refreshed ${plural(ids.length, 'thumbnail')}`);
}

/** Pick a picture file to show as this item's thumbnail. */
export async function customThumbnail(id: string): Promise<void> {
  if (!canEdit()) return;
  try {
    const [path] = await api.pickFiles();
    if (path) await mutate(() => api.setCustomThumbnail(id, path), 'Changed the thumbnail');
  } catch (e) {
    fail(e);
  }
}

/** The folder you're in shows this item on its card. */
export async function setFolderCover(id: string): Promise<void> {
  const folderId = currentFolderId();
  if (!folderId || !canEdit()) return;
  await mutate(() => api.updateFolder(folderId, { coverId: id }), 'Set as the folder’s cover');
}
