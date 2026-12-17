// The right-click menu on the picture in the detail view and quick look. It acts on the item on
// screen (the grid's menu acts on the selection); the entries are lib/itemMenu's.
import { openContextMenu, type MenuItem } from '../../lib/contextMenu.svelte';
import { itemMenu } from '../../lib/itemMenu';
import { ui } from '../../lib/stores/ui.svelte';
import { onScreen } from './actions';
import { viewer } from './state.svelte';

/** What the video player can do with the frame on screen. */
export interface FrameActions {
  copy(): void;
  save(): void;
  asThumbnail(): void;
}

export function frameMenuItems(f: FrameActions): MenuItem[] {
  return [
    { label: 'Copy frame', command: 'viewer.copyFrame', run: () => f.copy() },
    { label: 'Save frame…', command: 'viewer.saveFrame', run: () => f.save() },
    { label: 'Use this frame as the thumbnail', edits: true, run: () => f.asThumbnail() },
  ];
}

export function openItemMenu(e: MouseEvent, id: string): void {
  const p = viewer.player;
  const frames =
    p?.kind === 'video' && p.copyFrame && p.saveFrame && p.frameAsThumbnail
      ? frameMenuItems({ copy: p.copyFrame, save: p.saveFrame, asThumbnail: p.frameAsThumbnail })
      : undefined;
  openContextMenu(
    e,
    itemMenu({ ids: [id], id, from: 'viewer', opts: onScreen, list: ui.viewer?.ids, frames }),
  );
}
