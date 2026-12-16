import { describe, expect, it } from 'vitest';
import { frameMs } from './anim.svelte';
import { indexAfterRemoval } from './actions';
import { estimateFps, stepTarget } from './media';

describe('media helpers', () => {
  it('steps frames to the middle of the target frame and stays inside the clip', () => {
    // 24 fps: frame 72 starts at exactly 3 s; one step forward is the middle of frame 73
    expect(stepTarget(3, 24, 1, 12)).toBeCloseTo(73.5 / 24, 6);
    expect(stepTarget(3.001, 24, -1, 12)).toBeCloseTo(71.5 / 24, 6);
    expect(stepTarget(0, 24, -1, 12)).toBeCloseTo(0.5 / 24, 6);
    expect(stepTarget(11.99, 24, 10, 12)).toBeLessThan(12);
    expect(stepTarget(1, 0, 1, 12)).toBeGreaterThan(1); // unknown fps assumes 30
  });
  it('estimates the frame rate from frame gaps and falls back to 30', () => {
    expect(estimateFps([1 / 24, 1 / 24, 1 / 24.1, 1 / 24, 0.09])).toBeCloseTo(24, 0);
    expect(estimateFps([0.01])).toBe(30);
  });
});

describe('animated pictures', () => {
  it('shows a 0 or 10 ms GIF delay as 100 ms, like browsers do', () => {
    expect([0, 10_000, null, 40_000, 100_000].map(frameMs)).toEqual([100, 100, 100, 40, 100]);
  });
});

describe('leaving the viewer list', () => {
  it('keeps showing the next item when the one on screen (or one before it) is taken out', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(indexAfterRemoval(ids, 1, 'b')).toBe(1); // c moves up into place
    expect(indexAfterRemoval(ids, 2, 'a')).toBe(1); // still on c
    expect(indexAfterRemoval(ids, 1, 'd')).toBe(1);
    expect(indexAfterRemoval(ids, 3, 'd')).toBe(2); // the last one: back to the new last
    expect(indexAfterRemoval(ids, 2, 'x')).toBe(2); // not in the list
  });
});
