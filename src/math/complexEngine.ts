import {
  Complex,
  C_ZERO,
  C_ONE,
  complex,
  cAdd,
  cSub,
  cMul,
  cDiv,
  cAbs,
  cScale,
  cIsFinite,
  cleanZero,
} from './complex';
import { ComplexFn, parseComplexExpression } from './parser';
import { ContourConfig, ContourSample, minDistanceToPoles } from './contours';

export interface PoleInfo {
  z: Complex;
  residue: Complex;
  order: number;
  label: string;
}

export interface EnclosedPoleInfo extends PoleInfo {
  windingNumber: number;
  contribution: Complex; // 2*pi*i * windingNumber * residue
}

export interface PresetFunction {
  id: string;
  shortName: string;
  title: string;
  subtitle: string;
  expression: string;
  latex: string;
  primitiveLatex: string;
  explanation: string;
  knownPoles: PoleInfo[];
  defaultContour: ContourConfig;
  supportsBridge: boolean;
}

export const PRESET_FUNCTIONS: PresetFunction[] = [
  {
    id: 'one-pole',
    shortName: 'Um Polo',
    title: 'Um polo simples na origem',
    subtitle: 'Resíduo 1 em z = 0',
    expression: '1/z',
    latex: '\\frac{1}{z}',
    primitiveLatex: 'F(z) = \\ln(z)',
    explanation:
      'A curva amarela percorre o plano complexo enquanto a curva rosa sobe na superfície helicoidal da primitiva F(z) = ln(z). Ao deformar C sem cruzar o polo, a altura final continua subindo exatamente 2πi.',
    knownPoles: [{ z: complex(0, 0), residue: complex(1, 0), order: 1, label: 'z₀ = 0' }],
    defaultContour: {
      mode: 'deform',
      centerX: 0,
      centerY: 0,
      radius: 1.35,
      deformation: 0.25,
      orientation: 1,
    },
    supportsBridge: false,
  },
  {
    id: 'two-poles',
    shortName: 'Dois Polos',
    title: 'Dois polos em −1 e +1',
    subtitle: 'Resíduos 1 e 1',
    expression: '1/(z + 1) + 1/(z - 1)',
    latex: '\\frac{1}{z + 1} + \\frac{1}{z - 1}',
    primitiveLatex: 'F(z) = \\ln(z + 1) + \\ln(z - 1)',
    explanation:
      'Agora há dois polos em −1 e +1, cada um com resíduo 1. Uma volta anti-horária em torno de ambos sobe 2πi em cada polo, somando um salto total de 4πi.',
    knownPoles: [
      { z: complex(-1, 0), residue: complex(1, 0), order: 1, label: 'p₁ = −1' },
      { z: complex(1, 0), residue: complex(1, 0), order: 1, label: 'p₂ = +1' },
    ],
    defaultContour: {
      mode: 'bridge',
      centerX: 0,
      centerY: 0,
      radius: 1.5,
      deformation: 0.15,
      orientation: 1,
      bridgePoles: [complex(-1, 0), complex(1, 0)],
    },
    supportsBridge: true,
  },
  {
    id: 'two-poles-bridge',
    shortName: 'Ponte (2 Laços)',
    title: 'Dois laços e cancelamento da ponte',
    subtitle: '2πi + 2πi = 4πi — a ponte se cancela',
    expression: '1/(z + 1) + 1/(z - 1)',
    latex: '\\frac{1}{z + 1} + \\frac{1}{z - 1}',
    primitiveLatex: 'F(z) = \\ln(z + 1) + \\ln(z - 1)',
    explanation:
      'Ao estrangular o contorno C em dois laços C₁ e C₂ ligados por uma ponte percorrida na ida e na volta, as integrais na ponte têm sinais opostos e se cancelam. Restam duas voltas positivas: 2πi + 2πi = 4πi.',
    knownPoles: [
      { z: complex(-1, 0), residue: complex(1, 0), order: 1, label: 'p₁ = −1' },
      { z: complex(1, 0), residue: complex(1, 0), order: 1, label: 'p₂ = +1' },
    ],
    defaultContour: {
      mode: 'bridge',
      centerX: 0,
      centerY: 0,
      radius: 1.5,
      deformation: 0.96,
      orientation: 1,
      bridgePoles: [complex(-1, 0), complex(1, 0)],
    },
    supportsBridge: true,
  },
  {
    id: 'dipole',
    shortName: 'Resíduos Opostos',
    title: 'Dipolo com resíduos −1 e +1',
    subtitle: 'Cancelamento total: −2πi + 2πi = 0',
    expression: '1/(z - 1) - 1/(z + 1)',
    latex: '\\frac{1}{z - 1} - \\frac{1}{z + 1}',
    primitiveLatex: 'F(z) = \\ln\\!\\left(\\frac{z - 1}{z + 1}\\right)',
    explanation:
      'Os dois polos têm resíduos opostos (+1 e −1). Ao envolver apenas um polo, o salto é ±2πi; mas ao envolver ambos, a subida e a descida se anulam e a curva rosa fecha exatamente na mesma altura (integral = 0).',
    knownPoles: [
      { z: complex(-1, 0), residue: complex(-1, 0), order: 1, label: 'p₁ = −1' },
      { z: complex(1, 0), residue: complex(1, 0), order: 1, label: 'p₂ = +1' },
    ],
    defaultContour: {
      mode: 'bridge',
      centerX: 0,
      centerY: 0,
      radius: 1.5,
      deformation: 0.55,
      orientation: 1,
      bridgePoles: [complex(-1, 0), complex(1, 0)],
    },
    supportsBridge: true,
  },
  {
    id: 'double-residue',
    shortName: 'Resíduo 2',
    title: 'Polo simples com resíduo 2',
    subtitle: 'Hélice com inclinação dupla (4πi)',
    expression: '2/z',
    latex: '\\frac{2}{z}',
    primitiveLatex: 'F(z) = 2\\ln(z)',
    explanation:
      'Dobrar o resíduo duplica a inclinação da superfície helicoidal. Uma única volta anti-horária ao redor da origem gera um salto vertical de 4πi.',
    knownPoles: [{ z: complex(0, 0), residue: complex(2, 0), order: 1, label: 'z₀ = 0' }],
    defaultContour: {
      mode: 'deform',
      centerX: 0,
      centerY: 0,
      radius: 1.35,
      deformation: 0.2,
      orientation: 1,
    },
    supportsBridge: false,
  },
  {
    id: 'double-pole',
    shortName: 'Polo Duplo (0)',
    title: 'Polo de ordem 2 com resíduo zero',
    subtitle: 'Primitiva unívoca: F(z) = −1/z',
    expression: '1/z^2',
    latex: '\\frac{1}{z^2}',
    primitiveLatex: 'F(z) = -\\frac{1}{z}',
    explanation:
      'Embora exista uma singularidade em z = 0, o resíduo de 1/z² é zero! Sua primitiva F(z) = −1/z possui uma única folha, então qualquer contorno fechado volta à mesma altura com integral nula.',
    knownPoles: [{ z: complex(0, 0), residue: complex(0, 0), order: 2, label: 'z₀ = 0 (ordem 2)' }],
    defaultContour: {
      mode: 'deform',
      centerX: 0,
      centerY: 0,
      radius: 1.35,
      deformation: 0.3,
      orientation: 1,
    },
    supportsBridge: false,
  },
  {
    id: 'three-poles',
    shortName: 'Três Polos',
    title: 'Três polos em triângulo',
    subtitle: 'Soma de 3 resíduos: 6πi',
    expression: '1/(z - 1) + 1/(z + 0.5 - 0.85*i) + 1/(z + 0.5 + 0.85*i)',
    latex: '\\frac{1}{z - 1} + \\frac{1}{z + 0.5 - 0.85i} + \\frac{1}{z + 0.5 + 0.85i}',
    primitiveLatex: 'F(z) = \\sum_{k=1}^{3} \\ln(z - p_k)',
    explanation:
      'Três polos de resíduo 1 distribuídos em triângulo. Desloque o contorno no plano complexo para cercar 1, 2 ou 3 polos e observe o salto variar de 2πi para 4πi e 6πi.',
    knownPoles: [
      { z: complex(1, 0), residue: complex(1, 0), order: 1, label: 'p₁ = 1' },
      { z: complex(-0.5, 0.85), residue: complex(1, 0), order: 1, label: 'p₂' },
      { z: complex(-0.5, -0.85), residue: complex(1, 0), order: 1, label: 'p₃' },
    ],
    defaultContour: {
      mode: 'deform',
      centerX: 0,
      centerY: 0,
      radius: 1.75,
      deformation: 0.15,
      orientation: 1,
    },
    supportsBridge: false,
  },
];

