import type { RaceSummary } from '../../../shared/types';

interface Props {
  races: RaceSummary[];
  value: number;
  onChange: (sessionKey: number) => void;
}

/**
 * A native <select>: keyboard and screen-reader support for free, and phones show their own
 * full-screen picker, which beats any custom dropdown for ~90 options on a small screen.
 */
export function RacePicker({ races, value, onChange }: Props) {
  if (races.length === 0) return null; // list unavailable: the replay still works without it

  const years = [...new Set(races.map((r) => r.year))].sort((a, b) => b - a);
  const known = races.some((r) => r.sessionKey === value);

  return (
    <label className="race-picker">
      <span className="visually-hidden">Race</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {/* A race opened via ?session= that isn't in the list still needs an option to show. */}
        {!known && <option value={value}>Session {value}</option>}
        {years.map((year) => (
          <optgroup key={year} label={String(year)}>
            {races
              .filter((r) => r.year === year)
              .map((r) => (
                <option key={r.sessionKey} value={r.sessionKey}>
                  {r.country} · {r.circuit}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
