import { describe, expect, it } from 'vitest';
import type { LibraryRecord } from '../../shared/types';
import { rootChangeParts } from './rootChanges';

describe('rootChangeParts', () => {
  it('the same folders with their keys in another order are no change', () => {
    const before = {
      folders: [
        {
          id: 'A',
          name: 'Sketches',
          children: [{ id: 'B', name: 'Hands', tags: [], icon: 'star', password: '' }],
          tags: [],
          iconColor: 'red',
          orderBy: 'NAME',
          sortIncrease: true,
        },
      ],
      quickAccess: [{ type: 'folder', id: 'A' }],
    } as unknown as LibraryRecord;
    // What the other person's Eagle writes back: its own key order for every record.
    const after = {
      folders: [
        {
          sortIncrease: true,
          orderBy: 'NAME',
          iconColor: 'red',
          tags: [],
          children: [{ password: '', icon: 'star', tags: [], name: 'Hands', id: 'B' }],
          name: 'Sketches',
          id: 'A',
        },
      ],
      quickAccess: [{ id: 'A', type: 'folder' }],
    } as unknown as LibraryRecord;
    expect(rootChangeParts(before, after)).toEqual([]);
    (after.folders[0] as { iconColor?: string }).iconColor = 'blue';
    expect(rootChangeParts(before, after)).toEqual(['changed folder “Sketches”']);
  });
});
