import express, { type Response } from 'express';
import { REPLAY_CONFIG } from '../../shared/config';
import type { ReplayPayload } from '../../shared/types';
import { buildReplay } from './buildReplay';
import { HttpError } from './errors';
import { listRaces } from './races';

// API_PORT, not PORT: dev tools often set PORT for the front-end server, and we must not grab it.
const PORT = Number(process.env.API_PORT) || 3001;
const app = express();

// Recent builds per session key: concurrent requests share one promise instead of each
// triggering ~26 OpenF1 calls, and switching back to a race is instant. Capped, because each
// payload is a few MB in memory; older builds are still on disk in the OpenF1 cache.
const MAX_BUILDS_IN_MEMORY = 5;
const builds = new Map<number, Promise<ReplayPayload>>();

function getBuild(sessionKey: number): Promise<ReplayPayload> {
  let build = builds.get(sessionKey);
  if (build) {
    builds.delete(sessionKey); // re-insert below: Map order = least recently used first
  } else {
    build = buildReplay(sessionKey, REPLAY_CONFIG.windowLaps);
    build.catch(() => builds.delete(sessionKey)); // failed builds are forgotten, so a retry refetches
  }
  builds.set(sessionKey, build);
  if (builds.size > MAX_BUILDS_IN_MEMORY) builds.delete(builds.keys().next().value!);
  return build;
}

function sendError(res: Response, label: string, err: unknown) {
  const status = err instanceof HttpError ? err.status : 500;
  // Don't leak internal details for unexpected errors; known errors have safe messages.
  const message = err instanceof HttpError ? err.message : 'Internal server error';
  console.error(`[${label}]`, err);
  res.status(status).json({ error: message });
}

app.get('/api/races', async (_req, res) => {
  try {
    res.json(await listRaces());
  } catch (err) {
    sendError(res, 'races', err);
  }
});

app.get('/api/session/:sessionKey/replay', async (req, res) => {
  const sessionKey = Number(req.params.sessionKey);
  if (!Number.isInteger(sessionKey) || sessionKey <= 0) {
    res.status(400).json({ error: 'sessionKey must be a positive integer' });
    return;
  }
  try {
    res.json(await getBuild(sessionKey));
  } catch (err) {
    sendError(res, `replay ${sessionKey}`, err);
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.listen(PORT, () => {
  console.log(`Race Replay API on http://localhost:${PORT}`);
});
