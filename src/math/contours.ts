import { Complex, cAdd, cSub, cAbs, complex } from './complex';

export type ContourMode = 'deform' | 'bridge';
export type ContourSegmentKind = 'main' | 'loop1' | 'loop2' | 'bridgeForward' | 'bridgeBackward';

export interface ContourConfig {
  mode: ContourMode;
  centerX: number;
  centerY: number;
  radius: number;
  /** 0 = pure circle / oval, 1 = strongly deformed (or fully pinched keyhole bridge) */
  deformation: number;
  /** +1 for counter-clockwise (positive), -1 for clockwise */
  orientation: 1 | -1;
  /** Reference poles used for bridge mode geometry (defaults to -1 and +1) */
  bridgePoles?: [Complex, Complex];
}

export interface ContourSample {
  t: number; // 0..1
  z: Complex;
  kind: ContourSegmentKind;
}

/**
 * Generates a closed parametric contour z(t), t in [0, 1], with sampleCount + 1 points
 * where sample[sampleCount] === sample[0].
 */
export function generateContour(config: ContourConfig, sampleCount = 240): ContourSample[] {
  if (config.mode === 'bridge') {
    return generateBridgeContour(config, sampleCount);
  }
  return generateDeformableContour(config, sampleCount);
}

function generateDeformableContour(config: ContourConfig, sampleCount: number): ContourSample[] {
  const { centerX, centerY, radius, deformation, orientation } = config;
  const d = Math.max(0, Math.min(1, deformation));
  const samples: ContourSample[] = [];

  for (let i = 0; i <= sampleCount; i++) {
    const t = i / sampleCount;
    const rawTheta = t * Math.PI * 2;
    const theta = orientation === 1 ? rawTheta : -rawTheta;

    // Smooth star-convex organic deformation that preserves winding number around center
    // Keeps minimum radius well above 0.45 * radius so it never self-intersects or pinches center
    const rScale =
      1 +
      d *
        (0.24 * Math.cos(2 * theta - 0.6) +
          0.14 * Math.sin(3 * theta + 0.4) -
          0.08 * Math.cos(4 * theta));

    // Gentle asymmetric shift of outer lobe (non-circular look like the video)
    const squashX = 1 + 0.16 * d;
    const squashY = 1 - 0.12 * d;
    const shearX = 0.18 * d * Math.sin(theta) * Math.sin(theta);

    const r = Math.max(0.22, radius * rScale);
    const x = centerX + r * Math.cos(theta) * squashX + radius * shearX;
    const y = centerY + r * Math.sin(theta) * squashY;

    samples.push({
      t,
      z: complex(x, y),
      kind: 'main',
    });
  }

  return samples;
}

