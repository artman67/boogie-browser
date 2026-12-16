// The smart folder rule language: every property Eagle knows, what kind of value it takes, and
// the methods and units it accepts. One table for the editor (which adds the words) and for the
// check on rules that arrive from outside (web API, agents).

export type RuleKind =
  | 'string'
  | 'numeric'
  | 'date'
  | 'tags'
  | 'folders'
  | 'type'
  | 'rating'
  | 'shape'
  | 'color'
  | 'font';

export interface PropertyRule {
  kind: RuleKind;
  /** In the order Eagle's editor lists them. */
  methods: readonly string[];
  /** fileSize and duration only. The value is in this unit. */
  units?: readonly string[];
}

const STRING = [
  'contain',
  'uncontain',
  'startWith',
  'endWith',
  'equal',
  'empty',
  'not-empty',
  'regex',
];
const NUMERIC = ['>', '>=', '=', '<', '<=', 'between'];
const DATE = ['before', 'after', 'between', 'on', 'within'];
const SET = ['union', 'intersection', 'equal', 'identity', 'empty', 'not-empty'];
const IS = ['equal', 'unequal'];

const rule = (kind: RuleKind, methods: readonly string[], units?: string[]): PropertyRule =>
  units ? { kind, methods, units } : { kind, methods };

export const SMART_RULES: Readonly<Record<string, PropertyRule>> = {
  name: rule('string', STRING),
  folderName: rule('string', STRING),
  url: rule('string', STRING),
  annotation: rule('string', STRING),
  comments: rule('string', STRING),
  camera: rule('string', STRING),
  width: rule('numeric', NUMERIC),
  height: rule('numeric', NUMERIC),
  fileSize: rule('numeric', NUMERIC, ['kb', 'mb']),
  duration: rule('numeric', NUMERIC, ['s', 'm', 'h']),
  bpm: rule('numeric', NUMERIC),
  iso: rule('numeric', NUMERIC),
  aperture: rule('numeric', NUMERIC),
  focalLength: rule('numeric', NUMERIC),
  shutter: rule('numeric', NUMERIC),
  createTime: rule('date', DATE),
  mtime: rule('date', DATE),
  btime: rule('date', DATE),
  timestamp: rule('date', DATE),
  tags: rule('tags', SET),
  folders: rule('folders', SET),
  type: rule('type', IS),
  rating: rule('rating', [...IS, 'contain']),
  shape: rule('shape', IS),
  color: rule('color', ['similar', 'accuracy', 'grayscale']),
  fontActivated: rule('font', ['activate', 'deactivate']),
};

/** Own keys only, so a property named "toString" or "__proto__" is unknown, not a crash. */
export const ruleFor = (property: unknown): PropertyRule | undefined =>
  typeof property === 'string' && Object.hasOwn(SMART_RULES, property)
    ? SMART_RULES[property]
    : undefined;
