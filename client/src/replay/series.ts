// Time-series lookups used every frame. No allocations here: this runs 20× per frame at 60 fps.

/**
 * Index of the last element in `times` that is <= `t`, or -1 if `t` is before the first one.
 * `times` must be sorted ascending (the server guarantees it). O(log n): for ~4,000 samples per
 * car that is ~12 comparisons, versus scanning from the start each frame.
 */
export function findIndexAtOrBefore(times: ArrayLike<number>, t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid]! <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** One car's samples as typed arrays: compact, contiguous memory and no per-sample objects to GC. */
export interface CarSeries {
  t: Float64Array;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
}

export interface Point {
  x: number;
  y: number;
  z: number;
}

/**
 * Samples are normally ~0.25 s apart. Across a longer gap (data dropout) a straight line would
 * cut through the infield, so we hold the last known position instead.
 */
export const MAX_INTERPOLATION_GAP_MS = 1500;

/**
 * Position of a car at time `t`, written into `out` (reused by the caller to avoid allocating).
 * Linear interpolation between the two samples around `t` turns ~4 Hz data into smooth 60 fps motion.
 * Returns false when there is no data at `t` (before the first or after the last sample).
 */
export function interpolatePosition(series: CarSeries, t: number, out: Point): boolean {
  const i = findIndexAtOrBefore(series.t, t);
  const last = series.t.length - 1;
  if (i < 0) return false; // before the first sample (also covers an empty series)
  if (i === last && t > series.t[last]!) return false; // after the last sample

  const t0 = series.t[i]!;
  // Exactly on a sample, on the last one, or across a dropout: hold this sample.
  if (i === last || t === t0 || series.t[i + 1]! - t0 > MAX_INTERPOLATION_GAP_MS) {
    out.x = series.x[i]!;
    out.y = series.y[i]!;
    out.z = series.z[i]!;
    return true;
  }

  const k = (t - t0) / (series.t[i + 1]! - t0); // 0..1 between the two samples
  out.x = series.x[i]! + (series.x[i + 1]! - series.x[i]!) * k;
  out.y = series.y[i]! + (series.y[i + 1]! - series.y[i]!) * k;
  out.z = series.z[i]! + (series.z[i + 1]! - series.z[i]!) * k;
  return true;
}
