<script lang="ts">
  // A question asked in place inside a dialog ("Delete this tag?"). Focus starts on Cancel so
  // Enter never confirms by accident; Escape cancels.
  import type { Snippet } from 'svelte';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import { onEscape } from './escape';

  type Props = {
    title?: string;
    confirmLabel: string;
    cancelLabel?: string;
    tone?: 'danger' | 'pri';
    onconfirm: () => void;
    oncancel: () => void;
    children: Snippet;
  };
  let { title, confirmLabel, cancelLabel = 'Cancel', tone = 'danger', ...p }: Props = $props();

  let box: HTMLDivElement;
  let cancel: HTMLButtonElement;
  $effect(() => {
    box.scrollIntoView({ block: 'nearest' });
    cancel.focus({ preventScroll: true });
    return onEscape(() => (p.oncancel(), true));
  });
</script>

<div class="dg-note-box" role="alertdialog" aria-label={title ?? confirmLabel} bind:this={box}>
  <TriangleAlert size={14} />
  <div>
    {#if title}<b>{title}</b>{/if}
    {@render p.children()}
    <div class="dg-row">
      <button class="dg-btn sm {tone}" type="button" onclick={p.onconfirm}>{confirmLabel}</button>
      <button class="dg-btn sm" type="button" bind:this={cancel} onclick={p.oncancel}
        >{cancelLabel}</button
      >
    </div>
  </div>
</div>

<style>
  .dg-note-box {
    margin: 6px 0;
  }
  b {
    display: block;
    margin-bottom: 3px;
  }
  .dg-row {
    margin-top: 7px;
  }
</style>
