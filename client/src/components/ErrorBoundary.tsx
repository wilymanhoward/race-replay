import { Component, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/**
 * Catches errors thrown while rendering the replay (e.g. a browser without Canvas 2D), so the
 * user sees a message instead of a blank page. Must be a class: React has no hook for this.
 * Data-loading errors don't come through here; useReplayData turns those into the error state.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Replay crashed:', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="status-screen" role="alert">
        <h1>The replay stopped working</h1>
        <p>{this.state.error.message}</p>
        <button type="button" className="primary-button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}
