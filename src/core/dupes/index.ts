// Duplicate finder: exact copies by content, near-copies by perceptual hash, and the pure
// planning of a merge. The service composes this with the journal and the library.
export { IMAGE_EXTS, MAX_CLUSTER, pictureHashes, scanDuplicates, type ScanSource } from './scan';
export { planMerge } from './planMerge';
