<script lang="ts">
  // One artwork's versions side by side (size, file size, folders), the best one marked, and what
  // may be more versions of it. Each version stays in its own folders; nothing here trashes anything.
  import { untrack } from 'svelte';
  import Crown from '@lucide/svelte/icons/crown';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import type { Item, VersionGroupInfo, VersionMatches } from '../../../shared/types';
  import { api } from '../../lib/api';
  import { errorText, readOnlyTip } from '../../lib/edit';
  import { fileSize, plural } from '../../lib/format';
  import { library } from '../../lib/stores/library.svelte';
  import { selection } from '../../lib/stores/selection.svelte';
  import { ui } from '../../lib/stores/ui.svelte';
  import { linkVersions, rejectVersions, setBestVersion, unlinkVersions } from '../../lib/versions';
  import { compare } from '../grid/actions';
  import Modal from './Modal.svelte';

  let { props }: { props: Record<string, unknown> } = $props();
  const id = untrack(() => String(props.id ?? ''));

  let group = $state<VersionGroupInfo | null>(null);
  let members = $state<Item[]>([]);
  let matches = $state<VersionMatches | null>(null);
  let found = $state<Item[]>([]);
  let error = $state<string | null>(null);
  let busy = $state(false);

  const blocked = $derived(readOnlyTip() ?? null);
  const bestId = $derived(group?.bestId ?? null);
  // Items picked in the grid that aren't versions of this one yet.
  const picked = $derived(selection.ids.filter((x) => !members.some((m) => m.id === x)));

  async function load() {
    try {
      // Plain arrays only: the app's IPC can't send the reactive copies $state makes.
      const g = await api.getVersionGroup(id);
      group = g;
      members = await api.getItems(g ? [...g.itemIds] : [id]);
    } catch (e) {
      error = errorText(e);
    }
  }

  async function look() {
    try {
      matches = await api.findVersions(id);
      found = await api.getItems(matches.candidates.map((c) => c.id));
    } catch (e) {
      error = errorText(e);
    }
  }

  void load().then(look);

  /** Run an action, then show the group as it is now. */
  async function act(run: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    try {
      await run();
      await load();
      await look();
    } finally {
      busy = false;
    }
  }

  const reason = (cid: string) => {
    const c = matches?.candidates.find((x) => x.id === cid);
    if (!c) return '';
    return c.reason === 'fingerprint'
      ? 'Same picture'
      : `Looks alike, ${Math.round(c.score * 100)}%`;
  };
  const folderNames = (it: Item) =>
    it.folders.map((f) => library.folder(f)?.node.name).filter((n): n is string => !!n);
  const note = $derived.by(() => {
    if (!matches) return '';
    if (!matches.pictureSearch)
      return 'Only copies of the same picture were looked for. Turn on picture search in Settings to also find crops and other photos.';
    if (matches.picturesNotRead)
      return `Picture search hasn’t read ${plural(matches.picturesNotRead, 'picture')} yet.`;
    return '';
  });
</script>