function generateBridgeContour(config: ContourConfig, sampleCount: number): ContourSample[] {
  const p1 = config.bridgePoles?.[0] ?? complex(-1, 0);
  const p2 = config.bridgePoles?.[1] ?? complex(1, 0);

  const mid = complex((p1.re + p2.re) * 0.5 + config.centerX, (p1.im + p2.im) * 0.5 + config.centerY);
  const halfVec = complex((p2.re - p1.re) * 0.5, (p2.im - p1.im) * 0.5);
  const halfDist = Math.max(0.35, cAbs(halfVec));
  const angle = Math.atan2(halfVec.im, halfVec.re);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  const pinch = Math.max(0, Math.min(1, config.deformation));
  // Smooth ease for visual fluidity
  const pEase = pinch * pinch * (3 - 2 * pinch);

  // Outer enclosing oval dimensions (relative to local pole axis)
  const scaleFactor = Math.max(0.65, config.radius / 1.5);
  const ovalA = (halfDist + 0.85) * scaleFactor;
  const ovalB = Math.max(0.95, halfDist * 0.88) * scaleFactor;

  // Target keyhole parameters
  const loopR = Math.min(halfDist * 0.58, 0.54 * scaleFactor);
  const bridgeHalfGap = 0.014 + (1 - pEase) * 0.05;
  const sinAlpha = Math.min(0.65, bridgeHalfGap / Math.max(0.15, loopR));
  const alpha = Math.asin(sinAlpha);
  const bridgeX = halfDist - loopR * Math.cos(alpha);

  // Parameter breakpoints matching our pole-avoiding homotopy:
  // [0, 0.38]: Right loop C2 around (+halfDist, 0)
  // [0.38, 0.50]: Top bridge (right -> left)
  // [0.50, 0.88]: Left loop C1 around (-halfDist, 0)
  // [0.88, 1.00]: Bottom bridge (left -> right)
  const T1 = 0.38;
  const T2 = 0.5;
  const T3 = 0.88;
  const ovalBridgeAngle = 0.24;

  const evalLocal = (u: number): { x: number; y: number; kind: ContourSegmentKind } => {
    let ox = 0;
    let oy = 0;
    let kx = 0;
    let ky = 0;
    let kind: ContourSegmentKind = 'main';

    if (u <= T1) {
      const s = u / T1;
      // Oval right arc: -pi/2 + ovalBridgeAngle -> +pi/2 - ovalBridgeAngle
      const phi = -Math.PI / 2 + ovalBridgeAngle + s * (Math.PI - 2 * ovalBridgeAngle);
      ox = ovalA * Math.cos(phi);
      oy = ovalB * Math.sin(phi);

      // Keyhole right circle C2 around (+halfDist, 0): -pi + alpha -> +pi - alpha (CCW)
      const theta = -Math.PI + alpha + s * (2 * Math.PI - 2 * alpha);
      kx = halfDist + loopR * Math.cos(theta);
      ky = loopR * Math.sin(theta);
      kind = 'loop2';
    } else if (u <= T2) {
      const s = (u - T1) / (T2 - T1);
      // Oval top arc: +pi/2 - ovalBridgeAngle -> +pi/2 + ovalBridgeAngle
      const phi = Math.PI / 2 - ovalBridgeAngle + s * (2 * ovalBridgeAngle);
      ox = ovalA * Math.cos(phi);
      oy = ovalB * Math.sin(phi);

      // Top bridge: right -> left at y = +bridgeHalfGap
      kx = bridgeX * (1 - 2 * s);
      ky = bridgeHalfGap;
      kind = 'bridgeForward';
    } else if (u <= T3) {
      const s = (u - T2) / (T3 - T2);
      // Oval left arc: +pi/2 + ovalBridgeAngle -> 3*pi/2 - ovalBridgeAngle
      const phi = Math.PI / 2 + ovalBridgeAngle + s * (Math.PI - 2 * ovalBridgeAngle);
      ox = ovalA * Math.cos(phi);
      oy = ovalB * Math.sin(phi);

      // Keyhole left circle C1 around (-halfDist, 0): +alpha -> 2*pi - alpha (CCW)
      const theta = alpha + s * (2 * Math.PI - 2 * alpha);
      kx = -halfDist + loopR * Math.cos(theta);
      ky = loopR * Math.sin(theta);
      kind = 'loop1';
    } else {
      const s = (u - T3) / (1 - T3);
      // Oval bottom arc: 3*pi/2 - ovalBridgeAngle -> 3*pi/2 + ovalBridgeAngle
      const phi = (3 * Math.PI) / 2 - ovalBridgeAngle + s * (2 * ovalBridgeAngle);
      ox = ovalA * Math.cos(phi);
      oy = ovalB * Math.sin(phi);

      // Bottom bridge: left -> right at y = -bridgeHalfGap
      kx = -bridgeX * (1 - 2 * s);
      ky = -bridgeHalfGap;
      kind = 'bridgeBackward';
    }

    const x = ox * (1 - pEase) + kx * pEase;
    const y = oy * (1 - pEase) + ky * pEase;
    return { x, y, kind };
  };

  const samples: ContourSample[] = [];
  for (let i = 0; i <= sampleCount; i++) {
    const t = i / sampleCount;
    const u = config.orientation === 1 ? t : 1 - t;
    const local = evalLocal(u);

    // Rotate & translate back to world complex coordinates
    const wx = mid.re + local.x * cosA - local.y * sinA;
    const wy = mid.im + local.x * sinA + local.y * cosA;

    samples.push({
      t,
      z: complex(wx, wy),
      kind: local.kind,
    });
  }

  return samples;
}

/**
 * Computes minimum distance from any contour point to a list of poles.
 */
export function minDistanceToPoles(samples: ContourSample[], poles: Complex[]): number {
  if (poles.length === 0) return Infinity;
  let best = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const z = samples[i].z;
    for (let k = 0; k < poles.length; k++) {
      const d = cAbs(cSub(z, poles[k]));
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * Interpolates z(t) smoothly from discrete contour samples.
 */
export function sampleContourAt(samples: ContourSample[], t: number): ContourSample {
  const clamped = ((t % 1) + 1) % 1;
  const n = samples.length - 1;
  const scaled = clamped * n;
  const idx = Math.min(n - 1, Math.floor(scaled));
  const frac = scaled - idx;
  const a = samples[idx];
  const b = samples[idx + 1];
  return {
    t: clamped,
    z: cAdd(
      complex(a.z.re * (1 - frac), a.z.im * (1 - frac)),
      complex(b.z.re * frac, b.z.im * frac)
    ),
    kind: a.kind,
  };
}
