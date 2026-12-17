// What only the grid does with items (opening, comparing, reordering), shared by the keyboard
// commands, the right-click menu and the selection bar. Edits every place offers are in
// lib/itemActions; files in and out in lib/files.
import { api } from '../../lib/api';
import { canEdit, mutate } from '../../lib/edit';
import { currentFolderId, openDefault, openReference } from '../../lib/files';
import { library } from '../../lib/stores/library.svelte';
import { selection } from '../../lib/stores/selection.svelte';
import { tabs } from '../../lib/stores/tabs.svelte';
import { ui } from '../../lib/stores/ui.svelte';
import { view } from '../../lib/stores/view.svelte';

// ── Viewing ──

export function openViewer(mode: 'detail' | 'quicklook', id: string): void {
  const ids = view.result?.ids;
  const index = ids ? ids.indexOf(id) : -1;
  if (ids && index >= 0) ui.viewer = { mode, ids, index };
}

/** Middle-click or Ctrl+Enter: a tab for it, behind, and you stay in the grid. */
export function openInTab(id: string): void {
  const ids = view.result?.ids;
  const index = ids ? ids.indexOf(id) : -1;
  if (ids && index >= 0) tabs.open(ids, index, false);
}

export function compare(ids: string[] = selection.ids): void {
  if (ids.length < 2 || ids.length > 4) return void ui.toast('Pick 2 to 4 items to compare');
  ui.viewer = { mode: 'compare', ids: [...ids], index: 0 };
}

/** Double-click / Ctrl+double-click. */
export function activate(id: string, ctrl = false): void {
  const action = library.settings?.doubleClickAction ?? 'detail';
  if (ctrl || action === 'reference') void openReference(id, view.result?.ids);
  else if (action === 'open') void openDefault(id);
  else openViewer('detail', id);
}

// ── Editing (the rest is in lib/itemActions) ──

/** Quiet, like dragging anything into place; Ctrl+Z undoes it. */
export async function reorder(ids: string[], beforeId: string | null): Promise<void> {
  const folderId = currentFolderId();
  if (!folderId || !ids.length || !canEdit()) return;
  const r = await mutate(() => api.reorderItems(folderId, ids, beforeId));
  // The core switches the folder to manual order; drop a temporary sort so the result shows.
  if (r && view.sort) view.setSort(null);
}

export function openTags(): void {
  if (selection.count && canEdit()) ui.openOverlay('tags');
}
/** "Move to…" (M): Enter moves out of the folder you're in; F's picker adds instead. */
export function openMoveTo(): void {
  if (selection.count && canEdit()) ui.openOverlay('folderPicker', { move: true });
}
