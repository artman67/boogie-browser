<script lang="ts">
  // The duplicate finder. Three steps in one dialog: choose what to look for, watch the scan,
  // then go through the groups and merge (each merge can be undone).
  import { untrack } from 'svelte';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import { api } from '../../lib/api';
  import { library } from '../../lib/stores/library.svelte';
  import { ui } from '../../lib/stores/ui.svelte';
  import { view } from '../../lib/stores/view.svelte';
  import type { DupeScanOptions, DuplicateGroup } from '../../../shared/types';
  import { jobs, jobText } from '../status/jobs.svelte';
  import { actionableGroups, groupsWith, STRICTNESS } from './dupes';
  import DupeOptions, { type DupeChoice } from './DupeOptions.svelte';
  import DupeResults from './DupeResults.svelte';
  import { errorText } from '../../lib/edit';
  import Modal from './Modal.svelte';

  let { props: incoming }: { props: Record<string, unknown> } = $props();
  // Read once: Dialogs.svelte mounts a fresh component for every openDialog call.
  const args = untrack(() => incoming);

  const libraryId = $derived(library.state?.ref.id ?? '');
  const limitIds = Array.isArray(args.ids) ? (args.ids as string[]) : null;
  const folderScope = $derived(view.scope.kind === 'folder' ? view.scope : null);

  let choice = $state<DupeChoice>({
    mode: 'exact',
    threshold: STRICTNESS.initial,
    where: limitIds?.length ? 'selected' : 'library',
    pickedOthers: [],
  });
  let startError = $state<string | null>(null);
  let starting = $state(false);

  let jobId = $state<string | null>(typeof args.jobId === 'string' ? args.jobId : null);
  const job = $derived(jobs.byId(jobId));
  const phase = $derived<'options' | 'scanning' | 'results'>(
    !jobId
      ? 'options'
      : !job || job.state === 'running'
        ? 'scanning'
        : job.state === 'done'
          ? 'results'
          : 'options',
  );
  const wasFiltered = $derived(!!limitIds?.length && choice.where === 'selected');

  const groups = $derived.by(() => {
    if (phase !== 'results' || !Array.isArray(job?.result)) return [] as DuplicateGroup[];
    const g = actionableGroups(job.result as DuplicateGroup[], libraryId);
    return wasFiltered ? groupsWith(g, limitIds ?? [], libraryId) : g;
  });

  async function start() {
    if (starting) return;
    starting = true;
    startError = null;
    try {
      const { mode, threshold, where, pickedOthers } = choice;
      const opts: DupeScanOptions = { mode };
      // 'selected' scans the whole library, then keeps groups that involve the selection.
      if (where === 'folder' && folderScope)
        opts.scope = {
          kind: 'folder',
          id: folderScope.id,
          includeSubfolders: folderScope.includeSubfolders,
        };
      if (mode === 'similar') opts.threshold = threshold;
      if (pickedOthers.length) opts.otherLibraries = [...pickedOthers];
      const r = await api.findDuplicates(opts);
      jobId = r.jobId;
    } catch (e) {
      startError = errorText(e);
    } finally {
      starting = false;
    }
  }

  function stop() {
    if (jobId) void api.cancelJob(jobId).catch(() => undefined);
    jobId = null;
  }

  function again() {
    jobId = null;
    startError = null;
  }

  const pct = $derived(
    job && job.total > 0 ? Math.min(100, Math.round((job.done / job.total) * 100)) : null,
  );
</script>

<Modal
  title="Find duplicates"
  subtitle={phase === 'options'
    ? 'Look for copies of the same picture, even under different names.'
    : undefined}
  width={phase === 'results' ? 920 : 560}
>
  {#if phase === 'options'}
    <DupeOptions bind:choice {limitIds} folderId={folderScope?.id ?? null} />
    {#if startError}<p class="dg-err" style="margin-top:12px">{startError}</p>{/if}
    {#if job && (job.state === 'failed' || job.state === 'cancelled')}
      <p class="dg-err" style="margin-top:12px">
        {job.state === 'failed'
          ? `The search failed. ${job.error ?? ''}`
          : 'The search was cancelled.'}
      </p>
    {/if}
  {:else if phase === 'scanning'}
    <div class="scan">
      <div class="dg-row">
        <LoaderCircle size={15} class="dg-spin" /><span>{job ? jobText(job) : 'Starting…'}</span>
      </div>
      <div class="dg-prog" class:indet={pct === null}>
        <i style:width={pct === null ? undefined : `${pct}%`}></i>
      </div>
      <p class="dg-hint">
        You can close this and keep working. The finder will tell you when it’s done.
      </p>
    </div>
  {:else}
    {#key jobId}
      <DupeResults {groups} {libraryId} {wasFiltered} />
    {/key}
  {/if}

  {#snippet footer()}
    {#if phase === 'options'}
      <span class="dg-sp"></span>
      <button class="dg-btn" onclick={() => ui.closeDialog()}>Cancel</button>
      <button class="dg-btn pri" disabled={starting} onclick={start}
        >{#if starting}<LoaderCircle size={14} class="dg-spin" />{/if}Find duplicates</button
      >
    {:else if phase === 'scanning'}
      <span class="dg-sp"></span>
      <button class="dg-btn" onclick={stop}>Stop</button>
      <button class="dg-btn" onclick={() => ui.closeDialog()}>Keep working</button>
    {:else}
      <button class="dg-btn" onclick={again}>New search</button>
      <span class="dg-sp"></span>
      <button class="dg-btn pri" onclick={() => ui.closeDialog()}>Done</button>
    {/if}
  {/snippet}
</Modal>

<style>
  .scan {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 0 4px;
    font-size: 13px;
  }
</style>
