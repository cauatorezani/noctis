import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const PI = Math.PI;
const PI2 = PI * 2;
const HALF_PI = PI * 0.5;
const DEG2RAD = PI / 180;
const RAD2DEG = 180 / PI;

// ============================================================================
// Cubic Bezier Solver (Newton-Raphson + Subdivisão Bisseção)
// ============================================================================
const NEWTON_ITERATIONS = 4;
const NEWTON_MIN_SLOPE = 0.001;
const SUBDIVISION_PRECISION = 1e-7;
const SUBDIVISION_MAX_ITERATIONS = 10;
const KSPLINE_TABLE_SIZE = 11;
const KSAMPLE_STEP_SIZE = 1.0 / (KSPLINE_TABLE_SIZE - 1.0);

function calcA(a1, a2) { return 1.0 - 3.0 * a2 + 3.0 * a1; }
function calcB(a1, a2) { return 3.0 * a2 - 6.0 * a1; }
function calcC(a1) { return 3.0 * a1; }

function calcBezier(t, a1, a2) {
  return ((calcA(a1, a2) * t + calcB(a1, a2)) * t + calcC(a1)) * t;
}

function getSlope(t, a1, a2) {
  return 3.0 * calcA(a1, a2) * t * t + 2.0 * calcB(a1, a2) * t + calcC(a1);
}

function binarySubdivide(x, a, b, mX1, mX2) {
  let currentX = 0;
  let currentT = 0;
  let i = 0;
  do {
    currentT = a + (b - a) * 0.5;
    currentX = calcBezier(currentT, mX1, mX2) - x;
    if (currentX > 0.0) {
      b = currentT;
    } else {
      a = currentT;
    }
  } while (Math.abs(currentX) > SUBDIVISION_PRECISION && ++i < SUBDIVISION_MAX_ITERATIONS);
  return currentT;
}

function newtonRaphsonIterate(x, guessT, mX1, mX2) {
  for (let i = 0; i < NEWTON_ITERATIONS; ++i) {
    const currentSlope = getSlope(guessT, mX1, mX2);
    if (currentSlope === 0.0) return guessT;
    const currentX = calcBezier(guessT, mX1, mX2) - x;
    guessT -= currentX / currentSlope;
  }
  return guessT;
}

function createCubicBezierEasing(mX1, mY1, mX2, mY2) {
  if (mX1 === mY1 && mX2 === mY2) {
    return (x) => x;
  }
  const sampleValues = new Float32Array(KSPLINE_TABLE_SIZE);
  for (let i = 0; i < KSPLINE_TABLE_SIZE; ++i) {
    sampleValues[i] = calcBezier(i * KSAMPLE_STEP_SIZE, mX1, mX2);
  }

  function getTForX(x) {
    let intervalStart = 0.0;
    let currentSample = 1;
    const lastSample = KSPLINE_TABLE_SIZE - 1;

    for (; currentSample !== lastSample && sampleValues[currentSample] <= x; ++currentSample) {
      intervalStart += KSAMPLE_STEP_SIZE;
    }
    --currentSample;

    const denom = sampleValues[currentSample + 1] - sampleValues[currentSample];
    const dist = denom === 0 ? 0 : (x - sampleValues[currentSample]) / denom;
    const guessForT = intervalStart + dist * KSAMPLE_STEP_SIZE;

    const initialSlope = getSlope(guessForT, mX1, mX2);
    if (initialSlope >= NEWTON_MIN_SLOPE) {
      return newtonRaphsonIterate(x, guessForT, mX1, mX2);
    }
    if (initialSlope === 0.0) {
      return guessForT;
    }
    return binarySubdivide(x, intervalStart, intervalStart + KSAMPLE_STEP_SIZE, mX1, mX2);
  }

  return function bezierEase(x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    return calcBezier(getTForX(x), mY1, mY2);
  };
}

// ============================================================================
// Permutação Determinística para Simplex Noise 2D & 3D
// ============================================================================
const PERM = new Uint8Array(512);
const PERM_MOD12 = new Uint8Array(512);
const GRAD3 = new Float32Array([
  1, 1, 0,  -1, 1, 0,   1, -1, 0,  -1, -1, 0,
  1, 0, 1,  -1, 0, 1,   1, 0, -1,  -1, 0, -1,
  0, 1, 1,   0, -1, 1,  0, 1, -1,   0, -1, -1
]);

