<script lang="ts">
  // Pick a folder or a tag: for a key (it keeps it for this queue) or, with 0, for this item only.
  // Type to narrow the list, arrows to move, Enter to pick, Esc to cancel.
  import { rank } from '../../../shared/match';
  import { searchFolders } from '../../lib/folders';
  import { library } from '../../lib/stores/library.svelte';
  import type { TriageSession } from '../../lib/stores/triage.svelte';
  import { canonicalTag, tagExists } from '../../lib/tags';
  import { assignKey, chosen } from './actions';
  import { FILE_KEYS, TAG_KEYS } from '../../lib/triageKeys';
  import { quoted } from '../../lib/format';
  import { ListNav } from '../../lib/ui/listNav.svelte';
  import Modal from '../dialogs/Modal.svelte';

  let { session: s }: { session: TriageSession } = $props();

  const c = $derived(s.choosing!);
  let text = $state('');
  let input = $state<HTMLInputElement>();
  let listEl = $state<HTMLDivElement>();
  const nav = new ListNav({ count: () => rows.length, list: () => listEl });

  interface Row {
    value: string; // folder id or tag name
    label: string;
    sub: string;
  }

  const rows = $derived.by<Row[]>(() => {
    if (c.kind === 'folder')
      return searchFolders(text, 40).map((f) => ({
        value: f.id,
        label: f.name,
        sub: f.where,
      }));
    const hits = (
      text.trim()
        ? rank(text, library.tags, (t) => ({ label: t.name, weight: t.count }), 40).map(
            (r) => r.item,
          )
        : [...library.tags].sort((a, b) => b.count - a.count).slice(0, 40)
    ).map((t) => ({ value: t.name, label: t.name, sub: `${t.count.toLocaleString()} items` }));
    const typed = canonicalTag(text);
    if (typed && !tagExists(typed))
      hits.unshift({ value: typed, label: `New tag ${quoted(typed)}`, sub: '' });
    return hits;
  });

  const title = $derived.by(() => {
    const what = c.kind === 'folder' ? 'folder' : 'tag';
    if (c.slot === null) return `Pick a ${what} for this item`;
    const key = c.kind === 'folder' ? FILE_KEYS[c.slot] : TAG_KEYS[c.slot];
    return `Which ${what} is key ${key} for?`;
  });

  function pick(r: Row | undefined) {
    if (r) void chosen(r.value);
  }
</script>

<Modal layer="picker" label={title} width={520} onclose={() => (s.choosing = null)}>
  <!-- The text field keeps the keyboard: a click on the title or the list doesn't take it away. -->
  <div
    class="chooser"
    role="presentation"
    onmousedown={(e) => e.target !== input && e.preventDefault()}
  >
    <div class="hd">{title}</div>
    <input
      data-autofocus
      bind:this={input}
      bind:value={text}
      oninput={() => (nav.hi = 0)}
      onkeydown={(e) => nav.key(e, (i) => pick(rows[i]))}
      placeholder={c.kind === 'folder' ? 'Find a folder' : 'Find or type a tag'}
      spellcheck="false"
    />
    <div class="list" role="listbox" bind:this={listEl}>
      {#each rows as r, i (r.value)}
        <button
          type="button"
          role="option"
          aria-selected={i === nav.at}
          class="row"
          class:hi={i === nav.at}
          onmousemove={() => (nav.hi = i)}
          onclick={() => pick(r)}
        >
          <span class="lb">{r.label}</span>
          {#if r.sub}<span class="sb">{r.sub}</span>{/if}
        </button>
      {:else}
        <p class="none">{c.kind === 'folder' ? 'No folder has that name.' : 'Type a tag name.'}</p>
      {/each}
    </div>
    <div class="ft">
      <span>↑ ↓ to move · Enter to pick · Esc to cancel</span>
      {#if c.slot !== null}
        {@const has = c.kind === 'folder' ? s.keys.folders[c.slot] : s.keys.tags[c.slot]}
        {#if has}<button
            type="button"
            class="clear"
            onclick={() => (assignKey(c.kind, c.slot!, null), (s.choosing = null))}
            >Clear this key</button
          >{/if}
      {/if}
    </div>
  </div>
</Modal>

<style>
  .chooser {
    display: contents;
  }
  .hd {
    padding: 12px 16px 6px;
    font-size: var(--fs-body);
    font-weight: 600;
    color: var(--mu);
  }
  input {
    margin: 4px 12px 8px;
    height: 34px;
    padding: 0 10px;
    border-radius: var(--radius);
    background: var(--fld);
    border: 1px solid var(--line);
    color: var(--tx);
    font: inherit;
    outline: none;
  }
  input:focus {
    border-color: var(--bl);
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 6px 6px;
  }
  .row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    width: 100%;
    padding: 7px 10px;
    border-radius: var(--radius);
    text-align: left;
  }
  .row.hi {
    background: var(--bls);
  }
  .lb {
    flex: none;
    max-width: 60%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sb {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fa);
    font-size: var(--fs-body);
  }
  .none {
    margin: 10px;
    color: var(--fa);
  }
  .ft {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 14px;
    border-top: 1px solid var(--line);
    font-size: var(--fs-small);
    color: var(--fa);
  }
  .clear {
    color: var(--err);
    font-size: var(--fs-small);
  }
</style>
