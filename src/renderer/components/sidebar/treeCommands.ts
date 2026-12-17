// The folder tree's keyboard shortcuts and palette entries. Registered by FolderTree.svelte on mount.
import { registerCommands, type Command, type CommandContext } from '../../lib/commands.svelte';
import { free } from '../../lib/commandGuards';
import { canEdit } from '../../lib/edit';
import { library } from '../../lib/stores/library.svelte';
import { ui } from '../../lib/stores/ui.svelte';
import { view } from '../../lib/stores/view.svelte';
import type { FolderNode } from '../../../shared/types';
import * as act from './actions';
import { expanded } from './expanded.svelte';
import { siblingMove, type Row } from './tree';

/** The bits that need the tree's rows and scrolling, so they live in FolderTree.svelte. */
interface TreeNav {
  /** The tree's rows, without the "new folder" row. */
  rows(): Row<FolderNode>[];
  cursor(): string | null;
  setCursor(id: string): void;
  scrollToId(id: string): void;
  scrollWhenRefreshed(id: string, base: unknown): void;
  startRename(id: string | null): void;
  newFolderHere(): void;
  expandAll(): void;
  collapseAll(): void;
  toggleAll(): void;
  filtering(): boolean;
}

/** Titles for the shortcut sheet. */
const TITLES: Record<string, string> = {
  cursorUp: 'Folder above',
  cursorDown: 'Folder below',
  collapse: 'Collapse folder',
  expand: 'Expand folder',
  open: 'Open folder',
  rename: 'Rename folder',
  delete: 'Delete folder',
  autoTags: 'Set auto-tags for this folder…',
  folderUp: 'Move folder up',
  folderDown: 'Move folder down',
  folderTop: 'Move folder to the top',
  folderBottom: 'Move folder to the bottom',
};

const notOnButton = () => document.activeElement?.tagName !== 'BUTTON';

export function registerTreeCommands(nav: TreeNav): () => void {
  // Keys act on the tree only while the sidebar has keyboard focus and nothing is open above it.
  // Enter is left alone when a button has focus.
  const active = (c: CommandContext) =>
    c.region === 'sidebar' && free(c) && !nav.filtering() && nav.rows().length > 0;
  const hasCursor = (c: CommandContext) => active(c) && !!nav.cursor();

  /** A keyboard-only command: not in the palette, wins over generic ones while the sidebar is focused. */
  const keyed = (
    id: string,
    keys: string[],
    run: () => void,
    when: (c: CommandContext) => boolean = active,
  ): Command => ({
    id: `sidebar.${id}`,
    title: TITLES[id] ?? id,
    group: 'Sidebar',
    keys,
    hidden: true,
    priority: 5,
    when,
    run,
  });

  function cursorIndex(): number {
    const id = nav.cursor();
    return id ? nav.rows().findIndex((r) => r.node.id === id) : -1;
  }
  function goTo(id: string) {
    nav.setCursor(id);
    nav.scrollToId(id);
  }
  function moveCursor(delta: number) {
    const rows = nav.rows();
    const cur = cursorIndex();
    const scopeId = view.scope.kind === 'folder' ? view.scope.id : null;
    const next =
      cur < 0
        ? Math.max(
            0,
            rows.findIndex((r) => r.node.id === scopeId),
          )
        : Math.min(rows.length - 1, Math.max(0, cur + delta));
    goTo(rows[next].node.id);
  }
  function leftKey() {
    const i = cursorIndex();
    if (i < 0) return;
    const r = nav.rows()[i];
    if (r.open) expanded.toggle(r.node.id, false);
    else if (r.parentId) goTo(r.parentId);
  }
  function rightKey() {
    const i = cursorIndex();
    if (i < 0) return;
    const r = nav.rows()[i];
    if (r.hasChildren && !r.open) expanded.toggle(r.node.id, true);
    else if (r.open) goTo(nav.rows()[i + 1].node.id);
  }
  function moveSibling(how: 'up' | 'down' | 'top' | 'bottom') {
    const id = nav.cursor();
    if (!id || !canEdit()) return;
    const t = siblingMove(library.folders, library.state?.folders ?? [], id, how);
    if (!t) return;
    nav.scrollWhenRefreshed(id, library.state);
    void act.moveFolder(id, t.parentId, t.index);
  }
  const withCursor = (fn: (id: string) => unknown) => () => {
    const id = nav.cursor();
    if (id) fn(id);
  };

  return registerCommands([
    // Run by the global "New folder" (Ctrl+Shift+N, the + menu), which shows the sidebar first.
    {
      id: 'sidebar.newFolder',
      title: 'New folder here',
      hidden: true,
      when: () => !ui.dialog && !ui.picker,
      run: () => nav.newFolderHere(),
    },
    {
      id: 'sidebar.expandAll',
      title: 'Expand all folders',
      group: 'Folders',
      run: () => nav.expandAll(),
    },
    {
      id: 'sidebar.collapseAll',
      title: 'Collapse all folders',
      group: 'Folders',
      run: () => nav.collapseAll(),
    },
    // `*` is Shift+8 on a US keyboard (the key handler reports digits by code), Shift+* elsewhere.
    // It works from anywhere, not only while the sidebar has the keyboard.
    {
      id: 'sidebar.toggleAll',
      mainWindow: true,
      title: 'Expand or collapse all folders',
      group: 'Folders',
      keys: ['*', 'Shift+*', 'Shift+8'],
      hidden: true,
      when: (c) => free(c) && !ui.viewer && nav.rows().length > 0,
      run: () => nav.toggleAll(),
    },
    { ...keyed('cursorUp', ['ArrowUp'], () => moveCursor(-1)), repeat: true },
    { ...keyed('cursorDown', ['ArrowDown'], () => moveCursor(1)), repeat: true },
    { ...keyed('collapse', ['ArrowLeft'], leftKey), repeat: true },
    { ...keyed('expand', ['ArrowRight'], rightKey), repeat: true },
    // Enter renames the folder under the cursor (so do F2 and Ctrl+R); a click or
    // Space opens it.
    keyed(
      'open',
      ['Space'],
      withCursor((id) => act.openFolder(id)),
      (c) => hasCursor(c) && notOnButton(),
    ),
    keyed(
      'rename',
      ['Enter', 'F2', 'Ctrl+R'],
      () => nav.startRename(nav.cursor()),
      (c) => hasCursor(c) && notOnButton(),
    ),
    keyed(
      'delete',
      ['Delete'],
      withCursor((id) => act.deleteFolder(id)),
      hasCursor,
    ),
    keyed(
      'autoTags',
      ['Ctrl+Shift+R'],
      () => void (canEdit() && ui.openDialog('folderEdit', { id: nav.cursor(), focus: 'tags' })),
      hasCursor,
    ),
    // Ctrl+] up, Ctrl+[ down, with Shift to the top or the bottom.
    keyed('folderUp', ['Ctrl+]'], () => moveSibling('up')),
    keyed('folderDown', ['Ctrl+['], () => moveSibling('down')),
    keyed('folderTop', ['Ctrl+Shift+]', 'Ctrl+Shift+}'], () => moveSibling('top')),
    keyed('folderBottom', ['Ctrl+Shift+[', 'Ctrl+Shift+{'], () => moveSibling('bottom')),
  ]);
}
