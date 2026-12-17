<script lang="ts">
  // Finding versions over the library or one folder: run the scan, then go through what it
  // suggests and link or reject each one. It only suggests; nothing is linked until you say so,
  // and nothing is ever trashed. Each link or rejection is one History entry with Undo.
  import { untrack } from 'svelte';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import type { Item, VersionScanResult, VersionSuggestion } from '../../../shared/types';
  import { api } from '../../lib/api';
  import { canEdit, confirmBulk, errorText, readOnlyTip, undo } from '../../lib/edit';
  import { fileSize, plural, quoted } from '../../lib/format';
  import { library } from '../../lib/stores/library.svelte';
  import { ui } from '../../lib/stores/ui.svelte';
  import { view } from '../../lib/stores/view.svelte';
  import { jobs, jobText } from '../status/jobs.svelte';
  import Modal from './Modal.svelte';

  let { props: incoming }: { props: Record<string, unknown> } = $props();
  const args = untrack(() => incoming);

  const folderScope = $derived(view.scope.kind === 'folder' ? view.scope : null);
  const folderName = $derived.by(() => {
    const name = folderScope ? library.folder(folderScope.id)?.node.name : undefined;
    return name ? quoted(name) : 'this folder';
  });
  let where = $state<'library' | 'folder'>(
    untrack(() => (view.scope.kind === 'folder' ? 'folder' : 'library')),
  );
  let jobId = $state<string | null>(typeof args.jobId === 'string' ? args.jobId : null);
  let startError = $state<string | null>(null);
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
  const result = $derived(
    phase === 'results' ? (job?.result as VersionScanResult | undefined) : undefined,
  );

  /** What happened to each suggestion here: linked or rejected, and the History entry to undo. */
  let done = $state<Record<string, { what: 'linked' | 'rejected'; groupId: string | null }>>({});
  let busy = $state(false);
  let limit = $state(30);
  let items = $state<Record<string, Item>>({});

  const open = $derived((result?.suggestions ?? []).filter((x) => !done[x.key]));
  const sure = $derived(open.filter((x) => x.sure));
  const shown = $derived((result?.suggestions ?? []).slice(0, limit));
  const blocked = $derived(readOnlyTip() ?? null);

  // The rows on screen need their items (pictures, sizes, folders).
  $effect(() => {
    const want = shown.flatMap((x) => x.itemIds).filter((id) => !untrack(() => items[id]));
    if (!want.length) return;
    void api.getItems(want).then((list) => {
      const next = { ...untrack(() => items) };
      for (const it of list) next[it.id] = it;
      items = next;
    });
  });

  async function start() {
    startError = null;
    try {
      const scope =
        where === 'folder' && folderScope
          ? ({ kind: 'folder', id: folderScope.id, includeSubfolders: true } as const)
          : undefined;
      jobId = (await api.suggestVersions({ scope })).jobId;
      done = {};
      limit = 30;
    } catch (e) {
      startError = errorText(e);
    }
  }

  /** Link or reject suggestions; several linked at once are one History entry. */
  async function settle(list: VersionSuggestion[], what: 'linked' | 'rejected') {
    if (busy || !list.length || !canEdit()) return;
    const count = list.reduce((n, x) => n + x.itemIds.length, 0);
    if (
      list.length > 1 &&
      !(await confirmBulk(count, {
        what: `link ${plural(list.length, 'group')} of versions (${plural(count, 'item')}; each stays in its folders)`,
      }))
    )
      return;
    busy = true;
    try {
      const r =
        what === 'linked'
          ? await api.linkVersions(list.map((x) => [...x.itemIds])) // plain arrays for IPC
          : await api.rejectVersions([...list[0]!.itemIds]);
      const next = { ...done };
      for (const x of list) next[x.key] = { what, groupId: r.groupId };
      done = next;
    } catch (e) {
      ui.toast(errorText(e), { kind: 'error' });
    } finally {
      busy = false;
    }
  }

  async function undoOne(key: string) {
    const groupId = done[key]?.groupId;
    if (!groupId || !(await undo(groupId))) return;
    const next = { ...done };
    for (const k of Object.keys(next)) if (next[k]!.groupId === groupId) delete next[k];
    done = next;
  }

  const firstFolder = (it: Item | undefined) =>
    it?.folders.map((f) => library.folder(f)?.node.name).find(Boolean) ?? 'In no folder';
  /** For a look-alike: how alike its closest pair is. */
  const alike = (x: VersionSuggestion) => {
    const best = x.links.find((l) => l.reason === 'picture');
    return best ? `${Math.round(best.score * 100)}% alike` : '';
  };
  const pct = $derived(
    job && job.total > 0 ? Math.min(100, Math.round((job.done / job.total) * 100)) : null,
  );
</script>

<Modal
  title="Find versions"
  subtitle={phase === 'options'
    ? 'Copies of the same artwork: other sizes, crops, other photos.'
    : undefined}
  width={phase === 'results' ? 920 : 560}
