// What the tab row's right-click menus offer.
import { openContextMenu, type MenuItem } from '../../lib/contextMenu.svelte';
import { revealThing } from '../../lib/reveal';
import { openReference } from '../../lib/files';
import { tabItem, tabs } from '../../lib/stores/tabs.svelte';
import { popOut } from '../viewer/actions';

const reopen = (): MenuItem => ({
  label: 'Reopen closed tab',
  command: 'tabs.reopen',
  disabled: !tabs.canReopen,
  run: () => tabs.reopen(),
});

export function tabMenu(e: MouseEvent, key: string): void {
  const t = tabs.get(key);
  if (!t) return;
  const id = tabItem(t);
  openContextMenu(e, [
    { label: 'Pop out into its own window', run: () => popOut(key) },
    { label: 'Open in reference window', run: () => openReference(id, t.ids) },
    {
      label: 'Show in library',
      run: () => (tabs.show(null), revealThing({ kind: 'item', id })),
    },
    { separator: true },
    { label: 'Close tab', command: 'tabs.close', run: () => tabs.close(key) },
    {
      label: 'Close other tabs',
      disabled: tabs.list.length < 2,
      run: () => tabs.closeOthers(key),
    },
    reopen(),
  ]);
}

export function libraryTabMenu(e: MouseEvent): void {
  openContextMenu(e, [
    { label: 'Close all item tabs', run: () => tabs.list.forEach((t) => tabs.close(t.key)) },
    reopen(),
  ]);
}
