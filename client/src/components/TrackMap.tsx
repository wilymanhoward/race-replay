import { useEffect, useRef } from 'react';
import { TrackMapRenderer } from '../render/TrackMapRenderer';
import type { ReplayClock } from '../replay/ReplayClock';
import type { ReplayModel } from '../replay/model';

interface Props {
  model: ReplayModel;
  clock: ReplayClock;
  highlighted: number | null;
}

/**
 * Renders once. After mount, all drawing happens outside React: the clock's frame callback
 * calls the renderer directly, so moving cars never trigger a React re-render.
 */
export function TrackMap({ model, clock, highlighted }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<TrackMapRenderer | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const renderer = new TrackMapRenderer(canvas, model);
    rendererRef.current = renderer;

    // ResizeObserver (not window resize) also catches layout changes like rotating a phone
    // or the side-by-side layout kicking in.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      renderer.resize(width, height);
      renderer.draw(clock.time);
    });
    observer.observe(container);
    const unsubscribe = clock.subscribeFrame(() => renderer.draw(clock.time));

    return () => {
      observer.disconnect();
      unsubscribe();
      rendererRef.current = null;
    };
  }, [model, clock]);

  // A prop change is rare (a tap in the tower), so it's fine to pass it through React;
  // we just hand it to the renderer and ask for one redraw.
  useEffect(() => {
    if (rendererRef.current) rendererRef.current.highlighted = highlighted;
    clock.invalidate();
  }, [highlighted, clock]);

  return (
    <div ref={containerRef} className="track-map">
      <canvas ref={canvasRef} role="img" aria-label="Track map with live car positions" />
    </div>
  );
}
