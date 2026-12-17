// The "+ Filter" menu (Ctrl+Shift+F), shared by the filter bar and the toolbar's funnel button.
import { openMenuBelow } from '../../lib/contextMenu.svelte';
import type { DateField, PopoverKind } from './chips';
import { filterUi } from './filterUi.svelte';

/** The filters you can add, for the + Filter menu and the saved filters popover. */
export const MENU: { kind: PopoverKind; label: string; command?: string; field?: DateField }[] = [
  { kind: 'tags', label: 'Tags', command: 'filter.tags' },
  { kind: 'color', label: 'Color', command: 'filter.color' },
  { kind: 'shape', label: 'Shape and aspect ratio', command: 'filter.shape' },
  { kind: 'rating', label: 'Rating', command: 'filter.rating' },
  { kind: 'type', label: 'File type', command: 'filter.type' },
  { kind: 'date', label: 'Date imported', command: 'filter.date' },
  { kind: 'date', label: 'Date modified', field: 'modifiedAt' },
  { kind: 'size', label: 'File size' },
  { kind: 'dimensions', label: 'Dimensions' },
  { kind: 'duration', label: 'Duration' },
  { kind: 'urlnote', label: 'Source URL and notes' },
  { kind: 'folders', label: 'Folders' },
];

export function openFilterMenu(): void {
  openMenuBelow(
    filterUi.menuAnchor(),
    MENU.map((m) => ({
      label: m.label,
      command: m.command,
      run: () => filterUi.openPopover(m.kind, filterUi.menuAnchor(), m.field),
    })),
  );
}