// 4-point Gauss-Legendre nodes and weights on [0, 1]
const GL4_NODES = [0.06943184420297371, 0.33000947820757187, 0.6699905217924281, 0.9305681557970262];
const GL4_WEIGHTS = [0.17392742256872693, 0.3260725774312731, 0.3260725774312731, 0.17392742256872693];

/**
 * Integrates f(z) along a straight segment from a to b using 4-point Gauss-Legendre quadrature.
 */
export function integrateSegment(fn: ComplexFn, a: Complex, b: Complex): Complex {
  const dz = cSub(b, a);
  let sumRe = 0;
  let sumIm = 0;

  for (let k = 0; k < 4; k++) {
    const s = GL4_NODES[k];
    const w = GL4_WEIGHTS[k];
    const z = complex(a.re + dz.re * s, a.im + dz.im * s);
    const fz = fn(z);
    if (!cIsFinite(fz)) {
      return { re: NaN, im: NaN };
    }
    const prod = cMul(fz, dz);
    sumRe += w * prod.re;
    sumIm += w * prod.im;
  }

  return complex(sumRe, sumIm);
}

/**
 * Computes winding number n(C, p) = (1 / 2*pi*i) * \oint_C dz / (z - p).
 */
export function computeWindingNumber(samples: ContourSample[], pole: Complex): number {
  let totalAngle = 0;
  for (let i = 0; i < samples.length - 1; i++) {
    const a = cSub(samples[i].z, pole);
    const b = cSub(samples[i + 1].z, pole);
    const ra = cAbs(a);
    const rb = cAbs(b);
    if (ra < 1e-6 || rb < 1e-6) return 0;
    // Signed angle from a to b using atan2(cross, dot)
    const cross = a.re * b.im - a.im * b.re;
    const dot = a.re * b.re + a.im * b.im;
    totalAngle += Math.atan2(cross, dot);
  }
  return Math.round(totalAngle / (Math.PI * 2));
}

