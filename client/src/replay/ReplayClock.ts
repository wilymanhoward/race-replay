// The replay's single source of time. Plain TypeScript, not React state: it changes 60×/s
// and React only needs to hear about it occasionally (see subscribeState).

type Listener = () => void;

/**
 * Cap on how much real time one frame may advance. Dropped frames (a 50 ms frame) still advance
 * the replay correctly, but coming back to a background tab (rAF pauses) won't jump minutes ahead.
 */
const MAX_FRAME_DELTA_MS = 1000;

export class ReplayClock {
  readonly duration: number;
  private _time = 0;
  private _speed = 1;
  private _playing = false;
  private lastNow: number | null = null;
  private rafId: number | null = null;
  // Something changed (seek, play, speed) that the map must redraw for, even if paused.
  private dirty = true;
  private frameListeners = new Set<Listener>();
  private stateListeners = new Set<Listener>();

  constructor(duration: number) {
    this.duration = duration;
  }

  get time() {
    return this._time;
  }
  get speed() {
    return this._speed;
  }
  get playing() {
    return this._playing;
  }

  play() {
    if (this._time >= this.duration) this._time = 0; // pressing play at the end restarts
    this._playing = true;
    this.lastNow = null; // don't count the time we spent paused
    this.changed();
  }

  pause() {
    this._playing = false;
    this.changed();
  }

  toggle() {
    if (this._playing) this.pause();
    else this.play();
  }

  seek(time: number) {
    this._time = Math.min(Math.max(time, 0), this.duration);
    this.changed();
  }

  setSpeed(speed: number) {
    this._speed = speed;
    this.changed();
  }

  /**
   * Advance by real elapsed time × speed. Using elapsed time (not "one frame = 16 ms") keeps the
   * replay at the right pace on a 30 fps phone, a 120 Hz screen, or when frames are dropped.
   * Public so tests can drive it with fake timestamps.
   */
  tick(now: number) {
    if (this._playing && this.lastNow !== null) {
      const delta = Math.min(now - this.lastNow, MAX_FRAME_DELTA_MS);
      this._time = Math.min(this._time + delta * this._speed, this.duration);
      this.dirty = true;
      if (this._time >= this.duration) {
        this._playing = false;
        this.notify(this.stateListeners);
      }
    }
    this.lastNow = now;
  }

  /** Start the requestAnimationFrame loop. Safe to call twice (React StrictMode mounts twice in dev). */
  start() {
    if (this.rafId !== null) return;
    const loop = (now: number) => {
      this.tick(now);
      // Only redraw when something moved: a paused replay costs ~nothing on a phone battery.
      if (this.dirty) {
        this.dirty = false;
        this.notify(this.frameListeners);
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.lastNow = null;
  }

  /** Called on every frame where the replay time changed. For drawing. */
  subscribeFrame = (fn: Listener) => this.add(this.frameListeners, fn);

  /** Called when playing/speed/seek change. Shaped for React's useSyncExternalStore. */
  subscribeState = (fn: Listener) => this.add(this.stateListeners, fn);

  /** Ask for a redraw on the next frame (e.g. after the highlighted car changes). */
  invalidate() {
    this.dirty = true;
  }

  private changed() {
    this.dirty = true;
    this.notify(this.stateListeners);
  }

  private add(set: Set<Listener>, fn: Listener) {
    set.add(fn);
    return () => {
      set.delete(fn);
    };
  }

  private notify(set: Set<Listener>) {
    for (const fn of set) fn();
  }
}
