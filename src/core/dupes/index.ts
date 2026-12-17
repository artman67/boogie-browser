// Duplicate finder: exact copies by content, near-copies by perceptual hash, and the pure
// planning of a merge. The service composes this with the journal and the library.
export { MAX_CLUSTER, scanDuplicates, type ScanSource } from './scan';
export { planMerge } from './planMerge';
