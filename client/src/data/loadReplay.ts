import type { RaceSummary, ReplayPayload } from '../../../shared/types';

export type DataSource = 'api' | 'snapshot';

export interface LoadedReplay {
  payload: ReplayPayload;
  source: DataSource;
}

/**
 * A race nobody opened before needs ~26 OpenF1 requests, and the 30/min limit can make that
 * take up to a minute when races are switched quickly. Cached races answer in ~0.1 s.
 */
const API_TIMEOUT_MS = 90_000;
const SNAPSHOT_TIMEOUT_MS = 15_000;

/**
 * Whether to try the API at all. A static deploy (Vercel/Netlify) has no /api, so waiting for it
 * would only delay every visitor. Dev uses the API; production only if VITE_USE_API=true.
 */
export const USE_API =
  import.meta.env.VITE_USE_API !== undefined
    ? import.meta.env.VITE_USE_API === 'true'
    : import.meta.env.DEV;

/**
 * Shape check at the trust boundary. TypeScript types vanish at runtime, so a truncated
 * snapshot or an HTML error page served as 200 would otherwise crash deep inside the renderer.
 * We check the fields the app can't work without, not every row.
 */
export function isReplayPayload(value: unknown): value is ReplayPayload {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<ReplayPayload>;
  return (
    typeof v.meta?.duration === 'number' &&
    v.meta.duration > 0 &&
    Array.isArray(v.drivers) &&
    typeof v.locations === 'object' &&
    v.locations !== null &&
    Array.isArray(v.track?.x) &&
    Array.isArray(v.positions) &&
    Array.isArray(v.intervals) &&
    Array.isArray(v.laps) &&
    Array.isArray(v.pits)
  );
}

async function fetchPayload(url: string, signal: AbortSignal): Promise<ReplayPayload> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed with status ${res.status}`);
  }
  // Dev servers and SPA hosts answer a missing file with index.html and a 200, so "not JSON"
  // means "not found" here, not "corrupt".
  if (!res.headers.get('content-type')?.includes('json')) {
    throw new Error('No replay data was found for this session.');
  }
  const data: unknown = await res.json().catch(() => null);
  if (!isReplayPayload(data)) throw new Error('The replay data is malformed');
  return data;
}

/**
 * Try the live API (if enabled); if it fails or is too slow, use the snapshot bundled with the
 * app. `signal` cancels everything (component unmounted, or a different session picked).
 */
export async function loadReplay(signal: AbortSignal, sessionKey: number): Promise<LoadedReplay> {
  let apiError: unknown = null;
  if (USE_API) {
    try {
      // Cancel on whichever comes first: the caller giving up, or our own timeout.
      const apiSignal = AbortSignal.any([signal, AbortSignal.timeout(API_TIMEOUT_MS)]);
      const payload = await fetchPayload(`/api/session/${sessionKey}/replay`, apiSignal);
      return { payload, source: 'api' };
    } catch (err) {
      if (signal.aborted) throw err; // the caller cancelled: don't start a fallback request
      console.warn('API unavailable, falling back to snapshot:', err);
      apiError = err;
    }
  }
  const snapshotSignal = AbortSignal.any([signal, AbortSignal.timeout(SNAPSHOT_TIMEOUT_MS)]);
  try {
    // BASE_URL so the app also works when deployed under a sub-path.
    const payload = await fetchPayload(
      `${import.meta.env.BASE_URL}snapshot/${sessionKey}.json`,
      snapshotSignal,
    );
    return { payload, source: 'snapshot' };
  } catch (snapshotError) {
    // Both failed. The API's reason ("OpenF1 is locked during a live session") explains more
    // than "no bundled snapshot for this race", so that's the one the user sees.
    throw apiError ?? snapshotError;
  }
}

function isRaceList(value: unknown): value is RaceSummary[] {
  return (
    Array.isArray(value) &&
    value.every(
      (r: Partial<RaceSummary>) =>
        typeof r === 'object' &&
        r !== null &&
        typeof r.sessionKey === 'number' &&
        typeof r.year === 'number' &&
        typeof r.country === 'string',
    )
  );
}

async function fetchRaceList(url: string, signal: AbortSignal): Promise<RaceSummary[]> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
    throw new Error(`Race list unavailable (status ${res.status})`);
  }
  const data: unknown = await res.json();
  if (!isRaceList(data)) throw new Error('The race list is malformed');
  return data;
}

/**
 * Races for the picker: every race from the API, or, when it's unavailable, only the races
 * that have a bundled snapshot (anything else couldn't be played offline anyway).
 */
export async function loadRaces(signal: AbortSignal): Promise<RaceSummary[]> {
  if (USE_API) {
    try {
      const apiSignal = AbortSignal.any([signal, AbortSignal.timeout(SNAPSHOT_TIMEOUT_MS)]);
      return await fetchRaceList('/api/races', apiSignal);
    } catch (err) {
      if (signal.aborted) throw err;
      console.warn('Race list API unavailable, using bundled snapshots:', err);
    }
  }
  return fetchRaceList(`${import.meta.env.BASE_URL}snapshot/index.json`, signal);
}
