// Version groups in the real app: link two items from the grid's menu (badge, boogie-versions.json,
// no item file touched), make the other one best and unlink it in the Versions dialog, show one
// per group from the View options, and find a smaller copy with Find versions and link it.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe } from 'node:test';
import {
  FIXTURES,
  freshLibrary,
  importFiles,
  launch,
  makeFixtures,
  readJson,
  sleep,
  until,
  withShots,
} from './lib/harness.mjs';
import { closeDialog, menu, tile, tileIds, viewOption, waitCount, waitToast } from './lib/ui.mjs';

describe('version groups', () => {
  let ctx;
  let lib;
  const it = withShots(() => ctx);
  const file = () => join(lib, 'boogie-versions.json');
  const groups = () => (existsSync(file()) ? readJson(file()).groups : []);
  const itemFile = (id) => readFileSync(join(lib, 'images', `${id}.info`, 'metadata.json'), 'utf8');

  before(async () => {
    lib = freshLibrary('versions');
    ctx = await launch({ name: 'versions', open: lib });
    await waitCount(ctx.win, 3);
  });
  after(() => ctx?.close());

  it('links two items from the menu, shows a badge, and leaves their files alone', async () => {
    const { win } = ctx;
    const [a, b] = await tileIds(win);
    const before = [itemFile(a), itemFile(b)];
    await tile(win, a).locator('.th').click();
    await tile(win, b)
      .locator('.th')
      .click({ modifiers: ['Control'] });
    await sleep(150);
    await tile(win, b).locator('.th').click({ button: 'right' });
    await menu(win, 'Link as versions');
    await waitToast(win, /Linked 2 items as versions/);
    await until(async () => (await tile(win, a).locator('.ver').count()) === 1, 'the badge');
    assert.equal((await tile(win, a).locator('.ver').innerText()).trim(), '2');
    assert.deepEqual(
      groups().map((g) => [...g.items].sort()),
      [[a, b].sort()],
    );
    assert.deepEqual([itemFile(a), itemFile(b)], before);
  });

  it('makes the other version best, then unlinks it, in the Versions dialog', async () => {
    const { win } = ctx;
    const [a] = await tileIds(win);
    await tile(win, a).locator('.th').click();
    await tile(win, a).locator('.th').click({ button: 'right' });
    await menu(win, 'Versions…');
    const dlg = win.locator('.dg-panel');
    await dlg.getByText('Possible versions').waitFor();
    const best = groups()[0].best;
    await dlg.getByRole('button', { name: 'Make best' }).click();
    await until(() => groups()[0]?.best && groups()[0].best !== best, 'the new best on disk');
    await dlg.getByRole('button', { name: 'Unlink' }).first().click();
    await until(() => groups().length === 0, 'the group to end on disk');
    await closeDialog(win);
    await until(async () => (await tile(win, a).locator('.ver').count()) === 0, 'no badge');
  });

  it('shows one item per group when asked', async () => {
    const { win } = ctx;
    const [a, b, c] = await tileIds(win);
    await ctx.call('linkVersions', [[a, b, c]], { bestId: c });
    await viewOption(win, 'One per version group');
    await waitCount(win, 1);
    assert.deepEqual(await tileIds(win), [c]);
    await viewOption(win, 'One per version group');
    await waitCount(win, 3);
    await ctx.call('unlinkVersions', [a, b, c]);
  });

  it('finds a smaller copy, links it from the suggestions, and undoes that', async () => {
    const { win } = ctx;
    const f = makeFixtures();
    const smaller = join(FIXTURES, 'wide smaller.png');
    execFileSync('vips', ['resize', f('wide.png'), smaller, '0.5']);
    const [big, small] = await importFiles(ctx, [f('wide.png'), smaller]);
    await waitCount(win, 5);
    await win.locator('.tb [aria-label="Add"]').click();
    await menu(win, 'Find versions');
    const dlg = win.locator('.dg-panel');
    await dlg.getByRole('button', { name: 'Find versions' }).click();
    await dlg.getByRole('button', { name: 'New search' }).waitFor({ timeout: 30_000 });
    const row = dlg.locator('section.sug');
    assert.equal(await row.count(), 1, await dlg.innerText());
    assert.match(await row.innerText(), /Same picture/);
    await row.getByRole('button', { name: 'Link', exact: true }).click();
    await dlg.getByText('Linked as versions.').waitFor();
    assert.deepEqual(
      groups().map((g) => [...g.items].sort()),
      [[big, small].sort()],
    );
    await dlg.getByRole('button', { name: 'Undo' }).click();
    await until(() => groups().length === 0, 'the link undone on disk');
  });
});
