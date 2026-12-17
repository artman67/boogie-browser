// Version groups from the UI: copies of one artwork linked while each stays in its own folders.
// Every action is one History entry with Undo in its toast; none of them trashes anything.
import type { MutationResult } from '../../shared/types';
import { api } from './api';
import { canEdit, mutate } from './edit';
import { plural } from './format';
import { ui } from './stores/ui.svelte';

type Result = Promise<MutationResult | null>;

/** Link these items as versions of one artwork (the groups they are in become one). */
export function linkVersions(ids: string[], bestId?: string): Result {
  if (ids.length < 2 || !canEdit()) return Promise.resolve(null);
  return mutate(
    () => api.linkVersions([ids], bestId ? { bestId } : undefined),
    `Linked ${plural(ids.length, 'item')} as versions`,
  );
}

export function unlinkVersions(ids: string[]): Result {
  if (!ids.length || !canEdit()) return Promise.resolve(null);
  return mutate(() => api.unlinkVersions(ids), `Unlinked ${plural(ids.length, 'version')}`);
}

export function setBestVersion(id: string): Result {
  if (!canEdit()) return Promise.resolve(null);
  return mutate(() => api.setBestVersion(id), 'Changed the best version');
}

/** These are not versions of each other: suggestions stop pairing them. */
export function rejectVersions(ids: string[]): Result {
  if (ids.length < 2 || !canEdit()) return Promise.resolve(null);
  return mutate(() => api.rejectVersions(ids), 'Marked as not versions');
}

/** The item's versions side by side, and what may be more of them. */
export function showVersions(id: string): void {
  ui.openDialog('versions', { id });
}

/** Look for versions over the library (or the folder open in the grid). */
export function findVersions(): void {
  ui.openDialog('versionSuggestions');
}
