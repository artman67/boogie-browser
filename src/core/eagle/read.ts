// Tolerant readers. Reading never repairs anything and never writes.
import { isUtf8 } from 'node:buffer';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ItemRecord, LibraryRecord } from '../../shared/types';
import { LibraryUnreadableError } from './errors';
import { isItemId } from './ids';
import { isBlankOrNul, isPlainObject, parseJson } from './json';
import { MTIME_FILE, ROOT_METADATA, childPath, imagesDir, itemDir, metadataPath } from './paths';

/** A parsed JSON document plus the exact text it came from. */
export interface Doc<T> {
  value: T; // JSON.parse result; key order preserved; unknown keys kept
  text: string; // exact bytes read (utf8)
}

/** Eagle and Dropbox both write non-atomically, so a parse failure may just be mid-write. */
export const RETRY_DELAY_MS = 500;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function pathExists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

type JsonRead =
  | { status: 'ok'; text: string; value: unknown }
  | { status: 'missing' }
  | { status: 'blank'; text: string } // empty or all-NUL
  | { status: 'corrupt'; text: string; reason: string };

interface ReadOpts {
  tries: number;
  delayMs: number;
  /** Report bytes that are not valid UTF-8 instead of letting them become U+FFFD, which a write would bake in. */
  strict: boolean;
  accept: (v: unknown) => boolean;
  wrongShape: string;
  /** Root and mtime.json can be blank mid-write; a blank item or small file is permanent damage. */
  retryBlank: boolean;
}

/** Read and parse one JSON file, re-reading a bad parse in case it was caught mid-write. */
async function readJsonFile(path: string, o: ReadOpts): Promise<JsonRead> {
  let last: JsonRead = { status: 'missing' };
  for (let attempt = 0; attempt < o.tries; attempt++) {
    if (attempt > 0) await sleep(o.delayMs);
    let text: string;
    try {
      const buf = await readFile(path);
      text = buf.toString('utf8');
      if (o.strict && text.includes('\ufffd') && !isUtf8(buf))
        return { status: 'corrupt', text, reason: 'not valid UTF-8' };
    } catch (err) {
      if (isMissing(err)) return { status: 'missing' };
      throw err;
    }
    try {
      const value = parseJson<unknown>(text);
      if (o.accept(value)) return { status: 'ok', text, value };
      last = { status: 'corrupt', text, reason: o.wrongShape };
    } catch (err) {
      if (!isBlankOrNul(text)) last = { status: 'corrupt', text, reason: (err as Error).message };
      else if (o.retryBlank) last = { status: 'blank', text };
      else return { status: 'blank', text };
    }
  }
  return last;
}

// ───────────────────────── root metadata.json ─────────────────────────

export async function readRootDoc(
  root: string,
  delayMs = RETRY_DELAY_MS,
  strict = false,
): Promise<Doc<LibraryRecord>> {
  const path = join(root, ROOT_METADATA);
  const r = await readJsonFile(path, {
    tries: 5, // over about 2 s
    delayMs,
    strict,
    accept: isPlainObject,
    wrongShape: 'not a JSON object',
    retryBlank: true,
  });
  if (r.status === 'ok') return { value: r.value as LibraryRecord, text: r.text };
  const reason =
    r.status === 'missing'
      ? 'metadata.json is missing'
      : r.status === 'blank'
        ? 'empty or zero-filled'
        : r.reason;
  throw new LibraryUnreadableError(path, reason);
}

// ───────────────────────── items ─────────────────────────

/** What reading an item file or one of the small root files found. */
type DocRead<T> =
  | { status: 'ok'; doc: Doc<T> }
  | { status: 'missing' }
  | { status: 'blank' } // empty or all-NUL: real libraries hold hundreds of these item files
  | { status: 'corrupt'; reason: string };

function asDocRead<T>(r: JsonRead): DocRead<T> {
  if (r.status === 'ok') return { status: 'ok', doc: { value: r.value as T, text: r.text } };
  if (r.status === 'corrupt') return { status: 'corrupt', reason: r.reason };
  return { status: r.status };
}

export async function readItemFile(
  root: string,
  id: string,
  delayMs = RETRY_DELAY_MS,
  strict = false,
): Promise<DocRead<ItemRecord>> {
  if (!isItemId(id)) return { status: 'missing' };
  const r = await readJsonFile(metadataPath(root, id), {
    tries: 3, // over about 1 s
    delayMs,
    strict,
    accept: isPlainObject,
    wrongShape: 'not a JSON object',
    retryBlank: false,
  });
  return asDocRead<ItemRecord>(r);
}

/** `readdir(images)`: entries named `<id>.info` with a 13- or 36-char id. Everything else is ignored. */
export async function listItemIds(root: string): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(imagesDir(root));
  } catch (err) {
    if (isMissing(err)) return [];
    throw err;
  }
  const ids: string[] = [];
  for (const n of names) {
    if (!n.endsWith('.info')) continue;
    const id = n.slice(0, -5);
    if (isItemId(id)) ids.push(id);
  }
  return ids;
}

// ───────────────────────── mtime.json ─────────────────────────

type MtimeRead =
  | { status: 'ok'; text: string; value: Record<string, unknown>; map: Record<string, number> }
  | { status: 'missing' }
  | { status: 'blank'; text: string } // empty or all-NUL: nothing in it to lose
  | { status: 'corrupt'; text: string; reason: string }; // has content we can't parse: never write over it

/**
 * `mtime.json`, with its status. Eagle treats a missing, empty or unparseable file as `{}` when it
 * reads, but a writer must tell them apart: content that won't parse may be mid-write (Eagle's
 * copy-then-delete move, a Dropbox download), so `retries` re-reads it before giving up.
 */
