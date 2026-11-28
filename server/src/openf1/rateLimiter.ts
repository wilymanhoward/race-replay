export interface RateWindow {
  limit: number;
  windowMs: number;
}

export type Scheduler = <T>(task: () => Promise<T>) => Promise<T>;

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sliding-window rate limiter. A task may start only when, for every window, fewer than
 * `limit` tasks started in the last `windowMs`. Tasks start in the order they were scheduled.
 *
 * Sliding (not fixed) windows because OpenF1 counts "per second" and "per minute" from any
 * point in time; a fixed bucket could allow 2× the limit across a bucket boundary.
 * `now` and `sleep` are injectable so tests don't need real time.
 */
export function createRateLimiter(
  windows: RateWindow[],
  now: () => number = Date.now,
  sleep: (ms: number) => Promise<void> = realSleep,
): Scheduler {
  const longestWindow = Math.max(...windows.map((w) => w.windowMs));
  const starts: number[] = []; // ascending start times of recent tasks
  let queue: Promise<void> = Promise.resolve();

  async function waitForSlot(): Promise<void> {
    for (;;) {
      const t = now();
      while (starts.length > 0 && t - starts[0]! >= longestWindow) starts.shift();

      let waitMs = 0;
      for (const w of windows) {
        const recent = starts.filter((s) => t - s < w.windowMs);
        if (recent.length >= w.limit) {
          // We can go once the oldest of the last `limit` starts leaves the window.
          const oldest = recent[recent.length - w.limit]!;
          waitMs = Math.max(waitMs, oldest + w.windowMs - t);
        }
      }
      if (waitMs <= 0) {
        starts.push(t);
        return;
      }
      await sleep(waitMs);
    }
  }

  return (task) => {
    // Chain slots so tasks are released one by one, in order; the task itself runs freely.
    const slot = queue.then(waitForSlot);
    queue = slot;
    return slot.then(task);
  };
}
