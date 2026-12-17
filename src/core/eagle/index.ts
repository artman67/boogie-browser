// The Eagle format adapter: the ONLY code that reads or writes files inside a library.
export { Library, openLibrary, type ItemWrite, type JournalSink } from './library';
export { createLibrary, probeLibrary } from './create';
export type { Doc } from './read';
export type { NewItemInit } from './newItem';
export type { SavedFilterEntry, TagsFile } from './rootWrite';
export * from './errors';
export { sanitizeItemName, sanitizeFolderName, capUtf8 } from './names';
export * from './edits';
export * from './root';
export * from './order';
export { conflictedCopyBase, isConflictedCopy } from './read';
export { childPath } from './paths';
