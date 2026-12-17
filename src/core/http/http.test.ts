// The Eagle-compatible servers on the REAL core host (src/core/service/testSandbox.ts): every add,
// read and write goes through the real service into a sandbox library copy under .tmp/http, so
// these tests prove what lands in the library, not what a fake recorded. Servers bind port 0.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { networkInterfaces } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { HistoryEntry, JobProgress } from '../../shared/types';
import { openSandbox, type Sandbox } from '../service/testSandbox';
import type { CompatServer, CompatServerOptions } from './index';
import { startEagleCompatServer } from './index';
import { eagleFolder } from './shapes';

const running: { srv: CompatServer; sb: Sandbox }[] = [];
afterEach(async () => {
  for (const { srv, sb } of running.splice(0)) {
    await srv.close();
    await sb.close();
  }
});

async function boot(
  o: { sandbox?: Parameters<typeof openSandbox>[0]; server?: CompatServerOptions } = {},
) {
  const sb = await openSandbox({ area: 'http', ...o.sandbox });
  const srv = await startEagleCompatServer(sb.host, {
    apiPort: 0,
    extPort: 0,
    log: () => {},
    ...o.server,
  });
  running.push({ srv, sb });
  return { sb, srv, api: srv.apiPort as number, ext: srv.extPort as number };
}

