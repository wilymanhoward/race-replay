import { HttpError } from '../errors';
import type { Scheduler } from './rateLimiter';

export interface RetryOptions {
  retries: number;
  baseDelayMs: number;
  timeoutMs: number;
  /** Rate limiter; every attempt (including retries) goes through it. */
  schedule?: Scheduler;
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const runNow: Scheduler = (task) => task();

/** Rate-limited or server-side failures are temporary; other 4xx mean our request is wrong. */
const isRetryable = (status: number) => status === 429 || status >= 500;

/**
 * GET a JSON URL with a timeout per attempt and exponential backoff + jitter on
 * network errors, timeouts, 429 and 5xx. Throws HttpError with the status our API should return.
 */
export async function fetchJsonWithRetry(url: string, options: RetryOptions): Promise<unknown> {
  const {
    retries,
    baseDelayMs,
    timeoutMs,
    schedule = runNow,
    fetchFn = fetch,
    sleep = realSleep,
    random = Math.random,
  } = options;

  // Jitter spreads retries out so many clients that failed together don't retry together.
  const backoff = (attempt: number) => baseDelayMs * 2 ** attempt + random() * baseDelayMs;

  for (let attempt = 0; ; attempt++) {
    const isLastAttempt = attempt >= retries;
    let status: number;
    let retryAfterMs: number;

    try {
      const result = await schedule(async () => {
        // The timeout signal also covers reading the body, not just the headers.
        const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
        return { res, body: res.ok ? ((await res.json()) as unknown) : await res.text() };
      });
      if (result.res.ok) return result.body;
      status = result.res.status;
      retryAfterMs = Number(result.res.headers.get('retry-after')) * 1000 || 0;
    } catch (err) {
      const timedOut = err instanceof DOMException && err.name === 'TimeoutError';
      if (isLastAttempt) {
        throw timedOut
          ? new HttpError(504, `OpenF1 timed out after ${timeoutMs} ms`)
          : new HttpError(502, `Could not reach OpenF1: ${String(err)}`);
      }
      await sleep(backoff(attempt));
      continue;
    }

    if (!isRetryable(status)) {
      throw new HttpError(502, `OpenF1 returned ${status}`, status);
    }
    if (isLastAttempt) {
      throw new HttpError(
        status === 429 ? 503 : 502,
        `OpenF1 still failing after ${retries + 1} attempts (last status ${status})`,
        status,
      );
    }
    // Respect the server's own hint if it is longer than our backoff.
    await sleep(Math.max(backoff(attempt), retryAfterMs));
  }
}
