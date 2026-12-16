import { describe, expect, it } from 'vitest';
import { stepList } from './keys';

describe('reference window keys', () => {
  it('steps through the app list, else the page URL, always including the opened item', () => {
    expect(stepList('b', ['a', 'b', 'c'], '')).toEqual(['a', 'b', 'c']);
    expect(stepList('b', undefined, '?window=reference&item=b&items=a,b,c')).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(stepList('z', [], '?items=a,b')).toEqual(['z', 'a', 'b']);
    expect(stepList('z', undefined, '')).toEqual(['z']);
  });
});
