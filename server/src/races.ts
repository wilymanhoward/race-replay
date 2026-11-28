import type { RaceSummary } from '../../shared/types';
import { toMs } from './normalize';
import { getOpenF1 } from './openf1/client';
import type { RawSession } from './openf1/types';

/** OpenF1's free historical data starts with the 2023 season. */
export const FIRST_YEAR = 2023;
/** OpenF1 needs a little while after the flag before a race's data is complete. */
const DATA_READY_AFTER_MS = 3 * 60 * 60 * 1000;
/** This season's list grows every race weekend, so its cache is refreshed; past seasons never change. */
const CURRENT_SEASON_MAX_AGE_MS = 6 * 60 * 60 * 1000;

/** Every completed race from FIRST_YEAR to now, newest first. One cached request per season. */
export async function listRaces(now = Date.now()): Promise<RaceSummary[]> {
  const currentYear = new Date(now).getUTCFullYear();
  const years: number[] = [];
  for (let y = FIRST_YEAR; y <= currentYear; y++) years.push(y);

  const seasons = await Promise.all(
    years.map((year) =>
      getOpenF1<RawSession>('sessions', [`year=${year}`, 'session_name=Race'], {
        maxAgeMs: year === currentYear ? CURRENT_SEASON_MAX_AGE_MS : undefined,
      }),
    ),
  );

  return seasons
    .flat()
    .filter(
      (s) =>
        s.session_name === 'Race' && // the filter is exact today, but don't let a Sprint slip in
        s.is_cancelled !== true &&
        toMs(s.date_end) < now - DATA_READY_AFTER_MS,
    )
    .map((s) => ({
      sessionKey: s.session_key,
      year: s.year ?? new Date(toMs(s.date_start)).getUTCFullYear(),
      country: s.country_name ?? 'Unknown',
      circuit: s.circuit_short_name ?? 'Unknown circuit',
      date: s.date_start ?? '',
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}
