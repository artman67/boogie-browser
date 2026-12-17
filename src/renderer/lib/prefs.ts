// View preferences you change as you browse (zoom, layout, names...). They're app settings, so
// each change is saved. Only these user actions save; nothing saves on its own at startup, so a
// slow first load can never write the defaults over your settings.
import { writeJSON } from './storage';
import { library } from './stores/library.svelte';
import { view } from './stores/view.svelte';
import type { AppSettings } from '../../shared/types';

export const ZOOM_MIN = 80;
export const ZOOM_MAX = 400;

/** The slider, Ctrl+wheel and Ctrl+= / Ctrl+-. Saved once you stop (500 ms). */
export function setThumbSize(size: number): void {
  const next = Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, size)));
  if (next !== view.thumbSize)
    void library.updateSettings({ thumbSize: next }, { debounceMs: 500 });
}

export const zoomBy = (delta: number) => setThumbSize(view.thumbSize + delta);

export const LAYOUTS: { id: AppSettings['layout']; label: string }[] = [
  { id: 'justified', label: 'Justified' },
  { id: 'masonry', label: 'Waterfall' },
  { id: 'grid', label: 'Grid' },
  { id: 'list', label: 'List' },
];

/** The thumbnail layout "Icons" uses: the app-wide layout, unless that is the list. */
export const iconsLayout = (): AppSettings['layout'] =>
  view.layout === 'list' ? 'justified' : view.layout;

/**
 * The layout on screen. Each folder remembers Icons or Details on its own; one never set opens
 * in Details if it holds only subfolders (like a file manager), else in the app-wide layout.
 */
export function shownLayout(): AppSettings['layout'] {
  const s = view.scope;
  if (s.kind !== 'folder') return view.layout;
  let mode = view.folderViews[s.id];
  if (!mode) {
    const onlyFolders =
      !!library.folder(s.id)?.node.children.length && library.counts?.folders[s.id]?.own === 0;
    if (!onlyFolders) return view.layout;
    mode = 'details';
  }
  return mode === 'details' ? 'list' : iconsLayout();
}

/** In a folder, picking a layout is remembered for that folder; a thumbnail layout also becomes the app-wide one. */
export function setLayout(layout: AppSettings['layout']): void {
  if (view.scope.kind === 'folder') {
    view.setFolderView(view.scope.id, layout === 'list' ? 'details' : 'icons');
    if (layout === 'list') return;
  }
  void library.updateSettings({ layout });
}

export const toggleNames = () => library.updateSettings({ showNames: !view.showNames });
export const toggleMeta = () => library.updateSettings({ showMeta: !view.showMeta });

export function toggleSubfolders(): Promise<boolean> {
  const on = !view.showSubfolderContents;
  const saved = library.updateSettings({ showSubfolderContents: on });
  // A folder already on screen switches over without becoming a new step in the back list.
  if (view.scope.kind === 'folder') {
    view.scope = { ...view.scope, includeSubfolders: on };
    view.run(0);
  }
  return saved;
}

export function toggleOneVersion(): void {
  view.oneVersion = !view.oneVersion;
  writeJSON('oneVersion', view.oneVersion);
  view.run(0);
}

export function toggleChecker(): void {
  view.checker = !view.checker;
  writeJSON('gridChecker', view.checker);
}
