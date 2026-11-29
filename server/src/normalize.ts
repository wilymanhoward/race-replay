// Pure functions that turn raw OpenF1 rows into the shared ReplayPayload shapes.
// Times become integer ms relative to the window start (t0). Bad rows are dropped, not fixed.
import type {
  Driver,
  Gap,
  IntervalEntry,
  LapMarker,
  LocationSeries,
  PitStop,
  PositionEntry,
} from '../../shared/types';
import type {
  RawDriver,
  RawInterval,
  RawLap,
  RawLocation,
  RawPit,
  RawPosition,
} from './openf1/types';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** OpenF1 dates have microseconds ("…:00.304000+00:00"); Date.parse keeps ms precision. NaN if invalid. */
export const toMs = (iso: string | null): number => (iso ? Date.parse(iso) : NaN);

const relativeMs = (iso: string | null, t0: number) => Math.round(toMs(iso) - t0);

/** Clean location samples: drop missing/zero coordinates, keep a time range, sort, dedupe. */
export function normalizeLocations(
  rows: RawLocation[],
  t0: number,
  fromMs: number,
  toMsRel: number,
): LocationSeries {
  const points = rows
    .map((r) => ({ t: relativeMs(r.date, t0), x: r.x, y: r.y, z: r.z }))
    .filter(
      (p): p is { t: number; x: number; y: number; z: number } =>
        isNum(p.t) &&
        isNum(p.x) &&
        isNum(p.y) &&
        isNum(p.z) &&
        // (0,0) is what the feed sends when it has no fix (garage, pit), so treat it like null.
        !(p.x === 0 && p.y === 0) &&
        p.t >= fromMs &&
        p.t <= toMsRel,
    )
    .sort((a, b) => a.t - b.t);

  const series: LocationSeries = { t: [], x: [], y: [], z: [] };
  for (const p of points) {
    // Two samples at the same ms would make interpolation divide by zero; keep the first.
    if (series.t.length > 0 && series.t[series.t.length - 1] === p.t) continue;
    series.t.push(p.t);
    series.x.push(p.x);
    series.y.push(p.y);
    series.z.push(p.z);
  }
  return series;
}

/**
 * Sort timed entries and fit them to the window [0, duration]. For each driver, the latest
 * entry before the window is kept and moved to t = 0, so the tower has a full starting state.
 */
export function clipToWindow<E extends { t: number; driver: number }>(
  entries: E[],
  duration: number,
): E[] {
  const sorted = entries.filter((e) => isNum(e.t)).sort((a, b) => a.t - b.t);
  const atStart = new Map<number, E>();
  const inside: E[] = [];
  for (const e of sorted) {
    if (e.t <= 0) atStart.set(e.driver, { ...e, t: 0 });
    else if (e.t <= duration) inside.push(e);
  }
  return [...atStart.values(), ...inside];
}

export function normalizePositions(
  rows: RawPosition[],
  t0: number,
  duration: number,
): PositionEntry[] {
  const entries = rows
    .filter((r) => isNum(r.position))
    .map((r) => ({
      t: relativeMs(r.date, t0),
      driver: r.driver_number,
      position: r.position as number,
    }));
  return clipToWindow(entries, duration);
}

const toGap = (v: number | string | null): Gap =>
  isNum(v) ? v : typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

export function normalizeIntervals(
  rows: RawInterval[],
  t0: number,
  duration: number,
): IntervalEntry[] {
  const entries = rows.map((r) => ({
    t: relativeMs(r.date, t0),
    driver: r.driver_number,
    gapToLeader: toGap(r.gap_to_leader),
    interval: toGap(r.interval),
  }));
  return clipToWindow(entries, duration);
}

export function normalizePits(
  rows: RawPit[],
  laps: RawLap[],
  t0: number,
  duration: number,
): PitStop[] {
  return rows
    .map((r) => {
      const exitedAt = relativeMs(r.date, t0);
      const laneMs = isNum(r.lane_duration) ? Math.round(r.lane_duration * 1000) : 0;
      // The out-lap is the first lap flagged is_pit_out_lap that starts around the pit exit.
      const outLap = laps.find(
        (l) =>
          l.driver_number === r.driver_number &&
          l.is_pit_out_lap === true &&
          Math.abs(relativeMs(l.date_start, t0) - exitedAt) < 60_000,
      );
      const outLapEnd =
        outLap && isNum(outLap.lap_duration)
          ? relativeMs(outLap.date_start, t0) + Math.round(outLap.lap_duration * 1000)
          : null;
      return {
        driver: r.driver_number,
        lap: r.lap_number ?? -1,
        enteredAt: exitedAt - laneMs,
        exitedAt,
        outLapEnd,
      };
    })
    .filter((p) => isNum(p.exitedAt) && p.exitedAt >= -120_000 && p.enteredAt <= duration)
    .sort((a, b) => a.enteredAt - b.enteredAt);
}

