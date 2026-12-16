// Checks smart folder conditions that arrive from outside (Eagle API v2 smartFolder/create and
// update, the MCP smart folder tool) before they are written into the library, the way Eagle's own
// API checks them: known property, a method that property takes, and a value of the right shape.
// A bad rule would otherwise land in the library's metadata.json and quietly empty the folder,
// here and in Eagle.
import { ruleFor, SMART_RULES } from '../../shared/smartRules';
import type { SmartCondition, SmartRule } from '../../shared/types';

const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** Eagle's editor and API both stop at 30 conditions per folder and 30 rules per condition. */
const MAX = 30;

/**
 * startWith, endWith and regex values are read as lowercased patterns, here and in Eagle. An
 * invalid startWith or endWith pattern empties the whole smart folder in both apps, and an
 * invalid regex matches nothing, so neither is accepted.
 */
function patternOf(method: string, value: string): { source: string; flags: string } | null {
  const v = value.toLowerCase();
  if (method === 'startWith') return { source: `^${v}`, flags: 'i' };
  if (method === 'endWith') return { source: `${v}$`, flags: 'i' };
  if (method === 'regex') return { source: v, flags: 'g' };
  return null;
}

function compiles(p: { source: string; flags: string }): boolean {
  try {
    new RegExp(p.source, p.flags);
    return true;
  } catch {
    return false;
  }
}

/** A value with no objects inside: a string, a number, or a flat list of them. */
function plainValue(v: unknown): unknown {
  if (typeof v === 'string' || isNum(v)) return v;
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string' || isNum(x));
  return '';
}

/** One rule as it will be written: only the keys Eagle reads, checked like Eagle's API checks them. */
function checkRule(r: unknown, where: string): SmartRule {
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error(`${where}: not a rule.`);
  const { property, method, value } = r as SmartRule;
  const spec = ruleFor(property);
  if (!spec)
    throw new Error(
      `${where}: unknown property ${JSON.stringify(property)}. Known: ${Object.keys(SMART_RULES).join(', ')}.`,
    );
  if (typeof method !== 'string' || !spec.methods.includes(method))
    throw new Error(
      `${where}: ${property} takes the methods ${spec.methods.join(', ')}, not ${JSON.stringify(method)}.`,
    );
  const out: SmartRule = { property, method, value: plainValue(value) };
  const bad = (shape: string) => new Error(`${where}: ${property} ${method} needs ${shape}.`);
  const { kind } = spec;
  const valueless =
    method === 'empty' || method === 'not-empty' || method === 'grayscale' || kind === 'font';
  if (valueless) {
    // No value to check.
  } else if (kind === 'tags' || kind === 'folders') {
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string'))
      throw bad('a list of names');
  } else if (kind !== 'numeric' && kind !== 'date') {
    if (typeof value !== 'string') throw bad('a text value');
    const pattern = patternOf(method, value);
    if (pattern && !compiles(pattern))
      throw new Error(
        `${where}: Eagle reads ${property} ${method} ${JSON.stringify(value)} as a pattern, and it is not a valid one. Put a backslash before ( ) [ ] { } * + ? . ^ $ | to match them as plain characters.`,
      );
  } else {
    const n = method === 'between' ? 2 : 1;
    if (!Array.isArray(value) || value.length < n || !value.slice(0, n).every(isNum))
      throw bad(n === 2 ? 'two numbers, [from, to]' : 'a number, as [n]');
    // Eagle's editor always writes two slots for numbers.
    out.value = kind === 'numeric' ? [value[0], isNum(value[1]) ? value[1] : 0] : value.slice(0, n);
  }
  if (spec.units) {
    const unit = (r as SmartRule).unit ?? spec.units[property === 'fileSize' ? 1 : 0];
    if (!spec.units.includes(unit as string))
      throw new Error(`${where}: ${property} unit must be one of ${spec.units.join(', ')}.`);
    out.unit = unit;
  }
  if (property === 'shape' && value === 'custom') {
    const { width, height } = r as { width?: unknown; height?: unknown };
    if (!isNum(width) || !isNum(height)) throw bad('width and height numbers for a custom shape');
    out.width = width;
    out.height = height;
  }
  return out;
}

/** The conditions as they will be written, or an Error saying plainly what is wrong. */
export function checkConditions(raw: unknown): SmartCondition[] {
  if (!Array.isArray(raw) || !raw.length)
    throw new Error('conditions must be a list of at least one condition.');
  if (raw.length > MAX) throw new Error(`At most ${MAX} conditions, as in Eagle.`);
  return raw.map((c, i) => {
    const where = `condition ${i + 1}`;
    if (!c || typeof c !== 'object' || Array.isArray(c))
      throw new Error(`${where}: not an object.`);
    const cond = c as SmartCondition;
    if (!Array.isArray(cond.rules) || !cond.rules.length)
      throw new Error(`${where}: rules must be a list of at least one rule.`);
    if (cond.rules.length > MAX) throw new Error(`${where}: at most ${MAX} rules, as in Eagle.`);
    const match = cond.match ?? 'AND';
    if (match !== 'AND' && match !== 'OR') throw new Error(`${where}: match must be AND or OR.`);
    const boolean = cond.boolean ?? 'TRUE';
    if (boolean !== 'TRUE' && boolean !== 'FALSE')
      throw new Error(`${where}: boolean must be TRUE or FALSE.`);
    // Only the keys Eagle reads: anything else from the caller stays out of metadata.json.
    return {
      rules: cond.rules.map((r, j) => checkRule(r, `${where}, rule ${j + 1}`)),
      match,
      boolean,
    };
  });
}
