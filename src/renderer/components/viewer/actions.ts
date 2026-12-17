// The viewer's own actions: windows, tabs and video frames. Edits to the item on screen go through
// lib/itemActions with `onScreen`: the tiles are hidden behind the viewer, so every change says so
// in a toast, and an item that leaves the view also leaves the list the viewer steps through.
import { api, inElectron } from '../../lib/api';
import { canEdit, fail, mutate } from '../../lib/edit';
import { deleteForever, isTrashed, trash, type ActOpts } from '../../lib/itemActions';
import { around, tabItem, tabs } from '../../lib/stores/tabs.svelte';
import { ui } from '../../lib/stores/ui.svelte';

/** The item's place in the list after `id` is taken out of it (the next one moves up). */
export function indexAfterRemoval(ids: readonly string[], index: number, id: string): number {
  const at = ids.indexOf(id);
  if (at < 0) return index;
  const left = ids.length - 1;
  return Math.max(0, Math.min(at < index ? index - 1 : index, left - 1));
}

/** Take items out of the viewer's list; close the viewer when nothing is left. */
function dropFromViewer(gone: string[]): void {
  for (const id of gone) {
    const v = ui.viewer;
    if (!v || !v.ids.includes(id)) continue;
    const ids = v.ids.filter((x) => x !== id); // a new array: the grid's result may be this same list
    ui.viewer = ids.length ? { ...v, ids, index: indexAfterRemoval(v.ids, v.index, id) } : null;
  }
}

/** How the viewer's edits (lib/itemActions) report: a toast for each, and gone items leave the list. */
export const onScreen: ActOpts = { toast: 'short', onGone: dropFromViewer };

/** Del: to the trash, and on to the next item. An item already in the trash is deleted for good. */
export const trashOrDelete = (id: string) =>
  (isTrashed(id) ? deleteForever : trash)([id], onScreen);

/** A tab into its own window, stepping through the same list. The tab closes here. */
export async function popOut(key: string): Promise<void> {
  const t = tabs.get(key);
  if (!t) return;
  try {
    await api.openViewerWindow(tabItem(t), around(t.ids, t.index, 2000).ids);
    tabs.close(key, false);
  } catch (e) {
    fail(e);
  }
}

/** In a pop-out window: back to a tab in the main window, and this window closes. */
export async function putBack(): Promise<void> {
  const v = ui.viewer;
  const id = v?.ids[v.index];
  if (!v || !id) return;
  try {
    await api.popInViewer(id, around(v.ids, v.index, 2000).ids);
    await api.windowControl('close');
  } catch (e) {
    fail(e);
  }
}

/** A pop-out's title dragged onto the main window: { id, ids } as JSON (see tabs/DockTarget). */
export const TAB_DRAG = 'application/x-boogie-tab';

/**
 * In a pop-out window: drag the title onto the main window to put it back in the tabs. (Wayland
 * doesn't tell an app where its windows are, so dropping the window itself can't be noticed.)
 */
export function dragToTabs(e: DragEvent): void {
  const v = ui.viewer;
  const id = v?.ids[v.index];
  if (!v || !id || !e.dataTransfer) return;
  e.dataTransfer.setData(TAB_DRAG, JSON.stringify({ id, ids: around(v.ids, v.index, 2000).ids }));
  e.dataTransfer.effectAllowed = 'move';
}

/** The main window took it: this window's job is done. */
export function draggedToTabs(e: DragEvent): void {
  if (e.dataTransfer?.dropEffect === 'move') void api.windowControl('close');
}

/** In a pop-out window: the main window comes forward with the item selected in the grid. */
export async function showInMainWindow(id: string): Promise<void> {
  try {
    await api.showInMainWindow(id);
  } catch (e) {
    fail(e);
  }
}

// ── video frames (Shift+C copies the frame, Shift+S saves it) ──

/** The frame on screen as PNG. The video must be same-origin or loaded with crossorigin. */
function frameBlob(v: HTMLVideoElement): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  const g = c.getContext('2d');
  if (!g || !c.width || !c.height)
    return Promise.reject(new Error('There is no frame to grab yet.'));
  g.drawImage(v, 0, 0);
  return new Promise((done, failed) =>
    c.toBlob((b) => (b ? done(b) : failed(new Error('Could not grab this frame.'))), 'image/png'),
  );
}

/** "clip.mp4" at 83.4 s -> "clip 1m23s.png" (a name that sorts and says where it came from). */
function frameFileName(itemName: string, seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return `${itemName} ${m ? `${m}m` : ''}${String(s % 60).padStart(m ? 2 : 1, '0')}s.png`;
}

export async function copyFrame(v: HTMLVideoElement): Promise<void> {
  try {
    const blob = await frameBlob(v);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    ui.toast('Copied the frame', { kind: 'ok', ms: 2000 });
  } catch (e) {
    fail(e, 'Could not copy the frame: ');
  }
}

/** A download: Electron asks where to save it, a browser uses its downloads folder. */
export async function saveFrame(v: HTMLVideoElement, itemName: string): Promise<void> {
  try {
    const blob = await frameBlob(v);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = frameFileName(itemName, v.currentTime);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (!inElectron) ui.toast(`Saved ${a.download}`, { kind: 'ok', ms: 2500 });
  } catch (e) {
    fail(e, 'Could not save the frame: ');
  }
}

/** "Set as cover": the frame becomes the item's thumbnail, written into the library. */
export async function frameAsThumbnail(v: HTMLVideoElement, id: string): Promise<void> {
  if (!canEdit()) return;
  try {
    const bytes = new Uint8Array(await (await frameBlob(v)).arrayBuffer());
    await mutate(() => api.setCustomThumbnailBytes!(id, bytes), 'Changed the thumbnail');
  } catch (e) {
    fail(e);
  }
}
