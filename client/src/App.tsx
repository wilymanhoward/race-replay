import { useCallback, useState } from 'react';
import { REPLAY_CONFIG } from '../../shared/config';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RacePicker } from './components/RacePicker';
import { ReplayScreen } from './components/ReplayScreen';
import { EmptyView, ErrorView, LoadingView } from './components/StatusViews';
import { useRaces, useReplayData } from './data/useReplayData';

/** `?session=<key>` picks the race, so a link (or a reload) opens the same race again. */
function sessionFromUrl(): number {
  const fromUrl = Number(new URLSearchParams(window.location.search).get('session'));
  return Number.isInteger(fromUrl) && fromUrl > 0 ? fromUrl : REPLAY_CONFIG.sessionKey;
}

export function App() {
  const [sessionKey, setSessionKey] = useState(sessionFromUrl);
  const { state, retry } = useReplayData(sessionKey);
  const races = useRaces();

  const selectRace = useCallback((key: number) => {
    setSessionKey(key);
    // replaceState, not pushState: picking races shouldn't fill the Back button's history.
    window.history.replaceState(null, '', `?session=${key}`);
  }, []);

  // Shown on every screen, so a race that fails to load is one tap away from another race.
  const picker = <RacePicker races={races} value={sessionKey} onChange={selectRace} />;

  switch (state.status) {
    case 'loading':
      return <LoadingView picker={picker} />;
    case 'error':
      return <ErrorView message={state.message} onRetry={retry} picker={picker} />;
    case 'empty':
      return <EmptyView onRetry={retry} picker={picker} />;
    case 'ready':
      return (
        // key: a new race gets a fresh boundary and screen (new clock, new renderer), so a crash
        // in one race doesn't stick, and nothing is half-reused between races.
        <ErrorBoundary key={sessionKey}>
          <ReplayScreen model={state.model} source={state.source} picker={picker} />
        </ErrorBoundary>
      );
  }
}
