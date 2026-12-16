import { describe, expect, it } from 'vitest';
import type { TagGroup } from '../../../shared/types';
import { moveTagToGroup } from './tagManager';

const g = (id: string, tags: string[]): TagGroup => ({
  id,
  name: id,
  tags,
  color: null,
  description: '',
});

describe('moving a tag into a group', () => {
  const groups = [g('one', ['sketch', 'draft']), g('two', ['final'])];

  it('takes it out of its other groups by default (Eagle keeps a tag in one group), adding first', () => {
    const changed = moveTagToGroup(groups, 'sketch', 'two', false);
    expect(changed.map((x) => [x.id, x.tags])).toEqual([
      ['two', ['final', 'sketch']],
      ['one', ['draft']],
    ]);
  });
  it('keeps it in both when Alt is held', () => {
    const changed = moveTagToGroup(groups, 'sketch', 'two', true);
    expect(changed.map((x) => x.id)).toEqual(['two']);
    expect(changed[0].tags).toEqual(['final', 'sketch']);
  });
  it('does nothing when it is already there', () => {
    expect(moveTagToGroup(groups, 'draft', 'one', false)).toEqual([]);
  });
});