(function initNoiseTables() {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let seed = 1337917;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) {
    PERM[i] = p[i & 255];
    PERM_MOD12[i] = PERM[i] % 12;
  }
})();

const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;
const F3 = 1.0 / 3.0;
const G3 = 1.0 / 6.0;

function simplex2(xin, yin) {
  let n0 = 0;
  let n1 = 0;
  let n2 = 0;

  const s = (xin + yin) * F2;
  const i = Math.floor(xin + s);
  const j = Math.floor(yin + s);
  const t = (i + j) * G2;
  const X0 = i - t;
  const Y0 = j - t;
  const x0 = xin - X0;
  const y0 = yin - Y0;

  let i1;
  let j1;
  if (x0 > y0) {
    i1 = 1;
    j1 = 0;
  } else {
    i1 = 0;
    j1 = 1;
  }

  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1.0 + 2.0 * G2;
  const y2 = y0 - 1.0 + 2.0 * G2;

  const ii = i & 255;
  const jj = j & 255;
  const gi0 = PERM_MOD12[ii + PERM[jj]] * 3;
  const gi1 = PERM_MOD12[ii + i1 + PERM[jj + j1]] * 3;
  const gi2 = PERM_MOD12[ii + 1 + PERM[jj + 1]] * 3;

  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 >= 0) {
    t0 *= t0;
    n0 = t0 * t0 * (GRAD3[gi0] * x0 + GRAD3[gi0 + 1] * y0);
  }

  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 >= 0) {
    t1 *= t1;
    n1 = t1 * t1 * (GRAD3[gi1] * x1 + GRAD3[gi1 + 1] * y1);
  }

  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 >= 0) {
    t2 *= t2;
    n2 = t2 * t2 * (GRAD3[gi2] * x2 + GRAD3[gi2 + 1] * y2);
  }

  return 70.0 * (n0 + n1 + n2);
}

function simplex3(xin, yin, zin) {
  let n0 = 0;
  let n1 = 0;
  let n2 = 0;
  let n3 = 0;

  const s = (xin + yin + zin) * F3;
  const i = Math.floor(xin + s);
  const j = Math.floor(yin + s);
  const k = Math.floor(zin + s);
  const t = (i + j + k) * G3;
  const X0 = i - t;
  const Y0 = j - t;
  const Z0 = k - t;
  const x0 = xin - X0;
  const y0 = yin - Y0;
  const z0 = zin - Z0;

  let i1, j1, k1;
  let i2, j2, k2;
  if (x0 >= y0) {
    if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
    else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
  } else {
    if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
    else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
    else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
  }

  const x1 = x0 - i1 + G3;
  const y1 = y0 - j1 + G3;
  const z1 = z0 - k1 + G3;
  const x2 = x0 - i2 + 2.0 * G3;
  const y2 = y0 - j2 + 2.0 * G3;
  const z2 = z0 - k2 + 2.0 * G3;
  const x3 = x0 - 1.0 + 3.0 * G3;
  const y3 = y0 - 1.0 + 3.0 * G3;
  const z3 = z0 - 1.0 + 3.0 * G3;

  const ii = i & 255;
  const jj = j & 255;
  const kk = k & 255;
  const gi0 = PERM_MOD12[ii + PERM[jj + PERM[kk]]] * 3;
  const gi1 = PERM_MOD12[ii + i1 + PERM[jj + j1 + PERM[kk + k1]]] * 3;
  const gi2 = PERM_MOD12[ii + i2 + PERM[jj + j2 + PERM[kk + k2]]] * 3;
  const gi3 = PERM_MOD12[ii + 1 + PERM[jj + 1 + PERM[kk + 1]]] * 3;

  let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
  if (t0 >= 0) {
    t0 *= t0;
    n0 = t0 * t0 * (GRAD3[gi0] * x0 + GRAD3[gi0 + 1] * y0 + GRAD3[gi0 + 2] * z0);
  }
  let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
  if (t1 >= 0) {
    t1 *= t1;
    n1 = t1 * t1 * (GRAD3[gi1] * x1 + GRAD3[gi1 + 1] * y1 + GRAD3[gi1 + 2] * z1);
  }
  let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
  if (t2 >= 0) {
    t2 *= t2;
    n2 = t2 * t2 * (GRAD3[gi2] * x2 + GRAD3[gi2 + 1] * y2 + GRAD3[gi2 + 2] * z2);
  }
  let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
  if (t3 >= 0) {
    t3 *= t3;
    n3 = t3 * t3 * (GRAD3[gi3] * x3 + GRAD3[gi3 + 1] * y3 + GRAD3[gi3 + 2] * z3);
  }

  return 32.0 * (n0 + n1 + n2 + n3);
}

