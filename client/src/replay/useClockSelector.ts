import { useEffect, useState } from 'react';
import type { ReplayClock } from './ReplayClock';

/** ~5 updates per second: smooth enough for numbers people read, cheap enough for phones. */
export const UI_UPDATE_MS = 200;

/**
 * Derive a value from the replay time for React, without re-rendering every frame.
 * - Recomputes every UI_UPDATE_MS while playing, and immediately on seek/play/speed changes.
 * - Only sets state when `isEqual` says the value really changed, so a tower whose numbers
 *   didn't change doesn't re-render at all.
 * `select` and `isEqual` must be stable (module-level or useCallback), or the effect resubscribes.
 */
export function useClockSelector<T>(
  clock: ReplayClock,
  select: (time: number) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const [value, setValue] = useState(() => select(clock.time));

  useEffect(() => {
    let lastTime = Number.NaN;
    const update = () => {
      if (clock.time === lastTime) return; // paused: nothing to recompute
      lastTime = clock.time;
      const next = select(clock.time);
      // Returning `prev` makes React skip the render entirely.
      setValue((prev) => (isEqual(prev, next) ? prev : next));
    };
    // A timer (not the frame callback) so a seek while paused is never "throttled away".
    const id = setInterval(update, UI_UPDATE_MS);
    const unsubscribe = clock.subscribeState(update);
    update();
    return () => {
      clearInterval(id);
      unsubscribe();
    };
  }, [clock, select, isEqual]);

  return value;
}
