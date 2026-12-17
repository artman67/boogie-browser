import { describe, expect, it } from 'vitest';
import { checkConditions } from './smartRules';

describe('checkConditions', () => {
  it('writes only the keys Eagle reads, and refuses rules that would empty the folder', () => {
    const good = {
      match: 'OR',
      junk: { deep: 1 },
      rules: [{ property: 'tags', method: 'union', value: ['Dog'], evil: 'x' }],
    };
    expect(checkConditions([good])).toEqual([
      {
        rules: [{ property: 'tags', method: 'union', value: ['Dog'] }],
        match: 'OR',
        boolean: 'TRUE',
      },
    ]);
    for (const bad of [
      [{ rules: [{ property: 'nmae', method: 'contain', value: 'x' }] }],
      [{ rules: [{ property: 'width', method: '>', value: 'big' }] }],
      // Eagle reads this as a pattern; "(" doesn't compile and would empty the folder there.
      [{ rules: [{ property: 'name', method: 'startWith', value: '(WIP' }] }],
      Array.from({ length: 31 }, () => good), // Eagle's cap is 30
      [],
    ])
      expect(() => checkConditions(bad), JSON.stringify(bad).slice(0, 80)).toThrow();
  });
});