function fbm2(x, y, octaves = 5, lacunarity = 2.0, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * simplex2(x * freq, y * freq);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return norm > 0 ? sum / norm : 0;
}

function ridgedFbm2(x, y, octaves = 5, lacunarity = 2.0, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let weight = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    let signal = 1.0 - Math.abs(simplex2(x * freq, y * freq));
    signal *= signal;
    signal *= weight;
    weight = Math.min(1.0, Math.max(0.0, signal * 2.0));
    sum += signal * amp;
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return norm > 0 ? sum / norm : 0;
}

function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function hash2(x, y) {
  let p3x = (x * 0.1031) % 1;
  let p3y = (y * 0.1030) % 1;
  let p3z = (x * 0.0973) % 1;
  if (p3x < 0) p3x += 1;
  if (p3y < 0) p3y += 1;
  if (p3z < 0) p3z += 1;
  const dot = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += dot;
  p3y += dot;
  p3z += dot;
  const res = ((p3x + p3y) * p3z) % 1;
  return res < 0 ? res + 1 : res;
}

// ============================================================================
// Math Namespace (Lusion Core Contract)
// ============================================================================
export const math = {
  PI,
  PI2,
  HALF_PI,
  DEG2RAD,
  RAD2DEG,

  step(edge, val) {
    return val < edge ? 0 : 1;
  },

  clamp(val, min, max) {
    return val < min ? min : val > max ? max : val;
  },

  saturate(val) {
    return val < 0 ? 0 : val > 1 ? 1 : val;
  },

  mix(a, b, t) {
    return a + (b - a) * t;
  },

  cMix(a, b, t) {
    const ct = t < 0 ? 0 : t > 1 ? 1 : t;
    return a + (b - a) * ct;
  },

  unMix(a, b, val) {
    return b === a ? 0 : (val - a) / (b - a);
  },

  cUnMix(a, b, val) {
    if (b === a) return 0;
    const t = (val - a) / (b - a);
    return t < 0 ? 0 : t > 1 ? 1 : t;
  },

  fit(val, min0, max0, min1 = 0, max1 = 1, easeFn = null) {
    if (max0 === min0) return min1;
    let t = (val - min0) / (max0 - min0);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    if (easeFn) t = easeFn(t);
    return min1 + (max1 - min1) * t;
  },

  unClampedFit(val, min0, max0, min1 = 0, max1 = 1, easeFn = null) {
    if (max0 === min0) return min1;
    let t = (val - min0) / (max0 - min0);
    if (easeFn) t = easeFn(t);
    return min1 + (max1 - min1) * t;
  },

  loop(val, min, max) {
    const range = max - min;
    if (range === 0) return min;
    return ((((val - min) % range) + range) % range) + min;
  },

  smoothstep(edge0, edge1, x) {
    if (edge0 === edge1) return x < edge0 ? 0 : 1;
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  },

  fract(val) {
    return val - Math.floor(val);
  },

  sign(val) {
    return val < 0 ? -1 : val > 0 ? 1 : 0;
  },

  isPowerOfTwo(val) {
    return (val & (val - 1)) === 0 && val !== 0;
  },

  powerTwoCeilingBase(val) {
    return Math.ceil(Math.log(Math.max(1, val)) / Math.LN2);
  },

  powerTwoCeiling(val) {
    if (val <= 1) return 1;
    return Math.pow(2, Math.ceil(Math.log(val) / Math.LN2));
  },

  powerTwoFloorBase(val) {
    return Math.floor(Math.log(Math.max(1, val)) / Math.LN2);
  },

  powerTwoFloor(val) {
    if (val <= 1) return 1;
    return Math.pow(2, Math.floor(Math.log(val) / Math.LN2));
  },

  distanceSqrTo(dx, dy) {
    return dx * dx + dy * dy;
  },

  distanceTo(dx, dy) {
    return Math.sqrt(dx * dx + dy * dy);
  },

  distanceSqrTo3(dx, dy, dz) {
    return dx * dx + dy * dy + dz * dz;
  },

  distanceTo3(dx, dy, dz) {
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  },

  cubicBezier(x1, y1, x2, y2, t) {
    return createCubicBezierEasing(x1, y1, x2, y2)(t);
  },

  cubicBezierFn(x1, y1, x2, y2) {
    return createCubicBezierEasing(x1, y1, x2, y2);
  },

  normalizeAngle(angle) {
    return ((((angle + PI) % PI2) + PI2) % PI2) - PI;
  },

  closestAngleTo(from, to) {
    return from + this.normalizeAngle(to - from);
  },

  randomRange(min, max) {
    return min + Math.random() * (max - min);
  },

  randomRangeInt(min, max) {
    return Math.floor(min + Math.random() * (max - min + 1));
  },

  getSeedRandomFn(seed = 1) {
    let s = seed >>> 0 || 1;
    return function seededRandom() {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },

  hash,
  hash2,
  simplex2,
  simplex3,
  noise2D: simplex2,
  noise3D: simplex3,
  fbm2,
  fbm2D: fbm2,
  ridgedFbm2,
  ridgedFbm2D: ridgedFbm2
};

// ============================================================================
// Ease Class & Singleton
// ============================================================================
export class Ease {
  linear(t) { return t; }

  quadIn(t) { return t * t; }
  quadOut(t) { return t * (2 - t); }
  quadInOut(t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; }

  cubicIn(t) { return t * t * t; }
  cubicOut(t) { const f = t - 1; return f * f * f + 1; }
  cubicInOut(t) { return t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1; }

  quartIn(t) { return t * t * t * t; }
  quartOut(t) { const f = t - 1; return 1 - f * f * f * f; }
  quartInOut(t) {
    if (t < 0.5) return 8 * t * t * t * t;
    const f = t - 1;
    return 1 - 8 * f * f * f * f;
  }

  quintIn(t) { return t * t * t * t * t; }
  quintOut(t) { const f = t - 1; return 1 + f * f * f * f * f; }
  quintInOut(t) {
    if (t < 0.5) return 16 * t * t * t * t * t;
    const f = t - 1;
    return 1 + 16 * f * f * f * f * f;
  }

  sineIn(t) { return 1 - Math.cos((t * PI) * 0.5); }
  sineOut(t) { return Math.sin((t * PI) * 0.5); }
  sineInOut(t) { return -0.5 * (Math.cos(PI * t) - 1); }

  expoIn(t) { return t === 0 ? 0 : Math.pow(2, 10 * (t - 1)); }
  expoOut(t) { return t === 1 ? 1 : 1 - Math.pow(2, -10 * t); }
  expoInOut(t) {
    if (t === 0 || t === 1) return t;
    return t < 0.5
      ? 0.5 * Math.pow(2, 20 * t - 10)
      : 1 - 0.5 * Math.pow(2, -20 * t + 10);
  }

  circIn(t) { return 1 - Math.sqrt(Math.max(0, 1 - t * t)); }
  circOut(t) { const f = t - 1; return Math.sqrt(Math.max(0, 1 - f * f)); }
  circInOut(t) {
    return t < 0.5
      ? 0.5 * (1 - Math.sqrt(Math.max(0, 1 - 4 * t * t)))
      : 0.5 * (Math.sqrt(Math.max(0, -((2 * t - 3) * (2 * t - 1)))) + 1);
  }

  backIn(t, s = 1.70158) { return t * t * ((s + 1) * t - s); }
  backOut(t, s = 1.70158) { const f = t - 1; return f * f * ((s + 1) * f + s) + 1; }
  backInOut(t, s = 1.70158) {
    const c = s * 1.525;
    return t < 0.5
      ? 0.5 * ((2 * t) * (2 * t) * ((c + 1) * 2 * t - c))
      : 0.5 * ((2 * t - 2) * (2 * t - 2) * ((c + 1) * (2 * t - 2) + c) + 2);
  }

  elasticIn(t) {
    if (t === 0 || t === 1) return t;
    return -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * ((2 * PI) / 3));
  }
  elasticOut(t) {
    if (t === 0 || t === 1) return t;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * PI) / 3)) + 1;
  }
  elasticInOut(t) {
    if (t === 0 || t === 1) return t;
    const c = (2 * PI) / 4.5;
    return t < 0.5
      ? -0.5 * Math.pow(2, 20 * t - 10) * Math.sin((20 * t - 11.125) * c)
      : 0.5 * Math.pow(2, -20 * t + 10) * Math.sin((20 * t - 11.125) * c) + 1;
  }

  bounceOut(t) {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) { const f = t - 1.5 / d1; return n1 * f * f + 0.75; }
    if (t < 2.5 / d1) { const f = t - 2.25 / d1; return n1 * f * f + 0.9375; }
    const f = t - 2.625 / d1;
    return n1 * f * f + 0.984375;
  }
  bounceIn(t) { return 1 - this.bounceOut(1 - t); }
  bounceInOut(t) {
    return t < 0.5
      ? (1 - this.bounceOut(1 - 2 * t)) * 0.5
      : (1 + this.bounceOut(2 * t - 1)) * 0.5;
  }

  cubicBezier(x1, y1, x2, y2) {
    return createCubicBezierEasing(x1, y1, x2, y2);
  }
}

