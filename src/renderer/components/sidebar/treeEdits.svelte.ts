// The folder tree's two inline edits: the "new folder" row and renaming a row. Both keep the typed
// name on screen until the refreshed tree carries it, so nothing blinks back to the old name.
// The tree decides where the new row goes and scrolls to it; this owns the edit state.
import { canEdit } from '../../lib/edit';
import { library } from '../../lib/stores/library.svelte';
import type { FolderNode } from '../../../shared/types';
import * as act from './actions';
import type { Row } from './tree';

export const NEW_ID = '__new__';
const NEW_NODE: FolderNode = {
  id: NEW_ID,
  name: '',
  description: '',
  children: [],
  tags: [],
  icon: null,
  iconColor: null,
  coverId: null,
  orderBy: null,
  sortIncrease: null,
  hasPassword: false,
  modificationTime: 0,
};

export class TreeEdits {
  renamingId = $state<string | null>(null);
  /** The name just typed, shown until the tree refreshes so a rename doesn't flash the old name. */
  renamed = $state<{ id: string; name: string } | null>(null);
  /** The "new folder" row. `saving` holds the typed name while the request is in flight; `createdId`
   *  is set once the core has made it, and the row stays until the refreshed tree contains it. */
  creating = $state<{
    parentId: string | null;
    saving: string | null;
    createdId: string | null;
  } | null>(null);
  inserting = $derived(
    this.creating && !(this.creating.createdId && library.folders.has(this.creating.createdId))
      ? this.creating
      : null,
  );

  constructor(
    private tree: {
      setCursor: (id: string) => void;
      scrollWhenRefreshed: (id: string, base: unknown) => void;
    },
  ) {
    $effect(() => {
      if (this.renamed && library.folder(this.renamed.id)?.node.name === this.renamed.name)
        this.renamed = null;
    });
  }

  /** The tree's rows with the "new folder" row placed under its parent, if one is being made. */
  withNewRow(baseRows: Row<FolderNode>[]): Row<FolderNode>[] {
    const inserting = this.inserting;
    if (!inserting) return baseRows;
    const parent = inserting.parentId;
    let at = baseRows.length;
    let depth = 0;
    if (parent) {
      const i = baseRows.findIndex((r) => r.node.id === parent);
      if (i < 0) return baseRows;
      depth = baseRows[i].depth + 1;
      at = i + 1;
      while (at < baseRows.length && baseRows[at].depth > baseRows[i].depth) at++;
    }
    const row: Row<FolderNode> = {
      node: NEW_NODE,
      depth,
      parentId: parent,
      open: false,
      hasChildren: false,
    };
    return [...baseRows.slice(0, at), row, ...baseRows.slice(at)];
  }

  startCreate(parentId: string | null) {
    this.renamingId = null;
    this.creating = { parentId, saving: null, createdId: null };
  }

  async commitCreate(name: string) {
    const c = this.creating;
    if (!c) return;
    if (!name) return void (this.creating = null);
    this.creating = { ...c, saving: name };
    const base = library.state;
    const id = await act.createFolder(name, c.parentId);
    if (!id) return void (this.creating = null); // failed: a toast says why
    this.tree.setCursor(id);
    this.tree.scrollWhenRefreshed(id, base);
    // Keep the typed name on screen until the new folder shows up in the tree, so it never blinks.
    this.creating = { ...c, saving: name, createdId: id };
    setTimeout(() => this.creating?.createdId === id && (this.creating = null), 1500);
  }

  startRename(id: string | null) {
    if (!id || !library.folders.has(id) || !canEdit()) return;
    this.creating = null;
    this.tree.setCursor(id);
    this.renamingId = id;
  }

  async commitRename(id: string, name: string) {
    this.renamingId = null;
    if (!name || name === library.folder(id)?.node.name) return;
    this.renamed = { id, name };
    // The typed name stays until the tree carries it (or the request failed).
    if (!(await act.renameFolder(id, name))) this.renamed = null;
    else setTimeout(() => this.renamed?.id === id && (this.renamed = null), 1500);
  }

  nameOf(node: FolderNode): string {
    return this.renamed?.id === node.id ? this.renamed.name : node.name;
  }
}
