// Hover preview: videos scrub with the mouse, GIFs play, audio plays. One tile at a time, after
// the pointer has rested on it for a moment. The grid reports which tile is under the pointer.
import { canPlayVideo, fileKind } from '../../lib/fileKinds';
import { items } from '../../lib/stores/items.svelte';
import type { ItemBrief } from '../../../shared/types';

export type HoverKind = 'video' | 'gif' | 'audio';

/** GIFs and animated WebP/AVIF play, videos scrub with the mouse, audio plays. */
export function hoverKind(b: ItemBrief): HoverKind | null {
  const ext = b.ext.toLowerCase();
  if (ext === 'gif' || (b.animated && ['webp', 'avif', 'png', 'apng'].includes(ext))) return 'gif';
  const k = fileKind(ext);
  if (k === 'video' && canPlayVideo(ext)) return 'video';
  if (k === 'audio') return 'audio';
  return null;
}

export class HoverPreview {
  /** The tile being previewed, with what to play. */
  current = $state<{ id: string; kind: HoverKind; src: string } | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private id: string | null = null;

  /** The pointer is over this tile (or none). Nothing starts while a rubber band is drawn. */
  over(id: string | null, bandActive: boolean) {
    if (id === this.id) return;
    this.end();
    if (!id || bandActive) return;
    this.id = id;
    const b = items.brief(id);
    if (!b) return;
    const kind = hoverKind(b);
    if (!kind) return;
    this.timer = setTimeout(async () => {
      const full = await items.loadFull(id).catch(() => null);
      if (this.id === id && full) this.current = { id, kind, src: full.fileUrl };
    }, 300);
  }

  end = () => {
    clearTimeout(this.timer);
    this.id = null;
    if (this.current) this.current = null;
  };

  destroy() {
    clearTimeout(this.timer);
  }
}
