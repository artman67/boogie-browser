// How a shortcut is shown to the user. A shortcut is written once, in its command's `keys`
// (lib/commands.svelte.ts); menus, tooltips and the shortcuts list format it from there.
import { commands } from './commands.svelte';

const PRETTY: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
  Delete: 'Del',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
};

/** A key string's parts for display: 'Ctrl+ArrowLeft' -> ['Ctrl', '←']. */
export function keyParts(key: string): string[] {
  const parts = key.split('+');
  if (key.endsWith('+')) parts.splice(-2, 2, '+'); // "Ctrl++" and "+" end in the plus key itself
  return parts.map((p) => PRETTY[p] ?? p);
}

/** One display format for a key string: 'Ctrl+Shift+E' -> 'Ctrl Shift E'. */
export function keyLabel(key: string): string {
  return keyParts(key).join(' ');
}

/** The first key of a registered command, formatted; undefined when it has none. */
export function shortcut(id: string): string | undefined {
  const key = commands.list.find((c) => c.id === id)?.keys?.[0];
  return key ? keyLabel(key) : undefined;
}

/** "Label (Ctrl O)", or the label alone when the command has no key. */
export function withShortcut(label: string, id: string): string {
  const k = shortcut(id);
  return k ? `${label} (${k})` : label;
}