>
  {#if phase === 'options'}
    <div class="dg-field" role="radiogroup" aria-label="Where to look">
      <span class="dg-label">Look for versions of</span>
      <label class="dg-check"
        ><input type="radio" name="where" value="library" bind:group={where} /><span
          >Everything in the library</span
        ></label
      >
      {#if folderScope}
        <label class="dg-check"
          ><input type="radio" name="where" value="folder" bind:group={where} /><span
            >What is in {folderName}, matched anywhere in the library</span
          ></label
        >
      {/if}
    </div>
    <p class="dg-hint" style="margin-top:12px">
      Nothing is linked or moved until you say so. Copies of the same picture are found quickly;
      with picture search on, crops and other photos are found too, and you check those.
    </p>
    {#if startError}<p class="dg-err">{startError}</p>{/if}
    {#if job?.state === 'failed'}<p class="dg-err">The search failed. {job.error ?? ''}</p>{/if}
  {:else if phase === 'scanning'}
    <div class="scan">
      <div class="dg-row">
        <LoaderCircle size={15} class="dg-spin" /><span>{job ? jobText(job) : 'Starting…'}</span>
      </div>
      <div class="dg-prog" class:indet={pct === null}>
        <i style:width={pct === null ? undefined : `${pct}%`}></i>
      </div>
      <p class="dg-hint">You can close this and keep working. You’ll hear when it’s done.</p>
    </div>
  {:else if !result?.suggestions.length}
    <div class="dg-empty"><CircleCheck size={28} style="color:var(--ok)" />No versions found.</div>
  {:else}
    <div class="bar">
      <span class="sum">{plural(open.length, 'suggestion')} left</span>
      <span class="grow"></span>
      {#if sure.length}
        <button
          class="dg-btn sm"
          disabled={!!blocked || busy}
          title={blocked ?? 'Copies of the same picture, each linked as its own group'}
          onclick={() => settle(sure, 'linked')}
          >Link all {plural(sure.length, 'same-picture match', 'same-picture matches')}</button
        >
      {/if}
    </div>
    <div class="list">
      {#each shown as x (x.key)}
        {@const d = done[x.key]}
        {#if d}
          <div class="done">
            <span>{d.what === 'linked' ? 'Linked as versions.' : 'Marked as not versions.'}</span>
            {#if d.groupId}<button class="dg-link" onclick={() => undoOne(x.key)}>Undo</button>{/if}
          </div>
        {:else}
          <section class="sug">
            <header>
              <span class="dg-badge" class:warn={x.confidence === 'check'}
                >{x.confidence === 'high' ? 'Same picture' : 'Check: looks alike'}</span
              >
              {#if x.confidence === 'check'}<span class="why">{alike(x)}</span>{/if}
              {#if x.joins.length}<span class="why"
                  >· joins {plural(x.joins.length, 'existing group')}</span
                >{/if}
            </header>
            <div class="row">
              {#each x.itemIds as id (id)}
                {@const it = items[id]}
                <div class="m">
                  <div class="th">
                    {#if it}<img src={it.thumbUrl} alt="" loading="lazy" />{/if}
                  </div>
                  <div class="nm" title={it ? `${it.name}.${it.ext}` : id}>{it?.name ?? ''}</div>
                  <div class="meta">
                    {#if it?.width && it.height}{it.width} × {it.height} ·
                    {/if}{it ? fileSize(it.size) : ''}
                  </div>
                  <div class="meta" title={firstFolder(it)}>{firstFolder(it)}</div>
                </div>
              {/each}
            </div>
            <footer>
              <span class="grow"></span>
              <button
                class="dg-btn sm ghost"
                disabled={!!blocked || busy}
                title={blocked ?? 'They won’t be suggested together again'}
                onclick={() => settle([x], 'rejected')}>Not versions</button
              >
              <button
                class="dg-btn sm pri"
                disabled={!!blocked || busy}
                title={blocked ?? undefined}
                onclick={() => settle([x], 'linked')}>Link</button
              >
            </footer>
          </section>
        {/if}
      {/each}
      {#if (result?.suggestions.length ?? 0) > limit}
        <button class="dg-btn" onclick={() => (limit += 30)}>Show more</button>
      {/if}
    </div>
    {#if !result.pictureSearch}<p class="dg-hint">
        Only copies of the same picture were looked for. Turn on picture search in Settings to also
        find crops and other photos.
      </p>{:else if result.picturesNotRead}<p class="dg-hint">
        Picture search hasn’t read {plural(result.picturesNotRead, 'picture')} yet, so those were only
        compared as the same picture.
      </p>{/if}
  {/if}

  {#snippet footer()}
    {#if phase === 'options'}
      <span class="dg-sp"></span>
      <button class="dg-btn" onclick={() => ui.closeDialog()}>Cancel</button>
      <button class="dg-btn pri" onclick={start}>Find versions</button>
    {:else if phase === 'scanning'}
      <span class="dg-sp"></span>
      <button
        class="dg-btn"
        onclick={() => {
          if (jobId) void api.cancelJob(jobId).catch(() => undefined);
          jobId = null;
        }}>Stop</button
      >
      <button class="dg-btn" onclick={() => ui.closeDialog()}>Keep working</button>
    {:else}
      <button class="dg-btn" onclick={() => (jobId = null)}>New search</button>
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
  .bar {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 10px;
    font-size: var(--fs-body);
  }
  .grow {
    flex: 1;
  }
  .sum {
    color: var(--mu);
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .sug {
    border: 1px solid var(--line);
    border-radius: 10px;
    content-visibility: auto;
    contain-intrinsic-size: auto 240px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 12px 0;
    font-size: var(--fs-body);
  }
  .why {
    color: var(--fa);
  }
  .row {
    display: flex;
    gap: 10px;
    padding: 10px 12px;
    overflow-x: auto;
  }
  .m {
    flex: 0 0 150px;
    width: 150px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .th {
    height: 110px;
    border-radius: var(--radius);
    background: var(--thumb-bg);
    overflow: hidden;
    display: grid;
    place-items: center;
  }
  .th img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  .nm {
    font-size: var(--fs-body);
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    font-size: var(--fs-small);
    color: var(--fa);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
  }
  footer {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-top: 1px solid var(--line);
  }
  .done {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px dashed var(--line);
    font-size: var(--fs-body-lg);
    color: var(--mu);
  }
</style>
