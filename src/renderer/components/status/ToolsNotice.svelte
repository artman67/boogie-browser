<script lang="ts">
  // System tools Boogie needs but can't find. Shown once per set of missing tools: dismissing it
  // hides it until a different set is missing.
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import X from '@lucide/svelte/icons/x';
  import { readJSON, writeJSON } from '../../lib/storage';
  import { library } from '../../lib/stores/library.svelte';

  const KEY = 'missingToolsDismissed';
  const missing = $derived(library.status?.missingTools ?? []);
  const id = $derived(missing.map((t) => t.name).join(','));
  let dismissed = $state(readJSON<string>(KEY, ''));

  function dismiss(): void {
    dismissed = id;
    writeJSON(KEY, id);
  }
</script>

{#if missing.length && id !== dismissed}
  <div class="bar" role="status">
    <TriangleAlert size={14} />
    <span class="msg">
      {missing.length === 1 ? 'A program Boogie uses is' : 'Programs Boogie uses are'} not installed:
      {#each missing as t, i (t.name)}{i ? '; ' : ''}<b>{t.name}</b> ({t.costs}){/each}. Install
      {missing.length === 1 ? 'it' : 'them'} and restart Boogie to get these back.
    </span>
    <button class="x" aria-label="Dismiss" onclick={dismiss}><X size={13} /></button>
  </div>
{/if}

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 34px;
    padding: 5px 10px 5px 14px;
    font-size: var(--fs-body-lg);
    border-bottom: 1px solid color-mix(in srgb, var(--warn) 32%, transparent);
    background: color-mix(in srgb, var(--warn) 11%, transparent);
    color: var(--tx);
    flex: none;
  }
  .bar > :global(svg) {
    color: var(--warn);
    flex: none;
  }
  .msg {
    flex: 1;
    min-width: 0;
  }
  b {
    font-weight: 600;
  }
  .x {
    flex: none;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 5px;
    color: var(--fa);
    cursor: pointer;
  }
  .x:hover {
    background: var(--hov);
    color: var(--tx);
  }
  .x:focus-visible {
    outline: 1px solid var(--bl-soft);
    outline-offset: 1px;
  }
</style>
