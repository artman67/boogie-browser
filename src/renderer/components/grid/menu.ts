// The right-click menu for one or more selected tiles.
import { openContextMenu } from '../../lib/contextMenu.svelte';
import { itemMenu } from '../../lib/itemMenu';
import { selection } from '../../lib/stores/selection.svelte';
import { view } from '../../lib/stores/view.svelte';

export function openTileMenu(e: MouseEvent, id: string): void {
  // Right-clicking something outside the selection selects it first, like a file manager.
  if (!selection.has(id)) selection.select(id, 'replace');
  const list = view.result?.ids;
  openContextMenu(e, itemMenu({ ids: selection.inOrder(list), id, from: 'grid', list }));
}