/**
 * Computes residue at a pole using a small circular Cauchy integral (64-point trapezoidal rule).
 */
export function computeResidueAtPole(fn: ComplexFn, pole: Complex, radius = 0.045): Complex {
  const N = 64;
  let sumRe = 0;
  let sumIm = 0;
  const dTheta = (Math.PI * 2) / N;

  for (let k = 0; k < N; k++) {
    const theta = k * dTheta;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const z = complex(pole.re + radius * cosT, pole.im + radius * sinT);
    const fz = fn(z);
    if (!cIsFinite(fz)) return C_ZERO;
    // dz / (2*pi*i) = (i * r * e^{i theta} dTheta) / (2*pi*i) = (r * e^{i theta}) * dTheta / (2*pi)
    const factor = complex(radius * cosT * (dTheta / (2 * Math.PI)), radius * sinT * (dTheta / (2 * Math.PI)));
    const prod = cMul(fz, factor);
    sumRe += prod.re;
    sumIm += prod.im;
  }

  return complex(cleanZero(sumRe, 1e-3), cleanZero(sumIm, 1e-3));
}

/**
 * Automatically detects poles of an arbitrary meromorphic complex function in [-3.2, 3.2]^2
 * by searching for zeros of g(z) = 1 / f(z) using complex Newton's method.
 */
