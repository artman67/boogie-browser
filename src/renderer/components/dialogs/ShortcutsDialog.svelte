<script lang="ts">
  // Keyboard shortcuts (Ctrl+/ or ?): every command that has keys, straight from the command
  // registry, so the sheet can't drift from what the keys really do.
  import { commands } from '../../lib/commands.svelte';
  import { keyLabel, keyParts } from '../../lib/keyLabel';
  import { ui } from '../../lib/stores/ui.svelte';
  import Modal from './Modal.svelte';

  /** Plumbing that every panel has (Escape closes it); not worth a line each. */
  const SKIP = new Set(['dialog.close', 'overlay.escape', 'filter.closePopover']);

  /**
   * A family's keys in one line: single keys with the same modifiers read as a run of digits
   * ("Shift+1–5") or a list of letters ("A D F G"). Anything else is listed as it is.
   */
  function compact(keys: string[]): string[] {
    const split = keys.map((k) => {
      const i = k.lastIndexOf('+', k.length - 2);
      return [k.slice(0, i + 1), k.slice(i + 1)];
    });
    const mods = split[0][0];
    if (keys.length < 3 || split.some(([m, k]) => m !== mods || k.length !== 1)) return keys;
    const ends = split.map(([, k]) => k).sort();
    const run = ends.every((k) => /\d/.test(k)) && +ends.at(-1)! - +ends[0] === ends.length - 1;
    return [mods + (run ? `${ends[0]}–${ends.at(-1)}` : ends.join(' '))];
  }

  let query = $state('');

  const sections = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const rows = new Map<string, { group: string; title: string; keys: string[] }>();
    for (const c of commands.list) {
      if (!c.keys?.length || SKIP.has(c.id)) continue;
      const group = c.group ?? 'Other';
      const title = c.family ?? c.title;
      const sig = c.family ? `${group}|${title}` : `${title}|${c.keys.join(',')}`;
      const row = rows.get(sig);
      if (!row) rows.set(sig, { group, title, keys: [...c.keys] });
      else row.keys.push(...c.keys.filter((k) => !row.keys.includes(k)));
    }
    const groups = new Map<string, { title: string; keys: string[] }[]>();
    for (const r of rows.values()) {
      const keys = compact(r.keys);
      if (q && !r.title.toLowerCase().includes(q) && !keys.join(' ').toLowerCase().includes(q))
        continue;
      if (!groups.has(r.group)) groups.set(r.group, []);
      groups.get(r.group)!.push({ title: r.title, keys });
    }
    return [...groups].sort((a, b) => a[0].localeCompare(b[0]));
  });

  const opener = $derived(
    commands.list
      .find((c) => c.id === 'app.shortcuts')
      ?.keys?.map(keyLabel)
      .join(' or '),
  );
</script>

<Modal title="Keyboard shortcuts" subtitle={opener && `${opener} opens this list`} width={760}>
  <input
    class="dg-input"
    placeholder="Find a shortcut"
    aria-label="Find a shortcut"
    bind:value={query}
  />
  <div class="cols">
    {#each sections as [group, rows] (group)}
      <section>
        <h3>{group}</h3>
        {#each rows as r (r.title + r.keys.join())}
          <div class="row">
            <span class="t">{r.title}</span>
            <span class="k">
              {#each r.keys as k, i (k)}
                {#if i > 0}<span class="or">or</span>{/if}
                {#each keyParts(k) as p, j (j)}<kbd>{p}</kbd>{/each}
              {/each}
            </span>
          </div>
        {/each}
      </section>
    {:else}
      <p class="none">No shortcut matches.</p>
    {/each}
  </div>
  {#snippet footer()}
    <span class="dg-sp"></span>
    <button class="dg-btn pri" onclick={() => ui.closeDialog()}>Done</button>
  {/snippet}
</Modal>

<style>
  .cols {
    margin-top: 12px;
    columns: 2 320px;
    column-gap: 24px;
  }
  section {
    break-inside: avoid;
    margin-bottom: 14px;
  }
  h3 {
    margin: 0 0 6px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--fa);
  }
  .row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 3px 0;
    font-size: var(--fs-body-lg);
  }
  .t {
    flex: 1;
    min-width: 0;
    color: var(--tx);
  }
  .k {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 3px;
    max-width: 55%;
  }
  .or {
    color: var(--fa);
    font-size: 11px;
    padding: 0 2px;
  }
  .none {
    color: var(--fa);
    font-size: 13px;
  }
</style>
