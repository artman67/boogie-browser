<script lang="ts">
  // The library manager. Also the first thing you see when no library is open, and then it
  // can't be closed until one opens.
  import { onMount, tick, untrack } from 'svelte';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import Plus from '@lucide/svelte/icons/plus';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import { api } from '../../lib/api';
  import { openContextMenu, type MenuItem } from '../../lib/contextMenu.svelte';
  import { plural, relativeTime } from '../../lib/format';
  import { library } from '../../lib/stores/library.svelte';
  import { ui } from '../../lib/stores/ui.svelte';
  import { shareBadge, who } from '../../../shared/sharing';
  import type { KnownLibrary } from '../../../shared/types';
  import { onEscape } from './escape';
  import { errorText } from '../../lib/edit';
  import { libraryNameProblem, splitPath } from './names';
  import Modal from './Modal.svelte';

  let { props: incoming }: { props: Record<string, unknown> } = $props();
  // Read once: Dialogs.svelte mounts a fresh component for every openDialog call.
  const args = untrack(() => incoming);

  const startup = $derived(!library.state);
  const currentPath = $derived(library.state?.ref.path ?? null);

  let busyPath = $state<string | null>(null);
  let errors = $state<Record<string, string>>({});
  let topError = $state<string | null>(null);
  let creating = $state(args.mode === 'create');
  let newName = $state('');
  let newDir = $state('');
  let createError = $state<string | null>(null);

  onMount(() => {
    void refresh();
    // Default the new library's location to next to the one that's open.
    if (currentPath) newDir = currentPath.replace(/\/[^/]+$/, '');
  });

  async function refresh() {
    try {
      library.known = await api.listLibraries();
    } catch (e) {
      topError = errorText(e);
    }
  }

  $effect(() => {
    if (!creating) return;
    return onEscape(() => {
      creating = false;
      return true;
    });
  });

  async function openIt(k: KnownLibrary) {
    if (!k.exists || busyPath) return;
    if (k.path === currentPath) return ui.closeDialog();
    busyPath = k.path;
    errors = { ...errors, [k.path]: '' };
    topError = null;
    try {
      // The library store starts the view over when a different library opens.
      await library.open(k.path);
      ui.closeDialog();
    } catch (e) {
      errors = { ...errors, [k.path]: errorText(e) };
    } finally {
      busyPath = null;
    }
  }

  async function openOther() {
    topError = null;
    try {
      const path = await api.pickLibraryFolder();
      if (!path) return;
      const k = await api.addLibrary(path);
      await refresh();
      await openIt(k);
    } catch (e) {
      topError = errorText(e);
    }
  }

  async function chooseDir() {
    try {
      const dir = await api.pickDirectory('Where should the new library go?');
      if (dir) newDir = dir;
    } catch (e) {
      createError = errorText(e);
    }
  }

  const nameProblem = $derived(newName ? libraryNameProblem(newName) : null);
  const canCreate = $derived(!!newName.trim() && !nameProblem && !!newDir && busyPath === null);

  async function create(e?: Event) {
    e?.preventDefault();
    if (!canCreate) return;
    busyPath = 'create';
    createError = null;
    try {
      await library.create(newDir, newName.trim());
      ui.closeDialog();
    } catch (err) {
      createError = errorText(err);
    } finally {
      busyPath = null;
    }
  }

  type Opts = Parameters<typeof api.setLibraryOptions>[1];

  // Read-only and sharing are kept per library; the core applies them to the open one at once.
  // False when the save failed (the error shows under the row).
  async function setOpt(k: KnownLibrary, opts: Opts): Promise<boolean> {
    errors = { ...errors, [k.path]: '' };
    try {
      await api.setLibraryOptions(k.path, opts);
      await refresh();
      return true;
    } catch (e) {
      errors = { ...errors, [k.path]: errorText(e) };
      return false;
    }
  }

  // Sharing settings: one summary line per shared library, the panel only on request. Opens by
  // itself when the user turns sharing on. Forgotten when the dialog closes.
  let expanded = $state<Record<string, boolean>>({});

  function summary(k: KnownLibrary): string {
    const parts = [
      k.sharedWith ? shareBadge(k.sharedWith) : '',
      k.theyUseEagle ? 'They use Eagle' : '',
    ];
    return parts.filter(Boolean).join(' · ') || 'Other people edit it too';
  }

  async function toggleShared(k: KnownLibrary) {
    if (k.shared && (await stopProtection(k, { shared: false }))) return;
    if (!k.shared) expanded = { ...expanded, [k.path]: true };
    await setOpt(k, { shared: !k.shared });
  }

  async function setEagle(el: HTMLInputElement, k: KnownLibrary) {
    if (!el.checked && (await stopProtection(k, { theyUseEagle: false }))) {
      el.checked = true; // until the user says yes
      return;
    }
    if (!(await setOpt(k, { theyUseEagle: el.checked }))) el.checked = k.theyUseEagle;
  }

  async function setName(el: HTMLInputElement, k: KnownLibrary) {
    if (!(await setOpt(k, { sharedWith: el.value }))) el.value = k.sharedWith ?? '';
  }

  // Turning protection off drops the list of the user's edits the other person's Eagle hasn't
  // picked up yet. Ask first when there is such a list (only the open library has one).
  let stopping = $state<{ k: KnownLibrary; opts: Opts; n: number } | null>(null);
  let keepBtn = $state<HTMLButtonElement | null>(null);

  async function stopProtection(k: KnownLibrary, opts: Opts): Promise<boolean> {
    const n =
      k.path === currentPath && k.theyUseEagle ? (library.status?.protection?.pending ?? 0) : 0;
    if (n <= 0) return false;
    stopping = { k, opts, n };
    await tick();
    keepBtn?.focus();
    return true;
  }

  async function confirmStop() {
    if (!stopping) return;
    const { k, opts } = stopping;
    stopping = null;
    await setOpt(k, opts);
  }

  $effect(() => {
    if (!stopping) return;
    return onEscape(() => ((stopping = null), true));
  });

  // Escape in the name field puts the saved name back and keeps the dialog open; a second one
  // (nothing left to undo) closes the dialog as usual.
  let offNameEscape: (() => void) | null = null;
  function nameFocus(el: HTMLInputElement, k: KnownLibrary) {
    offNameEscape?.();
    offNameEscape = onEscape(() => {
      const saved = k.sharedWith ?? '';
      if (el.value === saved) return false;
      el.value = saved;
      return true;
    });
  }
  function nameBlur() {
    offNameEscape?.();
    offNameEscape = null;
  }
  onMount(() => () => offNameEscape?.());

  // The library moved: point this entry at its new folder. The index and History are kept per
  // folder, so the old History stays with the old one.
  async function relocate(k: KnownLibrary) {
    // Said before the folder picker, not after: the open library can't be pointed elsewhere.
    const why = k.path === currentPath ? 'This library is open. Switch to another one first.' : '';
    errors = { ...errors, [k.path]: why };
    if (why) return;
    try {
      const picked = await api.pickLibraryFolder();
      if (!picked || picked === k.path) return;
      await api.relocateLibrary(k.path, picked);
      await refresh();
      // The list of edits waiting for the other person's Eagle is kept per folder too.
      const waiting =
        k.shared && k.theyUseEagle
          ? ` The list of your changes waiting for ${who(k.sharedWith ?? null)} starts over too.`
          : '';
      ui.toast(`History from before the move stays with the old folder.${waiting}`, {
        kind: 'info',
      });
    } catch (e) {
      errors = { ...errors, [k.path]: errorText(e) };
    }
  }

  async function forget(k: KnownLibrary) {
    try {
      await api.forgetLibrary(k.path);
      await refresh();
    } catch (e) {
      errors = { ...errors, [k.path]: errorText(e) };
    }
  }

  function menu(e: MouseEvent, k: KnownLibrary) {
    const items: MenuItem[] = [
      { label: 'Open', disabled: !k.exists, run: () => openIt(k) },
      { label: 'Read-only', checked: k.readOnly, run: () => setOpt(k, { readOnly: !k.readOnly }) },
      { separator: true },
      {
        label: 'Remove from list',
        danger: true,
        disabled: k.path === currentPath,
        run: () => forget(k),
      },
    ];
    openContextMenu(e, items);
  }

  /** "BL" from "Big Library", "TP" from "Travel Photos - 2024". */
  function initials(name: string): string {
    const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const two = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2);
    return two.toUpperCase();
  }