export const ease = new Ease();

// ============================================================================
// SecondOrderDynamics (Física de Mola-Amortecedor Estável Incondicional)
// ============================================================================
export class SecondOrderDynamics {
  constructor(initialValue, f = 1.5, z = 0.8, r = 2, isRobust = true) {
    this.isRobust = isRobust;
    this.isVector = typeof initialValue === 'object' && initialValue !== null;
    this._f = f;
    this._z = z;
    this._r = r;
    this.setFZR(f, z, r);

    if (this.isVector) {
      this.target = initialValue;
      this.target0 = initialValue.clone();
      this.prevTarget = initialValue.clone();
      this.value = initialValue.clone();
      this.valueVel = initialValue.clone().setScalar(0);
      this._targetVelCache = this.valueVel.clone();
      this._cache1 = this.valueVel.clone();
      this._cache2 = this.valueVel.clone();
      this.update = this._updateVector;
      this.reset = this._resetVector;
    } else {
      this.target = initialValue;
      this.target0 = initialValue;
      this.prevTarget = initialValue;
      this.value = initialValue;
      this.valueVel = 0;
      this.update = this._updateNumber;
      this.reset = this._resetNumber;
    }

    this.computeStableCoefficients = isRobust
      ? this._computeRobustStableCoefficients
      : this._computeStableCoefficients;
  }

