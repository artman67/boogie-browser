// App settings at <config>/settings.json.
import { join } from 'node:path';
import { DEFAULT_SETTINGS, type AppSettings } from '../../shared/types';
import { readJsonFile, writeFileAtomic } from './fsutil';

type Check = (v: unknown) => unknown; // returns the cleaned value, or undefined when invalid

const oneOf =
  (...allowed: string[]): Check =>
  (v) =>
    typeof v === 'string' && allowed.includes(v) ? v : undefined;
const bool: Check = (v) => (typeof v === 'boolean' ? v : undefined);
const int =
  (min: number, max: number): Check =>
  (v) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(max, Math.max(min, Math.round(v)))
      : undefined;

const CHECKS: { [K in keyof AppSettings]-?: Check } = {
  layout: oneOf('justified', 'masonry', 'grid', 'list'),
  thumbSize: int(60, 1000),
  showNames: bool,
  showMeta: bool,
  showSubfolderContents: bool,
  doubleClickAction: oneOf('detail', 'reference', 'open'),
  eagleCompatApi: bool,
  mcpEnabled: bool,
  mcpPort: int(0, 65535),
  bulkConfirmThreshold: int(1, 1_000_000),
};

/**
 * Merge `input` onto `base`. Unknown keys are dropped, so a settings.json from an older build (say
 * with the removed `writableRoots`) loads cleanly and loses the key on the next save. A bad value
 * is ignored when reading the file (so a hand-edited typo can't brick the app) and rejected when
 * the UI sets it.
 */
function mergeSettings(base: AppSettings, input: unknown, strict: boolean): AppSettings {
  const next: Record<string, unknown> = { ...base };
  if (input && typeof input === 'object') {
    for (const key of Object.keys(CHECKS) as (keyof AppSettings)[]) {
      const raw = (input as Record<string, unknown>)[key];
      if (raw === undefined) continue;
      const clean = CHECKS[key](raw);
      if (clean === undefined) {
        if (strict) throw new Error(`"${key}" has a value that is not allowed.`);
        continue;
      }
      next[key] = clean;
    }
  }
  return next as unknown as AppSettings;
}

export interface SettingsStore {
  get(): AppSettings;
  load(): Promise<AppSettings>;
  update(patch: Partial<AppSettings>): Promise<AppSettings>;
}

export function createSettingsStore(configDir: string): SettingsStore {
  const file = join(configDir, 'settings.json');
  let current: AppSettings = { ...DEFAULT_SETTINGS };
  let saving: Promise<unknown> = Promise.resolve();
  return {
    get: () => current,
    async load() {
      current = mergeSettings(DEFAULT_SETTINGS, await readJsonFile(file), false);
      return current;
    },
    async update(patch) {
      const prev = current;
      const next = mergeSettings(current, patch, true);
      // Set before the write, so a save that overlaps this one builds on it instead of losing it.
      // Writes go one at a time, so the file ends up with the last one.
      current = next;
      const write = saving.then(() => writeFileAtomic(file, JSON.stringify(next, null, 2) + '\n'));
      saving = write.catch(() => {});
      try {
        await write;
      } catch (e) {
        if (current === next) current = prev;
        throw e;
      }
      return next;
    },
  };
}
