<script lang="ts">
  // The Folders section: draws the tree, virtually scrolled for libraries with thousands of
  // folders (some have over 6,000), and keeps the right row in view. The parts live beside it:
  // keys in treeCommands.ts, inline new folder and rename in treeEdits.svelte.ts, drag and drop
  // in folderDnd.svelte.ts, the row menu in folderMenu.ts, the filter box in FolderFilter and
  // the pill back to the current folder in CurrentPill.
  import { onMount, tick, untrack } from 'svelte';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import Plus from '@lucide/svelte/icons/plus';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Lock from '@lucide/svelte/icons/lock';
  import { library } from '../../lib/stores/library.svelte';
  import { view } from '../../lib/stores/view.svelte';
  import { ui } from '../../lib/stores/ui.svelte';
  import { focus } from '../../lib/commands.svelte';
  import { openContextMenu, openMenuBelow, type MenuItem } from '../../lib/contextMenu.svelte';
  import { canEdit, readOnlyTip } from '../../lib/edit';
  import type { FolderNode } from '../../../shared/types';
  import CurrentPill from './CurrentPill.svelte';
  import FolderFilter from './FolderFilter.svelte';
  import FolderGlyph from './FolderGlyph.svelte';
  import InlineInput from './InlineInput.svelte';
  import Section from './Section.svelte';
  import { sections } from './sections.svelte';
  import { expanded } from './expanded.svelte';
  import { treeFocus } from './treeFocus.svelte';
  import { FolderDnd } from './folderDnd.svelte';
  import { folderMenu } from './folderMenu';
  import { registerTreeCommands } from './treeCommands';
  import { NEW_ID, TreeEdits } from './treeEdits.svelte';
  import * as act from './actions';
  import {
    ROW_H,
    VIRTUAL_MIN,
    ancestorIds,
    branchIds,
    branchLevels,
    flatten,
    scrollToReveal,
    tailStart,
    windowRange,
  } from './tree';

  let {
    scroller,
    scrollTop,
    viewH,
  }: { scroller: HTMLElement | null; scrollTop: number; viewH: number } = $props();

  const roots = $derived(library.state?.folders ?? []);
  const ro = $derived(library.readOnly);
  const scopeId = $derived(view.scope.kind === 'folder' ? view.scope.id : null);
  const libraryId = $derived(library.state?.ref.id ?? '');

  // ── focus on one folder: the tree shows only its branch ──
  const focusId = $derived.by(() => {
    const id = treeFocus.get(libraryId);
    return id && library.folders.has(id) ? id : null;
  });
  const treeRoots = $derived.by(() => {
    const node = focusId ? library.folder(focusId)?.node : null;
    return node ? [node] : roots;
  });
  function setFocus(id: string | null) {
    const was = focusId;
    treeFocus.set(libraryId, id);
    if (id) expanded.add([id]);
    void tick().then(() => {
      // Focused: the branch starts at the top of the tree. Back to all: keep that folder in view.
      if (id && scroller && scroller.scrollTop > measure() - 40)
        scroller.scrollTop = Math.max(0, measure() - 40);
      else if (!id && was) scrollToId(was, true);
    });
  }

  // ── the filter box (FolderFilter): while it has a query, its list replaces the tree ──
  let query = $state('');
  const filtering = $derived(!!query.trim());
  function filterCleared() {
    // Back in the tree, show where the folder you opened from the list sits.
    if (scopeId) {
      expanded.add(ancestorIds(library.folders, scopeId));
      cursorId = scopeId;
      void tick().then(() => scopeId && scrollToId(scopeId));
    }
  }
  const showCursor = $derived(focus.region === 'sidebar');

  let cursorId = $state<string | null>(null);
  /** Scroll to this folder once a newer library state has arrived (new or moved folders). */
  let pending = $state.raw<{ id: string; base: unknown } | null>(null);
  let treeEl = $state<HTMLElement | null>(null);
  let treeTop = $state(0);

  const edits = new TreeEdits({
    setCursor: (id) => (cursorId = id),
    scrollWhenRefreshed,
  });

  // ── rows ──
  const baseRows = $derived(flatten(treeRoots, expanded.set));
  const rows = $derived(edits.withNewRow(baseRows));

  const virtual = $derived(rows.length > VIRTUAL_MIN);
  const range = $derived(windowRange(rows.length, scrollTop, viewH, treeTop));
  const start = $derived(range[0]);
  const end = $derived(range[1]);
  const shown = $derived(rows.slice(start, end));

  // ── the current folder: its parents' trail and the guide lines leading down to it ──
  const path = $derived(scopeId ? [...ancestorIds(library.folders, scopeId), scopeId] : []);
  const onPath = $derived(new Set(path));
  /** Per row, how many of its guide lines are on the way to the current folder (drawn blue). */
  const levels = $derived(branchLevels(rows, path));

  function measure(): number {
    if (!treeEl || !scroller) return treeTop;
    return Math.round(
      treeEl.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop,
    );
  }

  // Sections above can grow and shrink, so re-measure where the tree starts whenever the view moves.
  $effect(() => {
    void scrollTop;
    void viewH;
    void rows.length;
    const t = measure();
    untrack(() => {
      if (t !== treeTop) treeTop = t;
    });
  });

  /** Bring a row into view: just enough, or (`center`) into the middle when it was far away. */
  function scrollToId(id: string, center = false) {
    if (!scroller || filtering) return;
    const i = rows.findIndex((r) => r.node.id === id);
    if (i < 0) return;
    const top = measure();
    const to = scrollToReveal(i, scroller.scrollTop, scroller.clientHeight, top);
    if (to === null) return;
    scroller.scrollTop = center ? top + i * ROW_H - (scroller.clientHeight - ROW_H) / 2 : to;
  }

  // ── loading, and opening the parents of the folder you're looking at ──
  let revealed = '';
  let lastScope = '';
  $effect(() => {
    const folders = library.folders;
    const id = scopeId;
    const scopeKey = id ? `folder:${id}` : view.scope.kind;
    untrack(() => {
      expanded.load(libraryId);
      // Going to a non-folder view (All, a tag...) puts the keyboard cursor away.
      if (scopeKey !== lastScope) {
        lastScope = scopeKey;
        if (!id) cursorId = null;
      }
      if (!id) return void (revealed = '');
      const key = `${libraryId}:${id}`;
      if (key === revealed || !folders.has(id)) return;
      revealed = key;
      expanded.add(ancestorIds(folders, id));
      cursorId = id;
      void tick().then(() => scrollToId(id));
    });
  });

  // New or moved folders scroll into view once the refreshed tree arrives.
  $effect(() => {
    const p = pending;
    const state = library.state;
    if (!p || state === p.base || !library.folders.has(p.id)) return;
    pending = null;
    void tick().then(() => scrollToId(p.id));
  });
  /** `base` is the library state from before the change, so an already-arrived refresh counts. */
  function scrollWhenRefreshed(id: string, base: unknown) {
    pending = { id, base };
    setTimeout(() => (pending = null), 1500); // a move that changed nothing never refreshes
  }

  // ── expand / collapse ──
  const expandAll = () => expanded.add(branchIds(treeRoots));
  const collapseAll = () => expanded.replace(new Set());
  function allExpanded(): boolean {
    const all = branchIds(treeRoots);
    return all.length > 0 && all.every((id) => expanded.set.has(id));
  }
  function toggleAll() {
    if (allExpanded()) collapseAll();
    else expandAll();
  }

  // ── where a new folder goes ──
  function startCreate(parentId: string | null) {
    if (!canEdit()) return;
    // While focused, "new folder" goes into the focused folder; a parent outside it shows all.
    parentId ??= focusId;
    if (focusId && parentId && !baseRows.some((r) => r.node.id === parentId)) {
      const ups = ancestorIds(library.folders, parentId);
      if (!ups.includes(focusId)) treeFocus.set(libraryId, null);
      expanded.add(ups);
    }
    if (!sections.open.folders) sections.toggle('folders');
    if (parentId) expanded.add([parentId]);
    edits.startCreate(parentId);
    void tick().then(() => scrollToId(NEW_ID));
  }
  /** Ctrl+Shift+N: inside the folder you're looking at, else at the top. */
  function newFolderHere() {
    startCreate(scopeId && library.folders.has(scopeId) ? scopeId : null);
  }

  // ── selecting ──
  /** Tabbing into the tree puts the cursor on the open folder (or the first row) so focus is visible. */
  function focusTree(e: FocusEvent) {
    if (cursorId || !baseRows.length || !(e.currentTarget as HTMLElement).matches(':focus-visible'))
      return;
    cursorId = baseRows.some((r) => r.node.id === scopeId) ? scopeId : baseRows[0].node.id;
  }
  function select(node: FolderNode) {
    cursorId = node.id;
    act.openFolder(node.id);
  }

  onMount(() =>
    registerTreeCommands({
      rows: () => baseRows,
      cursor: () => cursorId,
      setCursor: (id) => (cursorId = id),
      scrollToId,
      scrollWhenRefreshed,
      startRename: (id) => edits.startRename(id),
      newFolderHere,
      expandAll,
      collapseAll,
      toggleAll,
      filtering: () => filtering,
    }),
  );

  // ── menus ──
  function rowMenu(e: MouseEvent, node: FolderNode) {
    cursorId = node.id;
    openContextMenu(
      e,
      folderMenu(node, {
        newSub: () => startCreate(node.id),
        rename: () => edits.startRename(node.id),
        focusedId: focusId,
        focus: setFocus,
      }),
    );
  }
  const headerItems = (): MenuItem[] => [
    { label: 'New folder', edits: true, run: () => startCreate(null) },
    {
      label: 'New smart folder…',
      edits: true,
      run: () => ui.openDialog('smartFolderEdit', {}),
    },
    { separator: true },
    // `*` toggles: its hint goes on whichever of the two it would do now.
    {
      label: 'Expand all folders',
      command: allExpanded() ? undefined : 'sidebar.toggleAll',
      run: expandAll,
    },
    {
      label: 'Collapse all folders',
      command: allExpanded() ? 'sidebar.toggleAll' : undefined,
      run: collapseAll,
    },
    { label: 'Sort folders A to Z', edits: true, run: () => void act.sortFoldersAZ(null) },
    ...(focusId
      ? [{ separator: true }, { label: 'Show all folders', run: () => setFocus(null) }]
      : []),
  ];
  let menuBtn = $state<HTMLButtonElement | null>(null);

  const dnd = new FolderDnd({ roots: () => roots, readOnly: () => ro, tree: () => treeEl });

  const countOf = (id: string): number | undefined => {
    const c = library.counts?.folders[id];
    return c?.deep; // everything under it, so a folder of folders doesn't read as empty
  };
