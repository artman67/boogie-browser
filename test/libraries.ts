// Which library a test uses. Shared by the unit tests, the end-to-end harness (plain Node runs this
// file with its types stripped) and `npm run dev:web`.
//
// Tests run on the small libraries committed in test/fixtures/libraries (made by
// test/fixtures/build.mjs), so every machine gets the same results. The owner's private sample
// libraries are not in the repo: a test that truly needs one asks privateLibrary() and skips
// with NO_PRIVATE_LIBRARY when it is null.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

/** 'sample': 3 tagged pictures and one folder. 'pictures': 12 small untagged jpgs. */
export const fixtureLibrary = (name: 'sample' | 'pictures'): string =>
  join(ROOT, 'test/fixtures/libraries', `${name}.library`);

/**
 * A private sample library, or null on a clone without it. 'sample' is 3 items as Eagle wrote
 * them; 'art-archive' is 5.4k items (6 GB). Never write to one: copy it first.
 */
export function privateLibrary(name: 'sample' | 'art-archive'): string | null {
  const path = join(ROOT, 'private/research/sandbox/templates', `${name}.library`);
  return existsSync(join(path, 'metadata.json')) ? path : null;
}

export const NO_PRIVATE_LIBRARY = 'needs a private sample library that is not in the repo';
