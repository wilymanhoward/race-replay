import type { Driver, ReplayPayload } from '../../../shared/types';
import { interpolatePosition, type CarSeries, type Point } from './series';
import { buildTimingIndex, type TimingIndex } from './timing';

/** The payload reshaped once, at load time, into what per-frame code wants to read. */
export interface ReplayModel {
  payload: ReplayPayload;
  duration: number;
  drivers: Driver[];
  cars: Map<number, CarSeries>;
  timing: TimingIndex;
}

export function buildReplayModel(payload: ReplayPayload): ReplayModel {
  const cars = new Map<number, CarSeries>();
  for (const driver of payload.drivers) {
    const s = payload.locations[driver.number];
    if (!s || s.t.length === 0) continue; // no data: the car is simply not drawn
    cars.set(driver.number, {
      // Float64 for time: exact integers far beyond our window; Float32 is plenty for x/y
      // (±10,000 world units) and halves the memory of the position arrays.
      t: Float64Array.from(s.t),
      x: Float32Array.from(s.x),
      y: Float32Array.from(s.y),
      z: Float32Array.from(s.z),
    });
  }
  return {
    payload,
    duration: payload.meta.duration,
    drivers: payload.drivers,
    cars,
    timing: buildTimingIndex(payload),
  };
}

/** Where a car is at `time`, or false if it shouldn't be drawn (retired, or no data then). */
export function carPositionAt(
  model: ReplayModel,
  driver: Driver,
  time: number,
  out: Point,
): boolean {
  if (driver.retiredAt !== null && time >= driver.retiredAt) return false;
  const series = model.cars.get(driver.number);
  return series ? interpolatePosition(series, time, out) : false;
}
