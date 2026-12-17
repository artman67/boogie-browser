// When a key may act on the window behind whatever is open.
import type { CommandContext } from './commands.svelte';
import { contextMenu } from './contextMenu.svelte';
import { selection } from './stores/selection.svelte';
import { ui } from './stores/ui.svelte';

/**
 * Nothing is open above: no overlay (the palette, a picker, a filter popover) has the keyboard,
 * even once focus slips out of its text field, and no dialog, picker or right-click menu is up
 * (T inside the tag window must not open it a second time). The palette still lists these: it
 * judges from the region under it and runs them after it closes.
 */
export const free = (c: CommandContext): boolean =>
  c.region !== 'overlay' && !ui.dialog && !ui.picker && !contextMenu.open;

export const hasSelection = (c: CommandContext): boolean => free(c) && selection.count > 0;
