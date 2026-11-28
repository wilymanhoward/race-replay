// Draws the map imperatively. React creates it once and never re-renders for it:
// each frame the clock calls draw(), which reads the replay model directly.
import { REPLAY_CONFIG } from '../../../shared/config';
import type { Driver } from '../../../shared/types';
import { carPositionAt, type ReplayModel } from '../replay/model';
import { fitTransform, worldToCanvas, type Transform } from './transform';

const PADDING = 24; // CSS px around the circuit so dots and labels at the edge aren't clipped
const TRACK_WIDTH = 12;
/** How far the ribbon's side wall drops below its top surface, in CSS px. */
const WALL_DEPTH = 9;
const DOT_RADIUS = 6;
const HIGHLIGHT_RADIUS = 10;
// Phones are often 3× DPR. Rendering 9 pixels per CSS pixel buys little visible sharpness for a
// lot of fill cost, so we cap at 2×.
const MAX_DPR = 2;

export class TrackMapRenderer {
  private ctx: CanvasRenderingContext2D;
  private trackLayer = document.createElement('canvas');
  private tf: Transform | null = null;
  private width = 0;
  private height = 0;
  // Scratch objects reused every frame, so drawing allocates nothing (no GC pauses on mobile).
  private world = { x: 0, y: 0, z: 0 };
  private screen = { x: 0, y: 0 };

  /** Which car to emphasise (set from the timing tower). */
  highlighted: number | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private model: ReplayModel,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not supported');
    this.ctx = ctx;
  }

  /** Called by a ResizeObserver with the canvas's CSS size. */
  resize(cssWidth: number, cssHeight: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    this.width = cssWidth;
    this.height = cssHeight;
    // Backing store in device pixels, drawing in CSS pixels: sharp on high-DPR screens.
    for (const c of [this.canvas, this.trackLayer]) {
      c.width = Math.round(cssWidth * dpr);
      c.height = Math.round(cssHeight * dpr);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Fit into a box WALL_DEPTH shorter, so the wall under the lowest part of the track still shows.
    const track = this.model.payload.track;
    this.tf = fitTransform(REPLAY_CONFIG.view, track, cssWidth, cssHeight - WALL_DEPTH, PADDING);
    this.drawTrackLayer(dpr);
  }

  /**
   * The circuit never changes, so it is drawn once per resize to an offscreen canvas.
   * Each frame then costs one drawImage, however elaborate the track drawing is.
   *
   * The depth effect is a "ribbon": a soft shadow, then the same path stroked dark at
   * WALL_DEPTH…1 px below (a solid side wall), then the light top surface on top.
   */
  private drawTrackLayer(dpr: number) {
    const ctx = this.trackLayer.getContext('2d');
    if (!ctx || !this.tf) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const { x, y, z } = this.model.payload.track;
    const path = new Path2D();
    for (let i = 0; i < x.length; i++) {
      worldToCanvas(this.tf, x[i]!, y[i]!, z[i]!, this.screen);
      if (i === 0) path.moveTo(this.screen.x, this.screen.y);
      else path.lineTo(this.screen.x, this.screen.y);
    }
    path.closePath(); // the outline is one lap, so join the end back to the start
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. Shadow on the "ground" below the ribbon.
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = WALL_DEPTH + 6;
    ctx.strokeStyle = cssVar('--track-wall', '#15181d');
    ctx.lineWidth = TRACK_WIDTH;
    ctx.stroke(path);
    ctx.restore();

    // 2. Side wall: stack the stroke downwards, one pixel at a time.
    ctx.strokeStyle = cssVar('--track-wall', '#15181d');
    ctx.lineWidth = TRACK_WIDTH;
    for (let d = WALL_DEPTH; d > 0; d--) {
      ctx.save();
      ctx.translate(0, d);
      ctx.stroke(path);
      ctx.restore();
    }

    // 3. Top surface: a light edge with the tarmac colour inside it.
    ctx.strokeStyle = cssVar('--track-edge', '#9aa3b0');
    ctx.lineWidth = TRACK_WIDTH;
    ctx.stroke(path);
    ctx.strokeStyle = cssVar('--track', '#5b6472');
    ctx.lineWidth = TRACK_WIDTH - 3;
    ctx.stroke(path);
  }

  draw(time: number) {
    const { ctx, tf } = this;
    if (!tf) return;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.drawImage(this.trackLayer, 0, 0, this.width, this.height);

    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    let highlightedDriver: Driver | undefined;
    for (const driver of this.model.drivers) {
      if (driver.number === this.highlighted) {
        highlightedDriver = driver; // drawn last, so it sits on top of the pack
        continue;
      }
      this.drawCar(driver, time, false);
    }
    if (highlightedDriver) this.drawCar(highlightedDriver, time, true);
  }

  private drawCar(driver: Driver, time: number, highlighted: boolean) {
    if (!this.tf || !carPositionAt(this.model, driver, time, this.world)) return;
    // Cars use their own elevation, so they ride up and down the hills with the track.
    worldToCanvas(this.tf, this.world.x, this.world.y, this.world.z, this.screen);

    const { ctx } = this;
    const { x, y } = this.screen;
    const r = highlighted ? HIGHLIGHT_RADIUS : DOT_RADIUS;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = driver.colour;
    ctx.fill();
    ctx.lineWidth = highlighted ? 3 : 1.5;
    ctx.strokeStyle = highlighted ? '#ffffff' : 'rgba(0,0,0,0.6)';
    ctx.stroke();

    // Dark outline behind the text keeps it readable over any team colour or the track.
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(driver.code, x + r + 3, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(driver.code, x + r + 3, y);
  }
}

function cssVar(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}
