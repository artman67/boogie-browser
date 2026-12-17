// The right-click menu of a folder row.
import { api } from '../../lib/api';
import type { MenuItem } from '../../lib/contextMenu.svelte';
import { canEdit, mutate } from '../../lib/edit';
import { folderSortMenu } from '../../lib/sorts';
import { ui } from '../../lib/stores/ui.svelte';
import { FOLDER_COLORS, type FolderColor, type FolderNode } from '../../../shared/types';
import { copyLink, exportFolder } from '../../lib/files';
import { deleteFolder, inQuickAccess, sortFoldersAZ, toggleQuickAccess } from './actions';

const COLOR_NAMES: [FolderColor, string][] = [
  ['red', 'Red'],
  ['orange', 'Orange'],
  ['yellow', 'Yellow'],
  ['green', 'Green'],
  ['aqua', 'Aqua'],
  ['blue', 'Blue'],
  ['purple', 'Purple'],
  ['pink', 'Pink'],
];

function setColor(id: string, iconColor: FolderColor | null): void {
  if (canEdit()) void mutate(() => api.updateFolder(id, { iconColor }));
}

export function folderMenu(
  node: FolderNode,
  on: {
    newSub: () => void;
    rename: () => void;
    /** The folder the tree is focused on, if any, and how to change it (null shows all). */
    focusedId: string | null;
    focus: (id: string | null) => void;
  },
): MenuItem[] {
  const current = node.iconColor && FOLDER_COLORS[node.iconColor] ? node.iconColor : null;
  return [
    { label: 'New subfolder', edits: true, run: on.newSub },
    { label: 'Rename', edits: true, keys: 'F2', run: on.rename },
    {
      label: 'Color',
      edits: true,
      submenu: [
        ...COLOR_NAMES.map(([c, label]): MenuItem => ({
          label,
          swatch: FOLDER_COLORS[c],
          checked: current === c,
          run: () => setColor(node.id, c),
        })),
        { separator: true },
        // A hollow dot: no color.
        {
          label: 'None',
          swatch: 'transparent',
          checked: !current,
          run: () => setColor(node.id, null),
        },
      ],
    },
    {
      label: 'Edit folder…',
      edits: true,
      run: () => ui.openDialog('folderEdit', { id: node.id }),
    },
    { label: 'Sort this folder by', edits: true, submenu: folderSortMenu(node) },
    ...(node.children.length > 1
      ? [{ label: 'Sort subfolders A to Z', edits: true, run: () => void sortFoldersAZ(node.id) }]
      : []),
    { separator: true },
    { label: 'Copy link', run: () => void copyLink('folder', node.id) },
    { label: 'Export folder…', run: () => exportFolder(node.id) },
    ...(on.focusedId !== node.id
      ? [{ label: 'Focus on this folder', run: () => on.focus(node.id) }]
      : []),
    ...(on.focusedId ? [{ label: 'Show all folders', run: () => on.focus(null) }] : []),
    { separator: true },
    {
      label: inQuickAccess('folder', node.id) ? 'Remove from Quick Access' : 'Add to Quick Access',
      edits: true,
      run: () => void toggleQuickAccess('folder', node.id),
    },
    { separator: true },
    {
      label: 'Delete folder…',
      edits: true,
      command: 'sidebar.delete',
      danger: true,
      run: () => void deleteFolder(node.id),
    },
  ];
}
