import { describe, expect, it } from 'vite-plus/test';
import { createLivePresentation } from '../src/chat/live-presentation.js';

describe('live presentation scheduling', () => {
  it('spans a small busy batch and releases overdue entries together after a main-thread stall', () => {
    let now = 100;
    let nextTimer = null;
    const frames = [];
    const pacer = createLivePresentation({
      now: () => now,
      setTimer: (cb, delay) => {
        expect(nextTimer).toBeNull();
        nextTimer = { cb, due: now + delay };
        return 1;
      },
      clearTimer: () => {
        nextTimer = null;
      },
      canPace: () => true,
      onSlice: (items) => frames.push([now, items.map(({ id }) => id)]),
      maxRows: 400,
    });
    const tick = (at) => {
      expect(nextTimer.due).toBeLessThanOrEqual(at);
      now = at;
      const { cb } = nextTimer;
      nextTimer = null;
      cb();
    };
    const burst = (prefix) =>
      Array.from({ length: 5 }, (_, i) => ({ kind: 'normal', id: prefix + i }));

    pacer.enqueue(burst('a'));
    expect(frames).toEqual([[100, ['a0']]]);
    expect(nextTimer.due).toBe(537);
    tick(537);
    tick(1411); // Last two deadlines crossed while the main thread was busy.
    expect(frames).toEqual([
      [100, ['a0']],
      [537, ['a1']],
      [1411, ['a2', 'a3']],
    ]);
    expect(nextTimer.due).toBe(1848);
    tick(1848);
    expect(nextTimer).toBeNull();

    now = 2300; // A measured 2.2s response spacing yields a slightly longer tail.
    pacer.enqueue(burst('b'));
    expect(frames.at(-1)).toEqual([2300, ['b0']]);
    expect(nextTimer.due).toBe(2787);
    tick(4300);
    expect(frames.at(-1)).toEqual([4300, ['b1', 'b2', 'b3', 'b4']]);
    expect(nextTimer).toBeNull();
  });
});
