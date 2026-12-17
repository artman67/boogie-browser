// CoreApi on top of the host: reads go straight to the open library's query engine and index,
// writes go through the operation files with `actor` recorded as who did it.
import type { CoreApi } from '../../shared/api';
import type { Actor } from '../../shared/types';
import { resolveConflict } from './conflicts';
import { copyToLibrary, listLibraryFolders } from './copyToLibrary';
import * as dupes from './dupeOps';
import * as folders from './folderOps';
import { currentCounts } from './group';
import * as imports from './importOps';
import type { CoreService } from './host';
import * as items from './itemOps';
import { queryWithLooks } from './looksQuery';
import * as filters from './savedFilters';
import * as tags from './tagOps';
import { buildLibraryState } from './state';
import { setTagStarred } from './tagsFile';
import * as undoOps from './undo';
import * as versions from './versionOps';

/** The actor for everything the UI does. */
export const USER: Actor = { kind: 'user', name: 'You' };

/**
 * Every method is an own property (the IPC layer only calls own functions of `api`). Library
 * calls go to the library the window shows, or with `libraryId` always to that library (agents:
 * what the window shows must never decide where they write).
 */
export function makeApi(svc: CoreService, actor: Actor, libraryId?: string): CoreApi {
  const pinned = () => {
    const s = svc.sessionById(libraryId!);
    if (!s) throw new Error('That library was closed. Try again.');
    return s;
  };
  const S = libraryId ? pinned : () => svc.need();
  return {
    // ── Libraries ──
    listLibraries: () => svc.listLibraries(),
    openLibrary: (path) => svc.openLibrary(path),
    createLibrary: (parentDir, name) => svc.createLibrary(parentDir, name),
    addLibrary: (path) => svc.addLibrary(path),
    // The read-only tick is the user's own brake: agents and the browser extension never move it.
    // The extension acts as a 'user' too (its saves are yours), so this checks for the UI itself.
    // Forgetting a library drops its tick (opening it again re-adds it editable), so it is the same.
    forgetLibrary: async (path) => {
      if (actor !== USER) throw new Error('Only you can remove a library from the list.');
      return svc.forgetLibrary(path);
    },
    setLibraryOptions: async (path, opts) => {
      if (actor !== USER && opts.readOnly !== undefined)
        throw new Error('Only you can make a library read-only or editable, in Libraries.');
      return svc.setLibraryOptions(path, opts);
    },
    relocateLibrary: (path, newPath) => svc.relocateLibrary(path, newPath),
    getLibraryState: async () => {
      if (!libraryId) return svc.getLibraryState();
      const s = svc.sessionById(libraryId);
      return s ? buildLibraryState(s) : null;
    },
    closeLibrary: () => svc.closeLibrary(),

    // ── Query ──
    query: async (req) => {
      const s = S();
      const r = await queryWithLooks(s, svc.looks, req);
      return req.oneVersion ? versions.oneVersionEach(s, r) : r;
    },
    getBriefs: async (ids) => versions.withVersionCounts(S(), S().query.briefs(ids)),
    getItem: async (id) => versions.withVersionInfo(S(), S().query.items([id]))[0] ?? null,
    getItems: async (ids) => versions.withVersionInfo(S(), S().query.items(ids)),
    getCounts: async () => currentCounts(S()),
    listTags: async () => S().index.tags(),
    suggest: async (text, kinds, limit = 8) => S().query.suggest(text, kinds, limit),

    // ── Item mutations ──
    updateItems: async (ids, patch) => items.updateItems(S(), actor, ids, patch),
    trashItems: async (ids) => items.trashItems(S(), actor, ids),
    restoreItems: async (ids) => items.restoreItems(S(), actor, ids),
    deletePermanently: async (ids) => items.deletePermanently(S(), actor, ids),
    emptyTrash: async () => items.emptyTrash(S(), actor),
    reorderItems: async (folderId, ids, beforeId) =>
      items.reorderItems(S(), actor, folderId, ids, beforeId),
    renameItems: async (ids, template, opts) => items.renameItems(S(), actor, ids, template, opts),
    refreshThumbnails: async (ids) => items.refreshThumbnails(S(), actor, ids),
    setCustomThumbnail: async (id, imagePath) =>
      items.setCustomThumbnail(S(), actor, id, imagePath),
    setCustomThumbnailBytes: async (id, bytes) =>
      items.setCustomThumbnailBytes(S(), actor, id, bytes),

    // ── Folders / smart folders / tags / quick access ──
    createFolder: async (name, parentId, opts) =>
      folders.createFolder(S(), actor, name, parentId, opts),
    updateFolder: async (id, patch) => folders.updateFolder(S(), actor, id, patch),
    moveFolder: async (id, parentId, index) => folders.moveFolder(S(), actor, id, parentId, index),
    deleteFolder: async (id, opts) => folders.deleteFolder(S(), actor, id, opts),
    createSmartFolder: async (name, conditions, parentId, opts) =>
      folders.createSmartFolder(S(), actor, name, conditions, parentId, opts),
    updateSmartFolder: async (id, patch) => folders.updateSmartFolder(S(), actor, id, patch),
    deleteSmartFolder: async (id) => folders.deleteSmartFolder(S(), actor, id),
    setQuickAccess: async (entries) => folders.setQuickAccess(S(), actor, entries),
    renameTag: async (from, to) => tags.renameTag(S(), actor, from, to),
    deleteTag: async (name) => tags.deleteTag(S(), actor, name),
    upsertTagGroup: async (group) => tags.upsertTagGroup(S(), actor, group),
    deleteTagGroup: async (id) => tags.deleteTagGroup(S(), actor, id),

    // ── Import ──
    importPaths: async (paths, opts) => imports.importPaths(S(), actor, paths, opts),
    findExistingFiles: async (paths) => imports.findExistingFiles(S(), paths),
    importUrl: async (url, opts) => imports.importUrl(S(), actor, url, opts),
    importBytes: async (bytes, fileName, opts) =>
      imports.importBytes(S(), actor, bytes, fileName, opts),
    importBookmark: async (url, title, opts) =>
      imports.importBookmark(S(), actor, url, title, opts),
    importBatch: async (entries) => imports.importBatch(S(), actor, entries),

    // ── Duplicates ──
    findDuplicates: async (opts) => dupes.findDuplicates(S(), opts),
    mergeDuplicates: async (opts) => dupes.mergeDuplicates(S(), actor, opts),

    // ── Version groups ──
    getVersionGroup: async (id) => versions.getVersionGroup(S(), id),
    listVersionGroups: async () => versions.listVersionGroups(S()),
    findVersions: async (id, opts) => versions.findVersions(S(), svc.looks, id, opts),
    suggestVersions: async (opts) => versions.suggestVersions(S(), svc.looks, opts),
    linkVersions: async (sets, opts) => versions.linkVersions(S(), actor, sets, opts),
    unlinkVersions: async (ids) => versions.unlinkVersions(S(), actor, ids),
    setBestVersion: async (id) => versions.setBestVersion(S(), actor, id),
    dissolveVersionGroup: async (groupId) => versions.dissolveVersionGroup(S(), actor, groupId),
    rejectVersions: async (ids) => versions.rejectVersions(S(), actor, ids),

    // ── History ──
    listHistory: async (opts) => {
      const s = libraryId ? svc.sessionById(libraryId) : svc.session;
      return s && !s.closed ? s.journal.list(s.ref.id, opts) : [];
    },
    undo: async (groupId) => undoOps.undo(S(), actor, groupId),
    redo: async () => undoOps.redo(S(), actor),
    // "Keep theirs" on a "may have written an old copy" entry: no file changes, so it works
    // read-only too; the entry is marked resolved in the journal.
    keepTheirs: async (groupId) => void undoOps.keepTheirs(S(), groupId),

    // ── Jobs / status / settings ──
    listJobs: async () => svc.jobs.list(),
    cancelJob: async (jobId) => svc.jobs.cancel(jobId),
    getStatus: () => svc.getStatus(),
    getSettings: async () => svc.getSettings(),
    setSettings: async (patch) => svc.setSettings(patch),
    refresh: (opts) => svc.refresh(opts),

    // ── Starred tags, saved filters, conflicts, other libraries, agents ──
    setTagStarred: async (names, starred) => setTagStarred(S(), actor, names, starred),
    saveFilter: async (name, filter) => filters.saveFilter(S(), actor, name, filter),
    updateSavedFilter: async (index, expectName, patch, expectKey) =>
      filters.updateSavedFilter(S(), actor, index, expectName, patch, expectKey),
    deleteSavedFilter: async (index, expectName, expectKey) =>
      filters.deleteSavedFilter(S(), actor, index, expectName, expectKey),
    moveSavedFilter: async (from, to, expectName, expectKey) =>
      filters.moveSavedFilter(S(), actor, from, to, expectName, expectKey),
    sortFolders: async (parentId) => folders.sortFolders(S(), actor, parentId),
    resolveConflict: async (relPath, takeCopy) => resolveConflict(S(), actor, relPath, takeCopy),
    copyToLibrary: async (ids, targetPath, opts) =>
      copyToLibrary(S(), actor, ids, targetPath, opts),
    listLibraryFolders: async (path) => listLibraryFolders(S(), path),
    // Only you pause or resume agents: an agent must not be able to resume itself.
    setAgentPaused: async (name, paused) => {
      if (actor.kind !== 'user') throw new Error('Only you can pause or resume an agent.');
      svc.agentPauses.set(name, paused);
    },

    // ── Picture search: a 690 MB download is the user's call, never an agent's ──
    getPictureSearch: () => svc.pictureSearch(),
    downloadPictureSearch: async () => {
      if (actor !== USER) throw new Error('Only you can download picture search, in Settings.');
      return svc.downloadPictureSearch();
    },
    deletePictureSearch: async () => {
      if (actor !== USER) throw new Error('Only you can delete picture search, in Settings.');
      return svc.looks.remove();
    },
  };
}
