export interface Complex {
  re: number;
  im: number;
}

export const C_ZERO: Complex = { re: 0, im: 0 };
export const C_ONE: Complex = { re: 1, im: 0 };
export const C_I: Complex = { re: 0, im: 1 };

export function complex(re: number, im = 0): Complex {
  return { re, im };
}

export function cAdd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function cSub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

export function cMul(a: Complex, b: Complex): Complex {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re,
  };
}

export function cScale(a: Complex, s: number): Complex {
  return { re: a.re * s, im: a.im * s };
}

export function cDiv(a: Complex, b: Complex): Complex {
  const denom = b.re * b.re + b.im * b.im;
  if (denom < 1e-30) {
    return { re: NaN, im: NaN };
  }
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
}

export function cNeg(a: Complex): Complex {
  return { re: -a.re, im: -a.im };
}

export function cAbs(a: Complex): number {
  return Math.hypot(a.re, a.im);
}

export function cArg(a: Complex): number {
  return Math.atan2(a.im, a.re);
}

export function cIsFinite(a: Complex): boolean {
  return Number.isFinite(a.re) && Number.isFinite(a.im);
}

export function cExp(z: Complex): Complex {
  const er = Math.exp(Math.max(-50, Math.min(50, z.re)));
  return { re: er * Math.cos(z.im), im: er * Math.sin(z.im) };
}

export function cLog(z: Complex): Complex {
  const r = cAbs(z);
  if (r < 1e-30) return { re: -Infinity, im: 0 };
  return { re: Math.log(r), im: cArg(z) };
}

export function cPow(base: Complex, exp: Complex): Complex {
  // Fast path for small integer real powers
  if (Math.abs(exp.im) < 1e-12 && Number.isInteger(exp.re) && Math.abs(exp.re) <= 12) {
    const n = exp.re;
    if (n === 0) return C_ONE;
    let res: Complex = C_ONE;
    let b = n > 0 ? base : cDiv(C_ONE, base);
    let k = Math.abs(n);
    while (k > 0) {
      if (k & 1) res = cMul(res, b);
      b = cMul(b, b);
      k >>= 1;
    }
    return res;
  }
  if (cAbs(base) < 1e-30) {
    return exp.re > 0 ? C_ZERO : { re: NaN, im: NaN };
  }
  return cExp(cMul(exp, cLog(base)));
}

export function cSqrt(z: Complex): Complex {
  const r = cAbs(z);
  const theta = cArg(z) / 2;
  const sr = Math.sqrt(r);
  return { re: sr * Math.cos(theta), im: sr * Math.sin(theta) };
}

export function cSin(z: Complex): Complex {
  const ey = Math.exp(Math.max(-40, Math.min(40, z.im)));
  const emy = Math.exp(Math.max(-40, Math.min(40, -z.im)));
  return {
    re: Math.sin(z.re) * 0.5 * (ey + emy),
    im: Math.cos(z.re) * 0.5 * (ey - emy),
  };
}

export function cCos(z: Complex): Complex {
  const ey = Math.exp(Math.max(-40, Math.min(40, z.im)));
  const emy = Math.exp(Math.max(-40, Math.min(40, -z.im)));
  return {
    re: Math.cos(z.re) * 0.5 * (ey + emy),
    im: -Math.sin(z.re) * 0.5 * (ey - emy),
  };
}

export function cTan(z: Complex): Complex {
  return cDiv(cSin(z), cCos(z));
}

export function cSinh(z: Complex): Complex {
  const ex = Math.exp(Math.max(-40, Math.min(40, z.re)));
  const emx = Math.exp(Math.max(-40, Math.min(40, -z.re)));
  return {
    re: 0.5 * (ex - emx) * Math.cos(z.im),
    im: 0.5 * (ex + emx) * Math.sin(z.im),
  };
}

export function cCosh(z: Complex): Complex {
  const ex = Math.exp(Math.max(-40, Math.min(40, z.re)));
  const emx = Math.exp(Math.max(-40, Math.min(40, -z.re)));
  return {
    re: 0.5 * (ex + emx) * Math.cos(z.im),
    im: 0.5 * (ex - emx) * Math.sin(z.im),
  };
}

export function cleanZero(x: number, eps = 1e-3): number {
  return Math.abs(x) < eps ? 0 : x;
}

export function formatNum(x: number, decimals = 2): string {
  const v = cleanZero(x, 1e-4);
  if (Math.abs(v - Math.round(v)) < 1e-3) {
    return String(Math.round(v));
  }
  return v.toFixed(decimals).replace(/\.?0+$/, '');
}

export function formatComplex(z: Complex, decimals = 2): string {
  if (!cIsFinite(z)) return 'indefinido';
  const re = cleanZero(z.re, 1e-3);
  const im = cleanZero(z.im, 1e-3);
  if (re === 0 && im === 0) return '0';
  if (im === 0) return formatNum(re, decimals);
  const imAbs = Math.abs(im);
  const imStr = Math.abs(imAbs - 1) < 1e-3 ? 'i' : `${formatNum(imAbs, decimals)}i`;
  if (re === 0) return im < 0 ? `-${imStr}` : imStr;
  return `${formatNum(re, decimals)} ${im < 0 ? '-' : '+'} ${imStr}`;
}

/**
 * Formats an integral value as a clean LaTeX string, recognizing multiples of pi*i
 * (e.g., 2\pi i, 4\pi i, -2\pi i, 0, etc.) for crisp textbook presentation.
 */
export function formatIntegralLatex(z: Complex): string {
  if (!cIsFinite(z)) return '\\text{indefinido}';
  const re = cleanZero(z.re, 2e-2);
  const im = cleanZero(z.im, 2e-2);
  if (re === 0 && im === 0) return '0';

  // Check if purely imaginary multiple of pi*i (within tolerance)
  if (re === 0) {
    const k = im / Math.PI;
    const roundedHalf = Math.round(k * 2) / 2;
    if (Math.abs(k - roundedHalf) < 0.025 && Math.abs(roundedHalf) > 1e-4) {
      if (Math.abs(roundedHalf - 1) < 1e-4) return '\\pi i';
      if (Math.abs(roundedHalf + 1) < 1e-4) return '-\\pi i';
      if (Number.isInteger(roundedHalf)) return `${roundedHalf}\\pi i`;
      const num = Math.round(k * 2);
      return `\\frac{${num}}{2}\\pi i`;
    }
    return `${formatNum(im, 2)}i`;
  }

  // Check if purely real multiple of pi
  if (im === 0) {
    const k = re / Math.PI;
    const roundedInt = Math.round(k);
    if (Math.abs(k - roundedInt) < 0.025 && roundedInt !== 0) {
      if (roundedInt === 1) return '\\pi';
      if (roundedInt === -1) return '-\\pi';
      return `${roundedInt}\\pi`;
    }
    return formatNum(re, 2);
  }

  // General complex: check if it's (a + bi) * 2*pi*i cleanly
  const sign = im < 0 ? '-' : '+';
  const imAbs = Math.abs(im);
  return `${formatNum(re, 2)} ${sign} ${formatNum(imAbs, 2)}i`;
}
