import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { HttpError } from '../errors';
import { fetchJsonWithRetry } from './fetchWithRetry';
import { createRateLimiter } from './rateLimiter';

const BASE_URL = 'https://api.openf1.org/v1/';
const CACHE_DIR = fileURLToPath(new URL('../../.cache/', import.meta.url));

// Free tier limits. One shared limiter per process, so every caller respects them together.
const schedule = createRateLimiter([
  { limit: 3, windowMs: 1_000 },
  { limit: 30, windowMs: 60_000 },
]);

/**
 * Fetch an OpenF1 endpoint, e.g. getOpenF1('laps', ['session_key=9550', 'driver_number=1']).
 * Filters are raw strings because OpenF1 uses operators in the key (`date>=...`), which
 * URLSearchParams would escape. Use ISO dates ending in "Z": a "+00:00" would turn into a space.
 *
 * Historical data never changes, so by default each response is cached on disk forever:
 * every OpenF1 request is made once, then served locally. Data that can still change (this
 * season's race list) passes `maxAgeMs` so the cached copy is refreshed after a while.
 */
export async function getOpenF1<T>(
  endpoint: string,
  filters: string[],
  options: { maxAgeMs?: number } = {},
): Promise<T[]> {
  const query = `${endpoint}?${filters.join('&')}`;
  const cacheFile = `${CACHE_DIR}${endpoint}-${createHash('sha1').update(query).digest('hex').slice(0, 16)}.json`;

  const fresh = await readCache(cacheFile, options.maxAgeMs);
  if (fresh) return fresh as T[];

  let data: unknown;
  try {
    data = await fetchJsonWithRetry(BASE_URL + query, {
      retries: 4,
      baseDelayMs: 500,
      timeoutMs: 20_000,
      schedule,
    });
  } catch (err) {
    // OpenF1 answers an empty result with 404 {"detail":"No results found."}; for us that is just [].
    if (err instanceof HttpError && err.upstreamStatus === 404) {
      data = [];
    } else {
      // A refresh failed, but an expired copy beats an error (e.g. the race list during an outage).
      const stale = options.maxAgeMs !== undefined ? await readCache(cacheFile) : null;
      if (stale) return stale as T[];
      throw explainUpstreamError(err);
    }
  }

  if (!Array.isArray(data)) {
    throw new HttpError(502, `OpenF1 returned unexpected data for ${endpoint}`);
  }
  await writeCache(cacheFile, data);
  // Row fields are checked one by one in normalize.ts; here we only know it is an array.
  return data as T[];
}

/**
 * OpenF1 locks its whole free API (past races included) with a 401 while a live F1 session is
 * running. That's an outage from our point of view, not a login problem, so say what it is.
 */
function explainUpstreamError(err: unknown): unknown {
  if (err instanceof HttpError && err.upstreamStatus === 401) {
    return new HttpError(
      503,
      'OpenF1 is limited to paid users while a live F1 session is running. Try again after the session ends.',
      401,
    );
  }
  return err;
}

async function readCache(file: string, maxAgeMs?: number): Promise<unknown[] | null> {
  try {
    if (maxAgeMs !== undefined && Date.now() - (await stat(file)).mtimeMs > maxAgeMs) return null;
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null; // missing or corrupt cache file: just fetch again
  }
}

async function writeCache(file: string, data: unknown[]): Promise<void> {
  await mkdir(CACHE_DIR, { recursive: true });
  // Write then rename, so a crash mid-write never leaves a half-written cache file.
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data));
  await rename(tmp, file);
}
