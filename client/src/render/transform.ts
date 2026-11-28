// World (x, y, z) → canvas pixels, for a tilted "3D-style" view drawn with plain Canvas 2D.
//
// A simple camera: rotate the circuit around its centre (yaw), tip it away from the viewer
// (pitch), lift each point by its elevation, then shrink far points (perspective). A handful of
// multiplications per point, so it's cheap enough to run for every car every frame.

export interface View {
  /** Extra rotation (degrees) after the circuit's long axis is turned to run left–right. */
  yawOffsetDeg: number;
  /** 0 = straight down (flat map), 90 = side-on. */
  pitchDeg: number;
  /** Elevation exaggeration: real hills are tiny next to a 1 km footprint. */
  elevationScale: number;
  /** Camera distance in circuit radii. Smaller = stronger perspective; 0 = none (orthographic). */
  cameraDistance: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface Projection {
  cosYaw: number;
  sinYaw: number;
  cosPitch: number;
  sinPitch: number;
  elevationScale: number;
  /** Camera distance in world units (0 = orthographic). */
  distance: number;
  centreX: number;
  centreY: number;
  baseZ: number;
}

export interface Transform {
  projection: Projection;
  /** Bounds of the projected circuit, in world units. */
  bounds: Bounds;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface TrackPoints {
  x: ArrayLike<number>;
  y: ArrayLike<number>;
  z: ArrayLike<number>;
}

const DEG = Math.PI / 180;

export function boundsOf(xs: ArrayLike<number>, ys: ArrayLike<number>): Bounds {
  const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (let i = 0; i < xs.length; i++) {
    b.minX = Math.min(b.minX, xs[i]!);
    b.maxX = Math.max(b.maxX, xs[i]!);
    b.minY = Math.min(b.minY, ys[i]!);
    b.maxY = Math.max(b.maxY, ys[i]!);
  }
  return b;
}

/**
 * Angle (radians) of the circuit's longest direction: the principal axis of its points.
 * Circuits come in every orientation; turning each by -angle makes them all lie "landscape",
 * which fills a wide map and gives the tilt the most depth to work with.
 */
export function longAxisAngle(xs: ArrayLike<number>, ys: ArrayLike<number>): number {
  const n = xs.length;
  if (n === 0) return 0;
  let meanX = 0;
  let meanY = 0;
  for (let i = 0; i < n; i++) {
    meanX += xs[i]! / n;
    meanY += ys[i]! / n;
  }
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - meanX;
    const dy = ys[i]! - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  return 0.5 * Math.atan2(2 * sxy, sxx - syy);
}

function createProjection(view: View, track: TrackPoints): Projection {
  const flat = boundsOf(track.x, track.y);
  let baseZ = Infinity;
  for (let i = 0; i < track.z.length; i++) baseZ = Math.min(baseZ, track.z[i]!);
  const radius = Math.hypot(flat.maxX - flat.minX, flat.maxY - flat.minY) / 2;
  const yaw = -longAxisAngle(track.x, track.y) + view.yawOffsetDeg * DEG;
  return {
    distance: view.cameraDistance * radius,
    cosYaw: Math.cos(yaw),
    sinYaw: Math.sin(yaw),
    cosPitch: Math.cos(view.pitchDeg * DEG),
    sinPitch: Math.sin(view.pitchDeg * DEG),
    elevationScale: view.elevationScale,
    centreX: (flat.minX + flat.maxX) / 2,
    centreY: (flat.minY + flat.maxY) / 2,
    baseZ: Number.isFinite(baseZ) ? baseZ : 0,
  };
}

/** World → projected world units (x right, y up), before fitting to the canvas. */
function project(p: Projection, x: number, y: number, z: number, out: { x: number; y: number }) {
  const dx = x - p.centreX;
  const dy = y - p.centreY;
  const rotatedX = dx * p.cosYaw - dy * p.sinYaw;
  const rotatedY = dx * p.sinYaw + dy * p.cosYaw;
  const height = (z - p.baseZ) * p.elevationScale;
  // Tipping the ground plane away shortens its depth by cos(pitch); height shows by sin(pitch).
  const screenY = rotatedY * p.cosPitch + height * p.sinPitch;
  // Perspective: divide by distance from the camera. Points further back (larger rotatedY)
  // shrink towards the centre; nearer ones grow. That size change is what reads as "3D".
  const depth = rotatedY * p.sinPitch - height * p.cosPitch;
  const k = p.distance > 0 ? p.distance / (p.distance + depth) : 1;
  out.x = rotatedX * k;
  out.y = screenY * k;
}

/**
 * Fit width × height (CSS px) with padding, keeping the aspect ratio (one scale for both axes,
 * so the circuit isn't stretched) and centring the spare space.
 */
export function fitTransform(
  view: View,
  track: TrackPoints,
  width: number,
  height: number,
  padding: number,
): Transform {
  const projection = createProjection(view, track);
  const px: number[] = [];
  const py: number[] = [];
  const pt = { x: 0, y: 0 };
  for (let i = 0; i < track.x.length; i++) {
    project(projection, track.x[i]!, track.y[i]!, track.z[i]!, pt);
    px.push(pt.x);
    py.push(pt.y);
  }
  const bounds = boundsOf(px, py);
  const worldW = Math.max(bounds.maxX - bounds.minX, 1); // avoid divide-by-zero on degenerate data
  const worldH = Math.max(bounds.maxY - bounds.minY, 1);
  const availW = Math.max(width - padding * 2, 1);
  const availH = Math.max(height - padding * 2, 1);
  const scale = Math.min(availW / worldW, availH / worldH);
  return {
    projection,
    bounds,
    scale,
    offsetX: (width - worldW * scale) / 2,
    offsetY: (height - worldH * scale) / 2,
  };
}

/**
 * World → canvas pixels, written into `out` (no allocation: called for every car every frame).
 * Y is flipped: projected y grows upwards, canvas y grows downwards.
 */
export function worldToCanvas(
  tf: Transform,
  x: number,
  y: number,
  z: number,
  out: { x: number; y: number },
) {
  project(tf.projection, x, y, z, out);
  out.x = tf.offsetX + (out.x - tf.bounds.minX) * tf.scale;
  out.y = tf.offsetY + (tf.bounds.maxY - out.y) * tf.scale;
}
