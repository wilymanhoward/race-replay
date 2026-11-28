// Timing tower data at any replay time. Same idea as car positions: per-driver sorted times,
// binary search for "latest entry at or before t". Called ~5×/s, not per frame.
import type { Driver, Gap, LapMarker, PitStop, ReplayPayload } from '../../../shared/types';
import { findIndexAtOrBefore } from './series';

export type RowStatus = 'running' | 'pit' | 'out' | 'retired';

export interface Standing {
  driver: Driver;
  gapToLeader: Gap;
  interval: Gap;
  status: RowStatus;
}

interface DriverTiming {
  posT: Float64Array;
  pos: Uint8Array;
  gapT: Float64Array;
  gap: Gap[];
  interval: Gap[];
  pits: PitStop[];
}

export type TimingIndex = Map<number, DriverTiming>;

export function buildTimingIndex(payload: ReplayPayload): TimingIndex {
  const index: TimingIndex = new Map();
  for (const d of payload.drivers) {
    // Entries arrive sorted by time from the server, so filtering keeps them sorted.
    const positions = payload.positions.filter((p) => p.driver === d.number);
    const intervals = payload.intervals.filter((i) => i.driver === d.number);
    index.set(d.number, {
      posT: Float64Array.from(positions, (p) => p.t),
      pos: Uint8Array.from(positions, (p) => p.position),
      gapT: Float64Array.from(intervals, (i) => i.t),
      gap: intervals.map((i) => i.gapToLeader),
      interval: intervals.map((i) => i.interval),
      pits: payload.pits.filter((p) => p.driver === d.number),
    });
  }
  return index;
}

function statusAt(driver: Driver, pits: PitStop[], time: number): RowStatus {
  if (driver.retiredAt !== null && time >= driver.retiredAt) return 'retired';
  for (const p of pits) {
    if (time >= p.enteredAt && time < p.exitedAt) return 'pit';
    if (p.outLapEnd !== null && time >= p.exitedAt && time < p.outLapEnd) return 'out';
  }
  return 'running';
}

/**
 * The tower at `time`, in display order. Retired cars drop to the bottom (latest retirement
 * first), like a real timing screen. We sort rather than trusting the position numbers to be
 * unique: mid-update, the feed can briefly report two cars in the same position.
 */
export function standingsAt(drivers: Driver[], index: TimingIndex, time: number): Standing[] {
  const rows = drivers.map((driver) => {
    const timing = index.get(driver.number);
    const status = timing ? statusAt(driver, timing.pits, time) : 'running';
    const pi = timing ? findIndexAtOrBefore(timing.posT, time) : -1;
    const gi = timing ? findIndexAtOrBefore(timing.gapT, time) : -1;
    return {
      driver,
      position: pi >= 0 ? timing!.pos[pi]! : 99, // no position yet: sort to the end
      gapToLeader: gi >= 0 ? timing!.gap[gi]! : null,
      interval: gi >= 0 ? timing!.interval[gi]! : null,
      status,
    };
  });

  rows.sort((a, b) => {
    const aOut = a.status === 'retired';
    const bOut = b.status === 'retired';
    if (aOut !== bOut) return aOut ? 1 : -1;
    if (aOut && bOut) return (b.driver.retiredAt ?? 0) - (a.driver.retiredAt ?? 0);
    return a.position - b.position || a.driver.number - b.driver.number; // stable tie-break
  });

  return rows.map(({ driver, gapToLeader, interval, status }) => ({
    driver,
    gapToLeader,
    interval,
    status,
  }));
}

/** Race lap the leader is on at `time` (the window's first lap before any marker). */
export function lapAt(laps: LapMarker[], startLap: number, time: number): number {
  let lap = startLap;
  for (const m of laps) {
    if (m.t <= time) lap = m.lap;
    else break;
  }
  return lap;
}
