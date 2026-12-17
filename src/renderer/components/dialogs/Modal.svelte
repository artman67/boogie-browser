<script lang="ts">
  // The frame every dialog and picker shares: backdrop, panel, Escape, a focus trap, and focus
  // back where it was (only if it was lost) when it closes. A dialog has a header and footer and
  // owns the keyboard as a mode. A picker (the palette, the folder and tag pickers, rename, the
  // triage chooser) draws all of its own content, only turns the grid's keys off, and sits above
  // dialogs but steps aside while one is open, so a confirm it opens shows.
  import { onMount, type Snippet } from 'svelte';
  import X from '@lucide/svelte/icons/x';
  import { enterMode, enterOverlay, focus, registerCommands } from '../../lib/commands.svelte';
  import { ui } from '../../lib/stores/ui.svelte';
  import { keyLabel } from '../../lib/keyLabel';
  import { trapTab } from '../../lib/ui/focusTrap';
  import { runEscapeHandlers } from './escape';
  import './dialogs.css';

  let {
    layer = 'dialog',
    title = '',
    label,
    subtitle,
    width = 560,
    top = '14vh',
    dismissable = true,
    backdropClose = true,
    focusFirstField = true,
    onclose,
    children,
    footer,
    headerExtra,
  }: {
    layer?: 'dialog' | 'picker';
    /** The dialog's header. Pickers have none. */
    title?: string;
    /** What a screen reader calls a picker. */
    label?: string;
    subtitle?: string;
    width?: number;
    /** A picker's distance from the top of the window. */
    top?: string;
    /** False for the startup library picker: nothing closes it except opening a library. */
    dismissable?: boolean;
    /** Clicking outside closes. Turn off for forms so a stray click can't lose typing. */
    backdropClose?: boolean;
    /** False when the body's fields are settings, not what the dialog is for. */
    focusFirstField?: boolean;
    /** Defaults to closing the app's dialog. */
    onclose?: () => void;
    children: Snippet;
    footer?: Snippet;
    headerExtra?: Snippet;
  } = $props();

  const picker = $derived(layer === 'picker');
  const uid = Math.random().toString(36).slice(2, 8);
  let panel = $state<HTMLDivElement | null>(null);

  function close() {
    if (!dismissable) return;
    if (onclose) onclose();
    else ui.closeDialog();
  }

  onMount(() => {
    const returnTo = document.activeElement;
    let leave: () => void;
    if (picker) leave = enterOverlay();
    else {
      // A dialog owns the keyboard: nothing behind it (grid, viewer, Triage) acts on a key.
      const before = focus.region;
      focus.region = 'dialog';
      const leaveMode = enterMode('dialog', () => false);
      leave = () => {
        leaveMode();
        focus.region = before === 'dialog' ? 'grid' : before;
      };
    }
    // The field marked data-autofocus, else a dialog's first field (unless it opts out).
    const first =
      panel?.querySelector<HTMLElement>('[data-autofocus]') ??
      (focusFirstField
        ? panel?.querySelector<HTMLElement>(
            '.dg-body input:not([type=hidden]):not(:disabled), .dg-body textarea:not(:disabled)',
          )
        : null);
    (first ?? panel)?.focus();
    // The key handler skips every key while a right-click menu is open, so the menu gets Escape.
    const off = registerCommands([
      {
        id: picker ? 'overlay.escape' : 'dialog.close',
        anyMode: true,
        title: 'Close',
        keys: ['Escape'],
        allowInInput: true,
        // A dialog opened from a picker gets Escape first.
        priority: picker ? 20 : 100,
        hidden: true,
        run: () => {
          if (!runEscapeHandlers()) close();
        },
      },
    ]);
    return () => {
      off();
      leave();
      const now = document.activeElement;
      const lost = !now || now === document.body || panel?.contains(now);
      if (lost && returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus();
    };
  });

  /** A held-down Enter acts once (a text area still gets its new lines). */
  function blockHeldEnter(e: KeyboardEvent) {
    if (e.key === 'Enter' && e.repeat && !(e.target instanceof HTMLTextAreaElement))
      (e.preventDefault(), e.stopPropagation());
  }

  let downOnScrim = false;
</script>

<div
  class={picker ? 'pk-scrim' : 'dg-scrim'}
  class:under={picker && !!ui.dialog}
  role="presentation"
  onmousedown={(e) => (downOnScrim = e.target === e.currentTarget)}
  onmouseup={(e) => {
    if (backdropClose && downOnScrim && e.target === e.currentTarget) close();
    downOnScrim = false;
  }}
>
  <div
    class={picker ? 'pk-panel' : 'dg-panel'}
    role="dialog"
    aria-modal="true"
    aria-label={picker ? label : undefined}
    aria-labelledby={picker ? undefined : `dg-title-${uid}`}
    tabindex="-1"
    bind:this={panel}
    style:--dg-w="{width}px"
    style:top={picker ? top : undefined}
    onkeydown={(e) => trapTab(e, panel)}
    onkeydowncapture={blockHeldEnter}
  >
    {#if picker}
      {@render children()}
    {:else}
      <div class="dg-head">
        <div class="dg-grow">
          <h2 id="dg-title-{uid}">{title}</h2>
          {#if subtitle}<p>{subtitle}</p>{/if}
        </div>
        {#if headerExtra}{@render headerExtra()}{/if}
        {#if dismissable}<button
            class="dg-x"
            aria-label="Close"
            title="Close ({keyLabel('Escape')})"
            onclick={close}><X size={15} /></button
          >{/if}
      </div>
      <div class="dg-body">{@render children()}</div>
      {#if footer}<div class="dg-foot">{@render footer()}</div>{/if}
    {/if}
  </div>
</div>

<style>
  .pk-scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-picker);
    background: var(--scrim);
    animation: pk-fade 100ms ease-out;
  }
  .pk-scrim.under {
    visibility: hidden;
  }
  .pk-panel {
    outline: none;
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    width: min(var(--dg-w), calc(100vw - 32px));
    max-height: calc(100vh - 14vh - 24px);
    display: flex;
    flex-direction: column;
    border-radius: 14px;
    background: var(--panel);
    border: 1px solid var(--panel-line);
    box-shadow: var(--shadow-pop);
    overflow: hidden;
  }
  @keyframes pk-fade {
    from {
      opacity: 0;
    }
  }
</style>
