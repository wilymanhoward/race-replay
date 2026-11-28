import { useCallback, useEffect, useState } from 'react';
import type { RaceSummary } from '../../../shared/types';
import { buildReplayModel, type ReplayModel } from '../replay/model';
import { loadRaces, loadReplay, type DataSource } from './loadReplay';

/**
 * Every state the screen can be in, as a discriminated union: the compiler forces each view to
 * handle all of them, and impossible combinations (an error *and* a model) can't be expressed.
 */
export type ReplayState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty' }
  | { status: 'ready'; model: ReplayModel; source: DataSource };

const LOADING: ReplayState = { status: 'loading' };

function describeError(err: unknown): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return "You're offline, and this race has no bundled replay data.";
  }
  if (err instanceof DOMException && err.name === 'TimeoutError') {
    return 'Loading the replay took too long.';
  }
  return err instanceof Error ? err.message : 'Something went wrong while loading the replay.';
}

export function useReplayData(sessionKey: number) {
  // The result remembers which race it belongs to. After a switch, a result for the old race
  // reads as "loading" straight away, with no setState-in-effect and no flash of the old race.
  const [result, setResult] = useState<{ key: number; state: ReplayState }>({
    key: sessionKey,
    state: LOADING,
  });
  // Bumping this re-runs the effect: that's the whole retry mechanism.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Switching race (or unmounting) aborts the previous race's in-flight requests.
    const controller = new AbortController();
    loadReplay(controller.signal, sessionKey)
      .then(({ payload, source }) => {
        const model = buildReplayModel(payload);
        // Valid but useless data (no car has any position) gets its own screen, not a blank map.
        const state: ReplayState =
          model.cars.size === 0 ? { status: 'empty' } : { status: 'ready', model, source };
        setResult({ key: sessionKey, state });
      })
      .catch((err: unknown) => {
        // An aborted request means we switched race or retried; nobody wants that error shown.
        if (!controller.signal.aborted) {
          setResult({ key: sessionKey, state: { status: 'error', message: describeError(err) } });
        }
      });
    return () => controller.abort();
  }, [sessionKey, attempt]);

  const retry = useCallback(() => {
    setResult({ key: sessionKey, state: LOADING });
    setAttempt((n) => n + 1);
  }, [sessionKey]);

  return { state: result.key === sessionKey ? result.state : LOADING, retry };
}

/** Race list for the picker. Failure just means an empty list: the replay works without it. */
export function useRaces(): RaceSummary[] {
  const [races, setRaces] = useState<RaceSummary[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    loadRaces(controller.signal)
      .then(setRaces)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) console.warn('No race list available:', err);
      });
    return () => controller.abort();
  }, []);
  return races;
}
