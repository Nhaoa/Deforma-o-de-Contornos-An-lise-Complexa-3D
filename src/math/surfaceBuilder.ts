import { Complex, C_ZERO, complex, cAdd, cSub, cMul, cDiv, cAbs, cIsFinite } from './complex';
import { ComplexFn } from './parser';
import { ContourAnalysis, PoleInfo, integrateSegment } from './complexEngine';

export type SurfaceComponent = 'imag' | 'real';

export interface MeshBuffers {
  positions: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

export interface LiftedSceneData {
  /** Base plane Y coordinate in Three.js world space */
  basePlaneY: number;
  /** Vertical scale factor mapping raw Im(F) or Re(F) into Three.js Y units */
  heightScale: number;
  /** Vertical offset applied after scaling so the surface sits cleanly above the base plane */
  yOffset: number;
  /** Surface mesh buffers (positions in Three.js X=Re, Y=height, Z=-Im) */
  surfaceMesh: MeshBuffers;
  /** Contour points on the base plane [x, basePlaneY, z] */
  baseCurvePoints: Array<[number, number, number]>;
  /** Lifted curve points on the Riemann surface [x, y, z] */
  liftedCurvePoints: Array<[number, number, number]>;
  /** Start and end Y values of the lifted curve (visualizing the vertical jump!) */
  startY: number;
  endY: number;
  /** Raw height values h(t) = Im(F(t)) or Re(F(t)) */
  rawHeights: number[];
}

/**
 * Evaluates arg(w) in the range (cutAngle - 2*pi, cutAngle] so the branch cut lies
 * strictly along the ray at angle `cutAngle`.
 */
export function argWithCut(w: Complex, cutAngle: number): number {
  let a = Math.atan2(w.im, w.re);
  // Shift a by multiples of 2*pi into (cutAngle - 2*pi, cutAngle]
  const twoPi = Math.PI * 2;
  while (a > cutAngle) a -= twoPi;
  while (a <= cutAngle - twoPi) a += twoPi;
  return a;
}

/**
 * Computes outward-pointing branch cut angles for each pole so the interior between poles
 * stays completely free of branch cuts.
 */
export function computeBranchCutAngles(poles: PoleInfo[]): number[] {
  if (poles.length === 0) return [];
  if (poles.length === 1) return [Math.PI]; // negative real axis

  const cx = poles.reduce((s, p) => s + p.z.re, 0) / poles.length;
  const cy = poles.reduce((s, p) => s + p.z.im, 0) / poles.length;

  return poles.map((p, idx) => {
    const dx = p.z.re - cx;
    const dy = p.z.im - cy;
    if (Math.hypot(dx, dy) < 1e-4) {
      return (idx * Math.PI * 2) / poles.length;
    }
    return Math.atan2(dy, dx);
  });
}

function componentValue(z: Complex, comp: SurfaceComponent): number {
  return comp === 'imag' ? z.im : z.re;
}

/**
 * Evaluates the logarithmic part L(z) = sum r_k * log_{cut_k}(z - p_k).
 */
function evalLogPart(z: Complex, poles: PoleInfo[], cuts: number[]): Complex {
  let re = 0;
  let im = 0;
  for (let k = 0; k < poles.length; k++) {
    const p = poles[k];
    const diff = cSub(z, p.z);
    const r = Math.max(1e-6, cAbs(diff));
    const theta = argWithCut(diff, cuts[k]);
    const lnVal = complex(Math.log(r), theta);
    const term = cMul(p.residue, lnVal);
    re += term.re;
    im += term.im;
  }
  return complex(re, im);
}

/**
 * Checks whether the zero-residue remainder g(z) = f(z) - sum r_k / (z - p_k)
 * is non-trivial on the domain.
 */
function hasNonTrivialRemainder(fn: ComplexFn, activePoles: PoleInfo[]): boolean {
  const probes = [
    complex(1.63, 0.71),
    complex(-1.42, 0.94),
    complex(0.41, -1.58),
    complex(-0.83, -1.17),
  ];
  for (const z of probes) {
    const fz = fn(z);
    if (!cIsFinite(fz)) continue;
    let logDeriv = C_ZERO;
    for (const p of activePoles) {
      logDeriv = cAdd(logDeriv, cDiv(p.residue, cSub(z, p.z)));
    }
    if (cAbs(cSub(fz, logDeriv)) > 5e-3) {
      return true;
    }
  }
  return false;
}

/**
 * Integrates the single-valued zero-residue remainder g(z) from zRef to target z,
 * detouring smoothly around any pole if the straight segment passes too close.
 */
function integrateRemainder(
  g: ComplexFn,
  zRef: Complex,
  target: Complex,
  allPoles: PoleInfo[]
): Complex {
  // Check if straight segment from zRef to target passes near any pole
  const seg = cSub(target, zRef);
  const segLenSq = seg.re * seg.re + seg.im * seg.im;
  if (segLenSq < 1e-8) return C_ZERO;

  let needsDetour = false;
  let detourPoint = complex(0, 0);

  for (const p of allPoles) {
    const ap = cSub(p.z, zRef);
    const proj = Math.max(0, Math.min(1, (ap.re * seg.re + ap.im * seg.im) / segLenSq));
    const closest = complex(zRef.re + seg.re * proj, zRef.im + seg.im * proj);
    const dist = cAbs(cSub(p.z, closest));
    if (dist < 0.35) {
      needsDetour = true;
      // Perpendicular offset of 0.8 around the pole
      const segLen = Math.sqrt(segLenSq);
      const nx = -seg.im / segLen;
      const ny = seg.re / segLen;
      detourPoint = complex(p.z.re + nx * 0.85, p.z.im + ny * 0.85);
      break;
    }
  }

  const integrateMulti = (a: Complex, b: Complex, steps: number): Complex => {
    let acc = C_ZERO;
    for (let i = 0; i < steps; i++) {
      const s0 = i / steps;
      const s1 = (i + 1) / steps;
      const p0 = complex(a.re + (b.re - a.re) * s0, a.im + (b.im - a.im) * s0);
      const p1 = complex(a.re + (b.re - a.re) * s1, a.im + (b.im - a.im) * s1);
      const sub = integrateSegment(g, p0, p1);
      if (!cIsFinite(sub)) return { re: NaN, im: NaN };
      acc = cAdd(acc, sub);
    }
    return acc;
  };

  if (needsDetour) {
    return cAdd(integrateMulti(zRef, detourPoint, 3), integrateMulti(detourPoint, target, 3));
  }
  return integrateMulti(zRef, target, 4);
}

/**
 * Maps a normalized height [0..1] to the video's luminous royal-to-cerulean blue palette.
 */
function heightToSurfaceColor(normH: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, normH));
  // Rich deep royal blue (#0e3494) -> electric cerulean (#1d6ff0) -> luminous azure (#4ab8ff)
  const r = 0.04 + 0.22 * t * t;
  const g = 0.22 + 0.48 * t;
  const b = 0.72 + 0.28 * t;
  return [r, g, b];
}