</script>

<Modal
  title={creating && !library.known.length
    ? 'Create a library'
    : startup
      ? 'Open a library'
      : 'Libraries'}
  subtitle={startup
    ? 'Pick a library to start. Boogie edits it in place.'
    : 'Switch, add or create libraries. One is open at a time.'}
  width={640}
  dismissable={!startup}
  backdropClose={!startup}
  focusFirstField={false}
>
  {#if topError}<p class="dg-err" style="margin:6px 0 8px">{topError}</p>{/if}

  {#if library.known.length}
    <ul class="list">
      {#each library.known as k (k.path)}
        {@const cur = k.path === currentPath}
        {@const sp = splitPath(k.path)}
        <li class="item" class:cur class:missing={!k.exists}>
          <div class="row" role="presentation" oncontextmenu={(e) => menu(e, k)}>
            <button
              class="main"
              disabled={!k.exists || (busyPath !== null && busyPath !== k.path)}
              onclick={() => openIt(k)}
            >
              <span class="ico">{initials(k.name)}</span>
              <span class="txt">
                <span class="nm">
                  <b>{k.name}</b>
                  {#if cur}<span class="dg-badge blue">Open now</span>{/if}
                  {#if k.readOnly}<span class="dg-badge">Read-only</span>{/if}
                  {#if k.shared}<span class="dg-badge cut" title={shareBadge(k.sharedWith)}
                      >{shareBadge(k.sharedWith)}</span
                    >{/if}
                  {#if !k.exists}<span class="dg-badge warn">Missing</span>{/if}
                </span>
                <span class="sub">
                  <span class="dg-mid path" title={k.path}
                    ><span class="head">{sp.head}</span><span class="tail">{sp.tail}</span></span
                  >
                  <span class="when">
                    {#if k.source === 'eagle-settings' && !k.lastOpenedAt}Found on this computer{:else if k.lastOpenedAt}Opened
                      {relativeTime(k.lastOpenedAt)}{:else}Not opened yet{/if}
                  </span>
                </span>
              </span>
              {#if busyPath === k.path}<span class="opening"
                  ><LoaderCircle size={14} class="dg-spin" />Opening…</span
                >{/if}
            </button>
            <button
              class="dg-ib"
              aria-label="More for {k.name}"
              title="More"
              onclick={(e) => menu(e, k)}><Ellipsis size={16} /></button
            >
          </div>
          <div class="share">
            <div class="togline">
              <button
                type="button"
                class="tog"
                role="switch"
                aria-checked={k.shared}
                aria-label="Shared library: {k.name}"
                aria-describedby="sh-{k.id}"
                onclick={() => toggleShared(k)}
              >
                <span class="switch" class:on={k.shared}></span><span class="lbl"
                  >Shared library</span
                >
              </button>
              <span class="what" id="sh-{k.id}"
                >{k.shared ? summary(k) : 'Other people edit it too'}</span
              >
              {#if k.shared}
                <button
                  type="button"
                  class="more"
                  class:open={expanded[k.path]}
                  aria-expanded={!!expanded[k.path]}
                  aria-controls="sp-{k.id}"
                  aria-label="Sharing details for {k.name}"
                  onclick={() => (expanded = { ...expanded, [k.path]: !expanded[k.path] })}
                  >Details<ChevronDown size={13} /></button
                >
              {/if}
            </div>
            {#if stopping?.k.path === k.path}
              <div class="dg-note-box stop" role="alertdialog" aria-labelledby="st-{k.id}">
                <TriangleAlert size={14} />
                <div>
                  <span id="st-{k.id}"
                    >{plural(stopping.n, 'change')} of yours {stopping.n === 1
                      ? 'hasn’t'
                      : 'haven’t'}
                    reached {who(k.sharedWith ?? null)} yet. If you turn this off, Boogie stops making
                    sure {stopping.n === 1 ? 'it arrives' : 'they arrive'}.</span
                  >
                  <div class="dg-row" style="margin-top:6px">
                    <button class="dg-btn sm danger" type="button" onclick={confirmStop}
                      >Turn off</button
                    >
                    <button
                      class="dg-btn sm"
                      type="button"
                      bind:this={keepBtn}
                      onclick={() => (stopping = null)}>Keep it on</button
                    >
                  </div>
                </div>
              </div>
            {/if}
            {#if k.shared && expanded[k.path]}
              <div class="fields" id="sp-{k.id}">
                <span class="flabel">Folder</span>
                <div class="line">
                  <span class="box dg-mid" title={k.path}
                    ><span class="head">{sp.head}</span><span class="tail">{sp.tail}</span></span
                  >
                  <button
                    class="dg-btn sm"
                    type="button"
                    aria-label="Choose the folder of {k.name}"
                    onclick={() => relocate(k)}>Choose…</button
                  >
                </div>
                <label class="flabel" for="sw-{k.id}">Shared with</label>
                <div class="line">
                  <input
                    id="sw-{k.id}"
                    class="dg-input name"
                    autocomplete="off"
                    maxlength="40"
                    aria-label="Shared with: {k.name}"
                    value={k.sharedWith ?? ''}
                    onfocus={(e) => nameFocus(e.currentTarget, k)}
                    onblur={nameBlur}
                    onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                    onchange={(e) => setName(e.currentTarget, k)}
                  /><span class="opt">optional</span>
                </div>
                <span></span>
                <label class="dg-check">
                  <input
                    type="checkbox"
                    checked={k.theyUseEagle}
                    onchange={(e) => setEagle(e.currentTarget, k)}
                  />
                  <span
                    >They use Eagle<span class="dg-sub">Extra checks so Eagle keeps your edits</span
                    ></span
                  >
                </label>
              </div>
            {/if}
          </div>
          {#if errors[k.path]}<p class="dg-err rowerr">{errors[k.path]}</p>{/if}
        </li>
      {/each}
    </ul>
  {:else}
    <div class="dg-empty">
      <FolderOpen size={26} />No libraries yet. Open a library, or create a new one.
    </div>
  {/if}

  {#if creating}
    <form class="create" onsubmit={create}>
      <div class="dg-field" style="margin-top:0">
        <label class="dg-label" for="nl-name">Library name</label>
        <input
          id="nl-name"
          class="dg-input"
          class:bad={!!nameProblem}
          placeholder="My new library"
          bind:value={newName}
          data-autofocus
          autocomplete="off"
        />
        {#if nameProblem}<p class="dg-err">{nameProblem}</p>{/if}
      </div>
      <div class="dg-field">
        <span class="dg-label" id="nl-loc">Location</span>
        <div class="dg-row">
          <span class="dg-code loc dg-mid" aria-labelledby="nl-loc" title={newDir}>
            {#if newDir}<span class="head">{splitPath(newDir, 26).head}</span><span class="tail"
                >{splitPath(newDir, 26).tail}</span
              >{:else}<span class="dg-hint">No folder chosen</span>{/if}
          </span>
          <button class="dg-btn" type="button" onclick={chooseDir}>Choose…</button>
        </div>
        {#if newDir && newName.trim() && !nameProblem}<p class="dg-hint">
            Creates {newDir}/{newName.trim()}.library
          </p>{/if}
      </div>
      {#if createError}<p class="dg-err" style="margin-top:10px">{createError}</p>{/if}
      <div class="dg-row" style="margin-top:14px">
        <span class="dg-sp" style="flex:1"></span>
        <button class="dg-btn" type="button" onclick={() => (creating = false)}>Cancel</button>
        <button class="dg-btn pri" type="submit" disabled={!canCreate}>
          {#if busyPath === 'create'}<LoaderCircle size={14} class="dg-spin" />{/if}Create library
        </button>
      </div>
    </form>
  {/if}

  {#snippet footer()}
    <button class="dg-btn" onclick={openOther} disabled={busyPath !== null}
      ><FolderOpen size={14} />Open other library…</button
    >
    <button class="dg-btn" onclick={() => (creating = !creating)} aria-expanded={creating}
      ><Plus size={14} />Create new library…</button
    >
  {/snippet}
</Modal>

<style>
  .list {
    list-style: none;
    margin: 4px -6px 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .item {
    border-radius: 9px;
  }
  .item.cur {
    background: color-mix(in srgb, var(--bl) 7%, transparent);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    padding-right: 6px;
    border-radius: 9px;
  }
  .row:hover {
    background: var(--hov);
  }
  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 9px 6px 9px 10px;
    text-align: left;
    cursor: pointer;
    border-radius: 9px;
  }
  .main:disabled {
    cursor: default;
  }
  .missing .txt,
  .missing .ico {
    opacity: 0.55;
  }
  .ico {
    width: 34px;
    height: 34px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 9px;
    font-weight: 600;
    font-size: 12px;
    background: linear-gradient(135deg, var(--chip), var(--hov));
    border: 1px solid var(--chip-line);
  }
  .txt {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .nm {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    flex-wrap: wrap;
  }
  .nm b {
    font-weight: 600;
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 100%;
  }
  .sub {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 12px;
    color: var(--fa);
    min-width: 0;
  }
  .path {
    flex: 1;
  }
  .when {
    flex: none;
    white-space: nowrap;
  }
  .opening {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: none;
    font-size: 12px;
    color: var(--mu);
  }
  .rowerr {
    margin: 0 10px 8px 56px;
  }
  /* "Shared library": a switch under the row with one line of what is set; the settings in an
     inset panel on request. */
  .share {
    margin: 0 10px 8px 56px;
  }
  .togline {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 12px;
  }
  .tog {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 0;
    border-radius: 4px;
    color: var(--tx);
    cursor: pointer;
  }
  .what {
    min-width: 0;
    color: var(--fa);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .more {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 4px;
    border-radius: 4px;
    color: var(--mu);
    cursor: pointer;
  }
  .more:hover {
    color: var(--tx);
    background: var(--hov);
  }
  .more :global(svg) {
    transition: transform 120ms ease-out;
  }
  .more.open :global(svg) {
    transform: rotate(180deg);
  }
  .stop {
    margin-top: 8px;
  }
  .switch {
    flex: none;
    position: relative;
    width: 28px;
    height: 16px;
    border-radius: 8px;
    background: var(--chip-line);
    transition: background 120ms ease-out;
  }
  .switch::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--mu);
    transition: transform 120ms ease-out;
  }
  .switch.on {
    background: var(--bl);
  }
  .switch.on::after {
    transform: translateX(12px);
    background: var(--tx);
  }
  .fields {
    margin-top: 8px;
    padding: 10px 12px 12px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.14);
    border: 1px solid var(--line);
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 8px 12px;
    align-items: center;
  }
  .flabel {
    font-size: 12px;
    color: var(--mu);
    white-space: nowrap;
  }
  .line {
    display: flex;
    gap: 8px;
    min-width: 0;
    align-items: center;
  }
  .box {
    flex: 1;
    min-width: 0;
    height: 30px;
    align-items: center;
    padding: 0 9px;
    background: var(--fld);
    border: 1px solid var(--line);
    border-radius: 6px;
    font-size: 12.5px;
    color: var(--mu);
  }
  .name {
    flex: 0 1 170px;
    min-width: 0;
  }
  .opt {
    font-size: 12px;
    color: var(--fa);
  }
  @media (prefers-reduced-motion: reduce) {
    .switch,
    .switch::after,
    .more :global(svg) {
      transition: none;
    }
  }
  .create {
    margin-top: 14px;
    padding: 14px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.14);
    border: 1px solid var(--line);
  }
  .loc {
    flex: 1;
    min-width: 0;
    height: 30px;
    align-items: center;
    padding: 0 9px;
    font-family: var(--font);
    font-size: 12.5px;
  }
</style>
