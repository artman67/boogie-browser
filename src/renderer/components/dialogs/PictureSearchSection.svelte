<script lang="ts">
  // Picture search in Settings. It is off until the user downloads its model here; once the
  // model is in place it reads the open library by itself, and Delete turns it off again.
  import { onDestroy } from 'svelte';
  import { api } from '../../lib/api';
  import { errorText } from '../../lib/edit';
  import { library } from '../../lib/stores/library.svelte';
  import { ui } from '../../lib/stores/ui.svelte';
  import type { PictureSearchState } from '../../../shared/api';
  import { jobs } from '../status/jobs.svelte';
  import InlineConfirm from './InlineConfirm.svelte';

  jobs.init();

  let st = $state<PictureSearchState | null>(null);
  let asking = $state(false);
  let busy = $state(false);

  /** Megabytes of 1,000,000 bytes, as the status strip counts them. */
  const mb = (bytes: number) => `${Math.round(bytes / 1e6).toLocaleString()} MB`;
  const n = (x: number) => x.toLocaleString();

  const looksJobs = $derived(jobs.list.filter((j) => j.kind === 'looks'));
  const isDownload = (label: string) => /^Downloading/.test(label);
  const downloading = $derived(looksJobs.find((j) => j.state === 'running' && isDownload(j.label)));
  const reading = $derived(looksJobs.some((j) => j.state === 'running' && !isDownload(j.label)));

  async function refresh(): Promise<void> {
    try {
      st = await api.getPictureSearch();
    } catch {
      /* the next job event tries again */
    }
  }

  // Ask again whenever a picture search job moves or ends, at most once a second.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  onDestroy(() => clearTimeout(timer));
  $effect(() => {
    void looksJobs.map((j) => `${j.jobId}${j.state}${j.done}`).join();
    if (timer) return;
    timer = setTimeout(
      () => {
        timer = undefined;
        last = Date.now();
        void refresh();
      },
      Math.max(0, last + 1000 - Date.now()),
    );
  });

  async function run(what: () => Promise<unknown>): Promise<void> {
    busy = true;
    try {
      await what();
    } catch (e) {
      ui.toast(errorText(e), { kind: 'error' });
    } finally {
      busy = false;
      await refresh();
    }
  }
</script>

<section class="dg-section">
  <h3>Picture search</h3>
  <p class="dg-hint">
    Find pictures by describing what they show, like “horse in a field”. It runs on this computer.
  </p>
  {#if downloading}
    {@const total = downloading.total || Math.round((st?.sizeBytes ?? 0) / 1e6)}
    <div class="dg-field">
      <progress max={total || 1} value={downloading.done}></progress>
      <div class="dg-row">
        <span class="dg-hint grow">Downloading: {n(downloading.done)} of {n(total)} MB</span>
        <button class="dg-btn sm" onclick={() => run(() => api.cancelJob(downloading.jobId))}
          >Cancel</button
        >
      </div>
    </div>
  {:else if st && !st.installed}
    <!-- Files left by a download that stopped (a failure, a quit, a crash): continue or remove. -->
    {@const partial = st.usedBytes > 0}
    <div class="dg-field">
      <div class="dg-row">
        <button
          class="dg-btn"
          disabled={busy}
          onclick={() => run(() => api.downloadPictureSearch())}
          >{partial ? 'Continue download' : 'Download model'} ({mb(st.sizeBytes)})</button
        >
        {#if partial}
          <span class="dg-hint grow">{mb(st.usedBytes)} downloaded so far.</span>
          <button
            class="dg-btn sm"
            disabled={busy}
            onclick={() => run(() => api.deletePictureSearch())}>Remove</button
          >
        {/if}
      </div>
      {#if st.failure}<p class="dg-err">{st.failure}</p>{/if}
    </div>
  {:else if st}
    <div class="dg-field">
      <div class="dg-row">
        <span class="grow" role="status">
          {#if st.broken}
            The model could not be loaded, so searches use words only. Delete it and download it
            again.
          {:else if !library.state}
            Open a library to read its pictures.
          {:else if !st.pictures}
            Waiting for the library to finish loading.
          {:else if st.pictures.total === 0}
            This library has no pictures yet.
          {:else if st.pictures.read < st.pictures.total}
            {reading ? 'Reading pictures' : 'Pictures read'}: {n(st.pictures.read)} of {n(
              st.pictures.total,
            )}
          {:else}
            Ready. All {n(st.pictures.total)} pictures read.
          {/if}
        </span>
        {#if !asking}
          <button class="dg-btn sm" disabled={busy} onclick={() => (asking = true)}>Delete</button>
        {/if}
      </div>
      {#if asking}
        <InlineConfirm
          title="Delete picture search?"
          confirmLabel="Delete"
          onconfirm={() => {
            asking = false;
            void run(() => api.deletePictureSearch());
          }}
          oncancel={() => (asking = false)}
        >
          This frees {mb(st.usedBytes)}. Searches go back to words only. You can download it again.
        </InlineConfirm>
      {/if}
    </div>
  {/if}
</section>

<style>
  /* The status strip's bar, full width. */
  progress {
    appearance: none;
    width: 100%;
    height: 0.4em;
    border: none;
    border-radius: var(--radius-pill);
    overflow: hidden;
    background: var(--line);
  }
  progress::-webkit-progress-bar {
    background: var(--line);
  }
  progress::-webkit-progress-value {
    background: var(--bl-soft);
    transition: width 150ms ease-out;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
</style>