export function detectPolesAndResidues(fn: ComplexFn): PoleInfo[] {
  const g = (z: Complex): Complex => {
    const fz = fn(z);
    if (!cIsFinite(fz) || cAbs(fz) > 1e12) return C_ZERO;
    return cDiv(C_ONE, fz);
  };

  const candidates: Complex[] = [];
  const range = 3.0;
  const steps = 11;
  const stepSize = (2 * range) / (steps - 1);

  for (let ix = 0; ix < steps; ix++) {
    for (let iy = 0; iy < steps; iy++) {
      let z = complex(-range + ix * stepSize + 0.037, -range + iy * stepSize - 0.029);
      let converged = false;

      for (let iter = 0; iter < 18; iter++) {
        const gz = g(z);
        if (!cIsFinite(gz)) break;
        const mag = cAbs(gz);
        if (mag < 1e-9) {
          converged = true;
          break;
        }
        // Central numerical derivative of g(z)
        const h = 1e-5;
        const gp = cScale(cSub(g(complex(z.re + h, z.im)), g(complex(z.re - h, z.im))), 1 / (2 * h));
        if (!cIsFinite(gp) || cAbs(gp) < 1e-12) break;
        const delta = cDiv(gz, gp);
        // Dampen huge jumps
        const dMag = cAbs(delta);
        const step = dMag > 1.2 ? cScale(delta, 1.2 / dMag) : delta;
        z = cSub(z, step);
        if (cAbs(z) > 4.2) break;
      }

      if (converged && cAbs(z) <= 3.4) {
        // Verify f(z) actually blows up near z (so not an artifact)
        const testNear = fn(complex(z.re + 1e-3, z.im + 1e-3));
        const testFar = fn(complex(z.re + 0.08, z.im));
        if (cIsFinite(testNear) && cAbs(testNear) > 5 && cAbs(testNear) > cAbs(testFar) * 1.8) {
          // Deduplicate
          const already = candidates.some((c) => cAbs(cSub(c, z)) < 0.04);
          if (!already) {
            // Snap nearly-exact decimals (e.g. 0.999999 -> 1)
            const snap = (v: number) => {
              const r = Math.round(v * 20) / 20;
              return Math.abs(v - r) < 1e-3 ? cleanZero(r, 1e-4) : cleanZero(v, 1e-4);
            };
            candidates.push(complex(snap(z.re), snap(z.im)));
          }
        }
      }
    }
  }

  // Sort deterministically by real part then imag part
  candidates.sort((a, b) => (Math.abs(a.re - b.re) > 1e-2 ? a.re - b.re : a.im - b.im));

  return candidates.slice(0, 8).map((p, idx) => {
    const res = computeResidueAtPole(fn, p, 0.04);
    // Estimate pole order from log-slope of |f(p + r)|
    const m1 = cAbs(fn(complex(p.re + 0.02, p.im)));
    const m2 = cAbs(fn(complex(p.re + 0.04, p.im)));
    const order = m1 > 0 && m2 > 0 ? Math.max(1, Math.min(4, Math.round(Math.log2(m1 / m2)))) : 1;
    return {
      z: p,
      residue: res,
      order,
      label: `p${idx + 1}`,
    };
  });
}

export interface ContourAnalysis {
  samples: ContourSample[];
  cumulativeF: Complex[];
  totalIntegral: Complex;
  loop1Integral: Complex;
  loop2Integral: Complex;
  bridgeForwardIntegral: Complex;
  bridgeBackwardIntegral: Complex;
  bridgeNetIntegral: Complex;
  enclosedPoles: EnclosedPoleInfo[];
  minPoleDistance: number;
  nearPoleWarning: boolean;
  /** Exact theoretical sum 2*pi*i * sum(n_k * Res_k) */
  residueTheoremIntegral: Complex;
}

/**
 * Evaluates the continuous antiderivative F(t) along contour samples,
 * total contour integral, segment breakdowns (loops & bridge), and winding numbers.
 */
export function analyzeContour(
  fn: ComplexFn,
  samples: ContourSample[],
  poles: PoleInfo[]
): ContourAnalysis {
  const cumulativeF: Complex[] = [C_ZERO];
  let acc = C_ZERO;
  let loop1 = C_ZERO;
  let loop2 = C_ZERO;
  let bridgeFwd = C_ZERO;
  let bridgeBwd = C_ZERO;

  for (let i = 0; i < samples.length - 1; i++) {
    const seg = integrateSegment(fn, samples[i].z, samples[i + 1].z);
    if (cIsFinite(seg)) {
      acc = cAdd(acc, seg);
      switch (samples[i].kind) {
        case 'loop1':
          loop1 = cAdd(loop1, seg);
          break;
        case 'loop2':
          loop2 = cAdd(loop2, seg);
          break;
        case 'bridgeForward':
          bridgeFwd = cAdd(bridgeFwd, seg);
          break;
        case 'bridgeBackward':
          bridgeBwd = cAdd(bridgeBwd, seg);
          break;
      }
    }
    cumulativeF.push(acc);
  }

  const enclosedPoles: EnclosedPoleInfo[] = poles.map((pole) => {
    const windingNumber = computeWindingNumber(samples, pole.z);
    // 2*pi*i * windingNumber * residue
    const twoPiI = complex(0, Math.PI * 2 * windingNumber);
    const contribution = cMul(twoPiI, pole.residue);
    return {
      ...pole,
      windingNumber,
      contribution,
    };
  });

  const residueTheoremIntegral = enclosedPoles.reduce((s, p) => cAdd(s, p.contribution), C_ZERO);
  const minDist = minDistanceToPoles(
    samples,
    poles.map((p) => p.z)
  );
  const nearPoleWarning = minDist < 0.14 || !cIsFinite(acc);

  return {
    samples,
    cumulativeF,
    totalIntegral: acc,
    loop1Integral: loop1,
    loop2Integral: loop2,
    bridgeForwardIntegral: bridgeFwd,
    bridgeBackwardIntegral: bridgeBwd,
    bridgeNetIntegral: cAdd(bridgeFwd, bridgeBwd),
    enclosedPoles,
    minPoleDistance: minDist,
    nearPoleWarning,
    residueTheoremIntegral,
  };
}

