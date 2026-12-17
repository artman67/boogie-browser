// Keeps the grid's scroll position when the layout changes. Zooming, resizing or a refreshed
// result should not throw you somewhere else: anchor on the primary selected item if it is on
// screen, else on the first visible tiles. A new scope, filter or sort starts at the top instead.
// Also the scrolling the keyboard needs: where to start, and bringing a tile into view.
// Call once while the grid component initializes (it sets up effects).
import { untrack } from 'svelte';
import { selection } from '../../lib/stores/selection.svelte';
import { view } from '../../lib/stores/view.svelte';
import { toContent, toScrollTop, visibleRange, type Layout, type TallScroll } from './layout';

interface GridView {
  scroller(): HTMLElement | undefined;
  layout(): Layout;
  ids(): string[];
  /** Distance from the top of the scroller to the first tile row. */
  origin(): number;
  scale(): TallScroll;
  viewH(): number;
  /** Height of the sticky header tiles must stay below (the list layout's column header). */
  head(): number;
  /** Tell the grid's window about a scroll before the DOM catches up. */
  setScrollTop(top: number): void;
}

export function keepScroll(g: GridView) {
  type Seen = { layout: Layout; ids: string[]; origin: number; scale: TallScroll };
  let prev: Seen | null = null;
  let pendingScroll: number | null = null;
  let lastSig = '';
  let freshView = false;

  $effect.pre(() => {
    const sig = JSON.stringify([view.scope, view.filter, view.sort]);
    untrack(() => {
      if (sig !== lastSig) {
        lastSig = sig;
        freshView = true;
      }
    });
  });

  $effect.pre(() => {
    const L = g.layout();
    const idsNow = g.ids();
    const originNow = g.origin();
    const sc = g.scale();
    untrack(() => {
      const old = prev;
      prev = { layout: L, ids: idsNow, origin: originNow, scale: sc };
      if (!old || old.layout === L || !g.scroller()) return;
      pendingScroll = anchoredScroll(old, L, idsNow, originNow, sc);
      if (pendingScroll !== null) g.setScrollTop(pendingScroll);
    });
  });

  // After the DOM has the new content height, apply the scroll.
  $effect(() => {
    void g.layout();
    const el = g.scroller();
    if (pendingScroll !== null && el) {
      el.scrollTop = pendingScroll;
      pendingScroll = null;
    }
  });

  function anchoredScroll(
    old: Seen,
    L: Layout,
    idsNow: string[],
    originNow: number,
    sc: TallScroll,
  ): number | null {
    if (freshView && old.ids !== idsNow) {
      freshView = false;
      return 0;
    }
    const st = g.scroller()!.scrollTop;
    if (st === 0) return null;
    const viewH = g.viewH();
    const O = old.layout;
    const top = toContent(old.scale, st) - old.origin;
    const cands: number[] = [];
    const p = selection.primary ? old.ids.indexOf(selection.primary) : -1;
    if (p >= 0 && O.y[p] + O.h[p] + O.captionH > top && O.y[p] < top + viewH) cands.push(p);
    const { lo: a, hi: b } = visibleRange(O, top, top + viewH);
    for (let i = a; i < b && cands.length < 6; i++)
      if (O.y[i] + O.h[i] + O.captionH > top) cands.push(i);
    for (const i of cands) {
      const ni = old.ids === idsNow ? i : idsNow.indexOf(old.ids[i]);
      if (ni >= 0) return toScrollTop(sc, Math.max(0, originNow + L.y[ni] - (O.y[i] - top)));
    }
    // Nothing we were looking at is in the new list.
    return cands.length ? 0 : null;
  }

  /** The first tile at least partly on screen: where keyboard movement starts with nothing selected. */
  function firstVisibleIndex(): number {
    const layout = g.layout();
    const viewH = g.viewH();
    const top = toContent(g.scale(), g.scroller()?.scrollTop ?? 0) - g.origin();
    const { lo: a, hi: b } = visibleRange(layout, top, top + viewH);
    for (let i = a; i < b; i++) if (layout.y[i] + layout.h[i] + layout.captionH > top) return i;
    return Math.min(a, Math.max(0, g.ids().length - 1));
  }

  /** Scroll just enough to show tile `i`, clear of the header and the selection bar. */
  function reveal(i: number) {
    const el = g.scroller();
    if (!el) return;
    const layout = g.layout();
    const scale = g.scale();
    const viewH = g.viewH();
    const head = g.head();
    const y = g.origin() + layout.y[i];
    const tileH = layout.h[i] + layout.captionH;
    const bottomRoom = selection.count >= 2 ? 72 : 12; // keep clear of the selection bar
    const top = toContent(scale, el.scrollTop);
    // Rounded outwards: in a scaled layout one scrolled px is more than one layout px.
    if (y - 12 < top + head)
      el.scrollTop = Math.floor(toScrollTop(scale, Math.max(0, y - 12 - head)));
    else if (y + tileH + bottomRoom > top + viewH)
      el.scrollTop = Math.ceil(toScrollTop(scale, y + tileH + bottomRoom - viewH));
  }

  return { firstVisibleIndex, reveal };
}
