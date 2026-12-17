// Batch rename templates (Eagle's tokens). Pure: no I/O. The service writes these names and the
// rename picker previews them with the same function.
//   *     the original name
//   %N    running number from `start`, zero-padded to the width of the last number
//   %D    date added as YYYYMMDD        %DD   YYYY-MM-DD        %DDD  YYYY-MM-DD HH.mm.ss
//   %T    the item's tags joined by ", "
// find/replace (plain text, or a regular expression) runs after the template. Dates use local time.

export interface RenameSource {
  name: string;
  tags: string[];
  /** Date added, ms. */
  importedAt: number;
}

export interface RenameOptions {
  start?: number;
  find?: string;
  replace?: string;
  regex?: boolean;
  /** How many items the whole batch has, when `sources` is only the first few (for %N padding). */
  total?: number;
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** Only whole numbers from 0 up; anything else means 1. */
function normalizeStart(n: unknown): number {
  return Number.isInteger(n) && (n as number) >= 0 ? (n as number) : 1;
}

/** Null when the pattern is fine, else the engine's message. */
export function regexError(pattern: string): string | null {
  try {
    new RegExp(pattern, 'g');
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Not a valid pattern';
  }
}

function formatDate(ms: number, token: 'D' | 'DD' | 'DDD'): string {
  const d = new Date(ms);
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (token === 'DD') return day;
  if (token === 'D') return day.replace(/-/g, '');
  return `${day} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
}

/** New names for `sources`, in order (also the numbering order). Throws on a bad regex. */
export function expandRenameTemplate(
  template: string,
  sources: readonly RenameSource[],
  opts: RenameOptions = {},
): string[] {
  const start = normalizeStart(opts.start);
  const width = String(start + Math.max(0, (opts.total ?? sources.length) - 1)).length;
  let find: RegExp | null = null;
  if (opts.find) {
    try {
      find = opts.regex ? new RegExp(opts.find, 'g') : null;
    } catch {
      throw new Error(`"${opts.find}" is not a valid search pattern.`);
    }
  }

  return sources.map((src, i) => {
    let out = '';
    for (let p = 0; p < template.length;) {
      const rest = template.slice(p);
      if (template[p] === '*') {
        out += src.name;
        p += 1;
      } else if (rest.startsWith('%DDD')) {
        out += formatDate(src.importedAt, 'DDD');
        p += 4;
      } else if (rest.startsWith('%DD')) {
        out += formatDate(src.importedAt, 'DD');
        p += 3;
      } else if (rest.startsWith('%D')) {
        out += formatDate(src.importedAt, 'D');
        p += 2;
      } else if (rest.startsWith('%N')) {
        out += pad(start + i, width);
        p += 2;
      } else if (rest.startsWith('%T')) {
        out += src.tags.join(', ');
        p += 2;
      } else {
        out += template[p];
        p += 1;
      }
    }
    if (opts.find) {
      out = find
        ? out.replace(find, opts.replace ?? '')
        : out.split(opts.find).join(opts.replace ?? '');
    }
    return out;
  });
}
