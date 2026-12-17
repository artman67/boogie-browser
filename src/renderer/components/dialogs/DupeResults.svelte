<script lang="ts">
  // The duplicate finder's last step: go through the groups, pick a keeper, merge one group or
  // every exact group at once, and undo. Mounted fresh for every scan.
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import { api } from '../../lib/api';
  import { fileSize, plural } from '../../lib/format';
  import { library } from '../../lib/stores/library.svelte';
  import { ui } from '../../lib/stores/ui.svelte';
  import type { DuplicateGroup } from '../../../shared/types';
  import { keeperOf, removable, summaryLine, totals } from './dupes';
  import DupeGroup from './DupeGroup.svelte';
  import InlineConfirm from './InlineConfirm.svelte';
  import { errorText, readOnlyTip, undo } from '../../lib/edit';

  let {
    groups,
    libraryId,
    wasFiltered,
  }: {
    groups: DuplicateGroup[];
    libraryId: string;
    /** Only groups with the selected items are shown. */
    wasFiltered: boolean;
  } = $props();

  let keepers = $state<Record<string, string>>({});
  let hidden = $state<string[]>([]);
  let showHidden = $state(false);
  let merged = $state<Record<string, { keptName: string; count: number; groupId: string | null }>>(
    {},
  );
  let merging = $state<string | null>(null);
  let limit = $state(40);
  let confirmAll = $state(false);
  /** How many groups "Merge all" is merging right now. */
  let bulk = $state<number | null>(null);

  const keeperFor = (g: DuplicateGroup) => keeperOf(g, keepers[g.key], libraryId);
  // Merged groups stay in the list as a one-line "Merged. Undo"; only groups still open count in the totals.
  const shown = $derived(groups.filter((g) => showHidden || !hidden.includes(g.key)));
  const live = $derived(groups.filter((g) => !merged[g.key] && !hidden.includes(g.key)));
  const sums = $derived(totals(live, keeperFor, libraryId));
  const exactLive = $derived(
    live.filter((g) => g.kind === 'exact' && removable(g, keeperFor(g), libraryId).length > 0),
  );
  const exactSums = $derived(totals(exactLive, keeperFor, libraryId));
  const blocked = $derived(
    library.readOnly ? (readOnlyTip() ?? null) : bulk ? 'Merging is running' : null,
  );

  /** Undo a merge (one group, or all of "Merge all": they share one history entry). */
  async function undoMerge(groupId: string, keys: string[]) {
    if (
      !(await undo(groupId, keys.length > 1 ? `Merged ${plural(keys.length, 'group')}` : undefined))
    )
      return;
    const rest = { ...merged };
    for (const k of keys) delete rest[k];
    merged = rest;
  }

  function undoOne(key: string) {
    const id = merged[key]?.groupId;
    if (!id) return;
    // Groups merged together by "Merge all" come back together.
    void undoMerge(
      id,
      Object.keys(merged).filter((k) => merged[k].groupId === id),
    );
  }

  async function mergeOne(g: DuplicateGroup) {
    if (blocked || merging) return;
    const keeper = keeperFor(g);
    const gone = removable(g, keeper, libraryId);
    if (!gone.length) return;
    merging = g.key;
    try {
      const res = await api.mergeDuplicates({ keeperId: keeper, otherIds: gone.map((m) => m.id) });
      if (res.warning) ui.toast(res.warning, { kind: 'warn' });
      const keptName = g.members.find((m) => m.id === keeper)?.name ?? 'the kept item';
      merged = { ...merged, [g.key]: { keptName, count: gone.length, groupId: res.groupId } };
      ui.toast(`Merged ${plural(gone.length + 1, 'copy', 'copies')} into one`, {
        kind: 'ok',
        action: res.groupId ? { label: 'Undo', run: () => undoOne(g.key) } : undefined,
      });
    } catch (e) {
      ui.toast(errorText(e), { kind: 'error' });
    } finally {
      merging = null;
    }
  }

  /** One call and one history entry for every group, so a single Undo brings them all back. */
  async function mergeAll() {
    const todo = exactLive;
    confirmAll = false;
    if (!todo.length || blocked) return;
    bulk = todo.length;
    const plans = todo.map((g) => {
      const keeper = keeperFor(g);
      return { g, keeper, gone: removable(g, keeper, libraryId) };
    });
    try {
      const res = await api.mergeDuplicates(
        plans.map((p) => ({ keeperId: p.keeper, otherIds: p.gone.map((m) => m.id) })),
      );
      if (res.warning) ui.toast(res.warning, { kind: 'warn' });
      const next = { ...merged };
      for (const p of plans)
        next[p.g.key] = {
          keptName: p.g.members.find((m) => m.id === p.keeper)?.name ?? 'the kept item',
          count: p.gone.length,
          groupId: res.groupId,
        };
      merged = next;
      const groupId = res.groupId;
      const keys = plans.map((p) => p.g.key);
      ui.toast(`Merged ${plural(plans.length, 'group')}`, {
        kind: 'ok',
        action: groupId
          ? { label: 'Undo all', run: () => void undoMerge(groupId, keys) }
          : undefined,
      });
    } catch (e) {
      ui.toast(errorText(e), { kind: 'error' });
    } finally {
      bulk = null;
    }
  }