{#snippet card(it: Item, extra: string)}
  <div class="th"><img src={it.thumbUrl} alt="" loading="lazy" /></div>
  <div class="nm" title="{it.name}.{it.ext}">{it.name}</div>
  <div class="meta">
    {#if it.width && it.height}{it.width} × {it.height} ·
    {/if}{fileSize(it.size)} · {it.ext.toUpperCase()}
  </div>
  {#if extra}<div class="meta why">{extra}</div>{/if}
  <div class="chips">
    {#each folderNames(it).slice(0, 3) as f (f)}<span class="dg-chip fold" title={f}>{f}</span
      >{/each}
    {#if !it.folders.length}<span class="none">In no folder</span>{/if}
  </div>
{/snippet}

<Modal
  title="Versions"
  subtitle="Copies of one artwork. Each stays in its own folders."
  width={920}
>
  {#if error}<p class="dg-err">{error}</p>{/if}
  <div class="row" aria-label="Versions">
    {#each members as it (it.id)}
      {@const best = it.id === bestId}
      <div class="m" class:best>
        {@render card(it, '')}
        <div class="acts">
          {#if best}
            <span class="tag"><Crown size={12} />Best</span>
          {:else if group}
            <button
              class="dg-btn sm"
              disabled={!!blocked || busy}
              title={blocked ?? 'The one you prefer, whatever its size'}
              onclick={() => act(() => setBestVersion(it.id))}>Make best</button
            >
          {/if}
          {#if group}
            <button
              class="dg-btn sm ghost"
              disabled={!!blocked || busy}
              title={blocked ?? 'It stays in the library, just not linked'}
              onclick={() => act(() => unlinkVersions([it.id]))}>Unlink</button
            >
          {/if}
        </div>
      </div>
    {/each}
  </div>
  {#if !group && members.length}<p class="dg-hint">Not linked to other versions yet.</p>{/if}
  {#if group?.trashedIds.length}<p class="dg-hint">
      {plural(group.trashedIds.length, 'more version')} in the trash, still linked.
    </p>{/if}

  <section class="dg-section">
    <h3>Possible versions</h3>
    {#if !matches}
      <div class="dg-row"><LoaderCircle size={14} class="dg-spin" /><span>Looking…</span></div>
    {:else if !found.length}
      <p class="dg-hint">None found.</p>
    {:else}
      <div class="row">
        {#each found as it (it.id)}
          <div class="m">
            {@render card(it, reason(it.id))}
            <div class="acts">
              <button
                class="dg-btn sm pri"
                disabled={!!blocked || busy}
                title={blocked ?? undefined}
                onclick={() => act(() => linkVersions([id, it.id]))}>Link</button
              >
              <button
                class="dg-btn sm ghost"
                disabled={!!blocked || busy}
                title={blocked ?? 'It won’t be suggested for this one again'}
                onclick={() => act(() => rejectVersions([id, it.id]))}>Not a version</button
              >
            </div>
          </div>
        {/each}
      </div>
    {/if}
    {#if note}<p class="dg-hint">{note}</p>{/if}
  </section>

  {#snippet footer()}
    {#if picked.length}
      <button
        class="dg-btn"
        disabled={!!blocked || busy}
        title={blocked ?? 'Link the items selected in the grid as versions of this one'}
        onclick={() => act(() => linkVersions([id, ...picked]))}
        >Link {plural(picked.length, 'selected item')}</button
      >
    {/if}
    <span class="dg-sp"></span>
    {#if members.length >= 2}
      <button
        class="dg-btn"
        onclick={() => {
          ui.closeDialog();
          compare(members.slice(0, 4).map((m) => m.id));
        }}>Compare pictures</button
      >
    {/if}
    <button class="dg-btn pri" onclick={() => ui.closeDialog()}>Done</button>
  {/snippet}
</Modal>

<style>
  .row {
    display: flex;
    gap: 10px;
    padding: 2px 0 10px;
    overflow-x: auto;
  }
  .m {
    flex: 0 0 180px;
    width: 180px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 6px;
    border-radius: 8px;
    border: 1px solid var(--line);
    min-width: 0;
  }
  .m.best {
    border-color: color-mix(in srgb, var(--star) 60%, transparent);
  }
  .th {
    height: 130px;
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
    font-size: var(--fs-body-lg);
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    margin-top: 3px;
  }
  .meta {
    font-size: var(--fs-small);
    color: var(--fa);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
  }
  .why {
    color: var(--mu);
  }
  .chips {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
    margin-top: 2px;
    min-height: 19px;
  }
  .chips .dg-chip {
    height: 19px;
    font-size: 11px;
    padding: 0 6px;
    line-height: 17px;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
    border-style: dashed;
    color: var(--mu);
  }
  .none {
    font-size: 11px;
    color: var(--fa);
  }
  .acts {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: auto;
    padding-top: 6px;
  }
  .tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: var(--fs-body);
    font-weight: 600;
    color: var(--star);
  }
</style>
