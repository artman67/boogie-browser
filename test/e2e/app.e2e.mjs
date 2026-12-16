// What only the running Electron process can prove: the renderer is locked down, boogie:// serves
// byte ranges (video seeking), a second launch hands its eagle:// link to the open window, and a
// plain `kill` (SIGTERM) still quits promptly and flushes mtime.json.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { after, before, describe } from 'node:test';
import { OUT, ROOT, freshLibrary, itemMeta, launch, mtimeJson, withShots } from './lib/harness.mjs';
import { shellCalls, stubShell } from './lib/ui.mjs';

describe('app process', () => {
  let ctx;
  let lib;
  let ids;
  const it = withShots(() => ctx);

  before(async () => {
    lib = freshLibrary('app');
    ctx = await launch({ name: 'app', open: lib });
    ids = (await ctx.call('query', { scope: { kind: 'all' }, filter: {}, sort: null })).ids;
  });
  after(() => ctx?.close());

  it('the page runs sandboxed and isolated, and can only open web links', async () => {
    const prefs = await ctx.app.evaluate(({ BrowserWindow }) => {
      const p = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
      return { sandbox: p.sandbox, isolation: p.contextIsolation };
    });
    assert.deepEqual(prefs, { sandbox: true, isolation: true });
    await stubShell(ctx.app); // if the guard ever breaks, nothing opens on the desktop
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'boogie://file/a/b'])
      assert.match((await ctx.callErr('openExternalUrl', url)) ?? '', /Only web links/, url);
    assert.deepEqual(await shellCalls(ctx.app), []);
  });

  it('boogie:// answers Range requests (what video seeking uses)', async () => {
    const item = await ctx.call('getItem', ids[0]);
    const r = await ctx.win.evaluate(async (url) => {
      const part = await fetch(url, { headers: { Range: 'bytes=10-109' } });
      const tail = await fetch(url, { headers: { Range: 'bytes=-5' } });
      const bad = await fetch(url, { headers: { Range: 'bytes=999999999-' } });
      return {
        status: part.status,
        range: part.headers.get('content-range'),
        len: (await part.arrayBuffer()).byteLength,
        tailLen: (await tail.arrayBuffer()).byteLength,
        badStatus: bad.status,
      };
    }, item.fileUrl);
    assert.deepEqual(r, {
      status: 206,
      range: `bytes 10-109/${item.size}`,
      len: 100,
      tailLen: 5,
      badStatus: 416,
    });
  });

  it('a second launch quits and hands its eagle:// link to the open window', async () => {
    await ctx.win.evaluate(() => {
      window.__reveals = [];
      window.boogie.on('reveal', (p) => window.__reveals.push(p));
    });
    const env = { ...process.env, BOOGIE_HOME: ctx.home, ELECTRON_OZONE_PLATFORM_HINT: 'x11' };
    delete env.WAYLAND_DISPLAY;
    delete env.ELECTRON_RUN_AS_NODE;
    const second = spawn(
      join(ROOT, 'node_modules/electron/dist/electron'),
      ['--ozone-platform=x11', OUT, `eagle://item/${ids[1]}`],
      { env, cwd: ROOT, stdio: 'ignore' },
    );
    const code = await new Promise((res) => {
      const t = setTimeout(() => (second.kill('SIGKILL'), res('timeout')), 20_000);
      second.on('exit', (c) => (clearTimeout(t), res(c)));
    });
    assert.equal(code, 0, 'the second launch did not quit by itself');
    const reveals = await ctx.until(
      () => ctx.win.evaluate(() => window.__reveals.length && window.__reveals),
      'the reveal event',
    );
    assert.deepEqual(reveals, [{ kind: 'item', id: ids[1] }]);
  });

  // Last: it ends the app.
  it('SIGTERM right after an edit quits within seconds and still writes mtime.json', async () => {
    await ctx.call('updateItems', [ids[0]], { addTags: ['Sam'] });
    const { lastModified } = itemMeta(lib, ids[0]);
    const proc = ctx.app.process();
    const exited = new Promise((res) => proc.once('exit', res));
    const t0 = Date.now();
    proc.kill('SIGTERM');
    await exited;
    assert.ok(Date.now() - t0 < 8000, `quit took ${Date.now() - t0} ms`);
    assert.equal(mtimeJson(lib)[ids[0]], lastModified);
  });
});
