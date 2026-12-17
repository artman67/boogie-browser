// Menus for the toolbar and path bar: view options (the path bar's last crumb), sort, and "+".
import type { MenuItem } from '../../lib/contextMenu.svelte';
import { toastWithUndo } from '../../lib/edit';
import { importFiles, importFolder, pasteFromClipboard } from '../../lib/files';
import {
  LAYOUTS,
  setLayout,
  shownLayout,
  toggleChecker,
  toggleMeta,
  toggleOneVersion,
  toggleNames,
  toggleSubfolders,
} from '../../lib/prefs';
import { setFolderSort, SORTS } from '../../lib/sorts';
import { ui } from '../../lib/stores/ui.svelte';
import { view } from '../../lib/stores/view.svelte';
import type { SortSpec } from '../../../shared/types';
import { newFolder } from '../../lib/appCommands';

export function viewMenu(): MenuItem[] {
  return [
    ...LAYOUTS.map((l) => ({
      label: l.label,
      checked: shownLayout() === l.id,
      run: () => setLayout(l.id),
    })),
    { separator: true },
    { label: 'Show names', command: 'view.names', checked: view.showNames, run: toggleNames },
    { label: 'Show dimensions', command: 'view.meta', checked: view.showMeta, run: toggleMeta },
    {
      label: 'Show subfolder contents',
      command: 'view.subfolders',
      checked: view.showSubfolderContents,
      run: toggleSubfolders,
    },
    {
      label: 'One per version group',
      checked: view.oneVersion,
      run: toggleOneVersion,
    },
    {
      label: 'Checkerboard behind pictures',
      checked: view.checker,
      run: toggleChecker,
    },
    {
      label: 'Grayscale thumbnails',
      command: 'view.grayscale',
      checked: view.grayscale,
      run: () => (view.grayscale = !view.grayscale),
    },
  ];
}

// ── sort ──

export function currentSort(): SortSpec {
  return view.sort ?? view.result?.sort ?? { by: 'IMPORT', ascending: false };
}

async function makeFolderDefault(folderId: string, sort: SortSpec): Promise<void> {
  const r = await setFolderSort(folderId, sort.by, sort.ascending);
  if (r) toastWithUndo('Saved as this folder’s default sort', r.groupId);
}

/** A keyword search with no sort chosen lists the best matches first. */
export const bestMatch = (): boolean => !view.sort && !!view.result?.bestMatch;

export function sortMenu(): MenuItem[] {
  const cur = currentSort();
  const best = bestMatch();
  const scope = view.scope;
  const inFolder = scope.kind === 'folder';
  const fixedDirection = best || cur.by === 'RANDOM' || cur.by === 'MANUAL';
  const items: MenuItem[] = [];
  if (view.filter.keywords?.trim())
    items.push(
      { label: 'Best match', checked: best, run: () => view.setSort(null) },
      { separator: true },
    );
  for (const o of SORTS.filter((o) => !o.folderOnly || inFolder))
    items.push({
      label: o.label,
      checked: !best && cur.by === o.by,
      run: () =>
        view.setSort({ by: o.by, ascending: cur.by === o.by ? cur.ascending : o.ascending }),
    });
  items.push(
    { separator: true },
    {
      label: 'Ascending',
      checked: !best && cur.ascending,
      disabled: fixedDirection,
      run: () => view.setSort({ by: cur.by, ascending: true }),
    },
    {
      label: 'Descending',
      checked: !best && !cur.ascending,
      disabled: fixedDirection,
      run: () => view.setSort({ by: cur.by, ascending: false }),
    },
  );
  if (scope.kind === 'folder') {
    const folderId = scope.id;
    items.push(
      { separator: true },
      {
        label: 'Make this the folder’s default',
        edits: true,
        disabled: best,
        run: () => void makeFolderDefault(folderId, cur),
      },
    );
  }
  return items;
}

// ── plus ──

export function addMenu(): MenuItem[] {
  return [
    { label: 'Import files…', edits: true, run: importFiles },
    { label: 'Import a folder…', edits: true, run: importFolder },
    { label: 'Add from URL…', edits: true, run: () => ui.openDialog('addUrl') },
    {
      label: 'Paste from clipboard',
      edits: true,
      command: 'grid.paste',
      run: () => pasteFromClipboard(),
    },
    { separator: true },
    { label: 'New folder', edits: true, command: 'folder.new', run: newFolder },
    { separator: true },
    { label: 'Find duplicates…', run: () => ui.openDialog('duplicates') },
    { label: 'Find versions…', run: () => ui.openDialog('versionSuggestions') },
  ];
}
