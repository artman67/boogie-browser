// Turns the raw root metadata.json into the LibraryState the UI shows.
import type {
  FolderRecord,
  SmartFolderRecord,
  FolderNode,
  LibraryState,
  SmartFolderNode,
  TagGroup,
} from '../../shared/types';
import { loadSavedFilters, savedFilterInfos } from './savedFilters';
import { loadTagsFile } from './tagsFile';
import type { Session } from './types';
import { loadVersions } from './versionOps';

export function folderNode(f: FolderRecord): FolderNode {
  return {
    id: f.id,
    name: f.name,
    description: f.description ?? '',
    children: (f.children ?? []).map(folderNode),
    tags: f.tags ?? [],
    icon: f.icon ?? null,
    iconColor: f.iconColor ?? null,
    coverId: f.coverId ?? null,
    orderBy: f.orderBy ?? null,
    sortIncrease: f.sortIncrease ?? null,
    hasPassword: !!f.password,
    modificationTime: f.modificationTime,
  };
}

function smartNode(f: SmartFolderRecord): SmartFolderNode {
  return {
    id: f.id,
    name: f.name,
    description: f.description ?? '',
    icon: f.icon ?? null,
    iconColor: f.iconColor ?? null,
    conditions: f.conditions ?? [],
    children: (f.children ?? []).map(smartNode),
    orderBy: f.orderBy ?? null,
    sortIncrease: f.sortIncrease ?? null,
    ...(typeof f.modificationTime === 'number' ? { modificationTime: f.modificationTime } : {}),
  };
}

export function buildLibraryState(s: Session): LibraryState {
  const root = s.root;
  const tagGroups: TagGroup[] = (root.tagsGroups ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    tags: g.tags ?? [],
    color: g.color ?? null,
    description: g.description ?? '',
  }));
  return {
    ref: s.ref,
    readOnly: s.readOnly,
    readOnlyReason: s.readOnlyReason,
    readOnlyKind: s.readOnlyKind,
    applicationVersion: root.applicationVersion ?? '', // a library with none opens read-only
    modificationTime: root.modificationTime,
    folders: (root.folders ?? []).map(folderNode),
    smartFolders: (root.smartFolders ?? []).map(smartNode),
    quickAccess: root.quickAccess ?? [],
    tagGroups,
    indexing: s.indexing ? { ...s.indexing } : null,
    // tags.json and saved-filters.json arrive a moment after the library opens (see loadLibraryFiles).
    ...(s.tagsFile !== undefined
      ? {
          starredTags: [...(s.tagsFile?.starred ?? [])],
          recentTags: [...(s.tagsFile?.recent ?? [])],
        }
      : {}),
    ...(s.savedFilterEntries !== undefined
      ? { savedFilters: savedFilterInfos(s.savedFilterEntries ?? []) }
      : {}),
  };
}

/**
 * tags.json, saved-filters.json and boogie-versions.json: read when the library opens and whenever
 * the watcher sees one change (`which`). The UI hears about it through a `library` event when
 * something changed (version groups: an itemsChanged for the items whose groups changed).
 */
export async function loadLibraryFiles(
  s: Session,
  which?: 'tags' | 'savedFilters' | 'versions',
): Promise<void> {
  const only = (w: typeof which) => which === undefined || which === w;
  const changed = await Promise.all([
    only('tags') ? loadTagsFile(s) : false,
    only('savedFilters') ? loadSavedFilters(s) : false,
    only('versions') ? loadVersions(s).then(() => false) : false,
  ]);
  if (changed.some(Boolean) && !s.closed) s.env.emit('library', buildLibraryState(s));
}
