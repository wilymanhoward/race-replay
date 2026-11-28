// Only the OpenF1 fields we use, checked against real responses for session 9550.
// Anything the API might leave out is typed `| null` and checked in normalize.ts.

export interface RawSession {
  session_key: number;
  session_name: string | null;
  date_start: string | null;
  date_end: string | null;
  country_name: string | null;
  circuit_short_name: string | null;
  year: number | null;
  is_cancelled: boolean | null;
}

export interface RawDriver {
  driver_number: number;
  name_acronym: string | null;
  team_name: string | null;
  team_colour: string | null; // "3671C6", no leading #
}

export interface RawLap {
  driver_number: number;
  lap_number: number;
  date_start: string | null;
  lap_duration: number | null; // null for the lap a car retired on, and for the cool-down lap
  is_pit_out_lap: boolean | null;
}

export interface RawLocation {
  date: string;
  driver_number: number;
  x: number | null;
  y: number | null;
  z: number | null; // elevation, same units as x/y (decimetres)
}

export interface RawPosition {
  date: string;
  driver_number: number;
  position: number | null;
}

export interface RawInterval {
  date: string;
  driver_number: number;
  gap_to_leader: number | string | null; // "+1 LAP" for lapped cars
  interval: number | string | null;
}

export interface RawPit {
  date: string;
  driver_number: number;
  lap_number: number | null;
  lane_duration: number | null; // seconds
}