/**
 * Softly clamps extreme heights (for higher-order poles like 1/z^2) without distorting moderate values.
 */
function softClampHeight(h: number, limit = 7.5): number {
  if (!Number.isFinite(h)) return 0;
  if (Math.abs(h) <= limit * 0.75) return h;
  return limit * Math.tanh(h / limit);
}

/**
 * Builds the 3D Riemann surface BufferGeometry arrays and aligned 3D base/lifted curves.
 * Coordinate mapping: Complex z = x + i*y -> Three.js (x, Y_height, -y) so +Re is +X, +Im is -Z (screen-up in top view).
 */
export function buildLiftedSceneData(
  fn: ComplexFn,
  poles: PoleInfo[],
  analysis: ContourAnalysis,
  component: SurfaceComponent = 'imag'
): LiftedSceneData {
  const basePlaneY = -1.75;
  const rawHeights = analysis.cumulativeF.map((val) => componentValue(val, component));

  // Determine vertical scale so the lifted curve and helicoid stay comfortably framed inside viewport
  let minH = Infinity;
  let maxH = -Infinity;
  for (const h of rawHeights) {
    if (Number.isFinite(h)) {
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }
  if (!Number.isFinite(minH)) {
    minH = -Math.PI;
    maxH = Math.PI;
  }

  const spanH = Math.max(2 * Math.PI, maxH - minH);
  const targetSpanY = 2.15;
  const heightScale = Math.min(0.32, targetSpanY / spanH);
  const midH = (minH + maxH) * 0.5;
  const targetCenterY = 0.45;
  const yOffset = targetCenterY - midH * heightScale;

  const toWorldY = (rawH: number) => rawH * heightScale + yOffset;

  // Build 3D base contour & lifted contour coordinates
  const baseCurvePoints: Array<[number, number, number]> = [];
  const liftedCurvePoints: Array<[number, number, number]> = [];

  for (let i = 0; i < analysis.samples.length; i++) {
    const z = analysis.samples[i].z;
    const y = toWorldY(softClampHeight(rawHeights[i], 28));
    baseCurvePoints.push([z.re, basePlaneY + 0.025, -z.im]);
    liftedCurvePoints.push([z.re, y, -z.im]);
  }

  const startY = liftedCurvePoints[0]?.[1] ?? targetCenterY;
  const endY = liftedCurvePoints[liftedCurvePoints.length - 1]?.[1] ?? targetCenterY;

  // Active logarithmic poles (non-zero residue)
  const logPoles = poles.filter((p) => cAbs(p.residue) > 2e-2);
  const hasRem = hasNonTrivialRemainder(fn, logPoles);
  const gFn: ComplexFn = (z) => {
    let val = fn(z);
    for (const p of logPoles) {
      val = cSub(val, cDiv(p.residue, cSub(z, p.z)));
    }
    return val;
  };
  const z0 = analysis.samples[0]?.z ?? complex(1, 0);

  let surfaceMesh: MeshBuffers;

  if (logPoles.length === 1 && Math.abs(logPoles[0].residue.im) < 0.05) {
    // CASE 1: Exact continuous multi-sheeted polar helicoid (zero branch-cut seam!)
    surfaceMesh = buildSinglePoleHelicoid(
      logPoles[0],
      poles,
      hasRem ? gFn : null,
      z0,
      rawHeights[0] ?? 0,
      component,
      toWorldY,
      minH,
      maxH
    );
  } else if (logPoles.length >= 1) {
    // CASE 2: Multi-pole Riemann surface with outward branch cuts and matched sheet stack
    surfaceMesh = buildMultiPoleSheets(
      logPoles,
      poles,
      hasRem ? gFn : null,
      z0,
      analysis,
      rawHeights,
      component,
      toWorldY,
      minH,
      maxH
    );
  } else {
    // CASE 3: Zero-residue / holomorphic single-valued surface (e.g., 1/z^2 or z)
    surfaceMesh = buildSingleValuedSurface(
      fn,
      poles,
      z0,
      rawHeights[0] ?? 0,
      component,
      toWorldY,
      minH,
      maxH
    );
  }

  return {
    basePlaneY,
    heightScale,
    yOffset,
    surfaceMesh,
    baseCurvePoints,
    liftedCurvePoints,
    startY,
    endY,
    rawHeights,
  };
}

function buildSinglePoleHelicoid(
  pole: PoleInfo,
  allPoles: PoleInfo[],
  remFn: ComplexFn | null,
  z0: Complex,
  h0: number,
  component: SurfaceComponent,
  toWorldY: (rawH: number) => number,
  minH: number,
  maxH: number
): MeshBuffers {
  const radialSegs = 26;
  const angularSegs = 132;
  const rMin = 0.16;
  const rMax = 2.65;

  // Align theta sweep so the lifted curve starts nicely near the lower-middle sheet
  const thetaStart0 = Math.atan2(z0.im - pole.z.im, z0.re - pole.z.re);
  const totalTurns = 2.0; // 2 full sheets (4*pi)
  const thetaMin = thetaStart0 - Math.PI * 0.5;
  const thetaMax = thetaMin + totalTurns * Math.PI * 2;

  // Reference value at z0 so surface matches liftedCurve at t=0
  const r0 = Math.max(1e-4, cAbs(cSub(z0, pole.z)));
  const L0 = cMul(pole.residue, complex(Math.log(r0), thetaStart0));
  const alignShift = h0 - componentValue(L0, component);

  const vertCount = (radialSegs + 1) * (angularSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const colorMinH = Math.min(minH, h0 - Math.PI * 1.5);
  const colorMaxH = Math.max(maxH, h0 + Math.PI * 2.5);
  const colorSpan = Math.max(1e-3, colorMaxH - colorMinH);

  let ptr = 0;
  for (let ia = 0; ia <= angularSegs; ia++) {
    const u = ia / angularSegs;
    const theta = thetaMin + u * (thetaMax - thetaMin);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    for (let ir = 0; ir <= radialSegs; ir++) {
      const v = ir / radialSegs;
      // Non-linear radial spacing for crisp pole core + wide outer spiral
      const rho = rMin + (rMax - rMin) * (0.25 * v + 0.75 * v * v);
      const x = pole.z.re + rho * cosT;
      const yIm = pole.z.im + rho * sinT;

      let Fval = cMul(pole.residue, complex(Math.log(rho), theta));
      if (remFn) {
        const gInt = integrateRemainder(remFn, z0, complex(x, yIm), allPoles);
        if (cIsFinite(gInt)) {
          Fval = cAdd(Fval, gInt);
        }
      }

      const rawH = softClampHeight(componentValue(Fval, component) + alignShift, 22);
      const wy = toWorldY(rawH);

      positions[ptr * 3] = x;
      positions[ptr * 3 + 1] = wy;
      positions[ptr * 3 + 2] = -yIm;

      const normH = (rawH - colorMinH) / colorSpan;
      const [cr, cg, cb] = heightToSurfaceColor(normH);
      colors[ptr * 3] = cr;
      colors[ptr * 3 + 1] = cg;
      colors[ptr * 3 + 2] = cb;
      ptr++;
    }
  }

  const stride = radialSegs + 1;
  for (let ia = 0; ia < angularSegs; ia++) {
    for (let ir = 0; ir < radialSegs; ir++) {
      const a = ia * stride + ir;
      const b = (ia + 1) * stride + ir;
      const c = (ia + 1) * stride + (ir + 1);
      const d = ia * stride + (ir + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  return {
    positions,
    colors,
    indices: new Uint32Array(indices),
  };
}

function buildMultiPoleSheets(
  logPoles: PoleInfo[],
  allPoles: PoleInfo[],
  remFn: ComplexFn | null,
  z0: Complex,
  analysis: ContourAnalysis,
  rawHeights: number[],
  component: SurfaceComponent,
  toWorldY: (rawH: number) => number,
  minH: number,
  maxH: number
): MeshBuffers {
  const cuts = computeBranchCutAngles(logPoles);

  // Compute the principal surface value at each contour sample to find the exact visited sheets!
  const sheetOffsets: number[] = [];
  const sampleStride = Math.max(1, Math.floor(analysis.samples.length / 48));

  for (let i = 0; i < analysis.samples.length; i += sampleStride) {
    const z = analysis.samples[i].z;
    let baseVal = evalLogPart(z, logPoles, cuts);
    if (remFn) {
      const gInt = integrateRemainder(remFn, z0, z, allPoles);
      if (cIsFinite(gInt)) baseVal = cAdd(baseVal, gInt);
    }
    const diff = rawHeights[i] - componentValue(baseVal, component);
    if (Number.isFinite(diff)) {
      const exists = sheetOffsets.some((o) => Math.abs(o - diff) < 0.75);
      if (!exists) {
        sheetOffsets.push(diff);
      }
    }
  }

  if (sheetOffsets.length === 0) {
    sheetOffsets.push(0);
  }
  // Sort and limit to at most 4 sheets for crisp visual legibility
  sheetOffsets.sort((a, b) => a - b);
  const activeSheets = sheetOffsets.slice(0, 4);

  // Build smooth disk grid (60 x 60 mapped cleanly onto a circle of radius diskR — zero stairstep edges!)
  const gridN = 60;
  const diskR = 2.68;
  const ptsPerSheet = (gridN + 1) * (gridN + 1);

  const gridX = new Float32Array(ptsPerSheet);
  const gridY = new Float32Array(ptsPerSheet);
  const baseRaw = new Float32Array(ptsPerSheet);
  const validMask = new Uint8Array(ptsPerSheet);

  for (let iy = 0; iy <= gridN; iy++) {
    const v = (iy / gridN) * 2 - 1; // [-1, 1]
    for (let ix = 0; ix <= gridN; ix++) {
      const u = (ix / gridN) * 2 - 1; // [-1, 1]
      const idx = iy * (gridN + 1) + ix;

      // Elliptical grid-to-disk mapping: maps [-1,1]^2 smoothly onto a perfect circle
      const x = diskR * u * Math.sqrt(Math.max(0, 1 - 0.5 * v * v));
      const yIm = diskR * v * Math.sqrt(Math.max(0, 1 - 0.5 * u * u));
      gridX[idx] = x;
      gridY[idx] = yIm;
      const z = complex(x, yIm);

      // Keep a neat circular cutout directly around each pole
      let tooClose = false;
      for (const p of allPoles) {
        if (cAbs(cSub(z, p.z)) < 0.16) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) {
        validMask[idx] = 0;
        baseRaw[idx] = 0;
        continue;
      }

      let Fval = evalLogPart(z, logPoles, cuts);
      if (remFn) {
        const gInt = integrateRemainder(remFn, z0, z, allPoles);
        if (cIsFinite(gInt)) {
          Fval = cAdd(Fval, gInt);
        }
      }
      baseRaw[idx] = softClampHeight(componentValue(Fval, component), 22);
      validMask[idx] = 1;
    }
  }

  // Maximum jump threshold for detecting branch cut crossings on a grid quad
  const minPoleStep = Math.min(
    ...logPoles.map((p) => Math.max(0.8, cAbs(p.residue) * Math.PI * 1.25))
  );
  const jumpThreshold = Math.min(2.6, minPoleStep);

  const totalVerts = ptsPerSheet * activeSheets.length;
  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices: number[] = [];

  const colorMinH = minH - 1.5;
  const colorMaxH = maxH + 1.5;
  const colorSpan = Math.max(1e-3, colorMaxH - colorMinH);

  for (let s = 0; s < activeSheets.length; s++) {
    const offset = activeSheets[s];
    const baseVert = s * ptsPerSheet;

    for (let localIdx = 0; localIdx < ptsPerSheet; localIdx++) {
      const vIdx = baseVert + localIdx;
      const x = gridX[localIdx];
      const yIm = gridY[localIdx];
      const rawH = baseRaw[localIdx] + offset;
      const wy = toWorldY(rawH);

      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = wy;
      positions[vIdx * 3 + 2] = -yIm;

      const normH = (rawH - colorMinH) / colorSpan;
      const [cr, cg, cb] = heightToSurfaceColor(normH);
      colors[vIdx * 3] = cr;
      colors[vIdx * 3 + 1] = cg;
      colors[vIdx * 3 + 2] = cb;
    }

    const row = gridN + 1;
    for (let iy = 0; iy < gridN; iy++) {
      for (let ix = 0; ix < gridN; ix++) {
        const a = iy * row + ix;
        const b = a + 1;
        const c = a + row + 1;
        const d = a + row;

        if (!validMask[a] || !validMask[b] || !validMask[c] || !validMask[d]) {
          continue;
        }

        const ha = baseRaw[a];
        const hb = baseRaw[b];
        const hc = baseRaw[c];
        const hd = baseRaw[d];
        const maxDiff = Math.max(
          Math.abs(ha - hb),
          Math.abs(hb - hc),
          Math.abs(hc - hd),
          Math.abs(hd - ha),
          Math.abs(ha - hc),
          Math.abs(hb - hd)
        );
        // Skip quads that straddle a branch cut so there are ZERO vertical wall artifacts
        if (maxDiff > jumpThreshold) {
          continue;
        }

        indices.push(baseVert + a, baseVert + b, baseVert + d, baseVert + b, baseVert + c, baseVert + d);
      }
    }
  }

  return {
    positions,
    colors,
    indices: new Uint32Array(indices),
  };
}

function buildSingleValuedSurface(
  fn: ComplexFn,
  poles: PoleInfo[],
  z0: Complex,
  h0: number,
  component: SurfaceComponent,
  toWorldY: (rawH: number) => number,
  minH: number,
  maxH: number
): MeshBuffers {
  const gridN = 48;
  const extent = 2.55;
  const step = (2 * extent) / gridN;
  const vertCount = (gridN + 1) * (gridN + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const validMask = new Uint8Array(vertCount);
  const rawVals = new Float32Array(vertCount);

  const colorMinH = Math.min(minH, -3);
  const colorMaxH = Math.max(maxH, 3);
  const colorSpan = Math.max(1e-3, colorMaxH - colorMinH);

  for (let iy = 0; iy <= gridN; iy++) {
    const yIm = -extent + iy * step;
    for (let ix = 0; ix <= gridN; ix++) {
      const x = -extent + ix * step;
      const idx = iy * (gridN + 1) + ix;
      const z = complex(x, yIm);

      let tooClose = false;
      for (const p of poles) {
        if (cAbs(cSub(z, p.z)) < 0.32) {
          tooClose = true;
          break;
        }
      }
      if (tooClose || Math.hypot(x, yIm) > extent * 1.08) {
        validMask[idx] = 0;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = toWorldY(0);
        positions[idx * 3 + 2] = -yIm;
        continue;
      }

      const Fval = integrateRemainder(fn, z0, z, poles);
      const rawH = softClampHeight(componentValue(Fval, component) + h0, 6.5);
      rawVals[idx] = rawH;
      validMask[idx] = Number.isFinite(rawH) ? 1 : 0;

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = toWorldY(rawH);
      positions[idx * 3 + 2] = -yIm;

      const normH = (rawH - colorMinH) / colorSpan;
      const [cr, cg, cb] = heightToSurfaceColor(normH);
      colors[idx * 3] = cr;
      colors[idx * 3 + 1] = cg;
      colors[idx * 3 + 2] = cb;
    }
  }

  const indices: number[] = [];
  const row = gridN + 1;
  for (let iy = 0; iy < gridN; iy++) {
    for (let ix = 0; ix < gridN; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = a + row + 1;
      const d = a + row;
      if (!validMask[a] || !validMask[b] || !validMask[c] || !validMask[d]) continue;
      if (Math.abs(rawVals[a] - rawVals[c]) > 3.2 || Math.abs(rawVals[b] - rawVals[d]) > 3.2) continue;
      indices.push(a, b, d, b, c, d);
    }
  }

  return {
    positions,
    colors,
    indices: new Uint32Array(indices),
  };
}