export async function readMtimeDoc(root: string, retries = 0, delayMs = 300): Promise<MtimeRead> {
  const r = await readJsonFile(join(root, MTIME_FILE), {
    tries: retries + 1,
    delayMs,
    strict: false,
    accept: isPlainObject,
    wrongShape: 'not a JSON object',
    retryBlank: true,
  });
  if (r.status !== 'ok') return r;
  const value = r.value as Record<string, unknown>;
  const map: Record<string, number> = {};
  for (const [k, v] of Object.entries(value))
    if (typeof v === 'number' && Number.isFinite(v)) map[k] = v;
  return { status: 'ok', text: r.text, value, map };
}

// ───────────────────────── tags.json, saved-filters.json ─────────────────────────

/**
 * One of the small JSON files at the library root that Eagle writes atomically (tags.json,
 * saved-filters.json). `shape` says whether a parsed value is the kind of JSON the file holds.
 */
export async function readSmallJson<T>(
  root: string,
  file: string,
  shape: (v: unknown) => boolean,
  delayMs = RETRY_DELAY_MS,
): Promise<DocRead<T>> {
  const r = await readJsonFile(join(root, file), {
    tries: 3,
    delayMs,
    strict: true,
    accept: shape,
    wrongShape: 'not the expected kind of JSON',
    retryBlank: false,
  });
  return asDocRead<T>(r);
}

// ───────────────────────── finding the files inside an item folder ─────────────────────────

/**
 * A sync service's marker on a conflicted copy. The one pattern used everywhere.
 * - Dropbox (and Nextcloud): "x (Sam's conflicted copy 2026-05-25).json",
 *   "x (conflicted copy 2026-05-25 (2)).json", "x (conflicted copy 2026-05-25) (2).json", and the
 *   case-only clash "x (Case Conflict).jpg" / "x (Case Conflict 1).jpg".
 * - Syncthing: "x.sync-conflict-20260525-101010-ABCDEFG.json" (the last part names the device).
 * - Older ownCloud clients: "x_conflict-20260525-101010.json".
 * Not OneDrive ("x-PC.jpg"), iCloud ("x 2.jpg") or Google Drive ("x (1).jpg"): those look too
 * much like names people give files themselves.
 */
const CONFLICT_MARKER =
  /\s?\((?:[^()]*?conflicted copy[^()]*?(?: \(\d+\))?|case conflict(?: \d+)?)\)(?: \(\d+\))?|\.sync-conflict-\d{8}-\d{6}-[A-Z0-9]{7}(?=\.[^.]*$|$)|_conflict-\d{8}-\d{6}(?=\.[^.]*$|$)/i;
const SKIP_NAMES = new Set(['metadata.json', '.ds_store', 'desktop.ini', 'thumbs.db']);

/** If `fileName` is a sync service's conflicted copy, the name it is a copy of; otherwise null. */
export function conflictedCopyBase(fileName: string): string | null {
  const m = CONFLICT_MARKER.exec(fileName);
  return m ? fileName.slice(0, m.index) + fileName.slice(m.index + m[0].length) : null;
}

export function isConflictedCopy(fileName: string): boolean {
  return CONFLICT_MARKER.test(fileName);
}

/** NFC + trim: how a record name is compared with a file name on disk (25 NFD names, 24 leading spaces). */
const norm = (s: string) => s.normalize('NFC').trim();

function isOriginalCandidate(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    !SKIP_NAMES.has(lower) &&
    !lower.endsWith('_thumbnail.png') &&
    !lower.endsWith('.bk') &&
    !lower.endsWith('.tmp') &&
    !fileName.startsWith('~$') &&
    !isConflictedCopy(fileName)
  );
}

async function safeChild(dir: string, fileName: string): Promise<string | null> {
  try {
    const p = childPath(dir, fileName);
    return (await pathExists(p)) ? p : null;
  } catch {
    return null; // a name with a slash in it can never be a file in this folder
  }
}

/** The original file: `<name>.<ext>`, else a name/ext match ignoring NFC/NFD, spaces and ext case, else the only candidate. */
export async function findOriginal(
  root: string,
  id: string,
  rec: Pick<ItemRecord, 'name' | 'ext'>,
): Promise<string | null> {
  const dir = itemDir(root, id);
  const exact = await safeChild(dir, `${rec.name}.${rec.ext}`);
  if (exact) return exact;
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return null;
  }
  const candidates = entries.filter(isOriginalCandidate);
  const wantExt = String(rec.ext ?? '').toLowerCase();
  const wantBase = norm(String(rec.name ?? ''));
  for (const e of candidates) {
    const dot = e.lastIndexOf('.');
    if (dot < 0 || e.slice(dot + 1).toLowerCase() !== wantExt) continue;
    if (norm(e.slice(0, dot)) === wantBase) return join(dir, e);
  }
  return candidates.length === 1 ? join(dir, candidates[0]) : null;
}

/** `<name>_thumbnail.png`, else the best other `*_thumbnail.png` (content may be WebP, JPEG or PNG). */
export async function findThumbnail(
  root: string,
  id: string,
  rec: Pick<ItemRecord, 'name'>,
): Promise<string | null> {
  const dir = itemDir(root, id);
  const exact = await safeChild(dir, `${rec.name}_thumbnail.png`);
  if (exact) return exact;
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return null;
  }
  const thumbs = entries
    .filter((e) => e.endsWith('_thumbnail.png') && !e.startsWith('~$') && !isConflictedCopy(e))
    .sort();
  if (thumbs.length === 0) return null;
  const wantBase = norm(String(rec.name ?? ''));
  const match = thumbs.find((e) => norm(e.slice(0, -'_thumbnail.png'.length)) === wantBase);
  return join(dir, match ?? thumbs[0]);
}
