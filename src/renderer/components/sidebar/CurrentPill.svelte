<script lang="ts">
  // The pill back to the current folder, shown while its row is scrolled out of view (or hidden
  // under a closed parent). Clicking it opens the parents and scrolls the row to the middle.
  import { tick } from 'svelte';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import { library } from '../../lib/stores/library.svelte';
  import type { FolderNode } from '../../../shared/types';
  import { expanded } from './expanded.svelte';
  import { sections } from './sections.svelte';
  import { ROW_H, ancestorIds, type Row } from './tree';

  let {
    rows,
    path,
    treeTop,
    scrollTop,
    viewH,
    filtering,
    scrollToId,
  }: {
    rows: Row<FolderNode>[];
    /** The current folder's parents, then the current folder (empty outside a folder). */
    path: string[];
    /** Where the tree starts inside the sidebar's scroller. */
    treeTop: number;
    scrollTop: number;
    viewH: number;
    filtering: boolean;
    scrollToId: (id: string, center: boolean) => void;
  } = $props();

  const scopeId = $derived(path.at(-1) ?? null);

  const pill = $derived.by(() => {
    if (!scopeId || filtering || !sections.open.folders || !viewH) return null;
    let i = rows.findIndex((r) => r.node.id === scopeId);
    let inside = false; // under a closed parent: aim at that parent
    if (i < 0) {
      for (let k = path.length - 2; k >= 0 && i < 0; k--)
        i = rows.findIndex((r) => r.node.id === path[k]);
      if (i < 0) return null; // outside the focused branch
      inside = true;
    }
    const top = treeTop + i * ROW_H;
    const up = top < scrollTop;
    if (!inside && !up && top + ROW_H <= scrollTop + viewH) return null;
    return { up, name: library.folder(scopeId)?.node.name ?? '' };
  });

  function backToHere() {
    if (!scopeId) return;
    expanded.add(ancestorIds(library.folders, scopeId));
    const id = scopeId;
    void tick().then(() => scrollToId(id, true));
  }
</script>

{#if pill}
  <button class="pill" class:up={pill.up} onclick={backToHere} title="Show the current folder"
    >{#if pill.up}<ArrowUp size={12} />{:else}<ArrowDown size={12} />{/if}<span>{pill.name}</span
    ></button
  >
{/if}

<style>
  /* Floats over the sidebar's scroll area: its containing block is .sb-body, not the scroller,
     so it neither scrolls nor gets clipped. */
  .pill {
    position: absolute;
    left: 50%;
    bottom: 10px;
    z-index: 3;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 4px;
    max-width: calc(100% - 40px);
    height: 24px;
    padding: 0 11px 0 9px;
    border-radius: 99px;
    background: var(--bl);
    color: white;
    font-size: var(--fs-body);
    font-weight: 500;
    white-space: nowrap;
  }
  .pill.up {
    bottom: auto;
    top: 10px;
  }
  .pill :global(svg) {
    flex: none;
  }
  .pill span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
