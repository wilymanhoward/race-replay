// The one place to change which race opens first, how much of it is replayed, and the camera.
export const REPLAY_CONFIG = {
  // 2024 Austrian GP race: opened when no race is picked (?session=<key> overrides).
  sessionKey: 9550,
  // Replay laps 1…N of whichever race is picked: the start and the opening stints.
  // A window (not the full race) keeps each race ~700 KB gzipped instead of ~3.5 MB.
  windowLaps: 14,
  // Camera for the tilted map. Each circuit is first turned so its longest axis runs left–right,
  // then yawOffsetDeg turns it a little more for a diagonal, three-quarter view.
  // pitchDeg: tilt (0 = flat map). elevationScale: exaggerates hills so they show at map scale.
  // cameraDistance: perspective strength in circuit radii (smaller = stronger, 0 = none).
  view: { yawOffsetDeg: 35, pitchDeg: 50, elevationScale: 2.5, cameraDistance: 2.5 },
} as const;