  setFZR(f = this._f, z = this._z, r = this._r) {
    this._f = f;
    this._z = z;
    this._r = r;
    const w = PI2 * f;
    if (this.isRobust) {
      this._w = w;
      this._d = this._w * Math.sqrt(Math.abs(z * z - 1));
    }
    this.k1 = z / (PI * f);
    this.k2 = 1 / (w * w);
    this.k3 = (r * z) / w;
  }

  _resetVector(val = this.target0) {
    this.valueVel.setScalar(0);
    this.prevTarget.copy(val);
    this.target.copy(val);
    this.value.copy(val);
  }

  _resetNumber(val = this.target0) {
    this.valueVel = 0;
    this.prevTarget = val;
    this.target = val;
    this.value = val;
  }

  _computeStableCoefficients(dt) {
    this._k1Stable = this.k1;
    this._k2Stable = Math.max(this.k2, 1.1 * dt * dt * 0.25 + dt * this.k1 * 0.5);
  }

  _computeRobustStableCoefficients(dt) {
    if (this._w * dt < this._z) {
      this._k1Stable = this.k1;
      this._k2Stable = Math.max(this.k2, dt * dt * 0.5 + dt * this.k1 * 0.5, dt * this.k1);
    } else {
      const t1 = Math.exp(-this._z * this._w * dt);
      const alpha = 2 * t1 * (this._z <= 1 ? Math.cos(dt * this._d) : Math.cosh(dt * this._d));
      const beta = t1 * t1;
      const t2 = dt / (1 + beta - alpha);
      this._k1Stable = (1 - beta) * t2;
      this._k2Stable = dt * t2;
    }
  }

  _updateVector(dt) {
    if (dt <= 0) return this.value;
    this._targetVelCache.copy(this.target).sub(this.prevTarget).divideScalar(dt);
    this.prevTarget.copy(this.target);
    this.computeStableCoefficients(dt);

    this.value.add(this._cache1.copy(this.valueVel).multiplyScalar(dt));
    this._cache1
      .copy(this.target)
      .add(this._targetVelCache.multiplyScalar(this.k3))
      .sub(this.value)
      .sub(this._cache2.copy(this.valueVel).multiplyScalar(this._k1Stable))
      .multiplyScalar(dt / this._k2Stable);

    this.valueVel.add(this._cache1);
    return this.value;
  }

