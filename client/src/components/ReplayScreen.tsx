import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { DataSource } from '../data/loadReplay';
import { ReplayClock } from '../replay/ReplayClock';
import type { ReplayModel } from '../replay/model';
import { Controls } from './Controls';
import { TimingTower } from './TimingTower';
import { TrackMap } from './TrackMap';

const JUMP_MS = 10_000;

interface Props {
  model: ReplayModel;
  source: DataSource;
  picker: ReactNode;
}

export function ReplayScreen({ model, source, picker }: Props) {
  // One clock per loaded replay. useState's initializer runs once, unlike a plain `new` in render.
  const [clock] = useState(() => new ReplayClock(model.duration));
  const [highlighted, setHighlighted] = useState<number | null>(null);

  useEffect(() => {
    clock.start();
    return () => clock.stop();
  }, [clock]);

  // Stable identity, so memoized tower rows don't re-render when the screen does.
  const toggleHighlight = useCallback((driver: number) => {
    setHighlighted((current) => (current === driver ? null : driver));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Leave keys alone in form controls: Space on a focused button already clicks it,
      // and arrows on the focused scrubber already step it.
      const target = e.target as HTMLElement;
      if (target.closest('button, input, select, textarea')) return;
      if (e.code === 'Space') {
        e.preventDefault(); // otherwise the page scrolls
        clock.toggle();
      } else if (e.code === 'ArrowLeft') {
        clock.seek(clock.time - JUMP_MS);
      } else if (e.code === 'ArrowRight') {
        clock.seek(clock.time + JUMP_MS);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clock]);

  const { meta } = model.payload;
  return (
    <main className="replay">
      <header className="replay-header">
        <h1>Race Replay</h1>
        {picker}
        <p>
          {meta.circuit} {meta.year} · laps {meta.startLap}–{meta.endLap}
        </p>
        {source === 'snapshot' && (
          <span className="badge" title="Live API unavailable: showing data bundled with the app">
            Offline data
          </span>
        )}
      </header>
      <TrackMap model={model} clock={clock} highlighted={highlighted} />
      <TimingTower
        model={model}
        clock={clock}
        highlighted={highlighted}
        onSelect={toggleHighlight}
      />
      <Controls model={model} clock={clock} />
    </main>
  );
}