</script>

<Section
  id="folders"
  title="Folders"
  count={library.folders.size}
  oncontextmenu={(e) => openContextMenu(e, headerItems())}
>
  {#snippet actions()}
    <button
      class="sb-ib"
      aria-label="New folder"
      title={readOnlyTip() ?? 'New folder'}
      disabled={ro}
      onclick={() => startCreate(null)}><Plus size={14} /></button
    >
    <button
      class="sb-ib"
      bind:this={menuBtn}
      aria-label="Folder options"
      aria-haspopup="menu"
      title="More"
      onclick={() => menuBtn && openMenuBelow(menuBtn, headerItems())}
      ><Ellipsis size={14} /></button
    >
  {/snippet}

  <FolderFilter bind:query oncleared={filterCleared} />
  {#if focusId && !filtering}
    <button class="sb-row back" onclick={() => setFocus(null)}
      ><ChevronLeft size={13} />All folders</button
    >
  {/if}
  <div
    class="list"
    class:virtual
    hidden={filtering}
    role="tree"
    tabindex="0"
    aria-label="Folders"
    aria-activedescendant={cursorId ? `fr-${cursorId}` : undefined}
    bind:this={treeEl}
    style:height={virtual ? `${rows.length * ROW_H}px` : undefined}
    ondragleave={dnd.leave}
    onfocus={focusTree}
  >
    <div class="win" style:top={virtual ? `${start * ROW_H}px` : undefined}>
      {#each shown as row, i (row.node.id)}
        {@const node = row.node}
        {@const isNew = node.id === NEW_ID}
        {@const n = countOf(node.id)}
        {@const name = edits.nameOf(node)}
        {@const cut = tailStart(name)}
        <!-- Keys go through the command registry and the tree container holds focus (aria-activedescendant),
             so rows are neither key handlers nor tab stops. -->
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
        <div
          class="sb-row tree"
          class:open={row.open}
          class:sel={scopeId === node.id}
          class:anc={scopeId !== node.id && onPath.has(node.id)}
          class:top={row.depth === 0}
          class:cur={showCursor && cursorId === node.id && scopeId !== node.id}
          class:dz-inside={dnd.hover?.id === node.id && dnd.hover.zone === 'inside'}
          class:dz-before={dnd.hover?.id === node.id && dnd.hover.zone === 'before'}
          class:dz-after={dnd.hover?.id === node.id && dnd.hover.zone === 'after'}
          class:dragging={dnd.dragId === node.id}
          id="fr-{node.id}"
          role="treeitem"
          aria-selected={scopeId === node.id}
          aria-level={row.depth + 1}
          aria-expanded={row.hasChildren ? row.open : undefined}
          style:--d={row.depth}
          style:--b={levels[start + i] || undefined}
          title={isNew ? undefined : node.name}
          draggable={!ro && !isNew && edits.renamingId !== node.id}
          onclick={() => !isNew && select(node)}
          oncontextmenu={(e) => (isNew ? e.preventDefault() : rowMenu(e, node))}
          ondragstart={(e) => dnd.start(e, node)}
          ondragend={dnd.end}
          ondragover={(e) => !isNew && dnd.over(e, row)}
          ondrop={(e) => !isNew && dnd.drop(e, row)}
        >
          {#if row.hasChildren}
            <button
              class="sb-car"
              tabindex="-1"
              aria-label={row.open ? 'Collapse' : 'Expand'}
              onclick={(e) => (e.stopPropagation(), expanded.toggle(node.id))}
              ><ChevronRight size={12} /></button
            >
          {:else}
            <span class="sb-car"></span>
          {/if}
          <FolderGlyph color={node.iconColor} icon={node.icon} />
          {#if isNew && edits.inserting && !edits.inserting.saving}
            <InlineInput
              label="New folder name"
              placeholder="Folder name"
              oncommit={(v) => edits.commitCreate(v)}
              oncancel={() => (edits.creating = null)}
            />
          {:else if isNew}
            <span class="fn saving">{edits.inserting?.saving}</span>
          {:else if edits.renamingId === node.id}
            <InlineInput
              value={node.name}
              label="Folder name"
              oncommit={(v) => edits.commitRename(node.id, v)}
              oncancel={() => (edits.renamingId = null)}
            />
          {:else}
            <!-- A long name is cut in the middle, never at its end, so similar names stay apart. -->
            <span
              class="fn"
              class:split={cut < name.length}
              role="presentation"
              ondblclick={() => edits.startRename(node.id)}
              >{#if cut < name.length}<span class="fh">{name.slice(0, cut)}</span><span class="ft"
                  >{name.slice(cut)}</span
                >{:else}{name}{/if}</span
            >
            {#if node.hasPassword}<span class="lk" title="Locked with a password"
                ><Lock size={11} aria-label="Locked with a password" /></span
              >{/if}
            {#if n}<span class="sb-ct">{n.toLocaleString()}</span>{/if}
          {/if}
        </div>
      {/each}
    </div>
  </div>
  {#if !roots.length && !edits.inserting}
    <div class="sb-hint">No folders yet.{ro ? '' : ' Use + to make one.'}</div>
  {/if}
</Section>

<CurrentPill {rows} {path} {treeTop} {scrollTop} {viewH} {filtering} {scrollToId} />

<style>
  .list {
    outline: none;
  }
  .list.virtual {
    position: relative;
    overflow: hidden;
  }
  .list.virtual .win {
    position: absolute;
    left: 0;
    right: 0;
  }
  .saving {
    color: var(--mu);
  }
  .lk {
    display: inline-flex;
    flex: none;
    color: var(--fa);
    margin-left: 2px;
  }
  .back {
    height: 24px;
    gap: 5px;
    margin-bottom: 2px;
    color: var(--link);
    font-size: var(--fs-body);
  }
</style>
