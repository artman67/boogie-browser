// Up, Down and Enter for a list driven from a text box (the pickers, the palette, the folder
// searches): the box keeps the keyboard, one row is highlighted, and it stays in view.
import { tick } from 'svelte';

interface Options {
  count: () => number;
  /** The scrolling list. */
  list: () => HTMLElement | null | undefined;
  /** The highlighted row inside `list`. */
  selector?: string;
  /** -1 means no row is highlighted (Enter then acts on what was typed). */
  allowNone?: boolean;
  /** Moving past either end goes round to the other. */
  wrap?: boolean;
}

export class ListNav {
  hi = $state(0);
  #o: Options;

  constructor(o: Options) {
    this.#o = o;
  }

  /** The highlighted row, kept inside the list as it shrinks. */
  get at(): number {
    return Math.max(Math.min(this.hi, this.#o.count() - 1), this.#o.allowNone ? -1 : 0);
  }

  /** Highlight row `i` and scroll it into view. */
  go(i: number): void {
    const n = this.#o.count();
    if (!this.#o.wrap) this.hi = Math.max(Math.min(i, n - 1), this.#o.allowNone ? -1 : 0);
    else if (n) this.hi = ((i % n) + n) % n;
    else return;
    void tick().then(() =>
      this.#o
        .list()
        ?.querySelector(this.#o.selector ?? '.hi')
        ?.scrollIntoView({ block: 'nearest' }),
    );
  }

  move(d: number): void {
    this.go(this.at + d);
  }

  /** Up, Down and Enter (which calls `pick` with the highlighted row). True if it used the key. */
  key(e: KeyboardEvent, pick: (i: number, e: KeyboardEvent) => void): boolean {
    if (e.isComposing) return false;
    if (e.key === 'ArrowDown') this.move(1);
    else if (e.key === 'ArrowUp') this.move(-1);
    else if (e.key === 'Enter') pick(this.at, e);
    else return false;
    e.preventDefault();
    return true;
  }
}
