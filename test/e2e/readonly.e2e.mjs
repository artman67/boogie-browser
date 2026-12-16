// Editing and read-only in the real app. A fresh profile creates its first library and edits it
// with nothing to switch on first. A library the user ticks "Read-only" (its menu in Libraries)
// refuses every edit with the reason, changes nothing on disk, stays read-only after a restart,
// and edits again once unticked.
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe } from 'node:test';
import {
  WORK,
  freshLibrary,
  itemMeta,
  launch,
  makeFixtures,
  rootMeta,
  sleep,
  until,
  withShots,
} from './lib/harness.mjs';
import {
  dropFiles,
  menu,
  nav,
  stubOpenDialog,
  tile,
  tileIds,
  waitCount,
  waitToast,
} from './lib/ui.mjs';

/** Every file under a folder with its size and mtime, to prove nothing was touched. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const s = statSync(p);
        out[p] = `${s.size}:${s.mtimeMs}`;
      }
    }
  };
  walk(dir);
  return out;
}

describe('a fresh profile', () => {
  let ctx;
  const it = withShots(() => ctx);
  const parent = join(WORK, 'first-run');

  before(async () => {
    rmSync(parent, { recursive: true, force: true }); // only ever WORK/first-run
    mkdirSync(join(parent, 'home'), { recursive: true });
    // An empty HOME too, so first-run discovery finds nothing of yours.
    ctx = await launch({ name: 'first-run', env: { HOME: join(parent, 'home') } });
  });
  after(() => ctx?.close());

  it('creates its first library and adds a folder to it', async () => {
    const { win, app } = ctx;
    const dlg = win.locator('.dg-panel');
    await dlg.waitFor();
    await dlg.getByRole('button', { name: 'Create new library…' }).click();
    await dlg.locator('#nl-name').fill('First');
    await stubOpenDialog(app, [parent]);
    await dlg.getByRole('button', { name: 'Choose…' }).click();
    await until(async () => (await dlg.innerText()).includes('First.library'), 'the location');
    await dlg.getByRole('button', { name: 'Create library' }).click();
    await win.waitForSelector('.dg-scrim', { state: 'detached' });

    const st = await ctx.call('getLibraryState');
    assert.equal(st.readOnly, false, st.readOnlyReason);
    assert.equal(await win.locator('.bar.warn').count(), 0, 'a read-only banner on a new library');
    await ctx.call('createFolder', 'Sketches', null);
    const lib = join(parent, 'First.library');
    await until(
      () => rootMeta(lib).folders.some((f) => f.name === 'Sketches'),
      'the folder on disk',
    );
  });
});

describe('the read-only tick', () => {
  let ctx;
  let lib;
  let before0;
  const it = withShots(() => ctx);

  before(async () => {
    makeFixtures();
    lib = freshLibrary('readonly');
    ctx = await launch({ name: 'readonly', open: lib });
  });
  after(() => ctx?.close());

  it('opens editable; ticking "Read-only" in Libraries makes it read-only with a quiet banner', async () => {
    const { win } = ctx;
    assert.equal((await ctx.call('getLibraryState')).readOnly, false);
    await win.locator('button.lib').click();
    await menu(win, 'Manage libraries');
    const dlg = win.locator('.dg-panel');
    await dlg.getByRole('button', { name: 'More for readonly' }).click();
    await menu(win, 'Read-only');
    await until(
      async () => (await ctx.call('getLibraryState'))?.readOnlyKind === 'user',
      'user read-only',
    );
    await until(async () => (await dlg.innerText()).includes('Read-only'), 'the row badge');
    await win.keyboard.press('Escape');
    const banner = win.locator('.bar.warn');
    await until(async () => (await banner.count()) === 1, 'the banner');
    assert.match(await banner.innerText(), /You set this library to read-only in Libraries/);
    assert.equal(await banner.getByRole('button').count(), 0, 'the banner offers a button');
    assert.match(await win.locator('.lib .sub').innerText(), /Read-only/);
    before0 = snapshot(lib);
  });

  it('refuses every kind of edit with the reason, and browsing still works', async () => {
    const { win } = ctx;
    const ids = await tileIds(win);
    await tile(win, ids[0]).locator('.th').click();
    // Keys: rate, trash, tag window, new folder, rename (the rename window opens to say why).
    for (const key of ['3', 'Delete', 't', 'Control+Shift+n', 'F2']) {
      await win.keyboard.press(key);
      await sleep(150);
      if (await win.$('.dg-scrim, [aria-modal=true]')) {
        assert.match(await win.locator('[aria-modal=true]').first().innerText(), /Read-only/);
        await win.keyboard.press('Escape');
      }
    }
    await waitToast(win, /Read-only/);
    // Menus show edits disabled, with the reason as the tooltip.
    await tile(win, ids[0]).locator('.th').click({ button: 'right' });
    const trash = win.locator('.menu button[role=menuitem]', { hasText: 'Move to trash' });
    assert.ok(await trash.isDisabled());
    assert.match((await trash.getAttribute('title')) ?? '', /Read-only/);
    await win.keyboard.press('Escape');
    // The inspector shows text, not fields.
    assert.equal(await win.locator('.insp input[aria-label="Name"]').count(), 0);
    // Drops are refused (and must not navigate away).
    await dropFiles(win, win.locator('.scroller'), [join(WORK, 'fixtures/red.png')]);
    await sleep(800);
    assert.equal((await ctx.call('getCounts')).all, 3);
    assert.match(win.url(), /index\.html/);
    // The core refuses too, whatever the UI does.
    const err = await ctx.callErr('updateItems', [ids[0]], { star: 5 });
    assert.ok(err, 'the core accepted an edit on a read-only library');
    // Browsing works.
    await nav(win, 'Untagged');
    await nav(win, 'All');
    await waitCount(win, 3);
    assert.deepEqual(snapshot(lib), before0, 'a file in the read-only library changed');
  });

  it('is still read-only after a restart, and unticking makes it editable', async () => {
    await ctx.close();
    ctx = await launch({ name: 'readonly', keepHome: true });
    const { win } = ctx;
    await until(
      async () => (await ctx.call('getLibraryState'))?.readOnlyKind === 'user',
      'read-only after the restart',
      20_000,
    );
    await win.locator('button.lib').click();
    await menu(win, 'Manage libraries');
    await win.locator('.dg-panel').getByRole('button', { name: 'More for readonly' }).click();
    await menu(win, 'Read-only');
    await until(async () => (await ctx.call('getLibraryState'))?.readOnly === false, 'editable');
    await win.keyboard.press('Escape');
    await until(async () => !(await win.locator('.bar.warn').count()), 'the banner to go');
    const [id] = (await ctx.call('query', { scope: { kind: 'all' }, filter: {}, sort: null })).ids;
    await ctx.call('updateItems', [id], { star: 4 });
    await until(() => itemMeta(lib, id).star === 4, 'the rating on disk');
  });
});