interface Res {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** A raw request, so tests can set Host and Origin freely (fetch may not let them). */
function call(
  port: number,
  method: string,
  path: string,
  o: {
    headers?: Record<string, string>;
    body?: string | object;
    host?: string;
    hostname?: string;
  } = {},
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { ...o.headers };
    let payload: string | undefined;
    if (typeof o.body === 'string') payload = o.body;
    else if (o.body) {
      payload = JSON.stringify(o.body);
      headers['Content-Type'] ??= 'application/json';
    }
    if (o.host !== undefined) headers.Host = o.host;
    const req = http.request(
      { host: o.hostname ?? '127.0.0.1', port, method, path, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch {
            json = undefined;
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

/** What the browser extension sends: a form post, with its own Origin. */
const extPost = (port: number, fields: Record<string, string>, path = '/') =>
  call(port, 'POST', path, {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'chrome-extension://abcdefgh',
    },
    body: new URLSearchParams(fields).toString(),
  });

const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const JPG = 'images/LT24XY3DPJFLK.info/0051.jpg'; // a real photo in the sample library

/** Copies of a real photo outside the library, to add by path. */
function sourceFiles(sb: Sandbox, sub: string, names: string[]): string[] {
  const dir = join(sb.dir, sub);
  mkdirSync(dir, { recursive: true });
  return names.map((n) => {
    copyFileSync(join(sb.libPath, JPG), join(dir, n));
    return join(dir, n);
  });
}

const history = (sb: Sandbox): Promise<HistoryEntry[]> => sb.host.api.listHistory();
const imports = async (sb: Sandbox): Promise<JobProgress[]> =>
  (await sb.host.api.listJobs()).filter((j) => j.kind === 'import');
const allIds = async (sb: Sandbox) =>
  (await sb.host.api.query({ scope: { kind: 'all' }, filter: {}, sort: null })).ids;

/** Wait until every import job has finished; returns the new item ids since `before`. */
async function settled(sb: Sandbox, before: string[]): Promise<string[]> {
  for (const j of await imports(sb)) await sb.job(j.jobId);
  const had = new Set(before);
  return (await allIds(sb)).filter((id) => !had.has(id));
}

describe('the Eagle-compatible servers on the real core', () => {
  describe('handshake and who may talk to us', () => {
    it('answers like Eagle 4 on both ports, marks its info answers as Boogie, and has no dangerous endpoints', async () => {
      const { sb, api, ext } = await boot();
      for (const path of ['/', '/api/application/info']) {
        const r = await call(api, 'GET', path);
        expect(r.json.status).toBe('success');
        const d = r.json.data;
        expect(d.version).toBe('4.0.0');
        expect(parseInt(d.buildVersion, 10)).toBeGreaterThanOrEqual(20241106);
        expect(d.preferences.notification.notification.when.extension).toBe('true');
        expect(d.boogie).toBe(true);
        expect(r.text.toLowerCase()).not.toContain('token');
      }
      // The Eagle monitor asks this route which library "Eagle" has open: it must see it's us.
      const info = (await call(api, 'GET', '/api/library/info')).json.data;
      expect(info.boogie).toBe(true);
      expect(info.library.path).toBe(sb.libPath);
      const old = await call(ext, 'GET', '/');
      expect(old.json.showCollectModal).toBe(false);
      expect(old.json.data.showCollectModal).toBe(false);
      expect(
        (await call(api, 'POST', '/api/script/inject', { body: { script: 'alert(1)' } })).status,
      ).toBe(404);
      expect((await call(api, 'GET', '/api/check?url=http://x')).status).toBe(404);
    });

    it('refuses web-page origins and foreign Host headers, and nothing reaches the library', async () => {
      const { sb, api, ext } = await boot();
      const [id] = sb.itemIds;
      const routes: [number, string, string][] = [
        [api, 'GET', '/'],
        [api, 'GET', '/api/library/info'],
        [api, 'GET', '/api/item/list'],
        [api, 'GET', `/item?id=${id}`],
        [api, 'POST', '/api/item/addFromPath'],
        [api, 'POST', '/api/folder/create'],
        [ext, 'GET', '/'],
        [ext, 'POST', '/'],
      ];
      const [file] = sourceFiles(sb, 'src', ['a.jpg']);
      for (const origin of ['https://evil.example', 'http://localhost:41595', 'null', 'file://']) {
        for (const [port, method, path] of routes) {
          const r = await call(port, method, path, {
            headers: { Origin: origin },
            body:
              method === 'POST'
                ? { path: file, folderName: 'X', type: 'image', src: PNG_DATA_URL }
                : undefined,
          });
          expect(r.status, `${origin} ${method} ${path}`).toBe(403);
          expect(r.headers['access-control-allow-origin']).toBeUndefined();
        }
      }
      // A cross-site "simple" POST (text/plain) is refused too.
      const plain = await call(api, 'POST', '/api/item/addFromPath', {
        headers: { Origin: 'https://evil.example', 'Content-Type': 'text/plain' },
        body: JSON.stringify({ path: file }),
      });
      expect(plain.status).toBe(403);

      // DNS rebinding: the Host must be a loopback name on the port that was reached.
      for (const host of [
        'evil.example',
        `evil.example:${api}`,
        `localhost:${api + 1}`,
        'localhost',
      ])
        expect((await call(api, 'GET', '/', { host })).status, host).toBe(403);
      for (const host of [`localhost:${api}`, `127.0.0.1:${api}`, `LOCALHOST:${api}`])
        expect((await call(api, 'GET', '/', { host })).status, host).toBe(200);
      const hasV6 = Object.values(networkInterfaces())
        .flat()
        .some((i) => i?.address === '::1');
      if (hasV6) {
        const v6 = await call(api, 'GET', '/', { hostname: '::1', host: `[::1]:${api}` });
        expect(v6.status).toBe(200);
      }

      expect(await history(sb)).toEqual([]);
      expect(await allIds(sb)).toHaveLength(sb.itemIds.length);
    });

    it('allows no Origin and extension origins (echoed, never *), and answers their preflight', async () => {
      const { api } = await boot();
      const none = await call(api, 'GET', '/api/folder/list');
      expect(none.status).toBe(200);
      expect(none.headers['access-control-allow-origin']).toBeUndefined();
      for (const origin of [
        'chrome-extension://abcdefghijklmnop',
        'moz-extension://1234-abcd',
        'app://obsidian.md',
      ]) {
        const r = await call(api, 'GET', '/api/folder/list', { headers: { Origin: origin } });
        expect(r.status, origin).toBe(200);
        expect(r.headers['access-control-allow-origin']).toBe(origin);
        expect(r.headers.vary).toBe('Origin');
      }
      const pre = await call(api, 'OPTIONS', '/api/folder/create', {
        headers: {
          Origin: 'chrome-extension://abc',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type',
        },
      });
      expect(pre.status).toBe(204);
      expect(pre.headers['access-control-allow-origin']).toBe('chrome-extension://abc');
      expect(pre.headers['access-control-allow-headers']).toBe('content-type');
      const evil = await call(api, 'OPTIONS', '/', { headers: { Origin: 'https://evil.example' } });
      expect(evil.status).toBe(403);
    });

    it('refuses a wildcard address, and reports a busy port while serving the other one', async () => {
      const { sb } = await boot();
      await expect(
        startEagleCompatServer(sb.host, { apiPort: 0, extPort: 0, bind: '0.0.0.0' }),
      ).rejects.toThrow(/loopback/);
      const blocker = net.createServer();
      await new Promise<void>((r) => blocker.listen(0, '127.0.0.1', r));
      const busy = (blocker.address() as net.AddressInfo).port;
      try {
        const srv = await startEagleCompatServer(sb.host, {
          apiPort: busy,
          extPort: 0,
          log: () => {},
        });
        try {
          expect(srv.apiPort).toBeNull();
          expect(srv.reason).toBe(`Another app is using port ${busy}`);
          expect((await call(srv.extPort as number, 'GET', '/')).status).toBe(200);
        } finally {
          await srv.close();
        }
      } finally {
        await new Promise((r) => blocker.close(r));
      }
    });

    it('caps the body, rejects bodies that are not JSON or a form, and drops a stalled connection', async () => {
      const { sb, api } = await boot({ server: { maxBodyBytes: 2000, timeoutMs: 300 } });
      const big = await call(api, 'POST', '/api/item/addFromPath', {
        body: { path: '/x.png', annotation: 'x'.repeat(5000) },
      });
      expect(big.status).toBe(413);
      const bad = await call(api, 'POST', '/api/item/addFromPath', {
        body: '{not json',
        headers: { 'Content-Type': 'application/json' },
      });
      expect(bad.status).toBe(400);
      expect((await call(api, 'GET', '/')).status).toBe(200); // still serving
      expect(await imports(sb)).toEqual([]);

      const closedAfter = await new Promise<number>((resolve) => {
        const t0 = Date.now();
        const sock = net.connect(api, '127.0.0.1', () =>
          sock.write(
            `POST /api/item/addFromPath HTTP/1.1\r\nHost: 127.0.0.1:${api}\r\nContent-Length: 50\r\n\r\n{`,
          ),
        );
        sock.on('data', () => undefined);
        sock.on('close', () => resolve(Date.now() - t0));
      });
      expect(closedAfter).toBeLessThan(3000);
    });
  });

  describe('adding files', () => {
    it('addFromPath lands with name, date added, tags, note, rating, website and every folder, as ONE history entry by the caller', async () => {
      const { sb, api } = await boot();
      const refs = await sb.host.api.createFolder('Refs', null);
      await sb.host.api.updateFolder(refs.id, { tags: ['ref'] });
      const other = await sb.host.api.createFolder('Other', null);
      const [file] = sourceFiles(sb, 'src', ['0-11.jpg']);
      const entries = (await history(sb)).length;

      const r = await call(api, 'POST', '/api/item/addFromPath', {
        body: {
          path: file,
          name: 'Named By API',
          modificationTime: 1600000000000,
          tags: ['cat'],
          annotation: 'a note',
          star: 4,
          website: 'https://example.com/page',
          folderIds: [refs.id, 'GONE', other.id],
        },
      });
      expect(r.json.status).toBe('success');
      const rec = sb.read(r.json.data);
      expect(rec).toMatchObject({
        name: 'Named By API',
        modificationTime: 1600000000000,
        annotation: 'a note',
        star: 4,
        url: 'https://example.com/page',
      });
      expect(rec.tags).toEqual(expect.arrayContaining(['cat', 'ref'])); // Refs' auto-tag too
      expect([...rec.folders].sort()).toEqual([refs.id, other.id].sort());
      const after = await history(sb);
      expect(after).toHaveLength(entries + 1); // no second "Added to" entry for the extra folder
      expect(after[0]).toMatchObject({
        kind: 'import',
        actor: { kind: 'agent', name: 'API client' },
        itemIds: [r.json.data],
      });

      const rel = await call(api, 'POST', '/api/item/addFromPath', { body: { path: 'x.png' } });
      expect(rel.status).toBe(400);
    });

    it('refuses an add whose folders are all from another library, instead of adding it unfiled', async () => {
      const { sb, api } = await boot();
      const [file] = sourceFiles(sb, 'src', ['0-11.jpg']);
      const entries = (await history(sb)).length;
      const r = await call(api, 'POST', '/api/item/addFromPath', {
        body: { path: file, folderId: 'FOLDER-FROM-ANOTHER-LIBRARY' },
      });
      expect(r.status).toBe(400);
      expect(r.json.message).toMatch(/None of those folders/);
      expect(await history(sb)).toHaveLength(entries);
    });

    it('local files: never from the browser extension; local clients may add a file, never a folder or a file inside a library', async () => {
      const { sb, api, ext } = await boot();
      const home = join(sb.dir, 'someones-home');
      const [a] = sourceFiles(sb, 'someones-home/Pictures', ['a.jpg', 'b.jpg']);
      const folderUrl = pathToFileURL(home).href + '/';
      const fileUrl = pathToFileURL(a).href;

      // A page's image src pointing at a home folder or a file must not import it.
      const fromPage = await extPost(ext, { type: 'image', src: folderUrl, url: 'https://e.x/p' });
      expect(fromPage.status).toBe(400);
      expect((await extPost(ext, { type: 'image', src: fileUrl })).status).toBe(400);
      const images = JSON.stringify([{ src: 'https://e.x/1.png' }, { src: fileUrl }]);
      expect((await extPost(ext, { type: 'import-images', images })).status).toBe(400);
      // An extension Origin on the API port is the extension too.
      const viaApi = await call(api, 'POST', '/api/item/addFromPath', {
        headers: { Origin: 'chrome-extension://abcdefgh' },
        body: { path: a },
      });
      expect([viaApi.status, viaApi.json.message]).toEqual([
        400,
        expect.stringMatching(/extension/),
      ]);
      // The same rule agents get (localFile.ts).
      for (const path of [home, join(sb.libPath, JPG)]) {
        const r = await call(api, 'POST', '/api/item/addFromPath', { body: { path } });
        expect(r.status, path).toBe(400);
      }
      expect(await imports(sb)).toEqual([]);
    });

    it("extension saves: an image with its page as referer, a screen capture, a bookmark, and 'save all' as ONE job and ONE history entry", async () => {
      const { sb, ext } = await boot();
      const folder = await sb.host.api.createFolder('Inbox', null);
      const jpg = readFileSync(join(sb.libPath, JPG));
      const seen: { url?: string; referer?: string }[] = [];
      const images = http.createServer((req, res) => {
        seen.push({ url: req.url, referer: req.headers.referer });
        res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': jpg.length });
        res.end(jpg);
      });
      await new Promise<void>((r) => images.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${(images.address() as net.AddressInfo).port}`;
      try {
        const saved = await extPost(ext, {
          type: 'image',
          src: `${base}/pics/great%20painting.jpg`,
          title: 'Great painting',
          url: 'https://example.org/gallery',
          annotation: 'from the extension',
          star: '3',
          'tags[0]': 'one',
          'tags[1]': 'two words',
          'folderIDs[0]': folder.id,
        });
        expect(saved.json).toEqual({ status: 'success' });
        const [id] = await settled(sb, sb.itemIds);
        expect(sb.read(id)).toMatchObject({
          name: 'Great painting',
          url: 'https://example.org/gallery',
          annotation: 'from the extension',
          star: 3,
          tags: ['one', 'two words'],
          folders: [folder.id],
        });
        expect(seen[0]).toEqual({
          url: '/pics/great%20painting.jpg',
          referer: 'https://example.org/gallery',
        });
        expect((await history(sb))[0].actor).toEqual({ kind: 'user', name: 'Browser extension' });

        const shot = await extPost(ext, {
          type: 'screen capture',
          title: 'Shot',
          url: 'https://e.com',
          base64: PNG_DATA_URL,
          'tags[0]': 't',
        });
        expect(shot.json.status).toBe('success');
        const bookmark = await extPost(ext, {
          type: 'save-url',
          title: 'A page',
          url: 'https://e.com/p',
          base64: PNG_DATA_URL,
        });
        expect(bookmark.json.status).toBe('success');
        const two = await settled(sb, [...sb.itemIds, id]);
        const byName = new Map(two.map((x) => [sb.read(x).name, sb.read(x)]));
        expect(byName.get('Shot')).toMatchObject({ url: 'https://e.com', tags: ['t'] });
        expect(byName.get('A page')).toMatchObject({ ext: 'url', url: 'https://e.com/p' });

        const jobs = (await imports(sb)).length;
        const entries = (await history(sb)).length;
        const all = await allIds(sb);
        const gallery = JSON.stringify([
          { src: `${base}/1.jpg`, title: 'One' },
          { src: `${base}/2.jpg 2x`, title: 'Two' },
        ]);
        const many = await extPost(ext, {
          type: 'import-images',
          url: 'https://e.com/gallery',
          title: 'Gallery',
          images: gallery,
        });
        expect(many.json.status).toBe('success');
        const added = await settled(sb, all);
        expect(added.map((x) => sb.read(x).name).sort()).toEqual(['One', 'Two']);
        expect(sb.read(added[0]).url).toBe('https://e.com/gallery');
        expect(
          seen
            .slice(-2)
            .map((s) => s.url)
            .sort(),
        ).toEqual(['/1.jpg', '/2.jpg']);
        expect(await imports(sb)).toHaveLength(jobs + 1);
        const log = await history(sb);
        expect(log).toHaveLength(entries + 1);
        expect(log[0]).toMatchObject({ kind: 'import', itemCount: 2 });

        expect((await extPost(ext, { type: 'nope' })).status).toBe(400);
        expect((await extPost(ext, { type: 'image' })).json.status).toBe('error');
      } finally {
        await new Promise((r) => images.close(r));
      }
    });

    it('addFromPath says so plainly when the import outlasts its wait, and the file still lands', async () => {
      const { sb, api } = await boot({ server: { jobWaitMs: 1 } });
      const [file] = sourceFiles(sb, 'src', ['slow.jpg']);
      const r = await call(api, 'POST', '/api/item/addFromPath', { body: { path: file } });
      expect([r.status, r.json.message]).toEqual([
        500,
        expect.stringMatching(/^Still importing .*appear in the library when the import is done/),
      ]);
      expect(await settled(sb, sb.itemIds)).toHaveLength(1);
    });

    it("addFromPath's reply may outlast the server's idle timer: it waits for the import", async () => {
      const { sb, api } = await boot({ server: { timeoutMs: 50 } });
      const [file] = sourceFiles(sb, 'src', ['patient.jpg']);
      const t0 = Date.now();
      const r = await call(api, 'POST', '/api/item/addFromPath', { body: { path: file } });
      expect(r.status, r.text).toBe(200);
      expect(sb.read(r.json.data).name).toBe('patient');
      expect(Date.now() - t0).toBeGreaterThan(50); // so the reply really outlived the idle timer
    });
  });

  describe('reading and editing', () => {
    it('library, folders, tags and items come back in Eagle shapes', async () => {
      const { sb, api } = await boot();
      const [a, b, c] = sb.itemIds;
      const refs = await sb.host.api.createFolder('Refs', null);
      await sb.host.api.updateFolder(refs.id, { tags: ['ref'] });
      const sub = await sb.host.api.createFolder('Sub', refs.id);
      await sb.host.api.updateFolder(sub.id, { tags: ['sub'] });
      await sb.host.api.updateItems([a, b], { addTags: ['dog'] });
      await sb.host.api.updateItems([c], { addTags: ['cat'] });
      await sb.host.api.upsertTagGroup({ name: 'Pets', tags: ['dog'], color: '#ff0000' });
      const conditions = [
        { match: 'AND' as const, rules: [{ property: 'tags', method: 'contain', value: ['dog'] }] },
      ];
      await sb.host.api.createSmartFolder('Dogs', conditions);

      const lib = (await call(api, 'GET', '/api/library/info')).json.data;
      expect(lib.library).toEqual({ path: sb.libPath, name: 'Test' });
      expect(lib.applicationVersion).toBe('4.0.0');
      expect(lib.tagsGroups[0]).toMatchObject({ name: 'Pets', tags: ['dog'], color: '#ff0000' });
      const smart = lib.smartFolders[0];
      expect(Object.keys(smart)).toEqual([
        'id',
        'name',
        'description',
        'modificationTime',
        'conditions',
        'children',
      ]);
      expect(smart.modificationTime).toBeGreaterThan(0);

      const folders = (await call(api, 'GET', '/api/folder/list')).json.data;
      const refsOut = folders.find((f: { id: string }) => f.id === refs.id);
      expect(refsOut.children[0].extendTags).toEqual(['ref', 'sub']); // own tags plus ancestors'

      const tags = (await call(api, 'GET', '/api/tag/list')).json.data;
      const pets = (await sb.host.api.getLibraryState())!.tagGroups[0].id;
      expect(tags.find((t: { name: string }) => t.name === 'dog')).toMatchObject({
        imageCount: 2,
        groups: [pets],
        color: '#ff0000',
      });
      const all = (await call(api, 'GET', '/api/tag/all')).json.data;
      expect(Object.keys(all).sort()).toEqual(['groups', 'recent', 'starred', 'tags']);

      const item = (await call(api, 'GET', `/api/item/info?id=${c}`)).json.data;
      const rec = sb.read(c);
      expect(item).toMatchObject({
        id: c,
        name: rec.name,
        ext: rec.ext,
        width: rec.width,
        tags: rec.tags,
        modificationTime: rec.modificationTime,
        lastModified: rec.lastModified,
      });
      expect('star' in item).toBe(rec.star !== undefined); // unrated items carry no star, like Eagle
      expect((await call(api, 'GET', '/api/item/info?id=NOPE')).status).toBe(404);
      // Eagle URI-encodes the file name part of the thumbnail path; clients decode it.
      const thumb: string = (await call(api, 'GET', `/api/item/thumbnail?id=${c}`)).json.data;
      expect(existsSync(join(dirname(thumb), decodeURIComponent(basename(thumb))))).toBe(true);
    });

    it('never shows the children or the password of a password-protected folder', () => {
      const node = {
        id: 'F2',
        name: 'Locked',
        description: '',
        children: [],
        tags: [],
        icon: null,
        iconColor: null,
        coverId: null,
        orderBy: null,
        sortIncrease: null,
        hasPassword: true,
        modificationTime: 1,
      };
      const out = eagleFolder({ ...node, children: [{ ...node, id: 'F2A', hasPassword: false }] });
      expect(out.children).toEqual([]);
      expect(out.password).toBe('locked');
    });

    it('item/list pages, sorts and filters through the real query', async () => {
      const { sb, api } = await boot();
      const newest = (
        await sb.host.api.query({
          scope: { kind: 'all' },
          filter: {},
          sort: { by: 'IMPORT', ascending: false },
        })
      ).ids;
      const ids = (r: Res) => r.json.data.map((i: { id: string }) => i.id);
      // v1 paging: `offset` is a PAGE number (limit 3, offset 1 = the 4th to 6th).
      expect(ids(await call(api, 'GET', '/api/item/list?limit=3&offset=1'))).toEqual(
        newest.slice(3, 6),
      );
      const names = (await call(api, 'GET', '/api/item/list?orderBy=-NAME')).json.data.map(
        (i: { name: string }) => i.name,
      );
      expect(names).toHaveLength(newest.length);
      expect(names[0].localeCompare(names[names.length - 1])).toBeGreaterThanOrEqual(0);
      await sb.host.api.updateItems(newest.slice(0, 2), { addTags: ['dog'] });
      expect(ids(await call(api, 'GET', '/api/item/list?tags=dog')).sort()).toEqual(
        newest.slice(0, 2).sort(),
      );
    });

    it('folder/create lands as the caller, under an existing parent only', async () => {
      const { sb, api } = await boot();
      const made = await call(api, 'POST', '/api/folder/create', { body: { folderName: 'Fresh' } });
      expect(made.json.data).toMatchObject({ name: 'Fresh', children: [], isExpand: true });
      const sub = await call(api, 'POST', '/api/folder/create', {
        headers: { Origin: 'chrome-extension://abc' },
        body: { folderName: 'Sub', parent: made.json.data.id },
      });
      const fresh = (await sb.host.api.getLibraryState())!.folders.find(
        (f) => f.id === made.json.data.id,
      );
      expect(fresh?.children.map((c) => c.id)).toEqual([sub.json.data.id]);
      const log = await history(sb);
      expect(log[0].actor).toEqual({ kind: 'user', name: 'Browser extension' });
      expect(log[1].actor).toEqual({ kind: 'agent', name: 'API client' });
      const bad = await call(api, 'POST', '/api/folder/create', {
        body: { folderName: 'X', parent: 'NOPE' },
      });
      expect(bad.status).toBe(404);
      expect((await call(api, 'POST', '/api/folder/create', { body: {} })).status).toBe(400);
      expect((await call(api, 'GET', '/api/folder/create')).status).toBe(405);
    });

    it('copy-link pages answer 200 for known ids and tell the app', async () => {
      const opened: unknown[] = [];
      const { sb, api } = await boot({ server: { onOpen: (t) => opened.push(t) } });
      const [id] = sb.itemIds;
      const folder = (await sb.host.api.getLibraryState())!.folders[0].id;
      const r = await call(api, 'GET', `/item?id=${id}`);
      expect(r.status).toBe(200);
      expect(r.text).toContain('Opened in Boogie Browser');
      expect((await call(api, 'GET', `/folder?id=${folder}`)).status).toBe(200);
      expect((await call(api, 'GET', '/folder?id=NOPE')).status).toBe(404);
      expect(opened).toEqual([
        { kind: 'item', id },
        { kind: 'folder', id: folder },
      ]);
    });
    it("the extension's collect-window switch is kept (across restarts) and reported where the extension reads it", async () => {
      const { sb, api, ext } = await boot();
      const shown = async (port: number) => (await call(port, 'GET', '/')).json;
      expect((await shown(api)).data.showCollectModal).toBe(false);
      expect((await call(api, 'GET', '/api/preferences/collect/on')).json).toEqual({
        status: 'success',
      });
      const info = (await call(api, 'GET', '/api/application/info')).json.data;
      expect(info).toMatchObject({
        showCollectModal: true,
        preferences: { general: { showCollectModal: 'true' } },
      });
      expect((await shown(ext)).showCollectModal).toBe(true); // the old-API probe on 41593
      const again = await startEagleCompatServer(sb.host, {
        apiPort: 0,
        extPort: 0,
        log: () => {},
      });
      try {
        expect((await shown(again.apiPort as number)).data.showCollectModal).toBe(true);
      } finally {
        await again.close();
      }
      await call(api, 'GET', '/api/preferences/collect/off');
      expect((await shown(ext)).showCollectModal).toBe(false);
    });

    it("starred and recent tags come from the library's tags.json (recent: this session's API tags first)", async () => {
      const { sb, api } = await boot({ sandbox: { open: false } });
      writeFileSync(
        join(sb.libPath, 'tags.json'),
        JSON.stringify({ historyTags: ['cat', 'gone tag'], starredTags: ['cat'] }),
      );
      await sb.host.api.openLibrary(sb.libPath);
      await sb.host.api.refresh({ full: true });
      await sb.host.api.updateItems([(await allIds(sb))[0]], { addTags: ['cat'] });
      const names = (list: { name: string }[]) => list.map((t) => t.name);
      const all = (await call(api, 'GET', '/api/tag/all')).json.data;
      expect(names(all.starred)).toEqual(['cat']);
      expect(all.starred[0].imageCount).toBe(1);
      expect(names(all.recent)).toEqual(['cat', 'gone tag']); // a tag no item has any more still shows

      const [file] = sourceFiles(sb, 'src', ['t.jpg']);
      await call(api, 'POST', '/api/item/addFromPath', { body: { path: file, tags: ['fresh'] } });
      expect(names((await call(api, 'GET', '/api/tag/listRecent')).json.data)).toEqual([
        'fresh',
        'cat',
        'gone tag',
      ]);
    });
  });

  describe('libraries and status codes', () => {
    it('lists known libraries, switches by path (a folder that is not a library is a 400), and serves icons only for known libraries', async () => {
      const { sb, api } = await boot();
      expect((await call(api, 'GET', '/api/library/history')).json.data).toEqual([sb.libPath]);
      writeFileSync(join(sb.libPath, 'icon.png'), 'PNGBYTES'); // our sandbox copy
      const icon = await call(
        api,
        'GET',
        `/api/library/icon?libraryPath=${encodeURIComponent(sb.libPath)}`,
      );
      expect([icon.status, icon.text, icon.headers['content-type']]).toEqual([
        200,
        'PNGBYTES',
        'image/png',
      ]);
      // Eagle would read icon.png under any path a caller names; we only serve known libraries.
      const other = await call(
        api,
        'GET',
        `/api/library/icon?libraryPath=${encodeURIComponent(sb.dir)}`,
      );
      expect(other.status).toBe(404);

      const sw = (p: string) =>
        call(api, 'POST', '/api/library/switch', { body: { libraryPath: p } });
      expect((await sw(sb.libPath)).json.status).toBe('success');
      const notLibrary = await sw(sb.dir);
      expect([notLibrary.status, notLibrary.json.message]).toEqual([
        400,
        expect.stringContaining("doesn't look like a library"),
      ]);
      expect((await sw(join(sb.dir, 'nope'))).status).toBe(400);
      expect((await sb.host.api.getLibraryState())?.ref.path).toBe(sb.libPath); // still open
    });

    it('says 503 when no library is open, and 409 with the reason when it is read-only', async () => {
      const closed = await boot({ sandbox: { open: false } });
      for (const path of ['/api/item/list', '/api/library/info']) {
        const r = await call(closed.api, 'GET', path);
        expect([r.status, r.json.status], path).toEqual([503, 'error']);
      }
      const add = await call(closed.api, 'POST', '/api/folder/create', {
        body: { folderName: 'X' },
      });
      expect(add.status).toBe(503);

      const ro = await boot({ sandbox: { readOnly: true } });
      const folders = (await ro.sb.host.api.getLibraryState())!.folders.length;
      const made = await call(ro.api, 'POST', '/api/folder/create', {
        body: { folderName: 'X' },
      });
      expect(made.status).toBe(409);
      expect(made.json.message).toBe((await ro.sb.host.api.getLibraryState())!.readOnlyReason);
      expect((await ro.sb.host.api.getLibraryState())!.folders).toHaveLength(folders);
    });
  });
});