  _updateNumber(dt, target = this.target) {
    if (dt <= 0) return this.value;
    this.target = target;
    const targetVel = (target - this.prevTarget) / dt;
    this.prevTarget = target;
    this.computeStableCoefficients(dt);

    this.value += this.valueVel * dt;
    this.valueVel +=
      (target + this.k3 * targetVel - this.value - this._k1Stable * this.valueVel) *
      (dt / this._k2Stable);
    return this.value;
  }
}

// ============================================================================
// BrownianMotion (FBM Camera Handheld Shake Matrix4)
// ============================================================================
class Simple1DNoise {
  constructor(seed = 1) {
    this.MAX_VERTICES = 256;
    this.MAX_VERTICES_MASK = this.MAX_VERTICES - 1;
    this.amplitude = 1;
    this.scale = 1;
    this.r = new Float32Array(this.MAX_VERTICES);
    const rand = math.getSeedRandomFn(seed);
    for (let i = 0; i < this.MAX_VERTICES; ++i) {
      this.r[i] = rand();
    }
  }

  getVal(x) {
    const scaledX = x * this.scale;
    const xFloor = Math.floor(scaledX);
    const t = scaledX - xFloor;
    const tRemapSmoothstep = t * t * (3 - 2 * t);
    const xMin = xFloor & this.MAX_VERTICES_MASK;
    const xMax = (xMin + 1) & this.MAX_VERTICES_MASK;
    return math.mix(this.r[xMin], this.r[xMax], tRemapSmoothstep) * this.amplitude;
  }
}

export class BrownianMotion {
  constructor() {
    this._position = new Vector3();
    this._rotation = new Quaternion();
    this._euler = new Euler();
    this._scale = new Vector3(1, 1, 1);
    this._matrix = new Matrix4();

    this.enablePositionNoise = true;
    this.enableRotationNoise = true;

    this.positionAmplitude = 0.15;
    this.positionFrequency = 0.35;
    this.rotationAmplitude = 0.0015;
    this.rotationFrequency = 0.3;

    this.positionScale = new Vector3(1, 1, 1);
    this.rotationScale = new Vector3(1, 1, 0);
    this.positionFractalLevel = 3;
    this.rotationFractalLevel = 3;

    this._times = new Float32Array(6);
    this._noises = [];
    const rand = math.getSeedRandomFn(4242);
    for (let i = 0; i < 6; i++) {
      this._times[i] = -rand() * 10000;
      this._noises.push(new Simple1DNoise(100 + i * 97));
    }
  }

  get matrix() {
    return this._matrix;
  }

  _fbm(noise, t, octaves) {
    let val = 0;
    let amp = 0.5;
    let freq = 1.0;
    for (let i = 0; i < octaves; i++) {
      val += (noise.getVal(t * freq) - 0.5) * 2.0 * amp;
      freq *= 2.0;
      amp *= 0.5;
    }
    return val / 0.75;
  }

  update(dt = 0.016) {
    if (this.enablePositionNoise) {
      for (let i = 0; i < 3; i++) {
        this._times[i] += this.positionFrequency * dt;
      }
      this._position.set(
        this._fbm(this._noises[0], this._times[0], this.positionFractalLevel),
        this._fbm(this._noises[1], this._times[1], this.positionFractalLevel),
        this._fbm(this._noises[2], this._times[2], this.positionFractalLevel)
      );
      this._position.multiply(this.positionScale).multiplyScalar(this.positionAmplitude);
    } else {
      this._position.set(0, 0, 0);
    }

    if (this.enableRotationNoise) {
      for (let i = 3; i < 6; i++) {
        this._times[i] += this.rotationFrequency * dt;
      }
      this._euler.set(
        this._fbm(this._noises[3], this._times[3], this.rotationFractalLevel) * this.rotationScale.x * this.rotationAmplitude,
        this._fbm(this._noises[4], this._times[4], this.rotationFractalLevel) * this.rotationScale.y * this.rotationAmplitude,
        this._fbm(this._noises[5], this._times[5], this.rotationFractalLevel) * this.rotationScale.z * this.rotationAmplitude
      );
      this._rotation.setFromEuler(this._euler);
    } else {
      this._rotation.identity();
    }

    this._matrix.compose(this._position, this._rotation, this._scale);
    return this._matrix;
  }
}