/**
 * Resolves either a preset function or a custom expression string into an executable model.
 */
export interface ActiveFunctionModel {
  id: string;
  isCustom: boolean;
  title: string;
  subtitle: string;
  expression: string;
  latex: string;
  primitiveLatex: string;
  explanation: string;
  fn: ComplexFn;
  poles: PoleInfo[];
  supportsBridge: boolean;
  bridgePair?: [Complex, Complex];
}

export function buildPresetModel(preset: PresetFunction): ActiveFunctionModel {
  const parsed = parseComplexExpression(preset.expression);
  if (!parsed.ok) {
    throw new Error(`Preset inválido ${preset.id}: ${parsed.error}`);
  }
  const bridgePair: [Complex, Complex] | undefined =
    preset.knownPoles.length >= 2 ? [preset.knownPoles[0].z, preset.knownPoles[1].z] : undefined;

  return {
    id: preset.id,
    isCustom: false,
    title: preset.title,
    subtitle: preset.subtitle,
    expression: preset.expression,
    latex: preset.latex,
    primitiveLatex: preset.primitiveLatex,
    explanation: preset.explanation,
    fn: parsed.fn,
    poles: preset.knownPoles,
    supportsBridge: preset.supportsBridge,
    bridgePair,
  };
}

export function buildCustomModel(expression: string): { ok: true; model: ActiveFunctionModel } | { ok: false; error: string } {
  const parsed = parseComplexExpression(expression);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  // Quick sanity check that function evaluates to finite numbers somewhere on plane
  const probePoints = [complex(1.73, 0.89), complex(-1.41, 1.12), complex(0.37, -1.63)];
  const anyFinite = probePoints.some((z) => cIsFinite(parsed.fn(z)));
  if (!anyFinite) {
    return { ok: false, error: 'A função não produziu valores finitos no plano complexo.' };
  }

  const poles = detectPolesAndResidues(parsed.fn);
  const nonZeroPoles = poles.filter((p) => cAbs(p.residue) > 1e-2);
  const supportsBridge = poles.length >= 2;
  const bridgePair: [Complex, Complex] | undefined =
    poles.length >= 2 ? [poles[0].z, poles[1].z] : undefined;

  const subtitle =
    poles.length === 0
      ? 'Função holomorfa na região (sem polos detectados)'
      : poles.length === 1
      ? `1 polo detectado (resíduo ${cleanZero(poles[0].residue.re, 1e-2)})`
      : `${poles.length} polos detectados (${nonZeroPoles.length} com resíduo não nulo)`;

  const explanation =
    poles.length === 0
      ? 'Nenhum polo encontrado no domínio visível. Pelo Teorema Integral de Cauchy, qualquer contorno fechado nessa região tem integral zero.'
      : 'Os polos e resíduos foram calculados numericamente. Deforme ou arraste o contorno C sem cruzar os polos e observe a altura da curva rosa na superfície da primitiva.';

  return {
    ok: true,
    model: {
      id: 'custom',
      isCustom: true,
      title: 'Função personalizada',
      subtitle,
      expression: parsed.normalized,
      latex: parsed.latex,
      primitiveLatex: 'F(z) = \\int_{z_0}^{z} f(\\zeta)\\,d\\zeta',
      explanation,
      fn: parsed.fn,
      poles,
      supportsBridge,
      bridgePair,
    },
  };
}
