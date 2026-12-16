// Every code path that creates, replaces, renames or removes anything inside a library calls
// assertWritable() first. In the app that allows everything: libraries open editable, and
// History undoes any change. Tests and development fence writes in, so a bug there can't reach
// a real library: with BOOGIE_WRITABLE_ROOTS set (colon-separated) or after setWritableRoots(),
// only paths inside those folders may be written. No roots means no fence.
import { existsSync, realpathSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';

export class WriteBlockedError extends Error {
  constructor(
    readonly target: string,
    reason: string,
  ) {
    super(`Write blocked (${reason}): ${target}`);
    this.name = 'WriteBlockedError';
  }
}

let roots: string[] = fromEnv();

function fromEnv(): string[] {
  const raw = process.env.BOOGIE_WRITABLE_ROOTS;
  return raw ? raw.split(':').filter(Boolean).map(canonical) : [];
}

/** Resolve symlinks through the nearest existing ancestor, so a link can't smuggle a write out. */
export function canonical(p: string): string {
  let cur = resolve(p);
  const tail: string[] = [];
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    tail.unshift(cur.slice(parent.length + (parent.endsWith(sep) ? 0 : 1)));
    cur = parent;
  }
  const real = existsSync(cur) ? realpathSync(cur) : cur;
  return tail.length ? resolve(real, ...tail) : real;
}

function inside(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);
}

/** Replace the fence (tests). The BOOGIE_WRITABLE_ROOTS folders are always kept. */
export function setWritableRoots(list: string[]): void {
  roots = [...new Set([...fromEnv(), ...list.map(canonical)])];
}

export function whyNotWritable(target: string): string | null {
  if (!roots.length) return null;
  const t = canonical(target);
  return roots.some((r) => inside(t, r)) ? null : 'outside the writable roots';
}

export function isWritable(target: string): boolean {
  return whyNotWritable(target) === null;
}

export function assertWritable(target: string): void {
  const why = whyNotWritable(target);
  if (why) throw new WriteBlockedError(target, why);
}
