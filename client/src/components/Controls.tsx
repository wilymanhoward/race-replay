import { useCallback, useSyncExternalStore } from 'react';
import type { ReplayClock } from '../replay/ReplayClock';
import type { ReplayModel } from '../replay/model';
import { lapAt } from '../replay/timing';
import { useClockSelector } from '../replay/useClockSelector';

export const SPEEDS = [1, 2, 4, 8] as const;

export function formatClock(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  return `${minutes}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

// Whole seconds: the scrubber and time label don't need finer updates than the text shows.
const selectSecond = (time: number) => Math.floor(time / 1000) * 1000;

interface Props {
  model: ReplayModel;
  clock: ReplayClock;
}

export function Controls({ model, clock }: Props) {
  const { meta, laps } = model.payload;
  const playing = useSyncExternalStore(clock.subscribeState, () => clock.playing);
  const speed = useSyncExternalStore(clock.subscribeState, () => clock.speed);
  const time = useClockSelector(clock, selectSecond);
  const lap = useClockSelector(
    clock,
    useCallback((t: number) => lapAt(laps, meta.startLap, t), [laps, meta.startLap]),
  );

  return (
    <div className="controls">
      <div className="controls-row">
        <button
          type="button"
          className="play-button"
          onClick={() => clock.toggle()}
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? '❚❚' : '▶'}
        </button>

        <div className="lap-counter" aria-live="off">
          <span className="lap-label">Lap</span> {lap} / {meta.totalLaps}
        </div>

        <div className="speeds" role="group" aria-label="Playback speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={s === speed ? 'speed active' : 'speed'}
              aria-pressed={s === speed}
              onClick={() => clock.setSpeed(s)}
            >
              {s}×
            </button>
          ))}
        </div>
      </div>

      <div className="scrubber">
        <div className="lap-ticks" aria-hidden="true">
          {laps.map((m) => (
            <span
              key={m.lap}
              className={m.lap % 5 === 0 ? 'tick major' : 'tick'}
              style={{ left: `${(m.t / model.duration) * 100}%` }}
            />
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={model.duration}
          step={1000}
          value={time}
          onChange={(e) => clock.seek(Number(e.target.value))}
          aria-label="Replay position"
          aria-valuetext={`Lap ${lap}, ${formatClock(time)}`}
        />
        <div className="scrubber-times">
          <span>{formatClock(time)}</span>
          <span>{formatClock(model.duration)}</span>
        </div>
      </div>
    </div>
  );
}
