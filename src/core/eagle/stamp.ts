// How Boogie picks the timestamps it writes (item `lastModified`, root `modificationTime`).
//
// 1. Backdated. A running Eagle that has the library open elsewhere skips an item edit whose
//    mtime.json value is less than 500 ms behind ITS clock (so it doesn't react to its own saves).
//    A plain `Date.now()` from a machine whose clock runs ahead of theirs by more than the delivery
//    delay is skipped every time. So values start a minute in the past. Why 60 s: clocks synced by
//    NTP or Windows Time are normally within a second or two, and a week of drift on poor hardware
//    stays well under a minute, while a minute changes nothing anyone sees (Eagle shows and sorts
//    by the files' own dates and `modificationTime`; it compares `lastModified` only with
//    mtime.json and with the root's `modificationTime`, see 2). A bigger skew is detected from
//    their writes and shown as a warning (service/protection/clock.ts). The value still goes above
//    the file's own and mtime.json's: Eagle re-reads an item only when it goes up.
// 2. Items stay newer than the root. Eagle's UI treats an item whose only folder it doesn't know as
//    unfiled when the item's `lastModified` is older than the library's `modificationTime` (a folder
//    deleted after the item was saved), and its next save of
//    the item then writes that. "Create a folder, then move items into it" must keep the items newer
//    than that root, or an item update reaching their Eagle before the new folder loses its folder.
//    So the root is backdated the same way and item values stay above the root's current value.
//    (Not covered: if both sides edit folders within the same minute and the sync service keeps
//    ours as the winner of a conflicted copy, their Eagle may keep its in-memory root, since
//    backdating can put ours at or below its own time; the conflict dialog is the backstop there.)

/** How far Boogie's timestamps are set back (see above). */
export const SKEW_MARGIN_MS = 60_000;

/** A value this far in our future is somebody's broken clock: never build on it. */
const FUTURE_LIMIT_MS = 24 * 60 * 60_000;

/**
 * An item's new `lastModified`: backdated, above the file's own value (`prev`), above what
 * mtime.json holds for it (`entry`), and above the root's `modificationTime` (`root`).
 */
export function itemStamp(now: number, prev: number, entry: number, root: number): number {
  const rootFloor = root <= now + FUTURE_LIMIT_MS ? root + 1 : 0;
  return Math.ceil(Math.max(now - SKEW_MARGIN_MS, prev + 1, entry + 1, rootFloor));
}

/** The root's new `modificationTime`: backdated like items, above its previous value. */
export function rootStamp(now: number, prev: number): number {
  return Math.ceil(Math.max(now - SKEW_MARGIN_MS, prev + 1));
}
