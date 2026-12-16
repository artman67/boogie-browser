// Merging a Dropbox conflicted copy into the library's file, and deciding which copies are only
// noise. Pure functions: no fs, no electron.
export { basesUntil, pickBases, SLACK_MS } from './bases';
export { mergeItem } from './item';
export { redundant } from './normalize';
export { diffRoot, foldersLeaving, mergeRoot } from './root';
export { mergeTags } from './tags';
export {
  certain,
  questionsOf,
  summarize,
  takeAnswers,
  takeCertain,
  type Diff,
  type Rec,
} from './types';
