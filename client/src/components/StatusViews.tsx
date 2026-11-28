import { useEffect, useState, type ReactNode } from 'react';

/** Skeleton in the same layout as the real screen, so nothing jumps when the data arrives. */
export function LoadingView({ picker }: { picker: ReactNode }) {
  // A race opened for the first time needs ~26 OpenF1 requests under a rate limit; say so
  // instead of leaving people staring at a shimmer wondering if it's stuck.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(id);
  }, []);

  return (
    <main className="replay" aria-busy="true">
      <header className="replay-header">
        <h1>Race Replay</h1>
        {picker}
        <p role="status">
          {slow ? 'Still loading — first time for this race, up to a minute…' : 'Loading…'}
        </p>
      </header>
      <div className="track-map skeleton-map">
        <div className="skeleton skeleton-circuit" />
      </div>
      <section className="tower" aria-hidden="true">
        <ol>
          {Array.from({ length: 12 }, (_, i) => (
            <li key={i} className="skeleton-row">
              <span className="skeleton" />
            </li>
          ))}
        </ol>
      </section>
      <div className="controls" aria-hidden="true">
        <div className="skeleton skeleton-controls" />
      </div>
    </main>
  );
}

interface StatusProps {
  onRetry: () => void;
  /** Lets people escape a broken race by picking another one. */
  picker: ReactNode;
}

export function ErrorView({ message, onRetry, picker }: StatusProps & { message: string }) {
  return (
    <main className="status-screen" role="alert">
      <h1>Couldn't load the replay</h1>
      <p>{message}</p>
      <button type="button" className="primary-button" onClick={onRetry}>
        Retry
      </button>
      <p className="status-hint">Or pick another race:</p>
      {picker}
    </main>
  );
}

export function EmptyView({ onRetry, picker }: StatusProps) {
  return (
    <main className="status-screen">
      <h1>No car data for this window</h1>
      <p>The race loaded, but no car has position data in the replayed laps.</p>
      <button type="button" className="primary-button" onClick={onRetry}>
        Try again
      </button>
      <p className="status-hint">Or pick another race:</p>
      {picker}
    </main>
  );
}
