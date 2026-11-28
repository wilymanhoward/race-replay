// The normalized payload the server builds and the client replays.
// All times are integer milliseconds relative to `meta.startTime`, so the replay clock
// starts at 0 and the numbers stay small (smaller JSON, no epoch maths on the client).

export interface ReplayPayload {
  sessionKey: number;
  meta: ReplayMeta;
  drivers: Driver[];
  /** Outline of the circuit, from one clean lap of one driver, in world units. */
  track: { x: number[]; y: number[]; z: number[] };
  /** Per-driver location samples, keyed by driver number. Parallel arrays → typed arrays on the client. */
  locations: Record<number, LocationSeries>;
  /** Position changes, sorted by time. The first entry per driver is the order at t = 0. */
  positions: PositionEntry[];
  /** Gap/interval updates, sorted by time. */
  intervals: IntervalEntry[];
  /** When the race leader started each lap in the window — scrubber markers + lap counter. */
  laps: LapMarker[];
  pits: PitStop[];
}

/** One entry in the race picker. */
export interface RaceSummary {
  sessionKey: number;
  year: number;
  country: string;
  circuit: string;
  /** Race start, ISO string. */
  date: string;
}

export interface ReplayMeta {
  circuit: string;
  year: number;
  /** Absolute start of the window, epoch ms (only used for display). */
  startTime: number;
  /** Length of the window in ms (window end = startTime + duration). */
  duration: number;
  totalLaps: number;
  startLap: number;
  endLap: number;
}

export interface Driver {
  number: number;
  code: string; // "VER"
  team: string;
  colour: string; // "#3671C6"
  /** Time the car stopped for good, or null if it was still running at the end of the window. */
  retiredAt: number | null;
}

/** World units are decimetres; z is elevation (used for the tilted 3D-style map). */
export interface LocationSeries {
  t: number[];
  x: number[];
  y: number[];
  z: number[];
}

export interface PositionEntry {
  t: number;
  driver: number;
  position: number;
}

/** OpenF1 sends numbers in seconds, or text like "+1 LAP" for lapped cars. */
export type Gap = number | string | null;

export interface IntervalEntry {
  t: number;
  driver: number;
  gapToLeader: Gap;
  interval: Gap;
}

export interface LapMarker {
  lap: number;
  t: number;
}

export interface PitStop {
  driver: number;
  lap: number;
  /** Entered the pit lane (= exitedAt when OpenF1 has no lane duration). */
  enteredAt: number;
  /** Left the pit lane. OpenF1's pit `date` is this moment (checked: the car is at the pit limiter before it). */
  exitedAt: number;
  /** End of the out-lap, or null if it never finished (retired, or end of data). */
  outLapEnd: number | null;
}
