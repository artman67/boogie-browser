// Thumbnail zoom with Ctrl+wheel (pinch on a trackpad sends the same), as an attachment for the
// grid's scroller: `{@attach thumbZoom(() => isList)}`. The list layout has no thumbnails to
// zoom, but Ctrl+wheel still must not zoom the whole page there.
import { setThumbSize } from '../../lib/prefs';
import { view } from '../../lib/stores/view.svelte';

export function thumbZoom(isList: () => boolean) {
  return (el: HTMLElement) => {
    // Small wheel steps add up in thumbFloat so a slow pinch still zooms.
    let thumbFloat = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault(); // otherwise the browser zooms the whole page
      if (isList()) return;
      if (Math.abs(thumbFloat - view.thumbSize) > 1) thumbFloat = view.thumbSize;
      thumbFloat = Math.min(
        400,
        Math.max(80, thumbFloat - Math.max(-20, Math.min(20, e.deltaY * 0.15))),
      );
      setThumbSize(thumbFloat);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  };
}
