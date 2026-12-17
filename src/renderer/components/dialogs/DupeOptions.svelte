<script lang="ts" module>
  export interface DupeChoice {
    mode: 'exact' | 'similar';
    threshold: number;
    where: 'library' | 'folder' | 'selected';
    /** Paths of other libraries to compare with. */
    pickedOthers: string[];
  }
</script>

<script lang="ts">
  // The duplicate finder's first step: what to look for and where.
  import { plural, quoted } from '../../lib/format';
  import { library } from '../../lib/stores/library.svelte';
  import { STRICTNESS, strictnessLabel } from './dupes';

  let {
    choice = $bindable(),
    limitIds,
    folderId,
  }: {
    choice: DupeChoice;
    /** The selected items the finder was opened for, if any. */
    limitIds: string[] | null;
    /** The folder open in the grid, if any. */
    folderId: string | null;
  } = $props();

  const folderLabel = $derived.by(() => {
    const name = folderId ? library.folder(folderId)?.node.name : undefined;
    return name ? quoted(name) : 'this folder';
  });
  const others = $derived(
    library.known.filter((k) => k.path !== library.state?.ref.path && k.exists),
  );
</script>

<div class="dg-field" role="radiogroup" aria-label="What to look for">
  <span class="dg-label">Look for</span>
  <label class="card" class:on={choice.mode === 'exact'}>
    <input type="radio" name="mode" value="exact" bind:group={choice.mode} />
    <span
      ><b>Exact copies</b><span class="dg-sub"
        >The same file content, whatever the name. Fast and safe.</span
      ></span
    >
  </label>
  <label class="card" class:on={choice.mode === 'similar'}>
    <input type="radio" name="mode" value="similar" bind:group={choice.mode} />
    <span
      ><b>Similar images</b><span class="dg-sub"
        >The same picture at another size or quality. Slower.</span
      ></span
    >
  </label>
</div>

{#if choice.mode === 'similar'}
  <div class="dg-field">
    <label class="dg-label" for="strict">Strictness</label>
    <input
      id="strict"
      class="dg-range"
      type="range"
      min={STRICTNESS.min}
      max={STRICTNESS.max}
      step="1"
      bind:value={choice.threshold}
    />
    <div class="scale"><span>Stricter</span><span>Looser</span></div>
    <p class="dg-hint">{strictnessLabel(choice.threshold)}</p>
  </div>
{/if}

<div class="dg-field" role="radiogroup" aria-label="Where to look">
  <span class="dg-label">Where</span>
  {#if limitIds?.length}
    <label class="dg-check"
      ><input type="radio" name="where" value="selected" bind:group={choice.where} /><span
        >Copies of the {plural(limitIds.length, 'selected item')}<span class="dg-sub"
          >Searches the whole library</span
        ></span
      ></label
    >
  {/if}
  <label class="dg-check"
    ><input type="radio" name="where" value="library" bind:group={choice.where} /><span
      >This library</span
    ></label
  >
  <label class="dg-check" class:off={!folderId}>
    <input
      type="radio"
      name="where"
      value="folder"
      bind:group={choice.where}
      disabled={!folderId}
    />
    <span
      >{folderId ? `Only ${folderLabel}` : 'Only the current folder'}{#if !folderId}<span
          class="dg-sub">Open a folder first</span
        >{/if}</span
    >
  </label>
</div>

{#if others.length}
  <div class="dg-field">
    <span class="dg-label">Also compare with other libraries</span>
    {#each others as k (k.path)}
      <label class="dg-check">
        <input type="checkbox" value={k.path} bind:group={choice.pickedOthers} />
        <span>{k.name}<span class="dg-sub">Opened read-only, nothing in it is changed</span></span>
      </label>
    {/each}
  </div>
{/if}

<style>
  .card {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 9px;
    border: 1px solid var(--line);
    cursor: pointer;
    font-size: var(--fs-body-lg);
    transition: background 100ms ease-out;
  }
  .card:hover {
    background: var(--hov);
  }
  .card.on {
    border-color: color-mix(in srgb, var(--bl) 60%, transparent);
    background: color-mix(in srgb, var(--bl) 7%, transparent);
  }
  .card input {
    margin: 2px 0 0;
    accent-color: var(--bl);
  }
  .card b {
    font-weight: 600;
    display: block;
  }
  .card .dg-sub {
    display: block;
    color: var(--fa);
    margin-top: 1px;
  }
  .scale {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--fa);
  }
</style>
