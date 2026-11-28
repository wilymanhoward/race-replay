// Builds offline snapshots with the same code the server uses, into Vite's static folder.
// The client falls back to them when the API is down, and a static deploy uses them alone.
//
//   npm run snapshot                  the default race (shared/config.ts)
//   npm run snapshot -- 9550 9472     specific session keys
//   npm run snapshot -- --year 2024   every race of a season (~25 requests per race, ~10 s each)
//   npm run snapshot -- --all         every race since 2023 (slow: rate limit, ~15 min+)
//
// Afterwards snapshot/index.json lists every race that has a snapshot: the offline race picker.
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { REPLAY_CONFIG } from '../shared/config';
import type { RaceSummary } from '../shared/types';
import { buildReplay } from '../server/src/buildReplay';
import { listRaces } from '../server/src/races';

const outDir = fileURLToPath(new URL('../client/public/snapshot/', import.meta.url));
const kb = (bytes: number) => `${(bytes / 1024).toFixed(0)} KB`;

function pickRaces(args: string[], races: RaceSummary[]): number[] {
  if (args.includes('--all')) return races.map((r) => r.sessionKey);
  const yearIndex = args.indexOf('--year');
  if (yearIndex >= 0) {
    const year = Number(args[yearIndex + 1]);
    return races.filter((r) => r.year === year).map((r) => r.sessionKey);
  }
  const keys = args.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return keys.length > 0 ? keys : [REPLAY_CONFIG.sessionKey];
}

const races = await listRaces();
const keys = pickRaces(process.argv.slice(2), races);
await mkdir(outDir, { recursive: true });
console.log(`Building ${keys.length} snapshot(s), laps 1–${REPLAY_CONFIG.windowLaps} each…`);

const failed: number[] = [];
for (const [i, sessionKey] of keys.entries()) {
  const started = Date.now();
  const race = races.find((r) => r.sessionKey === sessionKey);
  const label = race ? `${race.year} ${race.country}` : `session ${sessionKey}`;
  try {
    const payload = await buildReplay(sessionKey, REPLAY_CONFIG.windowLaps);
    const json = JSON.stringify(payload);
    await writeFile(`${outDir}${sessionKey}.json`, json);
    const { meta } = payload;
    console.log(
      `[${i + 1}/${keys.length}] ${label}: laps ${meta.startLap}–${meta.endLap}, ` +
        `${kb(json.length)} (${kb(gzipSync(json).length)} gzipped), ` +
        `${((Date.now() - started) / 1000).toFixed(1)} s`,
    );
  } catch (err) {
    // One race with broken data shouldn't stop a 90-race batch.
    failed.push(sessionKey);
    console.error(`[${i + 1}/${keys.length}] ${label}: FAILED — ${String(err)}`);
  }
}

// Index = every race that has a snapshot file now (including ones built in earlier runs).
const files = new Set(await readdir(outDir));
const available = races.filter((r) => files.has(`${r.sessionKey}.json`));
await writeFile(`${outDir}index.json`, JSON.stringify(available));
console.log(`index.json: ${available.length} race(s) available offline`);
if (failed.length > 0) {
  console.log(`Failed: ${failed.join(', ')}`);
  process.exitCode = 1;
}
