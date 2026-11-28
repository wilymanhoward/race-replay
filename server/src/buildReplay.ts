import type { LocationSeries, ReplayPayload } from '../../shared/types';
import { HttpError } from './errors';
import {
  buildLapMarkers,
  findCleanLap,
  findRetirement,
  findTotalLaps,
  leaderLapEnd,
  leaderLapStart,
  normalizeDriver,
  normalizeIntervals,
  normalizeLocations,
  normalizePits,
  normalizePositions,
  toMs,
} from './normalize';
import { getOpenF1 } from './openf1/client';
import type {
  RawDriver,
  RawInterval,
  RawLap,
  RawLocation,
  RawPit,
  RawPosition,
  RawSession,
} from './openf1/types';

/** Extra location data either side of the window, so interpolation has a neighbour at t = 0 and at the end. */
const LOCATION_PAD_MS = 5_000;
/** Keep running after the leader ends the window's last lap, so the cars behind complete it too. */
const FINISH_PAD_MS = 20_000;
/** Interval rows arrive every few seconds; this is enough history to know every gap at t = 0. */
const INTERVAL_LOOKBACK_MS = 60_000;

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * Build the replay payload for laps 1…`windowLaps` of a session.
 * Requests: 5 for the whole session + 1 for intervals + 1 location request per driver.
 */
export async function buildReplay(sessionKey: number, windowLaps: number): Promise<ReplayPayload> {
  const session = `session_key=${sessionKey}`;
  const [sessions, rawDrivers, laps, rawPositions, rawPits] = await Promise.all([
    getOpenF1<RawSession>('sessions', [session]),
    getOpenF1<RawDriver>('drivers', [session]),
    getOpenF1<RawLap>('laps', [session]),
    // Position rows are only written on changes, so the whole session is small.
    getOpenF1<RawPosition>('position', [session]),
    getOpenF1<RawPit>('pit', [session]),
  ]);

  const info = sessions[0];
  if (!info) throw new HttpError(404, `No session with key ${sessionKey}`);
  if (rawDrivers.length === 0 || laps.length === 0) {
    throw new HttpError(404, `Session ${sessionKey} has no driver or lap data`);
  }

  const totalLaps = findTotalLaps(laps);
  const startLap = 1;
  const endLap = Math.min(windowLaps, totalLaps); // short (red-flagged) races may have fewer laps
  const t0 = leaderLapStart(laps, startLap);
  const lastLapEnd = leaderLapEnd(laps, endLap);
  if (totalLaps < 1 || Number.isNaN(t0 + lastLapEnd)) {
    // Some sessions have gaps in OpenF1's lap data; say so instead of replaying nonsense.
    throw new HttpError(404, `This race doesn't have enough lap data to replay`);
  }
  const windowEnd = lastLapEnd + FINISH_PAD_MS;
  const duration = Math.round(windowEnd - t0);

  const rawIntervals = await getOpenF1<RawInterval>('intervals', [
    session,
    `date>=${iso(t0 - INTERVAL_LOOKBACK_MS)}`,
    `date<=${iso(windowEnd)}`,
  ]);

  // One request per driver. They are queued by the rate limiter, so firing them all is safe.
  const locationEntries = await Promise.all(
    rawDrivers.map(async (d) => {
      const rows = await getOpenF1<RawLocation>('location', [
        session,
        `driver_number=${d.driver_number}`,
        `date>=${iso(t0 - LOCATION_PAD_MS)}`,
        `date<=${iso(windowEnd + LOCATION_PAD_MS)}`,
      ]);
      const series = normalizeLocations(rows, t0, -LOCATION_PAD_MS, duration + LOCATION_PAD_MS);
      return [d.driver_number, series] as const;
    }),
  );
  const locations = Object.fromEntries(locationEntries);

  const raceFinishRel = leaderLapEnd(laps, totalLaps) - t0;
  const drivers = rawDrivers
    .map((d) => {
      const own = laps.filter((l) => l.driver_number === d.driver_number);
      const series = locations[d.driver_number] ?? { t: [], x: [], y: [], z: [] };
      return normalizeDriver(d, findRetirement(own, series, t0, raceFinishRel));
    })
    .sort((a, b) => a.number - b.number);

  const pits = normalizePits(rawPits, laps, t0, duration);

  return {
    sessionKey,
    meta: {
      circuit: info.circuit_short_name ?? 'Unknown circuit',
      year: info.year ?? new Date(t0).getUTCFullYear(),
      startTime: t0,
      duration,
      totalLaps,
      startLap,
      endLap,
    },
    drivers,
    track: buildTrackOutline(laps, locations, rawPits, startLap, endLap, t0),
    locations,
    positions: normalizePositions(rawPositions, t0, duration),
    intervals: normalizeIntervals(rawIntervals, t0, duration),
    laps: buildLapMarkers(laps, t0, startLap, endLap),
    pits,
  };
}

/** Use the race leader's first clean lap in the window: the leader has clear track ahead. */
function buildTrackOutline(
  laps: RawLap[],
  locations: Record<number, LocationSeries>,
  rawPits: RawPit[],
  startLap: number,
  endLap: number,
  t0: number,
): ReplayPayload['track'] {
  const leaderStart = leaderLapStart(laps, startLap);
  const leader = laps.find((l) => l.lap_number === startLap && toMs(l.date_start) === leaderStart);
  if (!leader) throw new HttpError(500, 'Could not find the race leader to draw the track');

  const own = laps.filter((l) => l.driver_number === leader.driver_number);
  const pitLaps = new Set(
    rawPits.filter((p) => p.driver_number === leader.driver_number).map((p) => p.lap_number ?? -1),
  );
  const lap = findCleanLap(own, pitLaps, startLap, endLap);
  const series = locations[leader.driver_number];
  if (!lap || !series) throw new HttpError(500, 'No clean lap found to draw the track');

  const from = toMs(lap.date_start) - t0;
  const to = from + (lap.lap_duration ?? 0) * 1000;
  const track: ReplayPayload['track'] = { x: [], y: [], z: [] };
  series.t.forEach((t, i) => {
    if (t >= from && t <= to) {
      track.x.push(series.x[i]!);
      track.y.push(series.y[i]!);
      track.z.push(series.z[i]!);
    }
  });
  return track;
}
