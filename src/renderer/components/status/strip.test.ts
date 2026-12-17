import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '../../../shared/types';
import {
  externalText,
  offlineWarning,
  oldCopiesText,
  protectionText,
  portLines,
  syncText,
} from './strip';

const entry = (actorName: string, label: string): HistoryEntry => ({
  groupId: 'g',
  libraryId: 'l',
  actor: { kind: 'external', name: actorName },
  label,
  at: 0,
  itemIds: [],
  itemCount: 0,
  kind: 'external',
  undoable: false,
  undoneBy: null,
});

describe('status strip words', () => {
  it('names who made an outside change without saying it twice', () => {
    expect(externalText(entry('Sam', 'Sam added 12 items to Prix de Rome'))).toBe(
      'Sam added 12 items to Prix de Rome',
    );
    expect(externalText(entry('Sam', 'Added 12 items to Prix de Rome'))).toBe(
      'Sam added 12 items to Prix de Rome',
    );
    // A stand-in is not a person: the label stands alone.
    const label = 'Changed outside Boogie: edited 1 item';
    expect(externalText(entry('Outside Boogie', label))).toBe(label);
  });
  it('uses the sync detail from the core, with fixed words as the fallback', () => {
    expect(syncText({ state: 'syncing', detail: 'Syncing 3 files…' })).toBe('Syncing 3 files…');
    expect(syncText({ state: 'offline', detail: ' ' })).toBe('Dropbox is offline');
  });
  it('lists what is listening, or why nothing is', () => {
    expect(portLines({ eagleApi: 41595, extension: 41593, mcp: 41597, reason: null })).toEqual([
      'Browser extension API on 41595',
      'Extension link on 41593',
      'MCP on 41597',
    ]);
    expect(
      portLines({
        eagleApi: null,
        extension: null,
        mcp: null,
        reason: 'Another app is using 41595',
      }),
    ).toEqual(['Another app is using 41595']);
  });
});

describe('they use Eagle', () => {
  it('says whether they have it open and how many of your changes they have not picked up', () => {
    const p = (active: boolean, pending: number) => ({ active, lastSeen: 1, pending });
    expect(protectionText(p(true, 3), 'Sam')).toBe(
      'Sam has it open · 3 of your changes not picked up yet',
    );
    expect(protectionText(p(false, 1), null)).toBe(
      'The other person doesn’t have it open · 1 of your changes not picked up yet',
    );
    expect(protectionText(p(false, 0), 'Sam')).toBeNull();
    expect(protectionText(undefined, 'Sam')).toBeNull();
  });
  it('counts changes that may have been overwritten, naming who when known', () => {
    const p = { active: false, lastSeen: null, pending: 0 };
    expect(oldCopiesText({ ...p, oldCopies: 3 }, 'Sam')).toBe(
      '3 of your changes may have been overwritten by Sam',
    );
    expect(oldCopiesText({ ...p, oldCopies: 1 }, null)).toBe(
      '1 of your changes may have been overwritten by the other person',
    );
    expect(oldCopiesText(p, 'Sam')).toBeNull();
  });
});

describe('the Dropbox offline warning', () => {
  const sync = (state: 'idle' | 'offline') => ({ state, detail: '', conflicts: [] });
  it('warns while Dropbox is offline, naming the other person when known', () => {
    expect(offlineWarning(sync('offline'), false, 'Sam')).toBe(
      'Dropbox isn’t syncing. Anything you change now may clash with Sam’s changes later.',
    );
    expect(offlineWarning(sync('offline'), false, null)).toBe(
      'Dropbox isn’t syncing. Anything you change now may clash with the other person’s changes later.',
    );
  });
  it('stays quiet when there is nothing to clash with or nothing to change', () => {
    expect(offlineWarning(sync('offline'), true, 'Sam')).toBeNull(); // read-only
    expect(offlineWarning(sync('idle'), false, 'Sam')).toBeNull();
    expect(offlineWarning({ conflicts: [] }, false, 'Sam')).toBeNull(); // not shared or not in Dropbox
  });
});