</script>

{#if !groups.length}
  <div class="dg-empty">
    <CircleCheck size={28} style="color:var(--ok)" />{wasFiltered
      ? 'No other copies of the selected items were found.'
      : 'No duplicates found.'}
  </div>
{:else}
  <div class="bar">
    <span class="sum">{live.length ? summaryLine(sums) : 'Nothing left to merge'}</span>
    {#if hidden.length}
      <button class="dg-link" onclick={() => (showHidden = !showHidden)}
        >{showHidden ? 'Hide' : 'Show'} {hidden.length.toLocaleString()} hidden</button
      >
    {/if}
    <span class="grow"></span>
    {#if bulk}
      <span class="dg-row"
        ><LoaderCircle size={14} class="dg-spin" />Merging {plural(bulk, 'group')}…</span
      >
    {:else if exactLive.length}
      <button
        class="dg-btn sm"
        disabled={!!blocked}
        title={blocked ?? undefined}
        onclick={() => (confirmAll = true)}>Merge all exact groups</button
      >
    {/if}
  </div>
  {#if confirmAll}
    <InlineConfirm
      title="Merge {plural(exactLive.length, 'group')} of exact copies?"
      confirmLabel="Merge {plural(exactLive.length, 'group')}"
      onconfirm={mergeAll}
      oncancel={() => (confirmAll = false)}
    >
      Each group keeps the item marked “Keep” and moves {plural(
        exactSums.extraCopies,
        'extra copy',
        'extra copies',
      )} to the trash, {fileSize(exactSums.bytes)} in all. Every merge can be undone.
    </InlineConfirm>
  {/if}

  <div class="groups">
    {#each shown.slice(0, limit) as g, i (g.key)}
      <DupeGroup
        group={g}
        n={i + 1}
        keeperId={keeperFor(g)}
        {libraryId}
        merged={merged[g.key] ?? null}
        merging={merging === g.key}
        {blocked}
        onkeeper={(id) => (keepers = { ...keepers, [g.key]: id })}
        onmerge={() => mergeOne(g)}
        onhide={() => (hidden = [...hidden, g.key])}
        onundo={() => undoOne(g.key)}
      />
    {/each}
    {#if shown.length > limit}
      <button class="dg-btn more" onclick={() => (limit += 60)}
        >Show {Math.min(60, shown.length - limit).toLocaleString()} more of {(
          shown.length - limit
        ).toLocaleString()} left</button
      >
    {/if}
    {#if !live.length}<div class="dg-empty">
        <CircleCheck size={28} style="color:var(--ok)" />All done. Nothing left to review.
      </div>{/if}
  </div>
{/if}

<style>
  .bar {
    position: sticky;
    top: -4px;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 8px 0;
    margin-bottom: 6px;
    background: var(--panel);
    font-size: var(--fs-body-lg);
  }
  .sum {
    font-weight: 600;
  }
  .grow {
    flex: 1;
  }
  .groups {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .more {
    align-self: center;
  }
</style>