export function normalizeDriver(raw: RawDriver, retiredAt: number | null): Driver {
  const colour = raw.team_colour?.trim() ?? '';
  return {
    number: raw.driver_number,
    code: raw.name_acronym?.trim() || String(raw.driver_number),
    team: raw.team_name?.trim() || 'Unknown',
    colour: /^[0-9a-f]{6}$/i.test(colour) ? `#${colour}` : '#888888',
    retiredAt,
  };
}

/** Race length = highest lap anyone completed. Not max(lap_number): that includes the cool-down lap. */
export function findTotalLaps(laps: RawLap[]): number {
  return Math.max(0, ...laps.filter((l) => isNum(l.lap_duration)).map((l) => l.lap_number));
}

/** Absolute time the first car started `lap` — the leader, by definition. NaN if no one did. */
export function leaderLapStart(laps: RawLap[], lap: number): number {
  const starts = laps
    .filter((l) => l.lap_number === lap)
    .map((l) => toMs(l.date_start))
    .filter(isNum);
  return starts.length > 0 ? Math.min(...starts) : NaN;
}

/** Absolute time the first car finished `lap`. NaN if no one did. */
export function leaderLapEnd(laps: RawLap[], lap: number): number {
  const ends = laps
    .filter((l) => l.lap_number === lap && isNum(l.lap_duration))
    .map((l) => toMs(l.date_start) + (l.lap_duration as number) * 1000)
    .filter(isNum);
  return ends.length > 0 ? Math.min(...ends) : NaN;
}

export function buildLapMarkers(
  laps: RawLap[],
  t0: number,
  startLap: number,
  endLap: number,
): LapMarker[] {
  const markers: LapMarker[] = [];
  for (let lap = startLap; lap <= endLap; lap++) {
    const start = leaderLapStart(laps, lap);
    if (isNum(start)) markers.push({ lap, t: Math.round(start - t0) });
  }
  return markers;
}

/**
 * When did this driver stop for good? null if they finished (or were running at the end).
 * A retired car's last lap has no duration and started before the race was won; a finisher's
 * only lap without a duration is the cool-down lap, which starts after the winner's finish.
 * The feed keeps sending a parked car's last position, so we take the last time it moved.
 */
export function findRetirement(
  driverLaps: RawLap[],
  location: LocationSeries,
  t0: number,
  raceFinishRel: number,
): number | null {
  let last: RawLap | undefined;
  for (const l of driverLaps) if (!last || l.lap_number > last.lap_number) last = l;
  if (!last || isNum(last.lap_duration)) return null;

  // A car that crashes on lap 1 often has no lap-1 start time; scan from its first sample instead.
  const loggedStart = relativeMs(last.date_start, t0);
  const lapStart = isNum(loggedStart) ? loggedStart : location.t[0];
  // Tolerance: the winner's cool-down lap is logged ~20 ms *before* start + lap_duration
  // (rounding in the feed). No real retirement starts its final lap within 5 s of the flag.
  const FINISH_TOLERANCE_MS = 5_000;
  if (lapStart === undefined || lapStart >= raceFinishRel - FINISH_TOLERANCE_MS) return null;

  const MOVE_EPSILON = 5; // world units; ignores sensor jitter on a parked car
  let lastMoved = lapStart;
  for (let i = 1; i < location.t.length; i++) {
    const t = location.t[i]!;
    if (t < lapStart) continue;
    const dx = Math.abs(location.x[i]! - location.x[i - 1]!);
    const dy = Math.abs(location.y[i]! - location.y[i - 1]!);
    if (dx > MOVE_EPSILON || dy > MOVE_EPSILON) lastMoved = t;
  }
  return lastMoved;
}

/**
 * Pick a lap to draw the track outline from: the fastest lap anyone completed in the window
 * without going through the pits (pit-lane laps cut a corner off the outline).
 * Fastest means clear track and no safety car, and it naturally skips lap 1, which starts
 * from the grid. (Not "the leader's lap": on lap 1 every car shares the same start time, so
 * "the leader" is a tie that can land on a car that crashed out.)
 */
export function findCleanLap(
  laps: RawLap[],
  pits: RawPit[],
  startLap: number,
  endLap: number,
): RawLap | undefined {
  const pitLaps = new Set(pits.map((p) => `${p.driver_number}:${p.lap_number}`));
  let best: RawLap | undefined;
  for (const l of laps) {
    const clean =
      l.lap_number >= startLap &&
      l.lap_number <= endLap &&
      isNum(l.lap_duration) &&
      isNum(toMs(l.date_start)) &&
      !l.is_pit_out_lap &&
      !pitLaps.has(`${l.driver_number}:${l.lap_number}`);
    if (clean && (!best || l.lap_duration! < best.lap_duration!)) best = l;
  }
  return best;
}
