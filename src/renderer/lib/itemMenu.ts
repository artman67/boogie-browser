// The right-click menu for items: in the grid it acts on the selection, in the viewer on the item on
// screen. One list; `from` picks the entries only one of them offers and whose shortcuts to show
// (`${from}.copy` and so on: a command that place doesn't have shows no shortcut).
import { compare, openInTab, openViewer } from '../components/grid/actions';
import type { MenuItem } from './contextMenu.svelte';
import {
  copyItems,
  copyLink,
  copyPaths,
  exportItems,
  openDefault,
  openReference,
  openSource,
  reveal,
} from './files';
import * as act from './itemActions';
import { showInFolderMenu } from './reveal';
import { linkVersions, showVersions } from './versions';
import { items } from './stores/items.svelte';
import { ui } from './stores/ui.svelte';
import { view } from './stores/view.svelte';

export interface ItemMenuTarget {
  ids: string[];
  /** The item right-clicked (one of `ids`). */
  id: string;
  from: 'grid' | 'viewer';
  opts?: act.ActOpts;
  /** The list the reference window steps through. */
  list?: readonly string[];
  /** The video player's frame entries, when a video is on screen. */
  frames?: MenuItem[];
}

/** These entries only when `ok`. */
const when = (ok: unknown, ...m: MenuItem[]): MenuItem[] => (ok ? m : []);

export function itemMenu({ ids, id, from, opts, list, frames }: ItemMenuTarget): MenuItem[] {
  const grid = from === 'grid';
  const many = ids.length > 1;
  // The grid judges by the view (a selection in the Trash is all trashed), the viewer by the item.
  const trashed = grid ? view.scope.kind === 'trash' : act.isTrashed(id);
  const inFolder = view.scope.kind === 'folder';
  const stars = new Set(ids.map((x) => items.brief(x)?.star ?? items.full(x)?.star ?? 0));
  const rename = () => ui.openOverlay('rename', { ids });

  const outward: MenuItem[] = [
    ...when(
      grid,
      { label: 'Open', command: 'grid.open', run: () => openViewer('detail', id) },
      { label: 'Open in a new tab', command: 'grid.openTab', run: () => openInTab(id) },
    ),
    {
      label: 'Open in reference window',
      command: `${from}.reference`,
      run: () => openReference(id, list),
    },
    { label: 'Open with default app', command: `${from}.openDefault`, run: () => openDefault(id) },
    ...when(!trashed, showInFolderMenu(id, ids)),
    { label: 'Show file on disk', run: () => reveal(id) },
    { label: many ? 'Copy items' : 'Copy', command: `${from}.copy`, run: () => copyItems(ids) },
    { label: 'Copy file path', run: () => copyPaths(ids) },
    { label: many ? 'Copy links' : 'Copy link', run: () => copyLink('item', ids) },
    // The grid has only the light records at hand, so it can't tell whether there is a source URL.
    ...when(!grid && items.full(id)?.url, {
      label: 'Open source URL',
      command: 'viewer.openSource',
      run: () => openSource(id),
    }),
  ];

  if (trashed)
    return [
      ...outward,
      { separator: true },
      { label: 'Restore', edits: true, run: () => act.restore(ids, opts) },
      {
        label: 'Delete permanently',
        edits: true,
        danger: true,
        command: grid ? 'grid.deleteForever' : 'viewer.trash',
        run: () => act.deleteForever(ids, opts),
      },
    ];

  return [
    ...outward,
    {
      label: many ? 'Export items…' : 'Export…',
      command: `${from}.export`,
      run: () => exportItems(ids),
    },
    { label: 'Add to other library…', run: () => ui.openDialog('copyToLibrary', { ids }) },
    { separator: true },
    {
      label: 'Rate',
      edits: true,
      submenu: [0, 1, 2, 3, 4, 5].map((n) => ({
        label: n === 0 ? 'No rating' : '★'.repeat(n),
        command: `${from}.rate.${n}`,
        checked: stars.size === 1 && stars.has(n),
        run: () => act.rate(ids, n, opts),
      })),
    },
    {
      label: 'Add tags…',
      edits: true,
      command: 'item.tags',
      run: () => ui.openOverlay('tags', { ids }),
    },
    {
      label: 'Add to folder…',
      edits: true,
      command: 'item.folderPicker',
      run: () => ui.openOverlay('folderPicker', { ids }),
    },
    ...when(inFolder && grid, {
      label: 'Move to folder…',
      edits: true,
      command: 'grid.moveTo',
      run: () => ui.openOverlay('folderPicker', { ids, move: true }),
    }),
    ...when(inFolder, {
      label: 'Remove from this folder',
      edits: true,
      command: `${from}.removeFromFolder`,
      run: () => act.removeFromFolder(ids, opts),
    }),
    many
      ? { label: 'Batch rename…', edits: true, keys: 'Ctrl R', run: rename }
      : { label: 'Rename…', edits: true, command: 'item.rename', run: rename },
    ...when(grid, {
      label: 'Refresh thumbnail',
      edits: true,
      run: () => act.refreshThumbnails(ids),
    }),
    ...when(grid && !many, {
      label: 'Set custom thumbnail…',
      edits: true,
      run: () => act.customThumbnail(id),
    }),
    ...when(grid && inFolder && !many, {
      label: 'Use as folder cover',
      edits: true,
      run: () => act.setFolderCover(id),
    }),
    ...when(grid && ids.length >= 2 && ids.length <= 4, {
      label: 'Compare',
      command: 'grid.compare',
      run: () => compare(ids),
    }),
    ...when(grid, {
      label: 'Find duplicates of this…',
      run: () => ui.openDialog('duplicates', { ids }),
    }),
    many
      ? {
          label: 'Link as versions',
          edits: true,
          command: 'grid.linkVersions',
          run: () => void linkVersions(ids),
        }
      : { label: 'Versions…', command: 'item.versions', run: () => showVersions(id) },
    ...when(frames, { separator: true }, ...(frames ?? [])),
    { separator: true },
    {
      label: 'Move to trash',
      edits: true,
      danger: true,
      command: `${from}.trash`,
      run: () => act.trash(ids, opts),
    },
  ];
}
