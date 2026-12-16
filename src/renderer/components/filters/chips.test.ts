import { describe, expect, it } from 'vitest';
import { describeFilter, presetRange } from './chips';

const ctx = {
  folderName: (id: string) => `Folder ${id}`,
  now: new Date(2026, 8, 28, 14, 30).getTime(),
};
const text = (f: Parameters<typeof describeFilter>[0]) =>
  describeFilter(f, ctx).map((c) => c.title);

describe('describeFilter', () => {
  it('recognizes date presets and otherwise prints the range', () => {
    expect(text({ importedAt: presetRange('7d', ctx.now) })).toEqual(['Imported: Last 7 days']);
    expect(
      text({
        importedAt: { min: new Date(2026, 0, 1).getTime(), max: new Date(2026, 1, 1).getTime() },
      }),
    ).toEqual(['Imported: 2026/01/01 to 2026/02/01']);
    expect(presetRange('7d', ctx.now).min).toBe(new Date(2026, 8, 22).getTime());
  });
});
