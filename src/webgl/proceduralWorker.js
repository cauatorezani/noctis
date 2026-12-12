// ============================================================================
// NOCTIS — Pure Procedural Asset Worker & Math Kernel (Zero Three.js / Zero DOM)
// Executa geracao pesada de texturas, malhas e matrizes em Web Worker Pool com
// Transferables zero-copy, sub-progresso continuo e Tier Mobile/Desktop.
// Tambem exporta os mesmos builders/steppers puros para getters sincronos e
// fallback cooperativo chunked na Main Thread.
// ============================================================================

export function getAssetTierConfig(isMobile = false) {
  if (isMobile) {
    return {
      isMobile: true,
      heroMountainSegX: 112,
      heroMountainSegZ: 112,
      heroMountainTexSize: 512,
      heroMountainCoarse: 257,
      heroFogRibbons: 16,
      heroFogTexSize: 256,
      heroFogWarpSize: 128,
      heroFogFlowSize: 256,
      bgMountainsTexW: 256,
      bgMountainsTexH: 128,
      mountainRidgeSegX: 120,
      mountainRidgeSegZ: 160,
      mountainRidgeTexW: 512,
      mountainRidgeTexH: 1024,
      mountainRidgeCoarseW: 257,
      mountainRidgeCoarseH: 513,
      birdTexSize: 256,
      scene2Seg: 48,
      scene2TileTexSize: 256,
      scene2Coarse: 129,
      scene2FlowW: 128,
      scene2FlowH: 256,
      scene2SmokeSize: 128,
      scene3WaterSegX: 96,
      scene3WaterSegZ: 96,
      scene3LandSegX: 88,
      scene3LandSegZ: 68,
      scene3LakeTexSize: 512,
      scene3Coarse: 257,
      scene3Abys: 129,
      scene3WaterNormalSize: 256,
      cloudTexSize: 128,
      scene1TreeTarget: 374,
      scene2TreesPerTile: 32,
      scene3TreeTarget: 198
    };
  }
  return {
    isMobile: false,
    heroMountainSegX: 160,
    heroMountainSegZ: 160,
    heroMountainTexSize: 1024,
    heroMountainCoarse: 513,
    heroFogRibbons: 26,
    heroFogTexSize: 512,
    heroFogWarpSize: 256,
    heroFogFlowSize: 256,
    bgMountainsTexW: 512,
    bgMountainsTexH: 256,
    mountainRidgeSegX: 184,
    mountainRidgeSegZ: 248,
    mountainRidgeTexW: 1024,
    mountainRidgeTexH: 2048,
    mountainRidgeCoarseW: 513,
    mountainRidgeCoarseH: 1025,
    birdTexSize: 512,
    scene2Seg: 64,
    scene2TileTexSize: 512,
    scene2Coarse: 257,
    scene2FlowW: 256,
    scene2FlowH: 512,
    scene2SmokeSize: 256,
    scene3WaterSegX: 160,
    scene3WaterSegZ: 148,
    scene3LandSegX: 128,
    scene3LandSegZ: 96,
    scene3LakeTexSize: 1024,
    scene3Coarse: 513,
    scene3Abys: 257,
    scene3WaterNormalSize: 512,
    cloudTexSize: 256,
    scene1TreeTarget: 680,
    scene2TreesPerTile: 58,
    scene3TreeTarget: 360
  };
}

// ============================================================================
// Pure Math, PRNG, Noise & Minimal 3D Algebra (Exact Three.js conventions)
// ============================================================================
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const saturate = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, t) => a + (b - a) * t;
function smoothstep(e0, e1, x) {
  const t = saturate((x - e0) / (e1 - e0 || 1e-6));
  return t * t * (3 - 2 * t);
}

const getNow =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now();

// Flat typed gradient tables (zero heap allocations)
const GRAD2_X = new Float64Array([
  1, -1, 0, 0,
  0.70710678, -0.70710678, 0.70710678, -0.70710678,
  0.92387953, -0.92387953, 0.38268343, -0.38268343
]);
const GRAD2_Y = new Float64Array([
  0, 0, 1, -1,
  0.70710678, 0.70710678, -0.70710678, -0.70710678,
  0.38268343, 0.38268343, 0.92387953, -0.92387953
]);

const POW_LUT_SIZE = 256;
const POW_09_LUT = new Float32Array(POW_LUT_SIZE + 1);
const POW_12_LUT = new Float32Array(POW_LUT_SIZE + 1);
const POW_13_LUT = new Float32Array(POW_LUT_SIZE + 1);
const POW_145_LUT = new Float32Array(POW_LUT_SIZE + 1);
for (let i = 0; i <= POW_LUT_SIZE; i++) {
  const t = i / POW_LUT_SIZE;
  POW_09_LUT[i] = Math.pow(t, 0.9);
  POW_12_LUT[i] = Math.pow(t, 1.2);
  POW_13_LUT[i] = Math.pow(t, 1.3);
  POW_145_LUT[i] = Math.pow(t, 1.45);
}

// Unboxed Float64Array I/O buffers for zero-HeapNumber cross-function calls in V8
const _nIO = new Float64Array(4);  // [x, y, out, extra]
const _hmIn = new Float64Array(4); // [x, z, rvX, rvU]
const _vrIn = new Float64Array(4); // [x, z, rvX, rvU]
const _s2In = new Float64Array(4); // [x, z, rz, riverWidth]
const _s3In = new Float64Array(2); // [x, z]
const _bgIn = new Float64Array(2); // [u, v]

function noise2DBuf(seed) {
  const x = _nIO[0];
  const y = _nIO[1];
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const fx1 = fx - 1;
  const fy1 = fy - 1;

  const hs = Math.imul(seed, 1442695041);
  const hx0 = (Math.imul(ix, 374761393) + hs) | 0;
  const hx1 = (hx0 + 374761393) | 0;
  const hy0 = Math.imul(iy, 668265263);
  const hy1 = (hy0 + 668265263) | 0;

  let h = (hx0 + hy0) | 0;
  h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
  let idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
  const n00 = GRAD2_X[idx] * fx + GRAD2_Y[idx] * fy;

  h = (hx1 + hy0) | 0;
  h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
  idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
  const n10 = GRAD2_X[idx] * fx1 + GRAD2_Y[idx] * fy;

  h = (hx0 + hy1) | 0;
  h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
  idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
  const n01 = GRAD2_X[idx] * fx + GRAD2_Y[idx] * fy1;

  h = (hx1 + hy1) | 0;
  h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
  idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
  const n11 = GRAD2_X[idx] * fx1 + GRAD2_Y[idx] * fy1;

  const a = n00 + (n10 - n00) * u;
  const b = n01 + (n11 - n01) * u;
  _nIO[2] = (a + (b - a) * v) * 1.4142;
}

function noise2D(x, y, seed = 101) {
  _nIO[0] = x;
  _nIO[1] = y;
  noise2DBuf(seed);
  return _nIO[2];
}

function fbm2Buf(octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = _nIO[0];
  let py = _nIO[1];
  let s = seed;
  for (let i = 0; i < octaves; i++) {
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const fx = px - ix;
    const fy = py - iy;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const fx1 = fx - 1;
    const fy1 = fy - 1;

    const hs = Math.imul(s, 1442695041);
    const hx0 = (Math.imul(ix, 374761393) + hs) | 0;
    const hx1 = (hx0 + 374761393) | 0;
    const hy0 = Math.imul(iy, 668265263);
    const hy1 = (hy0 + 668265263) | 0;

    let h = (hx0 + hy0) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    let idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n00 = GRAD2_X[idx] * fx + GRAD2_Y[idx] * fy;

    h = (hx1 + hy0) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n10 = GRAD2_X[idx] * fx1 + GRAD2_Y[idx] * fy;

    h = (hx0 + hy1) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n01 = GRAD2_X[idx] * fx + GRAD2_Y[idx] * fy1;

    h = (hx1 + hy1) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n11 = GRAD2_X[idx] * fx1 + GRAD2_Y[idx] * fy1;

    const a = n00 + (n10 - n00) * u;
    const b = n01 + (n11 - n01) * u;
    sum += amp * ((a + (b - a) * v) * 1.4142);

    norm += amp;
    px *= 2.03;
    py *= 2.03;
    amp *= 0.5;
    s += 37;
  }
  _nIO[2] = sum / norm;
}

function fbm2(x, y, octaves = 5, seed = 101) {
  _nIO[0] = x;
  _nIO[1] = y;
  fbm2Buf(octaves, seed);
  return _nIO[2];
}

function ridged2Buf(octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let weight = 1;
  let norm = 0;
  let px = _nIO[0];
  let py = _nIO[1];
  let s = seed;
  for (let i = 0; i < octaves; i++) {
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const fx = px - ix;
    const fy = py - iy;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const fx1 = fx - 1;
    const fy1 = fy - 1;

    const hs = Math.imul(s, 1442695041);
    const hx0 = (Math.imul(ix, 374761393) + hs) | 0;
    const hx1 = (hx0 + 374761393) | 0;
    const hy0 = Math.imul(iy, 668265263);
    const hy1 = (hy0 + 668265263) | 0;

    let h = (hx0 + hy0) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    let idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n00 = GRAD2_X[idx] * fx + GRAD2_Y[idx] * fy;

    h = (hx1 + hy0) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n10 = GRAD2_X[idx] * fx1 + GRAD2_Y[idx] * fy;

    h = (hx0 + hy1) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n01 = GRAD2_X[idx] * fx + GRAD2_Y[idx] * fy1;

    h = (hx1 + hy1) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n11 = GRAD2_X[idx] * fx1 + GRAD2_Y[idx] * fy1;

    const a = n00 + (n10 - n00) * u;
    const b = n01 + (n11 - n01) * u;
    const raw = (a + (b - a) * v) * 1.4142;

    let n = 1 - (raw < 0 ? -raw : raw);
    n = n * n * weight;
    const wNext = n * 1.85;
    weight = wNext < 0.15 ? 0.15 : wNext > 1 ? 1 : wNext;
    sum += n * amp;
    norm += amp;
    px *= 2.07;
    py *= 2.07;
    amp *= 0.5;
    s += 53;
  }
  _nIO[2] = sum / norm;
}

function ridged2(x, y, octaves = 5, seed = 303) {
  _nIO[0] = x;
  _nIO[1] = y;
  ridged2Buf(octaves, seed);
  return _nIO[2];
}

function periodicFbm2Buf(basePeriod, octaves, seed) {
  const u = _nIO[0];
  const v = _nIO[1];
  let sum = 0;
  let amp = 0.5;
  let p = basePeriod;
  let norm = 0;
  let s = seed;
  for (let i = 0; i < octaves; i++) {
    const x = u * p;
    const y = v * p;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const uu = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const vv = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const fx1 = fx - 1;
    const fy1 = fy - 1;

    let wx0 = ix % p;
    if (wx0 < 0) wx0 += p;
    const wx1 = wx0 + 1 === p ? 0 : wx0 + 1;

    let wy0 = iy % p;
    if (wy0 < 0) wy0 += p;
    const wy1 = wy0 + 1 === p ? 0 : wy0 + 1;

    const hs = Math.imul(s, 1442695041);
    const hx0 = (Math.imul(wx0, 374761393) + hs) | 0;
    const hx1 = (Math.imul(wx1, 374761393) + hs) | 0;
    const hy0 = Math.imul(wy0, 668265263);
    const hy1 = Math.imul(wy1, 668265263);

    let h = (hx0 + hy0) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    let idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n00 = GRAD2_X[idx] * fx + GRAD2_Y[idx] * fy;

    h = (hx1 + hy0) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n10 = GRAD2_X[idx] * fx1 + GRAD2_Y[idx] * fy;

    h = (hx0 + hy1) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n01 = GRAD2_X[idx] * fx + GRAD2_Y[idx] * fy1;

    h = (hx1 + hy1) | 0;
    h = Math.imul((h ^ (h >>> 13)) | 0, 1274126177);
    idx = Math.imul((h ^ (h >>> 16)) >>> 16, 12) >>> 16;
    const n11 = GRAD2_X[idx] * fx1 + GRAD2_Y[idx] * fy1;

    const a = n00 + (n10 - n00) * uu;
    const b = n01 + (n11 - n01) * uu;
    sum += amp * ((a + (b - a) * vv) * 1.4142);

    norm += amp;
    p <<= 1;
    amp *= 0.52;
    s += 41;
  }
  _nIO[2] = sum / norm;
}

// Minimal 3D Quaternion / Basis / Matrix4 / CatmullRom helpers (matching Three.js exactly)
function quatNormalize(q) {
  const len = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
  if (len === 0) {
    q[0] = 0; q[1] = 0; q[2] = 0; q[3] = 1;
  } else {
    const inv = 1 / len;
    q[0] *= inv; q[1] *= inv; q[2] *= inv; q[3] *= inv;
  }
  return q;
}

function quatSetFromAxisAngle(out, ax, ay, az, angle) {
  const half = angle * 0.5;
  const s = Math.sin(half);
  out[0] = ax * s;
  out[1] = ay * s;
  out[2] = az * s;
  out[3] = Math.cos(half);
  return out;
}

function quatMultiplyInto(out, a, b) {
  const qax = a[0], qay = a[1], qaz = a[2], qaw = a[3];
  const qbx = b[0], qby = b[1], qbz = b[2], qbw = b[3];
  out[0] = qax * qbw + qaw * qbx + qay * qbz - qaz * qby;
  out[1] = qay * qbw + qaw * qby + qaz * qbx - qax * qbz;
  out[2] = qaz * qbw + qaw * qbz + qax * qby - qay * qbx;
  out[3] = qaw * qbw - qax * qbx - qay * qby - qaz * qbz;
  return out;
}

function quatApplyToVec3(out, vx, vy, vz, q) {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out[0] = vx + qw * tx + (qy * tz - qz * ty);
  out[1] = vy + qw * ty + (qz * tx - qx * tz);
  out[2] = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

// Column-basis rotation matrix [xAxis, yAxis, zAxis] -> Quaternion (Shepperd method, matches Three.js)
function quatSetFromBasis(out, m11, m21, m31, m12, m22, m32, m13, m23, m33) {
  const trace = m11 + m22 + m33;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    out[3] = 0.25 / s;
    out[0] = (m32 - m23) * s;
    out[1] = (m13 - m31) * s;
    out[2] = (m21 - m12) * s;
  } else if (m11 > m22 && m11 > m33) {
    const s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
    out[3] = (m32 - m23) / s;
    out[0] = 0.25 * s;
    out[1] = (m12 + m21) / s;
    out[2] = (m13 + m31) / s;
  } else if (m22 > m33) {
    const s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
    out[3] = (m13 - m31) / s;
    out[0] = (m12 + m21) / s;
    out[1] = 0.25 * s;
    out[2] = (m23 + m32) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
    out[3] = (m21 - m12) / s;
    out[0] = (m13 + m31) / s;
    out[1] = (m23 + m32) / s;
    out[2] = 0.25 * s;
  }
  return quatNormalize(out);
}

// Matches Three.js Quaternion.setFromUnitVectors(vFrom=(0,1,0), vTo=(tx,ty,tz))
function quatSetFromUpToUnit(out, tx, ty, tz) {
  const r = ty + 1;
  if (r < 1e-6) {
    out[0] = 0; out[1] = 0; out[2] = 1; out[3] = 0;
    return out;
  }
  out[0] = tz;
  out[1] = 0;
  out[2] = -tx;
  out[3] = r;
  return quatNormalize(out);
}

// Matches Three.js Matrix4.compose(position, quaternion, scale) column-major 16 floats
function pushComposedMat4(bucketList, px, py, pz, q, sx, sy, sz) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;

  bucketList.push(
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    px,
    py,
    pz,
    1
  );
}

// ============================================================================
// Shared Scene 1 Ravine & Light-Beam CatmullRom Spline (Z: +90 -> -2760)
// ============================================================================
const RAVINE_CP = [
  68, -42, 90,
  108, -50, -120,
  190, -54, -340,
  330, -46, -560,
  355, -36, -760,
  195, -32, -980,
  -55, -36, -1220,
  -250, -40, -1480,
  -205, -36, -1770,
  40, -28, -2090,
  195, -20, -2440,
  145, -14, -2760
];
const RAVINE_CP_LEN = RAVINE_CP.length / 3;

function evalCatmullRom1D(x0, x1, x2, x3, u) {
  const t0 = 0.5 * (x2 - x0);
  const t1 = 0.5 * (x3 - x1);
  const c2 = -3 * x1 + 3 * x2 - 2 * t0 - t1;
  const c3 = 2 * x1 - 2 * x2 + t0 + t1;
  return x1 + u * (t0 + u * (c2 + u * c3));
}

function evalRavineCurvePointInto(t, out) {
  const l = RAVINE_CP_LEN;
  const p = (l - 1) * t;
  let intPoint = Math.floor(p);
  let weight = p - intPoint;
  if (weight === 0 && intPoint === l - 1) {
    intPoint = l - 2;
    weight = 1;
  }
  const i1 = intPoint * 3;
  const i2 = (intPoint + 1) * 3;

  let x0, y0, z0;
  if (intPoint > 0) {
    const i0 = (intPoint - 1) * 3;
    x0 = RAVINE_CP[i0]; y0 = RAVINE_CP[i0 + 1]; z0 = RAVINE_CP[i0 + 2];
  } else {
    x0 = 2 * RAVINE_CP[0] - RAVINE_CP[3];
    y0 = 2 * RAVINE_CP[1] - RAVINE_CP[4];
    z0 = 2 * RAVINE_CP[2] - RAVINE_CP[5];
  }

  let x3, y3, z3;
  if (intPoint + 2 < l) {
    const i3 = (intPoint + 2) * 3;
    x3 = RAVINE_CP[i3]; y3 = RAVINE_CP[i3 + 1]; z3 = RAVINE_CP[i3 + 2];
  } else {
    const last = (l - 1) * 3;
    const prev = (l - 2) * 3;
    x3 = 2 * RAVINE_CP[last] - RAVINE_CP[prev];
    y3 = 2 * RAVINE_CP[last + 1] - RAVINE_CP[prev + 1];
    z3 = 2 * RAVINE_CP[last + 2] - RAVINE_CP[prev + 2];
  }

  out[0] = evalCatmullRom1D(x0, RAVINE_CP[i1], RAVINE_CP[i2], x3, weight);
  out[1] = evalCatmullRom1D(y0, RAVINE_CP[i1 + 1], RAVINE_CP[i2 + 1], y3, weight);
  out[2] = evalCatmullRom1D(z0, RAVINE_CP[i1 + 2], RAVINE_CP[i2 + 2], z3, weight);
}

const RAVINE_LUT_LEN = 512;
let _ravineZ = null;
let _ravineU = null;
let _ravineX = null;
let _ravineY = null;

// Unboxed Float64Array out-buffers (eliminates V8 ScriptContext HeapNumber boxing on module-level `let`)
const _rvOut = new Float64Array(3); // [u, x, y]
const _hmOut = new Float64Array(5); // [y, ridge, fineRock, shadow, trail]
const _bgOut = new Float64Array(4); // [x, y, z, alpha]
const _vrOut = new Float64Array(5); // [y, crest, wall, shadow, trail]
const _s2Out = new Float64Array(6); // [y, channel, terrace, ridge, rz, dist]
const _s3Out = new Float64Array(4); // [y, landMask, waterMask, ridge]
const _tnOut = new Float64Array(3); // [nx, ny, nz]

function ensureRavineLUT() {
  if (_ravineZ) return;
  const N = RAVINE_LUT_LEN;
  const tmp = new Array(N);
  const pt = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    evalRavineCurvePointInto(u, pt);
    tmp[i] = { u, x: pt[0], y: pt[1], z: pt[2] };
  }
  tmp.sort((a, b) => a.z - b.z);
  _ravineZ = new Float64Array(N);
  _ravineU = new Float64Array(N);
  _ravineX = new Float64Array(N);
  _ravineY = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    _ravineZ[i] = tmp[i].z;
    _ravineU[i] = tmp[i].u;
    _ravineX[i] = tmp[i].x;
    _ravineY[i] = tmp[i].y;
  }
}

export function sampleRavineInto(z) {
  if (!_ravineZ) ensureRavineLUT();
  const zArr = _ravineZ;
  const last = RAVINE_LUT_LEN - 1;
  if (z <= zArr[0]) {
    _rvOut[0] = _ravineU[0]; _rvOut[1] = _ravineX[0]; _rvOut[2] = _ravineY[0];
    return;
  }
  if (z >= zArr[last]) {
    _rvOut[0] = _ravineU[last]; _rvOut[1] = _ravineX[last]; _rvOut[2] = _ravineY[last];
    return;
  }
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (zArr[mid] <= z) lo = mid;
    else hi = mid;
  }
  const za = zArr[lo];
  const dz = zArr[hi] - za;
  const rawT = (z - za) / (dz || 1e-5);
  const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
  _rvOut[0] = _ravineU[lo] + (_ravineU[hi] - _ravineU[lo]) * t;
  _rvOut[1] = _ravineX[lo] + (_ravineX[hi] - _ravineX[lo]) * t;
  _rvOut[2] = _ravineY[lo] + (_ravineY[hi] - _ravineY[lo]) * t;
}

export function sampleRavineByZ(z) {
  sampleRavineInto(z);
  return { u: _rvOut[0], x: _rvOut[1], y: _rvOut[2], z };
}

export function sampleRavineProgressByZ(z) {
  sampleRavineInto(z);
  return _rvOut[0];
}

// ============================================================================
// 1. HeroMountain + HeroFog
// ============================================================================
function evalHeroMountainHeightBuf() {
  const x = _hmIn[0];
  const z = _hmIn[1];
  const rvX = _hmIn[2];
  const rvU = _hmIn[3];
  const dx0 = x * (1 / 340);
  const dz0 = (z + 680) * (1 / 310);
  const d0 = Math.sqrt(dx0 * dx0 + dz0 * dz0);
  const mainCone = d0 < 1.136363636 ? Math.max(0, 1 - d0 * 0.88) : 0;
  const mainPeak = mainCone > 0 ? Math.pow(mainCone, 1.55) * 442 : 0;

  const dxL = (x + 355) * (1 / 295);
  const dzL = (z + 750) * (1 / 275);
  const dL = Math.sqrt(dxL * dxL + dzL * dzL);
  const westCone = 1 - dL * 0.95;
  const westHorn = westCone > 0 ? Math.pow(westCone, 1.7) * 285 : 0;

  const dxR = (x - 620) * (1 / 255);
  const dzR = (z + 690) * (1 / 295);
  const dR = Math.sqrt(dxR * dxR + dzR * dzR);
  const eastCone = 1 - dR * 0.95;
  const eastHorn = eastCone > 0 ? Math.pow(eastCone, 1.65) * 300 : 0;

  const dxN = (x + 55) * (1 / 260);
  const dzN = (z + 860) * (1 / 170);
  const dN = Math.sqrt(dxN * dxN + dzN * dzN);
  const northCone = dN < 1.086956522 ? Math.max(0, 1 - dN * 0.92) : 0;
  const northRidge = northCone > 0 ? Math.pow(northCone, 1.48) * 325 : 0;

  const shoulderZ = smoothstep(-980, -450, z) * (1 - smoothstep(-220, -100, z));
  const shoulderAnchorX = x < 0 ? -480 : 635;
  const sdX = (x - shoulderAnchorX) * (1 / 205);
  const shoulderX = Math.exp(-(sdX * sdX));
  const canyonShoulders = shoulderZ * shoulderX * 155;

  _nIO[0] = x * 0.0024; _nIO[1] = z * 0.0024; fbm2Buf(3, 71);
  const warpX = _nIO[2] * 65;
  _nIO[0] = x * 0.0024 + 11.3; _nIO[1] = z * 0.0024 - 7.1; fbm2Buf(3, 89);
  const warpZ = _nIO[2] * 65;
  _nIO[0] = (x + warpX) * 0.0032; _nIO[1] = (z + warpZ) * 0.0032; ridged2Buf(5, 501);
  const ridge = _nIO[2];
  _nIO[0] = x * 0.011; _nIO[1] = z * 0.011; ridged2Buf(3, 613);
  const fineRock = _nIO[2];
  _nIO[0] = x * 0.0018; _nIO[1] = z * 0.0018; fbm2Buf(4, 733);
  const baseFbm = _nIO[2];

  const envelope = Math.max(mainCone, northCone * 0.92, shoulderZ * shoulderX * 0.85, 0.16);
  let y =
    -235 +
    Math.max(
      mainPeak,
      northRidge + mainPeak * 0.24,
      westHorn * 0.88 + mainPeak * 0.30,
      eastHorn * 0.90 + mainPeak * 0.18
    );
  y += canyonShoulders;
  y += (ridge - 0.32) * 158 * envelope;
  y += (fineRock - 0.4) * 26 * envelope;
  y += baseFbm * 36;

  const distToPass = Math.abs(x - rvX);
  const carveProfile = 1 - smoothstep(108, 205, distToPass);
  const passFloorY = mix(-96, -116, smoothstep(-1120, -100, z)) - fineRock * 8;
  y = mix(y, Math.min(y, passFloorY), carveProfile);
  const shadowmask = 1 - smoothstep(46, 170, distToPass);

  const edgeFadeX = x < 0 ? smoothstep(780, 580, -x) : smoothstep(820, 650, x);
  const edgeFadeZ = smoothstep(-1180, -1020, z) * smoothstep(-90, -190, z);
  y = mix(-280, y, edgeFadeX * edgeFadeZ);

  _hmOut[0] = clamp(y, -280, 278);
  _hmOut[1] = ridge;
  _hmOut[2] = fineRock;
  _hmOut[3] = saturate(shadowmask);
  _hmOut[4] = saturate(rvU);
}

function evalHeroMountainHeightInto(x, z, rvX, rvU) {
  _hmIn[0] = x; _hmIn[1] = z; _hmIn[2] = rvX; _hmIn[3] = rvU;
  evalHeroMountainHeightBuf();
}

export function evalHeroMountainHeight(x, z) {
  sampleRavineInto(z);
  evalHeroMountainHeightInto(x, z, _rvOut[1], _rvOut[0]);
  return {
    y: _hmOut[0],
    ridge: _hmOut[1],
    fineRock: _hmOut[2],
    shadowmask: _hmOut[3],
    trailRatio: _hmOut[4]
  };
}

export function createHeroMountainGeometryStepper(cfg, onProgress) {
  const segX = cfg.heroMountainSegX;
  const segZ = cfg.heroMountainSegZ;
  const cols = segX + 1;
  const rows = segZ + 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const shadowmasks = new Float32Array(vertCount);
  const trailRatios = new Float32Array(vertCount);

  const minX = -780;
  const maxX = 820;
  const minZ = -1180;
  const maxZ = -90;

  let phase = 0;
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;
      if (phase === 0) {
        while (cursor < rows) {
          const end = Math.min(rows, cursor + 8);
          for (let iz = cursor; iz < end; iz++) {
            const v = iz / segZ;
            const z = mix(minZ, maxZ, v);
            sampleRavineInto(z);
            _hmIn[1] = z;
            _hmIn[2] = _rvOut[1];
            _hmIn[3] = _rvOut[0];
            const rowBase = iz * cols;
            const uvV = 1 - v;
            for (let ix = 0; ix < cols; ix++) {
              const u = ix / segX;
              const x = mix(minX, maxX, u);
              const idx = rowBase + ix;
              _hmIn[0] = x;
              evalHeroMountainHeightBuf();

              positions[idx * 3] = x;
              positions[idx * 3 + 1] = _hmOut[0];
              positions[idx * 3 + 2] = z;

              uvs[idx * 2] = u;
              uvs[idx * 2 + 1] = uvV;

              shadowmasks[idx] = _hmOut[3];
              trailRatios[idx] = _hmOut[4];
            }
          }
          cursor = end;
          if (onProgress) onProgress((cursor / rows) * 0.85);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 1;
        cursor = 0;
      }

      if (phase === 1) {
        for (let iz = 0; iz < rows; iz++) {
          const iz0 = iz > 0 ? iz - 1 : 0;
          const iz1 = iz < segZ ? iz + 1 : segZ;
          const rowBase = iz * cols;
          const row0 = iz0 * cols;
          const row1 = iz1 * cols;
          for (let ix = 0; ix < cols; ix++) {
            const ix0 = ix > 0 ? ix - 1 : 0;
            const ix1 = ix < segX ? ix + 1 : segX;
            const idx = rowBase + ix;

            const xL = positions[(rowBase + ix0) * 3];
            const yL = positions[(rowBase + ix0) * 3 + 1];
            const xR = positions[(rowBase + ix1) * 3];
            const yR = positions[(rowBase + ix1) * 3 + 1];

            const zU = positions[(row0 + ix) * 3 + 2];
            const yU = positions[(row0 + ix) * 3 + 1];
            const zD = positions[(row1 + ix) * 3 + 2];
            const yD = positions[(row1 + ix) * 3 + 1];

            const dydx = (yR - yL) / (xR - xL || 1);
            const dydz = (yD - yU) / (zD - zU || 1);
            const inv = 1 / Math.sqrt(dydx * dydx + 1 + dydz * dydz);
            normals[idx * 3] = -dydx * inv;
            normals[idx * 3 + 1] = inv;
            normals[idx * 3 + 2] = -dydz * inv;
          }
        }

        const IndexArray = vertCount > 65535 ? Uint32Array : Uint16Array;
        const indices = new IndexArray(segX * segZ * 6);
        let ptr = 0;
        for (let iz = 0; iz < segZ; iz++) {
          const rowBase = iz * cols;
          for (let ix = 0; ix < segX; ix++) {
            const a = rowBase + ix;
            const b = a + 1;
            const c = a + cols;
            const d = c + 1;
            indices[ptr++] = a;
            indices[ptr++] = c;
            indices[ptr++] = b;
            indices[ptr++] = b;
            indices[ptr++] = c;
            indices[ptr++] = d;
          }
        }

        if (onProgress) onProgress(1);
        result = { positions, normals, uvs, shadowmasks, trailRatios, indices };
        return true;
      }
      return true;
    },
    getResult() {
      return result;
    }
  };
}

// Row kernels extracted at module scope so V8 TurboFan compiles them cleanly without OSR inner-loop deopts
function hmCoarseRow(gy, coarseW, minX, spanX, minZ, spanZ, invCoarse, coarseY, coarseRidge, coarseMask) {
  const z = minZ + spanZ * (gy * invCoarse);
  sampleRavineInto(z);
  _hmIn[1] = z;
  _hmIn[2] = _rvOut[1];
  _hmIn[3] = _rvOut[0];
  const rowOff = gy * coarseW;
  for (let gx = 0; gx < coarseW; gx++) {
    _hmIn[0] = minX + spanX * (gx * invCoarse);
    evalHeroMountainHeightBuf();
    const ci = rowOff + gx;
    coarseY[ci] = _hmOut[0];
    coarseRidge[ci] = _hmOut[1];
    coarseMask[ci] = _hmOut[3];
  }
}

function hmStrataRow(py, size, coarseW, coarseH, minX, spanX, minZ, spanZ, invSize, scaleToCoarse, coarseY, coarseRidge, coarseMask, heights, ridges, masks) {
  const fy = py * scaleToCoarse;
  const gy0 = fy | 0;
  const gy1 = gy0 + 1 < coarseH ? gy0 + 1 : gy0;
  const ty = fy - gy0;
  const row0 = gy0 * coarseW;
  const row1 = gy1 * coarseW;
  const z = minZ + spanZ * (py * invSize);
  const zStrataBase = z * 0.028;
  const outRow = py * size;

  for (let px = 0; px < size; px++) {
    const fx = px * scaleToCoarse;
    const gx0 = fx | 0;
    const gx1 = gx0 + 1 < coarseW ? gx0 + 1 : gx0;
    const tx = fx - gx0;

    const i00 = row0 + gx0;
    const i10 = row0 + gx1;
    const i01 = row1 + gx0;
    const i11 = row1 + gx1;

    const y0 = coarseY[i00] + (coarseY[i10] - coarseY[i00]) * tx;
    const y1 = coarseY[i01] + (coarseY[i11] - coarseY[i01]) * tx;
    const hy = y0 + (y1 - y0) * ty;

    const r0 = coarseRidge[i00] + (coarseRidge[i10] - coarseRidge[i00]) * tx;
    const r1 = coarseRidge[i01] + (coarseRidge[i11] - coarseRidge[i01]) * tx;
    const hRidge = r0 + (r1 - r0) * ty;

    const m0 = coarseMask[i00] + (coarseMask[i10] - coarseMask[i00]) * tx;
    const m1 = coarseMask[i01] + (coarseMask[i11] - coarseMask[i01]) * tx;
    const hMask = m0 + (m1 - m0) * ty;

    const x = minX + spanX * (px * invSize);
    _nIO[0] = x * 0.028;
    _nIO[1] = zStrataBase + hy * 0.014;
    ridged2Buf(3, 907);
    const strata = _nIO[2];
    const idx = outRow + px;
    heights[idx] = hy + (strata - 0.45) * 4.2;
    ridges[idx] = hRidge * 0.65 + strata * 0.35;
    masks[idx] = hMask;
  }
}

function hmShadeRow(py, size, inv2StepX, inv2StepZ, mossCoordScale, heights, ridges, masks, data) {
  const py0 = py > 0 ? py - 1 : 0;
  const py1 = py + 1 < size ? py + 1 : size - 1;
  const rowOff = py * size;
  const rowUp = py0 * size;
  const rowDn = py1 * size;
  const mossY = py * mossCoordScale;

  for (let px = 0; px < size; px++) {
    const px0 = px > 0 ? px - 1 : 0;
    const px1 = px + 1 < size ? px + 1 : size - 1;
    const idx = rowOff + px;
    const y = heights[idx];

    const dx = (heights[rowOff + px1] - heights[rowOff + px0]) * inv2StepX;
    const dz = (heights[rowDn + px] - heights[rowUp + px]) * inv2StepZ;
    const invN = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
    const nx = -dx * invN;
    const ny = invN;
    const nz = -dz * invN;

    const ndl = saturate(nx * 0.58 + ny * 0.64 + nz * 0.50);
    const ndlBack = saturate(-nx * 0.32 + ny * 0.72 - nz * 0.61) * 0.48;
    const ndlWest = saturate(-nx * 0.66 + ny * 0.50 + nz * 0.56) * 0.44;
    const effNdl = ndl > ndlBack ? (ndl > ndlWest ? ndl : ndlWest) : (ndlBack > ndlWest ? ndlBack : ndlWest);

    const rimWest = saturate(-nx * 0.6 + ny * 0.35);
    const slope = 1 - ny;
    const alt = smoothstep(-220, 268, y);
    const crest = saturate((ridges[idx] - 0.38) * 2.1);
    const snowMask = saturate(
      smoothstep(65, 210, y) * smoothstep(0.58, 0.16, slope) +
      crest * smoothstep(95, 250, y) * 0.55
    );
    const ravine = masks[idx];
    let moss = 0;
    if (ravine > 0.001) {
      _nIO[0] = px * mossCoordScale;
      _nIO[1] = mossY;
      noise2DBuf(1201);
      moss = saturate(ravine * smoothstep(0.55, 0.12, slope) * (0.5 + 0.5 * _nIO[2]));
    }

    const baseT = alt * 0.6 + rimWest * 0.4;
    let r = 7 + 19 * baseT;
    let g = 13 + 32 * baseT;
    let b = 29 + 53 * (alt * 0.65 + rimWest * 0.35);

    const litRock = saturate(effNdl * Math.sqrt(Math.sqrt(effNdl)) * (0.65 + 0.55 * crest));
    r += (122 - r) * litRock;
    g += (158 - g) * litRock;
    b += (214 - b) * litRock;

    if (snowMask > 0.001) {
      const snowLight = saturate(snowMask * (0.38 + 0.72 * POW_09_LUT[(effNdl * 256 + 0.5) | 0]));
      r += (206 - r) * snowLight;
      g += (229 - g) * snowLight;
      b += (255 - b) * snowLight;
    }

    if (moss > 0.001) {
      r += (24 - r) * (moss * 0.34);
      g += (74 - g) * (moss * 0.36);
      b += (128 - b) * (moss * 0.42);
    }

    const ao = 1 - ravine * 0.28 * (1 - crest * 0.5);
    const o = idx << 2;
    const cr = (r * ao + 0.5) | 0;
    const cg = (g * ao + 0.5) | 0;
    const cb = (b * ao + 0.5) | 0;
    data[o] = cr < 0 ? 0 : cr > 255 ? 255 : cr;
    data[o + 1] = cg < 0 ? 0 : cg > 255 ? 255 : cg;
    data[o + 2] = cb < 0 ? 0 : cb > 255 ? 255 : cb;
    data[o + 3] = 255;
  }
}

export function createHeroMountainTextureStepper(cfg, onProgress) {
  const size = cfg.heroMountainTexSize;
  const coarseW = cfg.heroMountainCoarse;
  const coarseH = cfg.heroMountainCoarse;
  const data = new Uint8Array(size * size * 4);
  const minX = -780;
  const maxX = 820;
  const minZ = -1180;
  const maxZ = -90;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  const inv2StepX = size / (2 * spanX);
  const inv2StepZ = size / (2 * spanZ);

  const coarseY = new Float32Array(coarseW * coarseH);
  const coarseRidge = new Float32Array(coarseW * coarseH);
  const coarseMask = new Float32Array(coarseW * coarseH);

  const heights = new Float32Array(size * size);
  const ridges = new Float32Array(size * size);
  const masks = new Float32Array(size * size);

  let phase = 0;
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        const invCoarse = 1 / (coarseW - 1);
        while (cursor < coarseH) {
          const gyEnd = Math.min(coarseH, cursor + 8);
          for (let gy = cursor; gy < gyEnd; gy++) {
            hmCoarseRow(gy, coarseW, minX, spanX, minZ, spanZ, invCoarse, coarseY, coarseRidge, coarseMask);
          }
          cursor = gyEnd;
          if (onProgress) onProgress((cursor / coarseH) * 0.45);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 1;
        cursor = 0;
      }

      if (phase === 1) {
        const invSize = 1 / (size - 1);
        const scaleToCoarse = (coarseW - 1) * invSize;
        while (cursor < size) {
          const pyEnd = Math.min(size, cursor + 16);
          for (let py = cursor; py < pyEnd; py++) {
            hmStrataRow(py, size, coarseW, coarseH, minX, spanX, minZ, spanZ, invSize, scaleToCoarse, coarseY, coarseRidge, coarseMask, heights, ridges, masks);
          }
          cursor = pyEnd;
          if (onProgress) onProgress(0.45 + (cursor / size) * 0.35);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 2;
        cursor = 0;
      }

      if (phase === 2) {
        const mossCoordScale = 0.04 * (1024 / size);
        while (cursor < size) {
          const pyEnd = Math.min(size, cursor + 32);
          for (let py = cursor; py < pyEnd; py++) {
            hmShadeRow(py, size, inv2StepX, inv2StepZ, mossCoordScale, heights, ridges, masks, data);
          }
          cursor = pyEnd;
          if (onProgress) onProgress(0.8 + (cursor / size) * 0.2);
          if (deadline && getNow() >= deadline) return false;
        }
        result = { data, width: size, height: size };
        return true;
      }

      return true;
    },
    getResult() {
      return result;
    }
  };
}

export function createHeroFogGeometryStepper(cfg, onProgress) {
  const ribbonCount = cfg.heroFogRibbons;
  const segU = 42;
  const segV = 6;
  const cols = segU + 1;
  const rows = segV + 1;
  const vertsPerRibbon = cols * rows;
  const trisPerRibbon = segU * segV * 2;

  const totalVerts = ribbonCount * vertsPerRibbon;
  const positions = new Float32Array(totalVerts * 3);
  const toPositions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const curveus = new Float32Array(totalVerts);
  const edgeRatios = new Float32Array(totalVerts);
  const IndexArray = totalVerts > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(ribbonCount * trisPerRibbon * 3);

  const rand = mulberry32(20261029);
  let rCursor = 0;
  let vPtr = 0;
  let iPtr = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;
      while (rCursor < ribbonCount) {
        const r = rCursor++;
        const tLayer = r / (ribbonCount - 1);
        const zCenter = mix(-2480, -210, tLayer) + (rand() - 0.5) * 45;
        const spanX = mix(460, 340, tLayer) * (0.85 + rand() * 0.3);
        sampleRavineInto(zCenter);
        const xOffset = _rvOut[1] + (rand() - 0.5) * 260;
        const ribbonHalfH = mix(18, 13, tLayer) * (0.85 + rand() * 0.3);
        const randLift = rand() * 14;
        const driftDir = r % 2 === 0 ? 1 : -1;
        const baseVertex = vPtr;

        for (let iv = 0; iv < rows; iv++) {
          const fv = iv / segV;
          const edgeFromCenter = Math.abs(fv * 2 - 1);
          for (let iu = 0; iu < cols; iu++) {
            const fu = iu / segU;
            const endTaper = 1 - smoothstep(0.0, 0.22, fu) * smoothstep(1.0, 0.78, fu);
            const edgeRatio = saturate(Math.max(edgeFromCenter, endTaper));

            const arcAngle = (fu - 0.5) * 1.12;
            const px = xOffset + Math.sin(arcAngle) * spanX;
            const pz = zCenter - (1 - Math.cos(arcAngle)) * 120 + Math.sin(fu * Math.PI * 2 + r) * 18;
            const terrainY = evalScene1CompositeY(px, pz);

            const frontBlendP = smoothstep(-900, -540, pz);
            const liftY = mix(22 + randLift, 8 + randLift * 0.5, frontBlendP);
            const frontFogCapP = mix(380, -38, frontBlendP);
            const maxCentralPy = mix(frontFogCapP, 92, frontBlendP * smoothstep(380, 540, Math.abs(px)));
            const py = clamp(terrainY + liftY + (fv - 0.5) * 2 * ribbonHalfH, -235, maxCentralPy);

            const tx = px + driftDir * (44 + rand() * 20) + Math.cos(fu * 4 + r) * 14;
            const tz = pz + 28 + Math.sin(fu * 2.7) * 16;
            const terrainTY = evalScene1CompositeY(tx, tz);
            const frontBlendT = smoothstep(-900, -540, tz);
            const frontFogCapT = mix(380, -38, frontBlendT);
            const maxCentralTy = mix(frontFogCapT, 98, frontBlendT * smoothstep(380, 540, Math.abs(tx)));
            const ty = clamp(Math.max(py, terrainTY + 10) + 6 + Math.sin(fu * 3.1 + r) * 8, -235, maxCentralTy);

            const nx = Math.sin(arcAngle) * 0.22;
            const ny = 0.38 + (fv - 0.5) * 0.25;
            const nz = 0.90;
            const invN = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);

            positions[vPtr * 3] = px;
            positions[vPtr * 3 + 1] = py;
            positions[vPtr * 3 + 2] = pz;

            toPositions[vPtr * 3] = tx;
            toPositions[vPtr * 3 + 1] = ty;
            toPositions[vPtr * 3 + 2] = tz;

            normals[vPtr * 3] = nx * invN;
            normals[vPtr * 3 + 1] = ny * invN;
            normals[vPtr * 3 + 2] = nz * invN;

            uvs[vPtr * 2] = fu * 2.0 + r * 0.17;
            uvs[vPtr * 2 + 1] = fv;

            curveus[vPtr] = fu;
            edgeRatios[vPtr] = edgeRatio;
            vPtr++;
          }
        }

        for (let iv = 0; iv < segV; iv++) {
          for (let iu = 0; iu < segU; iu++) {
            const a = baseVertex + iv * cols + iu;
            const b = a + 1;
            const c = a + cols;
            const d = c + 1;
            indices[iPtr++] = a;
            indices[iPtr++] = b;
            indices[iPtr++] = c;
            indices[iPtr++] = b;
            indices[iPtr++] = d;
            indices[iPtr++] = c;
          }
        }

        if (onProgress) onProgress(rCursor / ribbonCount);
        if (deadline && getNow() >= deadline) return false;
      }

      result = { positions, toPositions, normals, uvs, curveus, edgeRatios, indices };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

export function createHeroFogTextureStepper(cfg, onProgress) {
  const size = cfg.heroFogTexSize;
  const warpSize = cfg.heroFogWarpSize;
  const warpXGrid = new Float32Array(warpSize * warpSize);
  const warpYGrid = new Float32Array(warpSize * warpSize);
  const data = new Uint8Array(size * size * 4);
  let phase = 0;
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        const invW = 1 / warpSize;
        while (cursor < warpSize) {
          const yEnd = Math.min(warpSize, cursor + 16);
          for (let y = cursor; y < yEnd; y++) {
            const v = y * invW;
            const row = y * warpSize;
            for (let x = 0; x < warpSize; x++) {
              const u = x * invW;
              _nIO[0] = u; _nIO[1] = v; periodicFbm2Buf(3, 3, 1401);
              warpXGrid[row + x] = _nIO[2] * 0.12;
              _nIO[0] = u + 0.37; _nIO[1] = v + 0.61; periodicFbm2Buf(3, 3, 1453);
              warpYGrid[row + x] = _nIO[2] * 0.12;
            }
          }
          cursor = yEnd;
          if (onProgress) onProgress((cursor / warpSize) * 0.2);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 1;
        cursor = 0;
      }

      if (phase === 1) {
        const invS = 1 / size;
        const mask = warpSize - 1;
        while (cursor < size) {
          const yEnd = Math.min(size, cursor + 16);
          for (let y = cursor; y < yEnd; y++) {
            const v = y * invS;
            const gy0 = y >> 1;
            const gy1 = (gy0 + 1) & mask;
            const ty = (y & 1) * 0.5;
            const wRow0 = gy0 * warpSize;
            const wRow1 = gy1 * warpSize;
            const outRow = y * size;
            for (let x = 0; x < size; x++) {
              const u = x * invS;
              const gx0 = x >> 1;
              const gx1 = (gx0 + 1) & mask;
              const tx = (x & 1) * 0.5;

              const i00 = wRow0 + gx0;
              const i10 = wRow0 + gx1;
              const i01 = wRow1 + gx0;
              const i11 = wRow1 + gx1;

              const wx0 = warpXGrid[i00] + (warpXGrid[i10] - warpXGrid[i00]) * tx;
              const wx1 = warpXGrid[i01] + (warpXGrid[i11] - warpXGrid[i01]) * tx;
              const wx = wx0 + (wx1 - wx0) * ty;

              const wy0 = warpYGrid[i00] + (warpYGrid[i10] - warpYGrid[i00]) * tx;
              const wy1 = warpYGrid[i01] + (warpYGrid[i11] - warpYGrid[i01]) * tx;
              const wy = wy0 + (wy1 - wy0) * ty;

              const uu = u + wx;
              const vv = v + wy;
              _nIO[0] = uu; _nIO[1] = vv; periodicFbm2Buf(4, 5, 1511);
              const n1 = _nIO[2];
              _nIO[0] = uu; _nIO[1] = vv * 2.0; periodicFbm2Buf(4, 4, 1571);
              const streaks = _nIO[2];
              const wisp = saturate((n1 * 0.65 + streaks * 0.35) * 1.15 + 0.48);
              const val = clamp(Math.round(POW_145_LUT[(wisp * 256 + 0.5) | 0] * 235), 0, 255);
              const o = (outRow + x) << 2;
              data[o] = val;
              data[o + 1] = val;
              data[o + 2] = val;
              data[o + 3] = 255;
            }
          }
          cursor = yEnd;
          if (onProgress) onProgress(0.2 + (cursor / size) * 0.8);
          if (deadline && getNow() >= deadline) return false;
        }
        result = { data, width: size, height: size };
        return true;
      }

      return true;
    },
    getResult() {
      return result;
    }
  };
}

export function createHeroFogFlowTextureStepper(cfg, onProgress) {
  const size = cfg.heroFogFlowSize;
  const mask = size - 1;
  const data = new Uint8Array(size * size * 4);
  const pot = new Float32Array(size * size);
  const invSize = 1 / size;
  let phase = 0;
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;
      if (phase === 0) {
        while (cursor < size) {
          const yEnd = Math.min(size, cursor + 32);
          for (let y = cursor; y < yEnd; y++) {
            const v = y * invSize;
            const row = y * size;
            for (let x = 0; x < size; x++) {
              _nIO[0] = x * invSize;
              _nIO[1] = v;
              periodicFbm2Buf(3, 4, 1609);
              pot[row + x] = _nIO[2];
            }
          }
          cursor = yEnd;
          if (onProgress) onProgress((cursor / size) * 0.8);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 1;
      }

      const curlScale = (size * 0.5) * 0.22;
      for (let y = 0; y < size; y++) {
        const y0 = (y - 1) & mask;
        const y1 = (y + 1) & mask;
        const row = y * size;
        const row0 = y0 * size;
        const row1 = y1 * size;
        for (let x = 0; x < size; x++) {
          const x0 = (x - 1) & mask;
          const x1 = (x + 1) & mask;
          const curlX = clamp((pot[row1 + x] - pot[row0 + x]) * curlScale + 0.32, -1, 1);
          const curlY = clamp(-(pot[row + x1] - pot[row + x0]) * curlScale + 0.08, -1, 1);
          const o = (row + x) << 2;
          data[o] = clamp(Math.round(128 + curlX * 115), 1, 255);
          data[o + 1] = clamp(Math.round(128 + curlY * 115), 1, 255);
          data[o + 2] = 128;
          data[o + 3] = 255;
        }
      }
      if (onProgress) onProgress(1);
      result = { data, width: size, height: size };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

// ============================================================================
// 2. Scene 1 — Background Mountains, Valley Ridge, Cracks & Trail Spline
// ============================================================================
function evalBackgroundMountainHeightBuf() {
  const u = _bgIn[0];
  const v = _bgIn[1];
  const ang = -1.24 + 2.48 * u;
  const rad = 2450 + 1100 * v;
  const x = Math.sin(ang) * rad * 1.15;
  const z = -Math.cos(ang) * rad - 820;

  _nIO[0] = ang * 3.8 + 2.1; _nIO[1] = v * 2.6; ridged2Buf(5, 1801);
  const ridge = _nIO[2];
  const macro = Math.sin(ang * 5.2 + 0.7) * 0.5 + 0.5;
  const centralDip = 1 - 0.24 * Math.exp(-ang * ang * 8.5);
  const depthEnvelope = Math.sin(Math.PI * clamp(v * 0.88 + 0.08, 0, 1));

  const y = -280 + (145 + ridge * 475 + macro * 115) * depthEnvelope * centralDip;
  const alpha = smoothstep(-275, -135, y) * smoothstep(0.0, 0.14, v);
  _bgOut[0] = x;
  _bgOut[1] = clamp(y, -280, 420);
  _bgOut[2] = z;
  _bgOut[3] = alpha;
}

function evalBackgroundMountainHeightInto(u, v) {
  _bgIn[0] = u; _bgIn[1] = v;
  evalBackgroundMountainHeightBuf();
}

export function createBackgroundMountainsGeometryStepper(_cfg, onProgress) {
  const segU = 136;
  const segV = 34;
  const cols = segU + 1;
  const rows = segV + 1;
  const count = cols * rows;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const alphas = new Float32Array(count);
  const shadowmasks = new Float32Array(count);
  const trailRatios = new Float32Array(count);
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;
      while (cursor < rows) {
        const end = Math.min(rows, cursor + 8);
        for (let iv = cursor; iv < end; iv++) {
          const v = iv / segV;
          const uvV = 1 - v;
          const rowBase = iv * cols;
          for (let iu = 0; iu < cols; iu++) {
            const u = iu / segU;
            const idx = rowBase + iu;
            evalBackgroundMountainHeightInto(u, v);
            positions[idx * 3] = _bgOut[0];
            positions[idx * 3 + 1] = _bgOut[1];
            positions[idx * 3 + 2] = _bgOut[2];
            uvs[idx * 2] = u;
            uvs[idx * 2 + 1] = uvV;
            alphas[idx] = _bgOut[3];
          }
        }
        cursor = end;
        if (onProgress) onProgress((cursor / rows) * 0.9);
        if (deadline && getNow() >= deadline) return false;
      }

      const indices = new Uint16Array(segU * segV * 6);
      let ptr = 0;
      for (let iv = 0; iv < segV; iv++) {
        const rowBase = iv * cols;
        for (let iu = 0; iu < segU; iu++) {
          const a = rowBase + iu;
          const b = a + 1;
          const c = a + cols;
          const d = c + 1;
          indices[ptr++] = a;
          indices[ptr++] = b;
          indices[ptr++] = c;
          indices[ptr++] = b;
          indices[ptr++] = d;
          indices[ptr++] = c;
        }
      }
      // Compute smooth vertex normals inside the Worker (zero Main-Thread CPU work)
      for (let t = 0; t < indices.length; t += 3) {
        const ia = indices[t] * 3;
        const ib = indices[t + 1] * 3;
        const ic = indices[t + 2] * 3;
        const e1x = positions[ib] - positions[ia];
        const e1y = positions[ib + 1] - positions[ia + 1];
        const e1z = positions[ib + 2] - positions[ia + 2];
        const e2x = positions[ic] - positions[ia];
        const e2y = positions[ic + 1] - positions[ia + 1];
        const e2z = positions[ic + 2] - positions[ia + 2];
        const cx = e1y * e2z - e1z * e2y;
        const cy = e1z * e2x - e1x * e2z;
        const cz = e1x * e2y - e1y * e2x;
        normals[ia] += cx; normals[ia + 1] += cy; normals[ia + 2] += cz;
        normals[ib] += cx; normals[ib + 1] += cy; normals[ib + 2] += cz;
        normals[ic] += cx; normals[ic + 1] += cy; normals[ic + 2] += cz;
      }
      for (let i = 0; i < count; i++) {
        const o = i * 3;
        const nx = normals[o], ny = normals[o + 1], nz = normals[o + 2];
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (len > 1e-8) {
          const inv = 1 / len;
          normals[o] = nx * inv; normals[o + 1] = ny * inv; normals[o + 2] = nz * inv;
        }
      }
      if (onProgress) onProgress(1);
      result = { positions, normals, uvs, alphas, shadowmasks, trailRatios, indices };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

export function createBackgroundMountainsTextureStepper(cfg, onProgress) {
  const w = cfg.bgMountainsTexW;
  const h = cfg.bgMountainsTexH;
  const data = new Uint8Array(w * h * 4);
  const invW = 1 / (w - 1);
  const invH = 1 / (h - 1);
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;
      while (cursor < h) {
        const pyEnd = Math.min(h, cursor + 16);
        for (let py = cursor; py < pyEnd; py++) {
          const v = py * invH;
          const row = py * w;
          for (let px = 0; px < w; px++) {
            const u = px * invW;
            _bgIn[0] = u; _bgIn[1] = v;
            evalBackgroundMountainHeightBuf();
            const alt = smoothstep(-220, 395, _bgOut[1]);
            _nIO[0] = u * 18; _nIO[1] = v * 9; ridged2Buf(3, 1907);
            const strata = _nIO[2];
            const moon = saturate(alt * 0.72 + strata * 0.45);
            const r = 8 + 120 * (moon * 0.85);
            const g = 15 + 147 * (moon * 0.88);
            const b = 34 + 184 * (moon * 0.92);
            const o = (row + px) << 2;
            data[o] = clamp((r + 0.5) | 0, 0, 255);
            data[o + 1] = clamp((g + 0.5) | 0, 0, 255);
            data[o + 2] = clamp((b + 0.5) | 0, 0, 255);
            data[o + 3] = 255;
          }
        }
        cursor = pyEnd;
        if (onProgress) onProgress(cursor / h);
        if (deadline && getNow() >= deadline) return false;
      }
      result = { data, width: w, height: h };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

function evalMassifCone(x, z, cx, cz, invRx, invRz, boost, power, arêteFactor) {
  const dx = (x - cx) * invRx;
  const dz = (z - cz) * invRz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= 1.2544) return 0;
  const cone = 1 - Math.sqrt(d2) * 0.89;
  return cone > 0 ? Math.pow(cone, power) * boost * arêteFactor : 0;
}

function evalValleyRidgeHeightBuf() {
  const x = _vrIn[0];
  const z = _vrIn[1];
  const rvX = _vrIn[2];
  const rvU = _vrIn[3];
  const dxGorge = Math.abs(x - rvX);
  const centralVistaOpen = 1 - smoothstep(-620, -410, z);
  const dxHeroVista = Math.abs(x - 25) + centralVistaOpen * 330;
  const dxFromGorgeCenter = dxGorge < dxHeroVista ? dxGorge : dxHeroVista;
  const gorgeWall = Math.pow(smoothstep(112, 290, dxFromGorgeCenter), 1.28);

  const heroPocket =
    (1 - smoothstep(140, 250, x)) *
    smoothstep(-940, -800, z) *
    (1 - smoothstep(-510, -390, z));
  const edgeSkirtX = smoothstep(1080, 880, Math.abs(x));
  const edgeSkirtZ = smoothstep(-2920, -2680, z);
  const edgeSkirt = edgeSkirtX * edgeSkirtZ;

  if (edgeSkirt <= 0) {
    _vrOut[0] = -275;
    _vrOut[1] = 0.45;
    _vrOut[2] = gorgeWall;
    _vrOut[3] = 0;
    _vrOut[4] = rvU;
    return;
  }

  if (heroPocket >= 1) {
    _vrOut[0] = clamp(mix(-275, -262, edgeSkirt), -275, 455);
    _vrOut[1] = 0.45;
    _vrOut[2] = gorgeWall;
    _vrOut[3] = 0;
    _vrOut[4] = rvU;
    return;
  }

  _nIO[0] = x * 0.013; _nIO[1] = z * 0.013; fbm2Buf(3, 2203);
  const rockDetail = _nIO[2];
  let floorY = mix(-78, -122, smoothstep(-2800, 180, z));
  if (gorgeWall < 0.999) {
    _nIO[0] = x * 0.011 + 1.4; _nIO[1] = z * 0.009; ridged2Buf(4, 2311);
    const floorRelief = (_nIO[2] - 0.45) * 28 + (rockDetail - 0.5) * 12;
    floorY += floorRelief * 0.65;
  }

  let ridgeCrest = 0.45;
  let y = floorY;

  if (gorgeWall > 0.0) {
    _nIO[0] = x * 0.0022; _nIO[1] = z * 0.0022; fbm2Buf(2, 2053);
    const warpX = _nIO[2] * 48;
    _nIO[0] = x * 0.0022 + 7.9; _nIO[1] = z * 0.0022 - 5.3; fbm2Buf(2, 2081);
    const warpZ = _nIO[2] * 48;
    _nIO[0] = (x + warpX) * 0.0042 + 3.1; _nIO[1] = (z + warpZ) * 0.0042 - 1.7; ridged2Buf(5, 2111);
    ridgeCrest = _nIO[2];

    const outerDrop = 1 - 0.34 * smoothstep(780, 1060, Math.abs(x));
    const wallHeight = (102 + ridgeCrest * 120 + rockDetail * 20) * outerDrop;
    const zSlope = mix(-14, -92, smoothstep(-2800, 200, z));
    let ridgeY = zSlope + wallHeight - 6;

    const arête = 0.72 + 0.28 * ridgeCrest;
    const m1 = evalMassifCone(x, z, 700, -700, 1 / 330, 1 / 350, 266, 1.50, arête);
    const m2 = evalMassifCone(x, z, 295, -1480, 1 / 375, 1 / 365, 308, 1.46, arête);
    const m3 = evalMassifCone(x, z, -680, -1400, 1 / 380, 1 / 410, 254, 1.48, arête);
    const m4 = evalMassifCone(x, z, -385, -2120, 1 / 355, 1 / 365, 301, 1.42, arête);
    const m5a = evalMassifCone(x, z, 520, -2265, 1 / 355, 1 / 345, 309, 1.44, arête);
    const m5b = evalMassifCone(x, z, 635, -2435, 1 / 345, 1 / 360, 298, 1.46, arête);
    let mMax = m1;
    if (m2 > mMax) mMax = m2;
    if (m3 > mMax) mMax = m3;
    if (m4 > mMax) mMax = m4;
    if (m5a > mMax) mMax = m5a;
    if (m5b > mMax) mMax = m5b;
    ridgeY += mMax;

    y = mix(floorY, ridgeY > floorY + 14 ? ridgeY : floorY + 14, gorgeWall);
  }

  y = mix(y, -262, heroPocket);
  y = mix(-275, y, edgeSkirt);

  _vrOut[0] = clamp(y, -275, 455);
  _vrOut[1] = ridgeCrest;
  _vrOut[2] = gorgeWall;
  _vrOut[3] = (1 - smoothstep(46, 175, dxGorge)) * (1 - heroPocket) * edgeSkirtZ;
  _vrOut[4] = rvU;
}

function evalValleyRidgeHeightInto(x, z, rvX, rvU) {
  _vrIn[0] = x; _vrIn[1] = z; _vrIn[2] = rvX; _vrIn[3] = rvU;
  evalValleyRidgeHeightBuf();
}

export function evalValleyRidgeHeight(x, z) {
  sampleRavineInto(z);
  evalValleyRidgeHeightInto(x, z, _rvOut[1], _rvOut[0]);
  return {
    y: _vrOut[0],
    ridgeCrest: _vrOut[1],
    gorgeWall: _vrOut[2],
    shadowmask: _vrOut[3],
    trailRatio: _vrOut[4]
  };
}

export function evalScene1CompositeY(x, z) {
  sampleRavineInto(z);
  const rvX = _rvOut[1];
  const rvU = _rvOut[0];
  evalValleyRidgeHeightInto(x, z, rvX, rvU);
  const ridgeY = _vrOut[0];
  if (z >= -1180 && z <= -90 && x >= -780 && x <= 820) {
    evalHeroMountainHeightInto(x, z, rvX, rvU);
    return _hmOut[0] > ridgeY ? _hmOut[0] : ridgeY;
  }
  return ridgeY;
}

export function createMountainRidgeGeometryStepper(cfg, onProgress) {
  const segX = cfg.mountainRidgeSegX;
  const segZ = cfg.mountainRidgeSegZ;
  const cols = segX + 1;
  const rows = segZ + 1;
  const vertCount = cols * rows;
  const minX = -1080;
  const maxX = 1080;
  const minZ = -2920;
  const maxZ = 240;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const shadowmasks = new Float32Array(vertCount);
  const trailRatios = new Float32Array(vertCount);

  let phase = 0;
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;
      if (phase === 0) {
        while (cursor < rows) {
          const end = Math.min(rows, cursor + 8);
          for (let iz = cursor; iz < end; iz++) {
            const vz = iz / segZ;
            const z = mix(minZ, maxZ, vz);
            sampleRavineInto(z);
            _vrIn[1] = z;
            _vrIn[2] = _rvOut[1];
            _vrIn[3] = _rvOut[0];
            const rowBase = iz * cols;
            const uvV = mix(0.98, 0.02, vz);
            for (let ix = 0; ix < cols; ix++) {
              const ux = ix / segX;
              const x = mix(minX, maxX, ux);
              _vrIn[0] = x;
              evalValleyRidgeHeightBuf();
              const idx = rowBase + ix;
              positions[idx * 3] = x;
              positions[idx * 3 + 1] = _vrOut[0];
              positions[idx * 3 + 2] = z;
              uvs[idx * 2] = ux;
              uvs[idx * 2 + 1] = uvV;
              shadowmasks[idx] = _vrOut[3];
              trailRatios[idx] = _vrOut[4];
            }
          }
          cursor = end;
          if (onProgress) onProgress((cursor / rows) * 0.85);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 1;
      }

      for (let iz = 0; iz < rows; iz++) {
        const iz0 = iz > 0 ? iz - 1 : 0;
        const iz1 = iz < segZ ? iz + 1 : segZ;
        const rowBase = iz * cols;
        const row0 = iz0 * cols;
        const row1 = iz1 * cols;
        for (let ix = 0; ix < cols; ix++) {
          const ix0 = ix > 0 ? ix - 1 : 0;
          const ix1 = ix < segX ? ix + 1 : segX;
          const idx = rowBase + ix;

          const xL = positions[(rowBase + ix0) * 3];
          const yL = positions[(rowBase + ix0) * 3 + 1];
          const xR = positions[(rowBase + ix1) * 3];
          const yR = positions[(rowBase + ix1) * 3 + 1];
          const zU = positions[(row0 + ix) * 3 + 2];
          const yU = positions[(row0 + ix) * 3 + 1];
          const zD = positions[(row1 + ix) * 3 + 2];
          const yD = positions[(row1 + ix) * 3 + 1];

          const nx = -(yR - yL) / (xR - xL || 1);
          const nz = -(yD - yU) / (zD - zU || 1);
          const inv = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
          normals[idx * 3] = nx * inv;
          normals[idx * 3 + 1] = inv;
          normals[idx * 3 + 2] = nz * inv;
        }
      }

      const IndexArray = vertCount > 65535 ? Uint32Array : Uint16Array;
      const indices = new IndexArray(segX * segZ * 6);
      let ptr = 0;
      for (let iz = 0; iz < segZ; iz++) {
        const rowBase = iz * cols;
        for (let ix = 0; ix < segX; ix++) {
          const a = rowBase + ix;
          const b = a + 1;
          const c = a + cols;
          const d = c + 1;
          indices[ptr++] = a;
          indices[ptr++] = c;
          indices[ptr++] = b;
          indices[ptr++] = b;
          indices[ptr++] = c;
          indices[ptr++] = d;
        }
      }

      if (onProgress) onProgress(1);
      result = { positions, normals, uvs, shadowmasks, trailRatios, indices };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

// Row kernels extracted at module scope so V8 TurboFan optimizes MountainRidge without OSR deopts
function mrCoarseRow(gy, coarseW, minX, spanX, minZ, spanZ, invCW, invCH, coarseY, coarseCrest, coarseWall) {
  const shaderV = 1 - gy * invCH;
  const vz = saturate((0.98 - shaderV) / 0.96);
  const z = minZ + spanZ * vz;
  sampleRavineInto(z);
  _vrIn[1] = z;
  _vrIn[2] = _rvOut[1];
  _vrIn[3] = _rvOut[0];
  const rowOff = gy * coarseW;
  for (let gx = 0; gx < coarseW; gx++) {
    _vrIn[0] = minX + spanX * (gx * invCW);
    evalValleyRidgeHeightBuf();
    const ci = rowOff + gx;
    coarseY[ci] = _vrOut[0];
    coarseCrest[ci] = _vrOut[1];
    coarseWall[ci] = _vrOut[2];
  }
}

function mrStrataRow(py, w, coarseW, coarseH, minX, spanX, minZ, spanZ, invW, invH, scaleX, scaleY, coarseY, coarseCrest, coarseWall, heights, crests, walls, stratas) {
  const shaderV = 1 - py * invH;
  const vz = saturate((0.98 - shaderV) / 0.96);
  const z = minZ + spanZ * vz;
  const zStrataBase = z * 0.028;

  const fy = py * scaleY;
  const gy0 = fy | 0;
  const gy1 = gy0 + 1 < coarseH ? gy0 + 1 : gy0;
  const ty = fy - gy0;
  const row0 = gy0 * coarseW;
  const row1 = gy1 * coarseW;
  const outRow = py * w;

  for (let px = 0; px < w; px++) {
    const fx = px * scaleX;
    const gx0 = fx | 0;
    const gx1 = gx0 + 1 < coarseW ? gx0 + 1 : gx0;
    const tx = fx - gx0;

    const i00 = row0 + gx0;
    const i10 = row0 + gx1;
    const i01 = row1 + gx0;
    const i11 = row1 + gx1;

    const y0 = coarseY[i00] + (coarseY[i10] - coarseY[i00]) * tx;
    const y1 = coarseY[i01] + (coarseY[i11] - coarseY[i01]) * tx;
    const sy = y0 + (y1 - y0) * ty;

    const c0 = coarseCrest[i00] + (coarseCrest[i10] - coarseCrest[i00]) * tx;
    const c1 = coarseCrest[i01] + (coarseCrest[i11] - coarseCrest[i01]) * tx;
    const sCrest = c0 + (c1 - c0) * ty;

    const w0 = coarseWall[i00] + (coarseWall[i10] - coarseWall[i00]) * tx;
    const w1 = coarseWall[i01] + (coarseWall[i11] - coarseWall[i01]) * tx;
    const sWall = w0 + (w1 - w0) * ty;

    const x = minX + spanX * (px * invW);
    _nIO[0] = x * 0.028;
    _nIO[1] = zStrataBase + sy * 0.016;
    ridged2Buf(3, 3313);
    const strata = _nIO[2];
    const idx = outRow + px;
    heights[idx] = sy + (strata - 0.45) * 3.8;
    crests[idx] = sCrest * 0.65 + strata * 0.35;
    walls[idx] = sWall;
    stratas[idx] = strata;
  }
}

function mrShadeRow(py, w, h, stepZ, invStepX1, invStepX2, heights, crests, walls, stratas, data) {
  const py0 = py > 0 ? py - 1 : 0;
  const py1 = py + 1 < h ? py + 1 : h - 1;
  const rowOff = py * w;
  const rowUp = py0 * w;
  const rowDn = py1 * w;
  const invZSpan = 1 / ((py1 - py0) * stepZ || stepZ);

  for (let px = 0; px < w; px++) {
    const px0 = px > 0 ? px - 1 : 0;
    const px1 = px + 1 < w ? px + 1 : w - 1;
    const idx = rowOff + px;
    const y = heights[idx];
    const wall = walls[idx];
    const strata = stratas[idx];

    const dx = (heights[rowOff + px1] - heights[rowOff + px0]) * (px1 - px0 === 2 ? invStepX2 : invStepX1);
    const dz = (heights[rowDn + px] - heights[rowUp + px]) * invZSpan;
    const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
    const nx = -dx * inv;
    const ny = inv;
    const nz = -dz * inv;

    const ndl = saturate(nx * 0.55 + ny * 0.68 + nz * 0.48);
    const ndlBack = saturate(-nx * 0.32 + ny * 0.72 - nz * 0.61) * 0.50;
    const ndlWest = saturate(-nx * 0.66 + ny * 0.50 + nz * 0.56) * 0.46;
    const effNdl = ndl > ndlBack ? (ndl > ndlWest ? ndl : ndlWest) : (ndlBack > ndlWest ? ndlBack : ndlWest);
    const rimWest = saturate(-nx * 0.58 + ny * 0.34);
    const slope = 1 - ny;
    const alt = smoothstep(-210, 410, y);
    const crest = saturate((crests[idx] - 0.38) * 2.1);

    const wallT = (alt * 0.6 + rimWest * 0.4) * wall;
    let r = 6 + 18 * wallT;
    let g = 11 + 31 * wallT;
    let b = 22 + 56 * ((alt * 0.65 + rimWest * 0.35) * wall);

    if (wall > 0.001) {
      const effIdx = (effNdl * 256 + 0.5) | 0;
      const moonRock = saturate(POW_12_LUT[effIdx] * (0.58 + 0.56 * crest) * wall);
      r += (124 - r) * moonRock;
      g += (160 - g) * moonRock;
      b += (214 - b) * moonRock;

      if (y > 105) {
        const snowMask =
          wall *
          saturate(
            smoothstep(105, 275, y) * smoothstep(0.60, 0.16, slope) +
            crest * smoothstep(125, 330, y) * 0.58
          );
        if (snowMask > 0.001) {
          const snowLight = saturate(snowMask * (0.36 + 0.72 * POW_09_LUT[effIdx]));
          r += (206 - r) * snowLight;
          g += (229 - g) * snowLight;
          b += (255 - b) * snowLight;
        }
      }
    }

    const gorgeFloor = 1 - wall;
    if (gorgeFloor > 0.001) {
      const lunarFacet = effNdl * strata * 20;
      const gfMix = gorgeFloor * 0.72;
      r += (5 + strata * 3.0 + lunarFacet * 0.32 - r) * gfMix;
      g += (9 + strata * 4.8 + lunarFacet * 0.44 - g) * gfMix;
      b += (16 + strata * 7.0 + lunarFacet * 0.46 - b) * gfMix;
    }

    const o = idx << 2;
    const cr = (r + 0.5) | 0;
    const cg = (g + 0.5) | 0;
    const cb = (b + 0.5) | 0;
    data[o] = cr < 0 ? 0 : cr > 255 ? 255 : cr;
    data[o + 1] = cg < 0 ? 0 : cg > 255 ? 255 : cg;
    data[o + 2] = cb < 0 ? 0 : cb > 255 ? 255 : cb;
    data[o + 3] = 255;
  }
}

export function createMountainRidgeTextureStepper(cfg, onProgress) {
  const w = cfg.mountainRidgeTexW;
  const h = cfg.mountainRidgeTexH;
  const coarseW = cfg.mountainRidgeCoarseW;
  const coarseH = cfg.mountainRidgeCoarseH;
  const total = w * h;
  const data = new Uint8Array(total * 4);
  const minX = -1080;
  const maxX = 1080;
  const minZ = -2920;
  const maxZ = 240;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const stepX = spanX / (w - 1);
  const stepZ = spanZ / (0.96 * (h - 1));

  const coarseY = new Float32Array(coarseW * coarseH);
  const coarseCrest = new Float32Array(coarseW * coarseH);
  const coarseWall = new Float32Array(coarseW * coarseH);

  const heights = new Float32Array(total);
  const crests = new Float32Array(total);
  const walls = new Float32Array(total);
  const stratas = new Float32Array(total);

  let phase = 0;
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        const invCW = 1 / (coarseW - 1);
        const invCH = 1 / (coarseH - 1);
        while (cursor < coarseH) {
          const gyEnd = Math.min(coarseH, cursor + 8);
          for (let gy = cursor; gy < gyEnd; gy++) {
            mrCoarseRow(gy, coarseW, minX, spanX, minZ, spanZ, invCW, invCH, coarseY, coarseCrest, coarseWall);
          }
          cursor = gyEnd;
          if (onProgress) onProgress((cursor / coarseH) * 0.42);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 1;
        cursor = 0;
      }

      if (phase === 1) {
        const invW = 1 / (w - 1);
        const invH = 1 / (h - 1);
        const scaleX = (coarseW - 1) * invW;
        const scaleY = (coarseH - 1) * invH;
        while (cursor < h) {
          const pyEnd = Math.min(h, cursor + 16);
          for (let py = cursor; py < pyEnd; py++) {
            mrStrataRow(py, w, coarseW, coarseH, minX, spanX, minZ, spanZ, invW, invH, scaleX, scaleY, coarseY, coarseCrest, coarseWall, heights, crests, walls, stratas);
          }
          cursor = pyEnd;
          if (onProgress) onProgress(0.42 + (cursor / h) * 0.38);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 2;
        cursor = 0;
      }

      if (phase === 2) {
        const invStepX1 = 1 / stepX;
        const invStepX2 = 1 / (2 * stepX);
        while (cursor < h) {
          const pyEnd = Math.min(h, cursor + 32);
          for (let py = cursor; py < pyEnd; py++) {
            mrShadeRow(py, w, h, stepZ, invStepX1, invStepX2, heights, crests, walls, stratas, data);
          }
          cursor = pyEnd;
          if (onProgress) onProgress(0.8 + (cursor / h) * 0.2);
          if (deadline && getNow() >= deadline) return false;
        }
        result = { data, width: w, height: h };
        return true;
      }

      return true;
    },
    getResult() {
      return result;
    }
  };
}

export function createCracksGeometryStepper(_cfg, onProgress) {
  const positions = [];
  const ops = [];
  const normals = [];
  const uvs = [];
  const sides = [];
  const dists = [];
  const curveus = [];
  const cds = [];
  const shadowmasks = [];
  const trailRatios = [];
  const indices = [];
  let vCount = 0;

  const profileOffsets = [-1.0, -0.64, -0.34, 0.0, 0.34, 0.64, 1.0];
  const profileCds = [1.0, 0.84, 0.34, 0.0, 0.34, 0.84, 1.0];
  const profileDepths = [2.2, 5.8, 3.4, 3.1, 3.4, 5.8, 2.2];
  const profileClosedDepths = [1.2, 1.4, 1.25, 1.2, 1.25, 1.4, 1.2];
  const cols = profileOffsets.length;

  function addFissurePath(pts, curveuStart, curveuEnd, maxHalfWidth, seed, isBranch = false) {
    const rand = mulberry32(seed);
    const baseVert = vCount;

    for (let i = 0; i < pts.length; i++) {
      const t = i / (pts.length - 1);
      const cu = clamp(mix(curveuStart, curveuEnd, t), 0, 0.995);
      const p = pts[i];
      const pPrev = pts[i > 0 ? i - 1 : 0];
      const pNext = pts[i + 1 < pts.length ? i + 1 : pts.length - 1];
      const tx = pNext[0] - pPrev[0];
      const tz = pNext[2] - pPrev[2];
      const tLen = Math.sqrt(tx * tx + tz * tz) || 1;
      const lx = -tz / tLen;
      const lz = tx / tLen;

      const tipTaper = isBranch
        ? mix(0.88, 1.0, smoothstep(0.0, 0.14, t)) * Math.pow(clamp(1.0 - t * 0.96, 0.04, 1.0), 0.56)
        : Math.sin(Math.PI * clamp(t, 0.02, 0.98));
      const jag = 0.55 + 0.90 * ridged2(p[0] * 0.062, p[2] * 0.062, 3, seed);
      const halfW = maxHalfWidth * Math.pow(tipTaper, 0.62) * jag;
      const jitter = (rand() - 0.5) * halfW * 0.28;

      const rvU = sampleRavineProgressByZ(p[2]);

      for (let c = 0; c < cols; c++) {
        const sOff = profileOffsets[c];
        const openX = p[0] + lx * (sOff * halfW + jitter);
        const openZ = p[2] + lz * (sOff * halfW + jitter);
        const localSurfaceY = evalScene1CompositeY(openX, openZ) + 0.45;
        const openY = localSurfaceY + profileDepths[c] * (0.55 + 0.45 * tipTaper);

        const closedSpread = sOff * 0.18;
        const closedX = p[0] + lx * (closedSpread + jitter * 0.35);
        const closedZ = p[2] + lz * (closedSpread + jitter * 0.35);
        const closedSurfaceY = evalScene1CompositeY(closedX, closedZ) + 0.45;
        const closedY = closedSurfaceY + profileClosedDepths[c];

        const uTex = clamp((openX + 1080) / 2160, 0.02, 0.98);
        const vTex = mix(0.98, 0.02, saturate((openZ + 2920) / 3160));

        let nx = 0;
        let ny = 1.0;
        let nz = 0;
        if (c === 2 || c === 4) {
          const wallSign = Math.sign(sOff);
          nx = -wallSign * lx * 0.85;
          ny = 0.52;
          nz = -wallSign * lz * 0.85;
        } else if (c !== 3) {
          nx = -sOff * lx * 0.52;
          ny = 0.82;
          nz = -sOff * lz * 0.52;
        }
        const invN = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);

        positions.push(openX, openY, openZ);
        ops.push(closedX, closedY, closedZ);
        normals.push(nx * invN, ny * invN, nz * invN);
        uvs.push(uTex, vTex);
        sides.push(Math.sign(sOff));
        dists.push(Math.abs(sOff));
        curveus.push(cu);
        cds.push(profileCds[c]);
        shadowmasks.push(1.0);
        trailRatios.push(rvU);
        vCount++;
      }
    }

    for (let i = 0; i < pts.length - 1; i++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = baseVert + i * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }
  }

  const mainCount = 320;
  const mainPts = [];
  const companionPts = [];
  const primaryTributaries = [];
  const branchRand = mulberry32(4309);
  const subRand = mulberry32(5717);

  let phase = 0; // 0: main+comp, 1: 44 primary branches, 2: 32 sub-branches, 3: pack
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        while (cursor < mainCount) {
          const end = Math.min(mainCount, cursor + 32);
          for (let i = cursor; i < end; i++) {
            const u = i / (mainCount - 1);
            const z = mix(65, -2680, u);
            sampleRavineInto(z);
            const rvX = _rvOut[1];
            const meanderMain =
              Math.sin(z * 0.0085 + 0.6) * 14.0 +
              noise2D(z * 0.036, 3.7, 4101) * 13.5 +
              (ridged2(z * 0.085, 1.3, 2, 4127) - 0.5) * 9.0;
            const meanderComp =
              -Math.sin(z * 0.0092 - 0.9) * 16.0 +
              noise2D(z * 0.038, -6.3, 4159) * 12.5;
            const xMain = rvX + 4 + meanderMain;
            const xComp = rvX - 24 + meanderComp;
            mainPts.push([xMain, evalScene1CompositeY(xMain, z) + 0.45, z]);
            companionPts.push([xComp, evalScene1CompositeY(xComp, z) + 0.45, z]);
          }
          cursor = end;
          if (onProgress) onProgress((cursor / mainCount) * 0.2);
          if (deadline && getNow() >= deadline) return false;
        }
        addFissurePath(mainPts, 0.0, 0.975, 11.5, 4201, false);
        addFissurePath(companionPts, 0.012, 0.982, 8.2, 4253, false);
        phase = 1;
        cursor = 0;
        if (onProgress) onProgress(0.45);
        if (deadline && getNow() >= deadline) return false;
      }

      if (phase === 1) {
        while (cursor < 44) {
          const b = cursor++;
          const isRight = b % 2 === 1;
          const dirSide = isRight ? 1 : -1;
          const useMain = b % 3 !== 2;
          const sourcePts = useMain ? mainPts : companionPts;
          const u0 = clamp(0.025 + (b / 44) * 0.91 + (branchRand() - 0.5) * 0.018, 0.02, 0.95);
          const idx0 = clamp(Math.floor(u0 * (mainCount - 1)), 2, mainCount - 4);
          const startPt = sourcePts[idx0];
          const prevPt = sourcePts[idx0 - 1];
          const nextPt = sourcePts[idx0 + 1];

          let ftx = nextPt[0] - prevPt[0];
          let ftz = nextPt[2] - prevPt[2];
          const fLen = Math.sqrt(ftx * ftx + ftz * ftz) || 1;
          ftx /= fLen;
          ftz /= fLen;

          const angleDeg = 28 + branchRand() * 24;
          const angleRad = dirSide * angleDeg * (Math.PI / 180);
          let dirX = ftx * Math.cos(angleRad) - ftz * Math.sin(angleRad);
          let dirZ = ftx * Math.sin(angleRad) + ftz * Math.cos(angleRad);

          const totalLen = 85 + branchRand() * 105;
          const segs = 18;
          const stepLen = totalLen / (segs - 1);
          const bPts = [];
          let bx = startPt[0];
          let bz = startPt[2];
          for (let s = 0; s < segs; s++) {
            if (s > 0) {
              const kink = (branchRand() - 0.46) * 0.42;
              const cosK = Math.cos(kink);
              const sinK = Math.sin(kink);
              const ndx = dirX * cosK - dirZ * sinK;
              const ndz = dirX * sinK + dirZ * cosK;
              dirX = mix(dirX, ndx, 0.65);
              dirZ = mix(dirZ, ndz, 0.65);
              const dNorm = Math.sqrt(dirX * dirX + dirZ * dirZ) || 1;
              dirX /= dNorm;
              dirZ /= dNorm;
              bx += dirX * stepLen;
              bz += dirZ * stepLen;
            }
            bPts.push([bx, evalScene1CompositeY(bx, bz) + 0.45, bz]);
          }
          const tribHalfW = 5.4 + branchRand() * 3.0;
          const uEnd = Math.min(0.992, u0 + (totalLen / 3150) * 1.35 + 0.032);
          addFissurePath(bPts, u0, uEnd, tribHalfW, 4400 + b * 31, true);
          primaryTributaries.push({ pts: bPts, uStart: u0, uEnd, dirSide });

          if (onProgress) onProgress(0.45 + (cursor / 44) * 0.35);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 2;
        cursor = 0;
      }

      if (phase === 2) {
        while (cursor < 32) {
          const s = cursor++;
          const parent = primaryTributaries[(s * 7 + 3) % primaryTributaries.length];
          const pPts = parent.pts;
          const tFork = 0.26 + subRand() * 0.46;
          const idxFork = clamp(Math.floor(tFork * (pPts.length - 1)), 2, pPts.length - 3);
          const forkPt = pPts[idxFork];
          const pPrev = pPts[idxFork - 1];
          const pNext = pPts[idxFork + 1];

          let ptx = pNext[0] - pPrev[0];
          let ptz = pNext[2] - pPrev[2];
          const pLen = Math.sqrt(ptx * ptx + ptz * ptz) || 1;
          ptx /= pLen;
          ptz /= pLen;

          const forkSide = subRand() > 0.35 ? parent.dirSide : -parent.dirSide;
          const forkAngle = forkSide * (24 + subRand() * 28) * (Math.PI / 180);
          let sdx = ptx * Math.cos(forkAngle) - ptz * Math.sin(forkAngle);
          let sdz = ptx * Math.sin(forkAngle) + ptz * Math.cos(forkAngle);

          const subLen = 36 + subRand() * 44;
          const subSegs = 10;
          const subStep = subLen / (subSegs - 1);
          const sPts = [];
          let sx = forkPt[0];
          let sz = forkPt[2];
          for (let k = 0; k < subSegs; k++) {
            if (k > 0) {
              const kink = (subRand() - 0.5) * 0.46;
              const cosK = Math.cos(kink);
              const sinK = Math.sin(kink);
              const nxDir = sdx * cosK - sdz * sinK;
              const nzDir = sdx * sinK + sdz * cosK;
              const dNorm = Math.sqrt(nxDir * nxDir + nzDir * nzDir) || 1;
              sdx = nxDir / dNorm;
              sdz = nzDir / dNorm;
              sx += sdx * subStep;
              sz += sdz * subStep;
            }
            sPts.push([sx, evalScene1CompositeY(sx, sz) + 0.45, sz]);
          }
          const subHalfW = 3.0 + subRand() * 1.8;
          const uSubStart = mix(parent.uStart, parent.uEnd, tFork);
          const uSubEnd = Math.min(0.995, uSubStart + (subLen / 3150) * 1.45 + 0.024);
          addFissurePath(sPts, uSubStart, uSubEnd, subHalfW, 6100 + s * 37, true);

          if (onProgress) onProgress(0.8 + (cursor / 32) * 0.18);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 3;
      }

      const CracksIndexArray = vCount > 65535 ? Uint32Array : Uint16Array;
      result = {
        positions: new Float32Array(positions),
        ops: new Float32Array(ops),
        normals: new Float32Array(normals),
        uvs: new Float32Array(uvs),
        sides: new Float32Array(sides),
        dists: new Float32Array(dists),
        curveus: new Float32Array(curveus),
        cds: new Float32Array(cds),
        shadowmasks: new Float32Array(shadowmasks),
        trailRatios: new Float32Array(trailRatios),
        indices: new CracksIndexArray(indices)
      };
      if (onProgress) onProgress(1);
      return true;
    },
    getResult() {
      return result;
    }
  };
}

export function createTrailSplineGeometryStepper(_cfg, onProgress) {
  let result = null;
  return {
    step() {
      if (result) return true;
      const count = 256;
      const positions = new Float32Array(count * 3);
      const curveus = new Float32Array(count);
      const orients = new Float32Array(count * 4);
      const tangents = new Float64Array(count * 3);
      const pt = [0, 0, 0];
      const p1 = [0, 0, 0];
      const p2 = [0, 0, 0];
      const delta = 0.0001;

      for (let i = 0; i < count; i++) {
        const u = i / (count - 1);
        evalRavineCurvePointInto(u, pt);
        const surfaceY = evalScene1CompositeY(pt[0], pt[2]);
        positions[i * 3] = pt[0];
        positions[i * 3 + 1] = Math.max(pt[1], surfaceY + 28);
        positions[i * 3 + 2] = pt[2];
        curveus[i] = u;

        const t1 = Math.max(0, u - delta);
        const t2 = Math.min(1, u + delta);
        evalRavineCurvePointInto(t1, p1);
        evalRavineCurvePointInto(t2, p2);
        let tx = p2[0] - p1[0];
        let ty = p2[1] - p1[1];
        let tz = p2[2] - p1[2];
        const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
        tangents[i * 3] = tx / tLen;
        tangents[i * 3 + 1] = ty / tLen;
        tangents[i * 3 + 2] = tz / tLen;
      }

      let nx = 0, ny = 1, nz = 0;
      const t0x = tangents[0], t0y = tangents[1], t0z = tangents[2];
      if (Math.abs(t0x * nx + t0y * ny + t0z * nz) > 0.95) {
        nx = 1; ny = 0; nz = 0;
      }
      let bx = t0y * nz - t0z * ny;
      let by = t0z * nx - t0x * nz;
      let bz = t0x * ny - t0y * nx;
      let bLen = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
      bx /= bLen; by /= bLen; bz /= bLen;

      nx = by * t0z - bz * t0y;
      ny = bz * t0x - bx * t0z;
      nz = bx * t0y - by * t0x;
      let nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nLen; ny /= nLen; nz /= nLen;

      const stepQ = [0, 0, 0, 1];
      const tmpV = [0, 0, 0];
      const frameQ = [0, 0, 0, 1];
      const prevQ = [0, 0, 0, 1];

      for (let i = 0; i < count; i++) {
        const tx = tangents[i * 3];
        const ty = tangents[i * 3 + 1];
        const tz = tangents[i * 3 + 2];

        if (i > 0) {
          const ptx = tangents[(i - 1) * 3];
          const pty = tangents[(i - 1) * 3 + 1];
          const ptz = tangents[(i - 1) * 3 + 2];
          const ax = pty * tz - ptz * ty;
          const ay = ptz * tx - ptx * tz;
          const az = ptx * ty - pty * tx;
          const sinA = Math.sqrt(ax * ax + ay * ay + az * az);
          if (sinA > 1e-6) {
            const invS = 1 / sinA;
            const dotVal = clamp(ptx * tx + pty * ty + ptz * tz, -1, 1);
            const angle = Math.atan2(sinA, dotVal);
            quatSetFromAxisAngle(stepQ, ax * invS, ay * invS, az * invS, angle);
            quatApplyToVec3(tmpV, nx, ny, nz, stepQ);
            nLen = Math.sqrt(tmpV[0] * tmpV[0] + tmpV[1] * tmpV[1] + tmpV[2] * tmpV[2]) || 1;
            nx = tmpV[0] / nLen; ny = tmpV[1] / nLen; nz = tmpV[2] / nLen;
          }
          bx = ty * nz - tz * ny;
          by = tz * nx - tx * nz;
          bz = tx * ny - ty * nx;
          bLen = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
          bx /= bLen; by /= bLen; bz /= bLen;

          nx = by * tz - bz * ty;
          ny = bz * tx - bx * tz;
          nz = bx * ty - by * tx;
          nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
          nx /= nLen; ny /= nLen; nz /= nLen;
        }

        quatSetFromBasis(frameQ, bx, by, bz, nx, ny, nz, tx, ty, tz);
        if (i > 0 && prevQ[0] * frameQ[0] + prevQ[1] * frameQ[1] + prevQ[2] * frameQ[2] + prevQ[3] * frameQ[3] < 0) {
          frameQ[0] = -frameQ[0]; frameQ[1] = -frameQ[1]; frameQ[2] = -frameQ[2]; frameQ[3] = -frameQ[3];
        }
        prevQ[0] = frameQ[0]; prevQ[1] = frameQ[1]; prevQ[2] = frameQ[2]; prevQ[3] = frameQ[3];

        orients[i * 4] = frameQ[0];
        orients[i * 4 + 1] = frameQ[1];
        orients[i * 4 + 2] = frameQ[2];
        orients[i * 4 + 3] = frameQ[3];
      }

      if (onProgress) onProgress(1);
      result = { positions, curveus, orients };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

// ============================================================================
// Spiritual Astral Guardian Bird (21-Bone Rig + 158-Frame FK + 240-Frame Path + Texture)
// ============================================================================
export function createBirdAssetsStepper(cfg, onProgress) {
  const BONE_COUNT = 21;
  const FRAME_COUNT = 158;
  const PATH_FRAMES = 240;
  const texSize = cfg.birdTexSize;

  let phase = 0; // 0: mesh, 1: FK + path, 2: texture (chunked)
  let texCursor = 0;
  let meshData = null;
  let posTexData = null;
  let orientTexData = null;
  let pathPositionArray = null;
  let pathOrientArray = null;
  const texBytes = new Uint8Array(texSize * texSize * 4);
  let result = null;

  const parents = [
    -1, 0, 1, 0, 3,
    1, 5, 6, 7, 8, 9, 10, 11,
    1, 13, 14, 15, 16, 17, 18, 19
  ];
  const wingSpanSegs = [0.54, 0.86, 0.98, 1.04, 1.02, 0.96, 0.90, 0.84];
  const pivots = new Array(BONE_COUNT);
  pivots[0] = [0, 0.02, 0.20];
  pivots[1] = [0, 0.14, -0.76];
  pivots[2] = [0, 0.38, -1.72];
  pivots[3] = [0, -0.02, 1.28];
  pivots[4] = [0, -0.06, 2.38];
  let lxPivot = 0;
  let rxPivot = 0;
  for (let w = 0; w < 8; w++) {
    lxPivot -= wingSpanSegs[w];
    rxPivot += wingSpanSegs[w];
    const sweepZ = -0.56 + Math.pow(w / 7, 1.55) * 1.15;
    const archY = 0.20 + Math.sin((w / 7) * Math.PI) * 0.22;
    pivots[5 + w] = [lxPivot, archY, sweepZ];
    pivots[13 + w] = [rxPivot, archY, sweepZ];
  }

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        const positions = [];
        const normals = [];
        const uvs = [];
        const boneIndices = [];
        const boneWeights = [];
        const cds = [];
        const spiritMetas = [];
        const indices = [];
        let vPtr = 0;

        function pushVert(px, py, pz, nx, ny, nz, u, v, b0, b1, w0, ao, metaType, metaAlong, metaEdge) {
          const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          positions.push(px, py, pz);
          normals.push(nx * inv, ny * inv, nz * inv);
          uvs.push(clamp(u, 0.002, 0.998), clamp(v, 0.002, 0.998));
          boneIndices.push(b0, b1);
          const ww0 = clamp(w0, 0, 1);
          boneWeights.push(ww0, 1 - ww0);
          cds.push(clamp(ao, 0.12, 1.0));
          spiritMetas.push(metaType, clamp(metaAlong, 0, 1), clamp(metaEdge, 0, 1));
          return vPtr++;
        }

        function pushTriChecked(i0, i1, i2) {
          const p0x = positions[i0 * 3], p0y = positions[i0 * 3 + 1], p0z = positions[i0 * 3 + 2];
          const e1x = positions[i1 * 3] - p0x, e1y = positions[i1 * 3 + 1] - p0y, e1z = positions[i1 * 3 + 2] - p0z;
          const e2x = positions[i2 * 3] - p0x, e2y = positions[i2 * 3 + 1] - p0y, e2z = positions[i2 * 3 + 2] - p0z;
          const cx = e1y * e2z - e1z * e2y;
          const cy = e1z * e2x - e1x * e2z;
          const cz = e1x * e2y - e1y * e2x;
          const anx = normals[i0 * 3] + normals[i1 * 3] + normals[i2 * 3];
          const any = normals[i0 * 3 + 1] + normals[i1 * 3 + 1] + normals[i2 * 3 + 1];
          const anz = normals[i0 * 3 + 2] + normals[i1 * 3 + 2] + normals[i2 * 3 + 2];
          if (cx * anx + cy * any + cz * anz < 0) {
            indices.push(i0, i2, i1);
          } else {
            indices.push(i0, i1, i2);
          }
        }

        function pushQuadChecked(a, b, c, d) {
          pushTriChecked(a, b, c);
          pushTriChecked(b, d, c);
        }

        const _wingSkinOut = { b0: 0, b1: 0, w0: 1 };
        function evalWingSkin(px, sideSign) {
          const firstBone = sideSign < 0 ? 5 : 13;
          const xAbs = px < 0 ? -px : px;
          if (xAbs <= 0.56) {
            const t = saturate((xAbs - 0.24) * 3.125);
            _wingSkinOut.b0 = 1;
            _wingSkinOut.b1 = firstBone;
            _wingSkinOut.w0 = 1 - t * 0.65;
            return _wingSkinOut;
          }
          const s = clamp((xAbs - 0.54) / 6.65, 0, 1);
          const boneFloat = clamp(s * 7.25, 0, 7);
          const idx0 = boneFloat >= 7 ? 7 : boneFloat | 0;
          const idx1 = idx0 < 7 ? idx0 + 1 : 7;
          _wingSkinOut.b0 = firstBone + idx0;
          _wingSkinOut.b1 = firstBone + idx1;
          _wingSkinOut.w0 = 1 - (boneFloat - idx0);
          return _wingSkinOut;
        }

        const _latCoords = new Float64Array(6);
        const _upCoords = new Float64Array(6);
        const _nLatW = new Float64Array([-0.92, -0.05, 0.20, 0.92, 0.16, -0.05]);
        const _nUpW = new Float64Array([0.28, 0.98, 0.95, 0.18, -0.96, -0.98]);
        const _metaEdges = new Float64Array([0.72, 1.0, 0.06, 0.76, 0.06, 0.90]);
        const _aoMods = new Float64Array([0.92, 1.0, 0.95, 0.88, 0.68, 0.76]);

        function addSculptedFeather(opts) {
          const {
            rx, ry, rz,
            dx, dy, dz,
            ux, uy, uz,
            length,
            wLead,
            wTrail,
            thickness = 0.042,
            archDrop = 0.12,
            curveSweep = 0.0,
            rollAngle = 0.0,
            emarginate = 0.0,
            rings = 6,
            metaType = 1.0,
            aoBase = 0.72,
            uvRegion = 'wing',
            skinFn
          } = opts;

          const dLen = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
          const fx = dx / dLen, fy = dy / dLen, fz = dz / dLen;
          let latX = uy * fz - uz * fy;
          let latY = uz * fx - ux * fz;
          let latZ = ux * fy - uy * fx;
          let latSq = latX * latX + latY * latY + latZ * latZ;
          if (latSq < 1e-6) {
            latX = 1; latY = 0; latZ = 0; latSq = 1;
          }
          const invLat = 1 / Math.sqrt(latSq);
          latX *= invLat; latY *= invLat; latZ *= invLat;

          let upX = fy * latZ - fz * latY;
          let upY = fz * latX - fx * latZ;
          let upZ = fx * latY - fy * latX;
          let invUp = 1 / (Math.sqrt(upX * upX + upY * upY + upZ * upZ) || 1);
          upX *= invUp; upY *= invUp; upZ *= invUp;

          if (Math.abs(rollAngle) > 1e-4) {
            const cR = Math.cos(rollAngle);
            const sR = Math.sin(rollAngle);
            const nLx = latX * cR + upX * sR;
            const nLy = latY * cR + upY * sR;
            const nLz = latZ * cR + upZ * sR;
            const invNL = 1 / (Math.sqrt(nLx * nLx + nLy * nLy + nLz * nLz) || 1);
            latX = nLx * invNL; latY = nLy * invNL; latZ = nLz * invNL;
            upX = fy * latZ - fz * latY;
            upY = fz * latX - fx * latZ;
            upZ = fx * latY - fy * latX;
            invUp = 1 / (Math.sqrt(upX * upX + upY * upY + upZ * upZ) || 1);
            upX *= invUp; upY *= invUp; upZ *= invUp;
          }

          const ringVerts = 6;
          const isWingUv = uvRegion === 'wing';
          const skRoot = skinFn(rx, ry, rz, 0);
          const rootIdx = pushVert(
            rx, ry, rz,
            -fx * 0.7 + upX * 0.7, -fy * 0.7 + upY * 0.7, -fz * 0.7 + upZ * 0.7,
            isWingUv ? 0.56 : 0.14, 0.04,
            skRoot.b0, skRoot.b1, skRoot.w0,
            aoBase * 0.58, metaType, 0.0, 1.0
          );

          const ringBaseIdx = vPtr;
          const innerRings = rings - 1;
          for (let ir = 1; ir <= innerRings; ir++) {
            const t = ir / rings;
            const rootGrow = smoothstep(0.0, 0.12, t);
            const distalT = t > 0.58 ? (t - 0.58) / 0.42 : 0;
            const tipNarrow = Math.pow(clamp(1.0 - Math.pow(distalT, 1.85), 0.04, 1.0), 0.52);
            const slotNotch = emarginate > 0 ? 1.0 - emarginate * smoothstep(0.52, 0.68, t) : 1.0;
            const widthEnv = (0.34 + 0.66 * rootGrow) * tipNarrow * slotNotch;

            const curLead = wLead * widthEnv;
            const curTrail = wTrail * widthEnv;
            const curThick = thickness * (1.0 - 0.72 * t);
            const bendUp = -archDrop * t * t + Math.sin(t * Math.PI) * archDrop * 0.30;
            const bendLat = curveSweep * t * t;

            const cx = rx + fx * (length * t) + upX * bendUp + latX * bendLat;
            const cy = ry + fy * (length * t) + upY * bendUp + latY * bendLat;
            const cz = rz + fz * (length * t) + upZ * bendUp + latZ * bendLat;

            _latCoords[0] = -curLead;
            _latCoords[1] = 0.0;
            _latCoords[2] = curTrail * 0.56;
            _latCoords[3] = curTrail;
            _latCoords[4] = curTrail * 0.52;
            _latCoords[5] = 0.0;

            _upCoords[0] = 0.0;
            _upCoords[1] = curThick;
            _upCoords[2] = curThick * 0.46;
            _upCoords[3] = -curThick * 0.16;
            _upCoords[4] = -curThick * 0.24;
            _upCoords[5] = -curThick * 0.58;

            const aoT = aoBase * (0.72 + 0.28 * t);
            const wingU = mix(0.54, 0.96, t);
            const bodyV = mix(0.12, 0.94, t);

            for (let k = 0; k < ringVerts; k++) {
              const lc = _latCoords[k];
              const uc = _upCoords[k];
              const vx = cx + latX * lc + upX * uc;
              const vy = cy + latY * lc + upY * uc;
              const vz = cz + latZ * lc + upZ * uc;

              const nlw = _nLatW[k];
              const nuw = _nUpW[k];
              const sk = skinFn(vx, vy, vz, t);
              const uCoord = isWingUv ? wingU : mix(0.06, 0.44, k / ringVerts);
              const vCoord = isWingUv ? mix(0.10, 0.92, k / ringVerts) : bodyV;
              const vertAo = clamp(aoT * _aoMods[k], 0.15, 1.0);

              pushVert(
                vx, vy, vz,
                latX * nlw + upX * nuw, latY * nlw + upY * nuw, latZ * nlw + upZ * nuw,
                uCoord, vCoord,
                sk.b0, sk.b1, sk.w0,
                vertAo, metaType, t, _metaEdges[k]
              );
            }
          }

          const tipBendUp = -archDrop + archDrop * 0.04;
          const tipBendLat = curveSweep;
          const tx = rx + fx * length + upX * tipBendUp + latX * tipBendLat;
          const ty = ry + fy * length + upY * tipBendUp + latY * tipBendLat;
          const tz = rz + fz * length + upZ * tipBendUp + latZ * tipBendLat;
          const skTip = skinFn(tx, ty, tz, 1.0);
          const tipIdx = pushVert(
            tx, ty, tz,
            fx * 0.8 + upX * 0.6, fy * 0.8 + upY * 0.6, fz * 0.8 + upZ * 0.6,
            isWingUv ? 0.97 : 0.25, 0.96,
            skTip.b0, skTip.b1, skTip.w0,
            1.0, metaType, 1.0, 1.0
          );

          for (let k = 0; k < ringVerts; k++) {
            const nk = (k + 1) % ringVerts;
            pushTriChecked(rootIdx, ringBaseIdx + k, ringBaseIdx + nk);
          }
          for (let ir = 0; ir < innerRings - 1; ir++) {
            const r0 = ringBaseIdx + ir * ringVerts;
            const r1 = r0 + ringVerts;
            for (let k = 0; k < ringVerts; k++) {
              const nk = (k + 1) % ringVerts;
              pushQuadChecked(r0 + k, r0 + nk, r1 + k, r1 + nk);
            }
          }
          const lastRing = ringBaseIdx + (innerRings - 1) * ringVerts;
          for (let k = 0; k < ringVerts; k++) {
            const nk = (k + 1) % ringVerts;
            pushTriChecked(lastRing + k, lastRing + nk, tipIdx);
          }
        }

        // A. Cranium + Brow + Neck + Keeled Torso
        const bodyProfile = [
          [-2.46, 0.22, 0.18, 0.17, 0.37, 0.0, 0.0, 2, 1, 1.0, 0.96],
          [-2.32, 0.39, 0.31, 0.28, 0.40, 0.0, 0.48, 2, 1, 1.0, 0.90],
          [-2.14, 0.54, 0.40, 0.38, 0.43, 0.0, 1.05, 2, 1, 1.0, 0.84],
          [-1.94, 0.58, 0.43, 0.42, 0.44, 0.0, 0.80, 2, 1, 0.95, 0.76],
          [-1.74, 0.55, 0.42, 0.44, 0.41, 0.06, 0.22, 2, 1, 0.80, 0.68],
          [-1.54, 0.56, 0.44, 0.50, 0.36, 0.16, 0.0, 2, 1, 0.52, 0.60],
          [-1.30, 0.68, 0.50, 0.60, 0.30, 0.28, 0.0, 1, 2, 0.75, 0.52],
          [-1.02, 0.84, 0.55, 0.72, 0.23, 0.40, 0.0, 1, 0, 0.88, 0.46],
          [-0.72, 0.94, 0.58, 0.78, 0.18, 0.45, 0.0, 1, 0, 0.76, 0.40],
          [-0.38, 0.90, 0.55, 0.74, 0.14, 0.40, 0.0, 1, 0, 0.54, 0.34],
          [-0.02, 0.80, 0.49, 0.63, 0.09, 0.32, 0.0, 0, 1, 0.70, 0.28],
          [0.34, 0.66, 0.42, 0.50, 0.06, 0.22, 0.0, 0, 3, 0.84, 0.22],
          [0.68, 0.52, 0.33, 0.36, 0.03, 0.12, 0.0, 0, 3, 0.62, 0.16],
          [1.02, 0.39, 0.25, 0.24, 0.01, 0.05, 0.0, 3, 0, 0.72, 0.10],
          [1.32, 0.29, 0.17, 0.16, -0.01, 0.0, 0.0, 3, 4, 0.86, 0.05],
          [1.56, 0.18, 0.10, 0.10, -0.02, 0.0, 0.0, 3, 4, 0.68, 0.02]
        ];
        const radialSegs = 20;
        const bodyBase = vPtr;
        const bodyRingCount = bodyProfile.length;
        for (let ir = 0; ir < bodyRingCount; ir++) {
          const [z, rxB, ryDor, ryVen, yC, keel, brow, b0, b1, w0, mAlong] = bodyProfile[ir];
          const tNorm = ir / (bodyRingCount - 1);
          for (let is = 0; is <= radialSegs; is++) {
            const phi = (is / radialSegs) * Math.PI * 2;
            const cs = Math.cos(phi);
            const sn = Math.sin(phi);
            const ry = sn >= 0 ? ryDor : ryVen;
            const ventralPinch = sn < 0 ? 1.0 - keel * Math.pow(-sn, 1.55) : 1.0;
            const dorsalShelf = sn > 0 ? 1.0 + 0.08 * Math.sin(sn * Math.PI) : 1.0;
            let px = cs * rxB * ventralPinch * dorsalShelf;
            let py = yC + sn * ry;
            let ridgeMask = 0.0;
            if (brow > 0.01) {
              const browBand = smoothstep(0.18, 0.56, sn) * smoothstep(0.92, 0.60, sn) * smoothstep(0.36, 0.78, Math.abs(cs));
              const eyeSocket = smoothstep(-0.18, 0.22, sn) * smoothstep(0.48, 0.18, sn) * smoothstep(0.55, 0.88, Math.abs(cs));
              px += Math.sign(cs) * brow * browBand * 0.15 - Math.sign(cs) * brow * eyeSocket * 0.06;
              py += brow * browBand * 0.085;
              ridgeMask = Math.max(ridgeMask, brow * browBand * 0.92);
            }
            if (sn < -0.72 && keel > 0.1) {
              ridgeMask = Math.max(ridgeMask, smoothstep(0.72, 0.98, -sn) * keel * 1.6);
            }
            const nx = (cs / Math.max(0.08, rxB)) * (1.0 + ridgeMask * 0.35);
            const ny = sn / Math.max(0.08, ry);
            const nz = (tNorm - 0.38) * 0.36;
            const u = mix(0.04, 0.46, is / radialSegs);
            const v = mix(0.95, 0.06, tNorm);
            const ao = clamp(0.52 + 0.48 * saturate(sn * 0.55 + 0.52), 0.25, 1.0);
            pushVert(px, py, z, nx, ny, nz, u, v, b0, b1, w0, ao, 0.0, mAlong, ridgeMask);
          }
        }
        const bodyStride = radialSegs + 1;
        for (let ir = 0; ir < bodyRingCount - 1; ir++) {
          for (let is = 0; is < radialSegs; is++) {
            const a = bodyBase + ir * bodyStride + is;
            pushQuadChecked(a, a + 1, a + bodyStride, a + bodyStride + 1);
          }
        }
        const frontCapIdx = pushVert(0, 0.37, -2.51, 0, 0, -1, 0.25, 0.97, 2, 1, 1.0, 0.88, 0.0, 0.98, 0.5);
        const backCapIdx = pushVert(0, -0.02, 1.62, 0, 0, 1, 0.25, 0.04, 3, 4, 0.65, 0.65, 0.0, 0.01, 0.3);
        const lastBodyRing = bodyBase + (bodyRingCount - 1) * bodyStride;
        for (let is = 0; is < radialSegs; is++) {
          pushTriChecked(frontCapIdx, bodyBase + is, bodyBase + is + 1);
          pushTriChecked(backCapIdx, lastBodyRing + is, lastBodyRing + is + 1);
        }

        // A2. Beak
        const beakBase = vPtr;
        const beakRings = [
          [-2.40, 0.23, 0.53, 0.38, 0.29],
          [-2.57, 0.18, 0.50, 0.36, 0.29],
          [-2.74, 0.13, 0.45, 0.33, 0.28],
          [-2.90, 0.082, 0.38, 0.28, 0.24],
          [-3.03, 0.040, 0.28, 0.22, 0.19]
        ];
        for (let ir = 0; ir < beakRings.length; ir++) {
          const [bz, hw, topY, midY, botY] = beakRings[ir];
          const bt = ir / beakRings.length;
          const pts = [
            [0, topY, 0, 0.95, -0.3, 1.0],
            [hw * 0.72, mix(midY, topY, 0.52), 0.78, 0.58, -0.25, 0.45],
            [hw, midY, 0.92, -0.18, -0.22, 0.85],
            [0, botY, 0, -0.96, -0.2, 0.5],
            [-hw, midY, -0.92, -0.18, -0.22, 0.85],
            [-hw * 0.72, mix(midY, topY, 0.52), -0.78, 0.58, -0.25, 0.45]
          ];
          for (let k = 0; k < 6; k++) {
            pushVert(pts[k][0], pts[k][1], bz, pts[k][2], pts[k][3], pts[k][4], 0.24 + k * 0.03, 0.96, 2, 1, 1.0, 0.92, 0.0, 0.85 + bt * 0.15, pts[k][5]);
          }
        }
        const beakTipIdx = pushVert(0, 0.13, -3.14, 0, -0.45, -0.89, 0.25, 0.99, 2, 1, 1.0, 1.0, 0.0, 1.0, 1.0);
        for (let ir = 0; ir < beakRings.length - 1; ir++) {
          const r0 = beakBase + ir * 6;
          const r1 = r0 + 6;
          for (let k = 0; k < 6; k++) {
            const nk = (k + 1) % 6;
            pushQuadChecked(r0 + k, r0 + nk, r1 + k, r1 + nk);
          }
        }
        const lastBeakRing = beakBase + (beakRings.length - 1) * 6;
        for (let k = 0; k < 6; k++) {
          pushTriChecked(lastBeakRing + k, lastBeakRing + ((k + 1) % 6), beakTipIdx);
        }

        // A3. Eyes
        for (const sideSign of [-1, 1]) {
          const ex = sideSign * 0.40, ey = 0.43, ez = -2.14;
          const eyeCenter = pushVert(ex + sideSign * 0.065, ey, ez - 0.045, sideSign * 0.78, 0.12, -0.61, 0.25, 0.92, 2, 1, 1.0, 1.0, 2.0, 1.0, 1.0);
          const eyeRingBase = vPtr;
          const eyeSegs = 8;
          for (let k = 0; k < eyeSegs; k++) {
            const ang = (k / eyeSegs) * Math.PI * 2;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            const localF = ca * 0.13;
            const localU = sa * 0.068 + ca * 0.025;
            pushVert(
              ex + sideSign * 0.022 + localF * (-sideSign * 0.42),
              ey + localU,
              ez + localF * 0.90,
              sideSign * 0.82 - ca * 0.25, sa * 0.55, -0.52 - ca * 0.35,
              0.25, 0.90, 2, 1, 1.0, 1.0, 2.0, 0.96, 0.85
            );
          }
          for (let k = 0; k < eyeSegs; k++) {
            pushTriChecked(eyeCenter, eyeRingBase + k, eyeRingBase + ((k + 1) % eyeSegs));
          }
        }

        // A4. 4 Crown Plumes
        const _headSk = { b0: 2, b1: 1, w0: 1 };
        const headSkin = (_x, _y, _z, t) => { _headSk.w0 = 1.0 - t * 0.18; return _headSk; };
        for (const sideSign of [-1, 1]) {
          addSculptedFeather({
            rx: sideSign * 0.24, ry: 0.56, rz: -1.96,
            dx: sideSign * 0.26, dy: 0.46, dz: 0.85,
            ux: sideSign * 0.35, uy: 0.92, uz: -0.15,
            length: 1.68, wLead: 0.065, wTrail: 0.145, thickness: 0.042, archDrop: -0.18,
            curveSweep: sideSign * 0.14, rollAngle: sideSign * 0.32, rings: 7, metaType: 2.0, aoBase: 0.96, uvRegion: 'body', skinFn: headSkin
          });
          addSculptedFeather({
            rx: sideSign * 0.34, ry: 0.48, rz: -1.86,
            dx: sideSign * 0.42, dy: 0.32, dz: 0.85,
            ux: sideSign * 0.45, uy: 0.88, uz: -0.10,
            length: 1.08, wLead: 0.052, wTrail: 0.115, thickness: 0.032, archDrop: -0.08,
            curveSweep: sideSign * 0.09, rollAngle: sideSign * 0.42, rings: 6, metaType: 2.0, aoBase: 0.92, uvRegion: 'body', skinFn: headSkin
          });
        }

        // B. 26 Dorsal Mantle Feathers
        const mantleRows = [
          { z: -1.42, y: 0.62, count: 5, spreadX: 0.44, len: 0.84, b0: 1, b1: 2, w0: 0.72 },
          { z: -1.00, y: 0.70, count: 7, spreadX: 0.74, len: 1.08, b0: 1, b1: 0, w0: 0.86 },
          { z: -0.48, y: 0.67, count: 7, spreadX: 0.78, len: 1.14, b0: 1, b1: 0, w0: 0.62 },
          { z: 0.10, y: 0.55, count: 7, spreadX: 0.60, len: 1.02, b0: 0, b1: 3, w0: 0.78 }
        ];
        const _mantleSk = { b0: 0, b1: 0, w0: 1 };
        const mantleSkin = () => _mantleSk;
        for (let r = 0; r < mantleRows.length; r++) {
          const row = mantleRows[r];
          _mantleSk.b0 = row.b0; _mantleSk.b1 = row.b1; _mantleSk.w0 = row.w0;
          for (let j = 0; j < row.count; j++) {
            const u = row.count > 1 ? (j / (row.count - 1)) * 2 - 1 : 0;
            addSculptedFeather({
              rx: u * row.spreadX, ry: row.y - u * u * 0.18 + r * 0.015, rz: row.z + Math.abs(u) * 0.15,
              dx: u * 0.28, dy: 0.03, dz: 0.96,
              ux: u * 0.35, uy: 0.94, uz: 0.0,
              length: row.len * (1.0 - Math.abs(u) * 0.10), wLead: 0.16, wTrail: 0.25,
              thickness: 0.052, archDrop: 0.13, rollAngle: u * 0.22, rings: 5, metaType: 1.0, aoBase: 0.78 + r * 0.05, uvRegion: 'body', skinFn: mantleSkin
            });
          }
        }

        // C. Articulated Wings
        const _leOut = [0, 0, 0];
        function evalWingLeadingEdgeInto(s, sideSign) {
          _leOut[0] = sideSign * (0.42 + s * 6.52);
          const wristBend = Math.sin(s * Math.PI * 1.12) * 0.28;
          _leOut[2] = -0.88 - wristBend + Math.pow(s, 1.72) * 1.42;
          _leOut[1] = 0.26 + Math.sin(s * Math.PI * 0.90) * 0.28 - Math.pow(Math.max(0, s - 0.65), 1.6) * 0.18;
        }

        function buildFeatheredWing(sideSign) {
          const wingSkinFn = (vx) => evalWingSkin(vx, sideSign);
          const canopySpanSteps = 22;
          const canopyChordSegs = 12;
          const canopyBase = vPtr;
          for (let is = 0; is <= canopySpanSteps; is++) {
            const sNorm = is / canopySpanSteps;
            const s = sNorm * 0.87;
            evalWingLeadingEdgeInto(s, sideSign);
            const leX = _leOut[0], leY = _leOut[1], leZ = _leOut[2];
            const palmFanAngle = smoothstep(0.44, 0.87, s) * 0.72;
            const chordDirX = sideSign * Math.sin(palmFanAngle);
            const chordDirZ = Math.cos(palmFanAngle);
            const canopyChord = s < 0.46
              ? mix(1.74, 1.66, s / 0.46)
              : mix(1.66, 0.46, Math.pow((s - 0.46) / 0.41, 1.15));
            const maxThick = mix(0.22, 0.052, Math.pow(sNorm, 0.75));
            const camberArch = mix(0.16, 0.04, sNorm);

            for (let ic = 0; ic <= canopyChordSegs; ic++) {
              const theta = (ic / canopyChordSegs) * Math.PI * 2;
              const cFrac = 0.5 - 0.5 * Math.cos(theta);
              const sinT = Math.sin(theta);
              const isDorsal = sinT >= 0;
              const camberY = Math.sin(Math.pow(cFrac, 0.72) * Math.PI) * camberArch - cFrac * cFrac * 0.11;
              const halfThick = sinT * maxThick * Math.pow(1.0 - cFrac * 0.92, 0.65);

              const vx = leX + chordDirX * (cFrac * canopyChord);
              const vy = leY + camberY + halfThick;
              const vz = leZ + chordDirZ * (cFrac * canopyChord);
              const sk = evalWingSkin(vx, sideSign);
              const ny = isDorsal ? (0.85 + 0.15 * sinT) : (-0.85 + 0.15 * sinT);
              const nz = -Math.cos(theta) * 0.48 + (cFrac - 0.35) * 0.25;
              const ao = isDorsal
                ? clamp(0.62 + 0.28 * (1.0 - cFrac * 0.65), 0.32, 0.92)
                : clamp(0.34 + 0.22 * (1.0 - cFrac * 0.5), 0.20, 0.62);

              pushVert(vx, vy, vz, sideSign * 0.12, ny, nz, mix(0.52, 0.90, s), mix(0.06, 0.52, cFrac), sk.b0, sk.b1, sk.w0, ao, 0.0, s, cFrac < 0.12 ? 0.68 : 0.08);
            }
          }
          const canopyStride = canopyChordSegs + 1;
          for (let is = 0; is < canopySpanSteps; is++) {
            for (let ic = 0; ic < canopyChordSegs; ic++) {
              const a = canopyBase + is * canopyStride + ic;
              pushQuadChecked(a, a + 1, a + canopyStride, a + canopyStride + 1);
            }
          }
          evalWingLeadingEdgeInto(0.87, sideSign);
          const outerSk = evalWingSkin(_leOut[0], sideSign);
          const canopyCapIdx = pushVert(_leOut[0] + sideSign * 0.16, _leOut[1], _leOut[2] + 0.22, sideSign, 0.1, 0.2, 0.90, 0.25, outerSk.b0, outerSk.b1, outerSk.w0, 0.72, 0.0, 0.87, 0.4);
          const lastCanopyRing = canopyBase + canopySpanSteps * canopyStride;
          for (let ic = 0; ic < canopyChordSegs; ic++) {
            pushTriChecked(lastCanopyRing + ic, lastCanopyRing + ic + 1, canopyCapIdx);
          }

          // C2. Alula
          evalWingLeadingEdgeInto(0.41, sideSign);
          addSculptedFeather({
            rx: _leOut[0], ry: _leOut[1] + 0.10, rz: _leOut[2] - 0.03,
            dx: sideSign * 0.80, dy: 0.03, dz: 0.60, ux: 0, uy: 1, uz: 0,
            length: 1.24, wLead: sideSign > 0 ? 0.22 : 0.13, wTrail: sideSign > 0 ? 0.13 : 0.22,
            thickness: 0.056, archDrop: 0.09, rollAngle: -sideSign * 0.15, rings: 5, metaType: 1.0, aoBase: 0.95, uvRegion: 'wing', skinFn: wingSkinFn
          });

          // C3. 11 Primary Remiges
          const primaryLengths = [2.42, 2.56, 2.70, 2.84, 2.98, 3.10, 3.18, 3.12, 2.94, 2.60, 2.08];
          for (let p = 0; p < 11; p++) {
            const pt = p / 10;
            const s = mix(0.46, 0.95, Math.pow(pt, 0.92));
            evalWingLeadingEdgeInto(s, sideSign);
            const fanOutAngle = mix(0.32, 1.28, Math.pow(pt, 1.06));
            const wOutboard = mix(0.18, 0.12, pt);
            const wInboard = mix(0.36, 0.24, pt);
            addSculptedFeather({
              rx: _leOut[0], ry: _leOut[1] + 0.02 + p * 0.005, rz: _leOut[2] + mix(0.34, 0.08, pt),
              dx: sideSign * Math.sin(fanOutAngle), dy: mix(-0.03, 0.09, pt), dz: Math.cos(fanOutAngle),
              ux: 0, uy: 1, uz: 0,
              length: primaryLengths[p], wLead: sideSign > 0 ? wInboard : wOutboard, wTrail: sideSign > 0 ? wOutboard : wInboard,
              thickness: 0.074, archDrop: mix(0.22, -0.09, pt), curveSweep: -sideSign * mix(0.04, 0.15, pt),
              rollAngle: -sideSign * 0.12, emarginate: smoothstep(0.34, 0.86, pt) * 0.50,
              rings: 7, metaType: 1.0, aoBase: 0.85 + pt * 0.15, uvRegion: 'wing', skinFn: wingSkinFn
            });
          }

          // C4. 16 Secondary Remiges
          for (let q = 0; q < 16; q++) {
            const qt = q / 15;
            evalWingLeadingEdgeInto(mix(0.01, 0.45, qt), sideSign);
            const secAngle = mix(0.03, 0.30, qt);
            addSculptedFeather({
              rx: _leOut[0], ry: _leOut[1] + 0.015 + q * 0.003, rz: _leOut[2] + 0.36,
              dx: sideSign * Math.sin(secAngle), dy: -0.04, dz: Math.cos(secAngle),
              ux: 0, uy: 1, uz: 0,
              length: 2.12 + Math.sin(qt * Math.PI) * 0.34, wLead: sideSign > 0 ? 0.33 : 0.18, wTrail: sideSign > 0 ? 0.18 : 0.33,
              thickness: 0.068, archDrop: 0.24, rollAngle: -sideSign * 0.11, rings: 6, metaType: 1.0, aoBase: 0.78 + qt * 0.10, uvRegion: 'wing', skinFn: wingSkinFn
            });
          }

          // C5. 16 Dorsal Greater Coverts
          for (let g = 0; g < 16; g++) {
            const gt = g / 15;
            evalWingLeadingEdgeInto(mix(0.02, 0.85, gt), sideSign);
            const covAngle = mix(0.05, 0.94, Math.pow(gt, 1.12));
            addSculptedFeather({
              rx: _leOut[0], ry: _leOut[1] + 0.095 + g * 0.002, rz: _leOut[2] + 0.16,
              dx: sideSign * Math.sin(covAngle), dy: -0.025, dz: Math.cos(covAngle),
              ux: 0, uy: 1, uz: 0,
              length: mix(1.48, 0.96, gt), wLead: sideSign > 0 ? 0.30 : 0.17, wTrail: sideSign > 0 ? 0.17 : 0.30,
              thickness: 0.058, archDrop: 0.15, rollAngle: -sideSign * 0.10, rings: 5, metaType: 1.0, aoBase: 0.90, uvRegion: 'wing', skinFn: wingSkinFn
            });
          }

          // C6. 13 Dorsal Median Coverts
          for (let m = 0; m < 13; m++) {
            const mt = m / 12;
            evalWingLeadingEdgeInto(mix(0.02, 0.72, mt), sideSign);
            const medAngle = mix(0.08, 0.72, mt);
            addSculptedFeather({
              rx: _leOut[0], ry: _leOut[1] + 0.145, rz: _leOut[2] + 0.03,
              dx: sideSign * Math.sin(medAngle), dy: -0.015, dz: Math.cos(medAngle),
              ux: 0, uy: 1, uz: 0,
              length: mix(0.98, 0.68, mt), wLead: sideSign > 0 ? 0.27 : 0.16, wTrail: sideSign > 0 ? 0.16 : 0.27,
              thickness: 0.050, archDrop: 0.10, rollAngle: -sideSign * 0.09, rings: 5, metaType: 1.0, aoBase: 0.97, uvRegion: 'wing', skinFn: wingSkinFn
            });
          }

          // C7. 14 Ventral Underwing Coverts
          for (let vc = 0; vc < 14; vc++) {
            const vt = vc / 13;
            evalWingLeadingEdgeInto(mix(0.03, 0.78, vt), sideSign);
            const vAngle = mix(0.06, 0.80, vt);
            addSculptedFeather({
              rx: _leOut[0], ry: _leOut[1] - 0.045, rz: _leOut[2] + 0.14,
              dx: sideSign * Math.sin(vAngle), dy: -0.025, dz: Math.cos(vAngle),
              ux: 0, uy: 1, uz: 0,
              length: mix(1.26, 0.82, vt), wLead: sideSign > 0 ? 0.28 : 0.16, wTrail: sideSign > 0 ? 0.16 : 0.28,
              thickness: 0.046, archDrop: 0.12, rollAngle: -sideSign * 0.09, rings: 5, metaType: 1.0, aoBase: 0.70, uvRegion: 'wing', skinFn: wingSkinFn
            });
          }
        }

        buildFeatheredWing(-1);
        buildFeatheredWing(1);

        // D. Tail Rectrices + Coverts + 2 Astral Streamers
        const _tailSk = { b0: 3, b1: 4, w0: 1 };
        const tailSkinFn = (_x, _y, _z, t) => {
          if (t < 0.42) {
            _tailSk.b0 = 3; _tailSk.b1 = 4; _tailSk.w0 = 1.0 - t * 1.1;
          } else {
            _tailSk.b0 = 4; _tailSk.b1 = 3; _tailSk.w0 = clamp((t - 0.42) * 1.5, 0.5, 1.0);
          }
          return _tailSk;
        };
        for (let tr = 0; tr < 11; tr++) {
          const u = (tr / 10) * 2 - 1;
          const fanRad = u * (32 * Math.PI / 180);
          const absU = Math.abs(u);
          addSculptedFeather({
            rx: u * 0.24, ry: 0.055 - absU * 0.075, rz: 1.24 + absU * 0.06,
            dx: Math.sin(fanRad), dy: -0.04 + absU * 0.02, dz: Math.cos(fanRad),
            ux: u * 0.16, uy: 1.0, uz: 0.0,
            length: mix(2.68, 2.20, Math.pow(absU, 1.35)), wLead: u >= 0 ? 0.28 : 0.20, wTrail: u >= 0 ? 0.20 : 0.28,
            thickness: 0.058, archDrop: 0.14, rollAngle: u * 0.15, rings: 7, metaType: 1.0, aoBase: 0.94 - absU * 0.14, uvRegion: 'wing', skinFn: tailSkinFn
          });
        }
        const _tcSk = { b0: 3, b1: 4, w0: 0.78 };
        const tcSkinFn = () => _tcSk;
        for (let tc = 0; tc < 6; tc++) {
          const u = (tc / 5) * 2 - 1;
          addSculptedFeather({
            rx: u * 0.24, ry: 0.12 - Math.abs(u) * 0.03, rz: 1.08,
            dx: u * 0.24, dy: -0.03, dz: 0.97, ux: 0, uy: 1, uz: 0,
            length: 1.18, wLead: 0.16, wTrail: 0.24, thickness: 0.046, archDrop: 0.09,
            rollAngle: u * 0.15, rings: 5, metaType: 1.0, aoBase: 0.90, uvRegion: 'body', skinFn: tcSkinFn
          });
        }
        for (const sideSign of [-1, 1]) {
          const streamerSegs = 22;
          const streamerBase = vPtr;
          const totalLen = 4.15;
          for (let is = 0; is <= streamerSegs; is++) {
            const t = is / streamerSegs;
            const sx = sideSign * (0.36 + t * 0.68 + Math.sin(t * 7.2) * 0.16 * t);
            const sy = 0.02 - t * 0.18 + Math.cos(t * 6.4) * 0.12 * t;
            const sz = 1.32 + t * totalLen;
            const ribHalfW = (0.115 * Math.sin(Math.pow(t, 0.55) * Math.PI * 0.92) + 0.018 * (1 - t));
            const ribThick = 0.022 * (1 - t * 0.8);
            const sk = tailSkinFn(sx, sy, sz, clamp(0.35 + t * 0.65, 0, 1));
            pushVert(sx - ribHalfW, sy, sz, -0.85, 0.25, 0.1, 0.75, t, sk.b0, sk.b1, sk.w0, 1.0, 3.0, t, 0.9);
            pushVert(sx, sy + ribThick, sz, 0, 1.0, 0.1, 0.75, t, sk.b0, sk.b1, sk.w0, 1.0, 3.0, t, 1.0);
            pushVert(sx + ribHalfW, sy, sz, 0.85, 0.25, 0.1, 0.75, t, sk.b0, sk.b1, sk.w0, 1.0, 3.0, t, 0.9);
            pushVert(sx, sy - ribThick, sz, 0, -1.0, 0.1, 0.75, t, sk.b0, sk.b1, sk.w0, 1.0, 3.0, t, 1.0);
          }
          for (let is = 0; is < streamerSegs; is++) {
            const r0 = streamerBase + is * 4;
            const r1 = r0 + 4;
            for (let k = 0; k < 4; k++) {
              const nk = (k + 1) % 4;
              pushQuadChecked(r0 + k, r0 + nk, r1 + k, r1 + nk);
            }
          }
        }

        const BirdIndexArray = vPtr > 65535 ? Uint32Array : Uint16Array;
        meshData = {
          positions: new Float32Array(positions),
          normals: new Float32Array(normals),
          uvs: new Float32Array(uvs),
          boneIndices: new Float32Array(boneIndices),
          boneWeights: new Float32Array(boneWeights),
          cds: new Float32Array(cds),
          spiritMetas: new Float32Array(spiritMetas),
          indices: new BirdIndexArray(indices)
        };
        phase = 1;
        if (onProgress) onProgress(0.35);
        if (deadline && getNow() >= deadline) return false;
      }

      if (phase === 1) {
        // E. 158-Frame x 21-Bone FK Animation
        posTexData = new Float32Array(FRAME_COUNT * BONE_COUNT * 4);
        orientTexData = new Float32Array(FRAME_COUNT * BONE_COUNT * 4);
        const worldPivots = Array.from({ length: BONE_COUNT }, () => [0, 0, 0]);
        const worldQuats = Array.from({ length: BONE_COUNT }, () => [0, 0, 0, 1]);
        const localQuat = [0, 0, 0, 1];
        const qPitch = [0, 0, 0, 1];
        const qYaw = [0, 0, 0, 1];
        const qTmp = [0, 0, 0, 1];
        const tmpVec = [0, 0, 0];

        for (let f = 0; f < FRAME_COUNT; f++) {
          const cyc = f / FRAME_COUNT;
          const tau = cyc * Math.PI * 2;
          const flapEnv = 0.36 + 0.64 * (0.5 + 0.5 * Math.cos(tau));
          const strokePhase = cyc * 3 * Math.PI * 2;
          const bodyBob = -Math.sin(strokePhase) * 0.22 * flapEnv;
          const bodyPitch = Math.cos(strokePhase) * 0.062 * flapEnv;

          for (let b = 0; b < BONE_COUNT; b++) {
            localQuat[0] = 0; localQuat[1] = 0; localQuat[2] = 0; localQuat[3] = 1;
            if (b === 0) {
              quatSetFromAxisAngle(localQuat, 1, 0, 0, bodyPitch);
            } else if (b === 1) {
              quatSetFromAxisAngle(localQuat, 1, 0, 0, bodyPitch * 0.42);
            } else if (b === 2) {
              quatSetFromAxisAngle(localQuat, 1, 0, 0, -bodyPitch * 1.18);
            } else if (b === 3 || b === 4) {
              const tailLag = b === 3 ? 0.75 : 1.15;
              const tailLift = Math.sin(strokePhase - tailLag) * (b === 3 ? 0.09 : 0.12) * flapEnv + 0.035;
              quatSetFromAxisAngle(localQuat, 1, 0, 0, tailLift);
            } else {
              const isLeft = b < 13;
              const segIdx = isLeft ? b - 5 : b - 13;
              const sideSign = isLeft ? 1 : -1;
              const phaseLag = segIdx * 0.34;
              const wave = Math.sin(strokePhase - phaseLag);
              const upstrokeFold = Math.max(0, Math.cos(strokePhase - phaseLag - 0.32));
              const segAmp = (segIdx === 0 ? 0.48 : 0.145) * (1 + segIdx * 0.045);
              const glideDihedral = segIdx === 0 ? 0.095 : segIdx < 4 ? 0.012 : -0.022;
              const flapAngle = sideSign * (wave * segAmp * flapEnv + glideDihedral);
              const foldSweep = sideSign * upstrokeFold * (0.042 + segIdx * 0.008) * flapEnv;
              const featherTwist = -Math.cos(strokePhase - phaseLag) * (0.045 + segIdx * 0.022) * flapEnv;

              quatSetFromAxisAngle(localQuat, 0, 0, 1, flapAngle - sideSign * upstrokeFold * 0.055 * segIdx * 0.16 * flapEnv);
              quatSetFromAxisAngle(qYaw, 0, 1, 0, foldSweep);
              quatSetFromAxisAngle(qPitch, 1, 0, 0, featherTwist);
              quatMultiplyInto(qTmp, localQuat, qYaw);
              quatMultiplyInto(localQuat, qTmp, qPitch);
            }

            const pIdx = parents[b];
            if (pIdx < 0) {
              worldQuats[b][0] = localQuat[0]; worldQuats[b][1] = localQuat[1]; worldQuats[b][2] = localQuat[2]; worldQuats[b][3] = localQuat[3];
              worldPivots[b][0] = pivots[b][0];
              worldPivots[b][1] = pivots[b][1] + bodyBob;
              worldPivots[b][2] = pivots[b][2];
            } else {
              quatMultiplyInto(worldQuats[b], worldQuats[pIdx], localQuat);
              quatNormalize(worldQuats[b]);
              quatApplyToVec3(tmpVec, pivots[b][0] - pivots[pIdx][0], pivots[b][1] - pivots[pIdx][1], pivots[b][2] - pivots[pIdx][2], worldQuats[pIdx]);
              worldPivots[b][0] = worldPivots[pIdx][0] + tmpVec[0];
              worldPivots[b][1] = worldPivots[pIdx][1] + tmpVec[1];
              worldPivots[b][2] = worldPivots[pIdx][2] + tmpVec[2];
            }

            quatApplyToVec3(tmpVec, pivots[b][0], pivots[b][1], pivots[b][2], worldQuats[b]);
            const texIdx = (f * BONE_COUNT + b) * 4;
            posTexData[texIdx] = worldPivots[b][0] - tmpVec[0];
            posTexData[texIdx + 1] = worldPivots[b][1] - tmpVec[1];
            posTexData[texIdx + 2] = worldPivots[b][2] - tmpVec[2];
            posTexData[texIdx + 3] = 1.0;

            orientTexData[texIdx] = worldQuats[b][0];
            orientTexData[texIdx + 1] = worldQuats[b][1];
            orientTexData[texIdx + 2] = worldQuats[b][2];
            orientTexData[texIdx + 3] = worldQuats[b][3];
          }
        }

        // F. 240-Frame View-Space Flight Path
        const kfT = [0.00, 0.07, 0.14, 0.24, 0.36, 0.50, 0.64, 0.76, 0.88, 0.95, 1.00];
        const kfP = [
          [38.0, 19.5, -22.0], [21.0, 10.2, -27.5], [7.2, 4.4, -32.5], [-3.8, 3.2, -39.5],
          [3.6, 0.4, -46.0], [11.8, -5.6, -40.0], [15.6, -9.2, -30.0], [17.2, -8.8, -20.5],
          [23.5, -12.6, -10.5], [31.0, -17.5, 4.0], [39.0, -22.5, 20.0]
        ];
        const knotCount = kfT.length;
        const knotTangents = Array.from({ length: knotCount }, () => [0, 0, 0]);
        for (let k = 0; k < knotCount; k++) {
          if (k === 0) {
            const dt = kfT[1] - kfT[0];
            knotTangents[0] = [(kfP[1][0] - kfP[0][0]) / dt, (kfP[1][1] - kfP[0][1]) / dt, (kfP[1][2] - kfP[0][2]) / dt];
          } else if (k === knotCount - 1) {
            const dt = kfT[k] - kfT[k - 1];
            knotTangents[k] = [(kfP[k][0] - kfP[k - 1][0]) / dt, (kfP[k][1] - kfP[k - 1][1]) / dt, (kfP[k][2] - kfP[k - 1][2]) / dt];
          } else {
            const dt0 = kfT[k] - kfT[k - 1];
            const dt1 = kfT[k + 1] - kfT[k];
            const dtSum = dt0 + dt1;
            const pPrev = kfP[k - 1], pMid = kfP[k], pAfter = kfP[k + 1];
            knotTangents[k] = [
              (((pMid[0] - pPrev[0]) / dt0) * dt1 + ((pAfter[0] - pMid[0]) / dt1) * dt0) / dtSum,
              (((pMid[1] - pPrev[1]) / dt0) * dt1 + ((pAfter[1] - pMid[1]) / dt1) * dt0) / dtSum,
              (((pMid[2] - pPrev[2]) / dt0) * dt1 + ((pAfter[2] - pMid[2]) / dt1) * dt0) / dtSum
            ];
          }
        }

        function evalBirdPathPoint(u, out) {
          if (u <= kfT[0]) { out[0] = kfP[0][0]; out[1] = kfP[0][1]; out[2] = kfP[0][2]; return; }
          if (u >= kfT[knotCount - 1]) { out[0] = kfP[knotCount - 1][0]; out[1] = kfP[knotCount - 1][1]; out[2] = kfP[knotCount - 1][2]; return; }
          let seg = 0;
          while (seg < knotCount - 2 && u > kfT[seg + 1]) seg++;
          const t0 = kfT[seg];
          const h = kfT[seg + 1] - t0;
          const s = (u - t0) / h;
          const s2 = s * s;
          const s3 = s2 * s;
          const h00 = 2 * s3 - 3 * s2 + 1;
          const h10 = (s3 - 2 * s2 + s) * h;
          const h01 = -2 * s3 + 3 * s2;
          const h11 = (s3 - s2) * h;
          const p0 = kfP[seg], p1 = kfP[seg + 1], m0 = knotTangents[seg], m1 = knotTangents[seg + 1];
          out[0] = h00 * p0[0] + h10 * m0[0] + h01 * p1[0] + h11 * m1[0];
          out[1] = h00 * p0[1] + h10 * m0[1] + h01 * p1[1] + h11 * m1[1];
          out[2] = h00 * p0[2] + h10 * m0[2] + h01 * p1[2] + h11 * m1[2];
        }

        pathPositionArray = new Float32Array(PATH_FRAMES * 3);
        pathOrientArray = new Float32Array(PATH_FRAMES * 4);
        const pCurr = [0, 0, 0];
        const pNext = [0, 0, 0];
        const qPath = [0, 0, 0, 1];
        const qPrev = [0, 0, 0, 1];
        const dtStep = 1 / (PATH_FRAMES - 1);

        for (let i = 0; i < PATH_FRAMES; i++) {
          const t = i / (PATH_FRAMES - 1);
          evalBirdPathPoint(t, pCurr);
          if (i < PATH_FRAMES - 1) {
            evalBirdPathPoint(t + dtStep, pNext);
          } else {
            pNext[0] = pCurr[0] + knotTangents[knotCount - 1][0] * dtStep;
            pNext[1] = pCurr[1] + knotTangents[knotCount - 1][1] * dtStep;
            pNext[2] = pCurr[2] + knotTangents[knotCount - 1][2] * dtStep;
          }

          const forwardZ = Math.min(-0.38, (pNext[2] - pCurr[2]) - 0.48);
          // Matrix4.lookAt(eye=pCurr, target=(pNext.x, pNext.y, pCurr.z+forwardZ), up)
          let zx = pCurr[0] - pNext[0];
          let zy = pCurr[1] - pNext[1];
          let zz = -forwardZ;
          const zLen = Math.sqrt(zx * zx + zy * zy + zz * zz) || 1;
          zx /= zLen; zy /= zLen; zz /= zLen;

          const bankAngle = Math.sin(t * Math.PI * 2.1) * 0.34 * (1 - t * 0.45);
          const upx = Math.sin(bankAngle);
          const upy = Math.cos(bankAngle);
          let xx = upy * zz;
          let xy = -upx * zz;
          let xz = upx * zy - upy * zx;
          const xLen = Math.sqrt(xx * xx + xy * xy + xz * xz) || 1;
          xx /= xLen; xy /= xLen; xz /= xLen;

          const yx = zy * xz - zz * xy;
          const yy = zz * xx - zx * xz;
          const yz = zx * xy - zy * xx;

          quatSetFromBasis(qPath, xx, xy, xz, yx, yy, yz, zx, zy, zz);
          if (i > 0 && qPrev[0] * qPath[0] + qPrev[1] * qPath[1] + qPrev[2] * qPath[2] + qPrev[3] * qPath[3] < 0) {
            qPath[0] = -qPath[0]; qPath[1] = -qPath[1]; qPath[2] = -qPath[2]; qPath[3] = -qPath[3];
          }
          qPrev[0] = qPath[0]; qPrev[1] = qPath[1]; qPrev[2] = qPath[2]; qPrev[3] = qPath[3];

          pathPositionArray[i * 3] = pCurr[0];
          pathPositionArray[i * 3 + 1] = pCurr[1];
          pathPositionArray[i * 3 + 2] = pCurr[2];
          pathOrientArray[i * 4] = qPath[0];
          pathOrientArray[i * 4 + 1] = qPath[1];
          pathOrientArray[i * 4 + 2] = qPath[2];
          pathOrientArray[i * 4 + 3] = qPath[3];
        }

        phase = 2;
        texCursor = 0;
        if (onProgress) onProgress(0.5);
        if (deadline && getNow() >= deadline) return false;
      }

      if (phase === 2) {
        const invTex = 1 / (texSize - 1);
        while (texCursor < texSize) {
          const pyEnd = Math.min(texSize, texCursor + 16);
          for (let py = texCursor; py < pyEnd; py++) {
            const v = 1 - py * invTex;
            const rowOff = py * texSize;
            const vBarb = v * 52.0;
            const vRid = v * 36.0;
            const vNeb = v * 7.5;
            for (let px = 0; px < texSize; px++) {
              const u = px * invTex;
              const barbA = 0.5 + 0.5 * Math.sin(u * 130.0 + vBarb);
              _nIO[0] = u * 28.0; _nIO[1] = vRid; ridged2Buf(3, 6109);
              const barbB = _nIO[2];
              _nIO[0] = u * 7.5; _nIO[1] = vNeb; fbm2Buf(3, 6221);
              const nebula = _nIO[2] * 0.5 + 0.5;
              const r = 6 + 40 * (nebula * 0.55 + barbB * 0.45);
              const g = 18 + 110 * (nebula * 0.45 + barbB * 0.35 + barbA * 0.20);
              const b = 46 + 169 * (nebula * 0.45 + barbB * 0.35 + barbA * 0.20);
              const o = (rowOff + px) << 2;
              texBytes[o] = clamp((r + 0.5) | 0, 0, 255);
              texBytes[o + 1] = clamp((g + 0.5) | 0, 0, 255);
              texBytes[o + 2] = clamp((b + 0.5) | 0, 0, 255);
              texBytes[o + 3] = 255;
            }
          }
          texCursor = pyEnd;
          if (onProgress) onProgress(0.5 + (texCursor / texSize) * 0.5);
          if (deadline && getNow() >= deadline) return false;
        }

        result = {
          mesh: meshData,
          posTexData,
          orientTexData,
          pathPositionArray,
          pathOrientArray,
          pathFrameCount: PATH_FRAMES,
          texData: texBytes,
          texSize,
          boneCount: BONE_COUNT,
          frameCount: FRAME_COUNT
        };
        return true;
      }

      return true;
    },
    getResult() {
      return result;
    }
  };
}

// ============================================================================
// 4. Scene 2 — 6 Seamless Tiles + Flowmap + Trails Mask + Smoke + 3 Ribbons
// ============================================================================
function evalScene2RiverZ(x) {
  return (
    Math.sin(x * 0.0068 + 0.4) * 38 +
    Math.cos(x * 0.0145 - 1.1) * 16 +
    Math.sin(x * 0.029 + 2.2) * 6
  );
}

function evalScene2RiverDeriv(x) {
  const eps = 1.0;
  return (evalScene2RiverZ(x + eps) - evalScene2RiverZ(x - eps)) * 0.5;
}

function evalScene2HeightWithRowBuf() {
  const x = _s2In[0];
  const z = _s2In[1];
  const rz = _s2In[2];
  const riverWidth = _s2In[3];
  const dist = Math.abs(z - rz);
  const channel = 1 - smoothstep(riverWidth * 0.35, riverWidth * 1.45, dist);
  const canyonTerrace = smoothstep(riverWidth * 1.1, riverWidth * 3.2, dist);
  let ridge = 0;
  if (canyonTerrace > 0) {
    _nIO[0] = x * 0.016; _nIO[1] = z * 0.016; ridged2Buf(4, 7103);
    ridge = _nIO[2];
  }
  _nIO[0] = x * 0.042; _nIO[1] = z * 0.042; fbm2Buf(3, 7211);
  const detail = _nIO[2];

  let y = -4.5 + canyonTerrace * (9.5 + ridge * 9.0) + detail * 2.2;
  y = mix(y, -16.5 + detail * 1.2, channel);
  _s2Out[0] = clamp(y, -18, 12.5);
  _s2Out[1] = channel;
  _s2Out[2] = canyonTerrace;
  _s2Out[3] = ridge;
  _s2Out[4] = rz;
  _s2Out[5] = dist;
}

function evalScene2HeightWithRowInto(x, z, rz, riverWidth) {
  _s2In[0] = x; _s2In[1] = z; _s2In[2] = rz; _s2In[3] = riverWidth;
  evalScene2HeightWithRowBuf();
}

function evalScene2HeightInto(x, z) {
  const rz = evalScene2RiverZ(x);
  const riverWidth = 22 + 6 * Math.sin(x * 0.011 + 1.7);
  evalScene2HeightWithRowInto(x, z, rz, riverWidth);
}

export function evalScene2Height(x, z) {
  evalScene2HeightInto(x, z);
  return {
    y: _s2Out[0],
    channel: _s2Out[1],
    canyonTerrace: _s2Out[2],
    ridge: _s2Out[3],
    rz: _s2Out[4],
    dist: _s2Out[5]
  };
}

export function createScene2AssetsStepper(cfg, onProgress) {
  const WIDTH = 250;
  const HEIGHT = 1500;
  const geometries = new Array(6);
  const textures = new Array(6);

  const segX = cfg.scene2Seg;
  const segZ = cfg.scene2Seg;
  const texSize = cfg.scene2TileTexSize;
  const coarseN = cfg.scene2Coarse;
  const flowW = cfg.scene2FlowW;
  const flowH = cfg.scene2FlowH;
  const smokeSize = cfg.scene2SmokeSize;

  const coarseY = new Float32Array(coarseN * coarseN);
  const coarseCh = new Float32Array(coarseN * coarseN);
  const coarseTer = new Float32Array(coarseN * coarseN);
  const coarseDist = new Float32Array(coarseN * coarseN);

  const flowBytes = new Uint8Array(flowW * flowH * 4);
  const maskBytes = new Uint8Array(flowW * flowH * 4);
  const smokeBytes = new Uint8Array(smokeSize * smokeSize * 4);

  const lx = 0.52;
  const ly = 0.72;
  const lz = 0.46;

  // Phases: 0=6 geoms, 1=6 tile textures, 2=flow+mask (chunked), 3=smoke (chunked), 4=trails
  let phase = 0;
  let tileIdx = 0;
  let tileSubPhase = 0;
  let rowCursor = 0;
  let currentBytes = null;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        const cols = segZ + 1;
        const rows = segX + 1;
        const inv2StepX = segX / (2 * WIDTH);
        const inv2StepZ = segZ / (2 * WIDTH);
        const gridY = new Float32Array(rows * cols);

        while (tileIdx < 6) {
          const xMax = (3 - tileIdx) * WIDTH;
          const xMin = (2 - tileIdx) * WIDTH;
          const vertCount = rows * cols;
          const positions = new Float32Array(vertCount * 3);
          const normals = new Float32Array(vertCount * 3);
          const uvs = new Float32Array(vertCount * 2);

          for (let ix = 0; ix < rows; ix++) {
            const x = mix(xMin, xMax, ix / segX);
            const rz = evalScene2RiverZ(x);
            const riverWidth = 22 + 6 * Math.sin(x * 0.011 + 1.7);
            const rowOff = ix * cols;
            for (let iz = 0; iz < cols; iz++) {
              const z = mix(-125, 125, iz / segZ);
              evalScene2HeightWithRowInto(x, z, rz, riverWidth);
              gridY[rowOff + iz] = _s2Out[0];
            }
          }

          for (let ix = 0; ix < rows; ix++) {
            const ix0 = ix > 0 ? ix - 1 : 0;
            const ix1 = ix < segX ? ix + 1 : segX;
            const uRow = ix / segX;
            const x = mix(xMin, xMax, uRow);
            const rowOff = ix * cols;
            const r0 = ix0 * cols;
            const r1 = ix1 * cols;
            for (let iz = 0; iz < cols; iz++) {
              const iz0 = iz > 0 ? iz - 1 : 0;
              const iz1 = iz < segZ ? iz + 1 : segZ;
              const uCol = iz / segZ;
              const z = mix(-125, 125, uCol);
              const idx = rowOff + iz;
              const y = gridY[idx];

              const dx = (gridY[r1 + iz] - gridY[r0 + iz]) * inv2StepX;
              const dz = (gridY[rowOff + iz1] - gridY[rowOff + iz0]) * inv2StepZ;
              const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);

              positions[idx * 3] = x;
              positions[idx * 3 + 1] = y;
              positions[idx * 3 + 2] = z;
              normals[idx * 3] = -dx * inv;
              normals[idx * 3 + 1] = inv;
              normals[idx * 3 + 2] = -dz * inv;
              uvs[idx * 2] = uCol;
              uvs[idx * 2 + 1] = uRow;
            }
          }

          const indices = new Uint16Array(segX * segZ * 6);
          let ptr = 0;
          for (let ix = 0; ix < segX; ix++) {
            const rowOff = ix * cols;
            for (let iz = 0; iz < segZ; iz++) {
              const a = rowOff + iz;
              const b = a + 1;
              const c = a + cols;
              const d = c + 1;
              indices[ptr++] = a;
              indices[ptr++] = b;
              indices[ptr++] = c;
              indices[ptr++] = b;
              indices[ptr++] = d;
              indices[ptr++] = c;
            }
          }

          geometries[tileIdx] = { positions, normals, uvs, indices };
          tileIdx++;
          if (onProgress) onProgress((tileIdx / 6) * 0.08);
          if (deadline && getNow() >= deadline) return false;
        }

        phase = 1;
        tileIdx = 0;
        tileSubPhase = 0;
        rowCursor = 0;
      }

      if (phase === 1) {
        const invTex = 1 / texSize;
        const tileStepX = HEIGHT / 6;
        const coarseStepM = tileStepX / (coarseN - 1);
        const invCoarseSpan = 1 / (coarseN - 1);
        const invCoarseStep2 = 1 / (2 * coarseStepM);
        const invCoarseStep1 = 1 / coarseStepM;

        while (tileIdx < 6) {
          const tileBaseX = ((5 - tileIdx) / 6 - 0.5) * HEIGHT;

          if (tileSubPhase === 0) {
            if (!currentBytes) currentBytes = new Uint8Array(texSize * texSize * 4);
            while (rowCursor < coarseN) {
              const gyEnd = Math.min(coarseN, rowCursor + 16);
              for (let gy = rowCursor; gy < gyEnd; gy++) {
                const localV = gy * invCoarseSpan;
                const x = tileBaseX + localV * tileStepX;
                const rz = evalScene2RiverZ(x);
                const riverWidth = 22 + 6 * Math.sin(x * 0.011 + 1.7);
                _s2In[0] = x;
                _s2In[2] = rz;
                _s2In[3] = riverWidth;
                const rowOff = gy * coarseN;
                for (let gx = 0; gx < coarseN; gx++) {
                  _s2In[1] = (gx * invCoarseSpan - 0.5) * WIDTH;
                  evalScene2HeightWithRowBuf();
                  const ci = rowOff + gx;
                  coarseY[ci] = _s2Out[0];
                  coarseCh[ci] = _s2Out[1];
                  coarseTer[ci] = _s2Out[2];
                  coarseDist[ci] = _s2Out[5];
                }
              }
              rowCursor = gyEnd;
              if (onProgress) onProgress(0.08 + ((tileIdx + (rowCursor / coarseN) * 0.35) / 6) * 0.72);
              if (deadline && getNow() >= deadline) return false;
            }
            tileSubPhase = 1;
            rowCursor = 0;
          }

          if (tileSubPhase === 1) {
            const bytes = currentBytes;
            const scaleToCoarse = (coarseN - 1) * invTex;
            while (rowCursor < texSize) {
              const pyEnd = Math.min(texSize, rowCursor + 16);
              for (let py = rowCursor; py < pyEnd; py++) {
                const localV = (py + 0.5) * invTex;
                const x = tileBaseX + localV * tileStepX;
                const rz = evalScene2RiverZ(x);

                const bioMix = 0.5 + 0.5 * Math.sin(x * 0.0055);
                const bioR = 24 + 68 * bioMix;
                const bioG = 212 - 44 * bioMix;
                const bioB = 248 + 7 * bioMix;

                const fy = (py + 0.5) * scaleToCoarse;
                const gy0 = fy | 0;
                const gy1 = gy0 + 1 < coarseN ? gy0 + 1 : gy0;
                const ty = fy - gy0;
                const gyPrev = gy0 > 0 ? gy0 - 1 : 0;
                const gyNext = gy0 + 1 < coarseN ? gy0 + 1 : coarseN - 1;
                const invStepX = gyNext - gyPrev === 2 ? invCoarseStep2 : invCoarseStep1;

                const row0 = gy0 * coarseN;
                const row1 = gy1 * coarseN;
                const rowPrev = gyPrev * coarseN;
                const rowNext = gyNext * coarseN;
                const outRow = py * texSize;
                const xStrata = x * 0.055;
                const xCanopy = x * 0.14;
                const xRiver = x * 0.05;

                for (let px = 0; px < texSize; px++) {
                  const fullU = (px + 0.5) * invTex;
                  const z = (fullU - 0.5) * WIDTH;

                  const fx = (px + 0.5) * scaleToCoarse;
                  const gx0 = fx | 0;
                  const gx1 = gx0 + 1 < coarseN ? gx0 + 1 : gx0;
                  const tx = fx - gx0;

                  const i00 = row0 + gx0;
                  const i10 = row0 + gx1;
                  const i01 = row1 + gx0;
                  const i11 = row1 + gx1;

                  const ch0 = coarseCh[i00] + (coarseCh[i10] - coarseCh[i00]) * tx;
                  const ch1 = coarseCh[i01] + (coarseCh[i11] - coarseCh[i01]) * tx;
                  const channel = ch0 + (ch1 - ch0) * ty;

                  const ter0 = coarseTer[i00] + (coarseTer[i10] - coarseTer[i00]) * tx;
                  const ter1 = coarseTer[i01] + (coarseTer[i11] - coarseTer[i01]) * tx;
                  const canyonTerrace = ter0 + (ter1 - ter0) * ty;

                  const d0 = coarseDist[i00] + (coarseDist[i10] - coarseDist[i00]) * tx;
                  const d1 = coarseDist[i01] + (coarseDist[i11] - coarseDist[i01]) * tx;
                  const dist = d0 + (d1 - d0) * ty;

                  const gxPrev = gx0 > 0 ? gx0 - 1 : 0;
                  const gxNext = gx0 + 1 < coarseN ? gx0 + 1 : coarseN - 1;
                  const invStepZ = gxNext - gxPrev === 2 ? invCoarseStep2 : invCoarseStep1;

                  const dx = (coarseY[rowNext + gx0] - coarseY[rowPrev + gx0]) * invStepX;
                  const dz = (coarseY[row0 + gxNext] - coarseY[row0 + gxPrev]) * invStepZ;
                  const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
                  const ndl = saturate((-dx * lx + ly - dz * lz) * inv);

                  let canopyNoise = 0;
                  if (canyonTerrace > 0.001) {
                    _nIO[0] = xCanopy; _nIO[1] = z * 0.14; ridged2Buf(3, 7717);
                    canopyNoise = _nIO[2];
                  }
                  const baseMix = canyonTerrace * canopyNoise;
                  let r = 6 + 14 * baseMix;
                  let g = 11 + 27 * baseMix;
                  let b = 24 + 38 * baseMix;

                  if (ndl > 0.001 && channel < 0.999) {
                    _nIO[0] = xStrata; _nIO[1] = z * 0.055; ridged2Buf(3, 7603);
                    const strata = _nIO[2];
                    const moonSlate = saturate(POW_13_LUT[(ndl * 256 + 0.5) | 0] * (0.45 + 0.55 * strata) * (1 - channel * 0.85));
                    r += (98 - r) * moonSlate;
                    g += (138 - g) * moonSlate;
                    b += (192 - b) * moonSlate;
                  }

                  const bankGlow = smoothstep(8, 0, Math.abs(dist - 16)) * 0.22;
                  if (channel > 0.005 || bankGlow > 0.001) {
                    let glow = bankGlow;
                    if (channel > 0.005) {
                      const riverCore = POW_145_LUT[(channel * 256 + 0.5) | 0];
                      _nIO[0] = xRiver; _nIO[1] = z * 0.05; fbm2Buf(3, 7823);
                      const riverCurrent = 0.5 + 0.5 * Math.sin((z - rz) * 0.42 + _nIO[2] * 4.5);
                      glow += riverCore * (0.48 + 0.68 * riverCurrent);
                    }
                    const sg = glow > 1 ? 1 : glow;
                    r += (bioR - r) * sg;
                    g += (bioG - g) * sg;
                    b += (bioB - b) * sg;
                  }

                  const o = (outRow + px) << 2;
                  const cr = (r + 0.5) | 0;
                  const cg = (g + 0.5) | 0;
                  const cb = (b + 0.5) | 0;
                  bytes[o] = cr < 0 ? 0 : cr > 255 ? 255 : cr;
                  bytes[o + 1] = cg < 0 ? 0 : cg > 255 ? 255 : cg;
                  bytes[o + 2] = cb < 0 ? 0 : cb > 255 ? 255 : cb;
                  bytes[o + 3] = 255;
                }
              }
              rowCursor = pyEnd;
              if (onProgress) onProgress(0.08 + ((tileIdx + 0.35 + (rowCursor / texSize) * 0.65) / 6) * 0.72);
              if (deadline && getNow() >= deadline) return false;
            }

            textures[tileIdx] = { data: bytes, width: texSize, height: texSize };
            currentBytes = null;
            tileIdx++;
            tileSubPhase = 0;
            rowCursor = 0;
          }
        }
        phase = 2;
        rowCursor = 0;
      }

      if (phase === 2) {
        // C. FLOW RG Texture & TRAILS Mask (chunked)
        const aspectRatio = (HEIGHT / WIDTH) * 0.16;
        while (rowCursor < flowH) {
          const pyEnd = Math.min(flowH, rowCursor + 64);
          for (let py = rowCursor; py < pyEnd; py++) {
            const fullV = (py + 0.5) / flowH;
            const x = (fullV - 0.5) * HEIGHT;
            const rz = evalScene2RiverZ(x);
            const riverWidth = 22 + 6 * Math.sin(x * 0.011 + 1.7);
            const chLo = riverWidth * 0.35;
            const chHi = riverWidth * 1.45;
            const dzdx = evalScene2RiverDeriv(x);
            const tU = -dzdx * aspectRatio;
            const tV = -1.0;
            const invTLen = 1 / Math.sqrt(tU * tU + tV * tV);
            const nU = tU * invTLen;
            const nV = tV * invTLen;

            const xMaskR = smoothstep(10, 110, x) * (1 - smoothstep(290, 410, x));
            const xMaskG = smoothstep(-230, -130, x) * (1 - smoothstep(50, 170, x));
            const xMaskB = smoothstep(-550, -440, x) * (1 - smoothstep(-200, -90, x));
            const anyXMask = xMaskR > 0 || xMaskG > 0 || xMaskB > 0;
            const xOrg = x * 0.025;
            const rowOff = py * flowW;

            for (let px = 0; px < flowW; px++) {
              const fullU = (px + 0.5) / flowW;
              const z = (fullU - 0.5) * WIDTH;
              const dist = Math.abs(z - rz);
              const channel = 1 - smoothstep(chLo, chHi, dist);

              const speed = channel * 0.92;
              const fu = clamp(nU * speed, -1, 1);
              const fv = clamp(nV * speed, -1, 1);

              const o = (rowOff + px) << 2;
              flowBytes[o] = clamp(Math.round(128 + fu * 124), 1, 255);
              flowBytes[o + 1] = clamp(Math.round(128 + fv * 124), 1, 255);
              flowBytes[o + 2] = 128;
              flowBytes[o + 3] = 255;

              if (anyXMask && dist < 108) {
                const radialMask = 1 - smoothstep(18, 108, dist);
                _nIO[0] = xOrg; _nIO[1] = z * 0.025; noise2DBuf(7901);
                const organic = 0.72 + 0.28 * (_nIO[2] * 0.5 + 0.5);
                const radOrg = radialMask * organic;
                maskBytes[o] = clamp(Math.round(saturate(xMaskR * radOrg) * 255), 0, 255);
                maskBytes[o + 1] = clamp(Math.round(saturate(xMaskG * radOrg) * 255), 0, 255);
                maskBytes[o + 2] = clamp(Math.round(saturate(xMaskB * radOrg) * 255), 0, 255);
              }
              maskBytes[o + 3] = 255;
            }
          }
          rowCursor = pyEnd;
          if (onProgress) onProgress(0.80 + (rowCursor / flowH) * 0.08);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 3;
        rowCursor = 0;
      }

      if (phase === 3) {
        // D. SMOKE Seamless Wispy Aurora Texture (chunked)
        const invSmoke = 1 / smokeSize;
        while (rowCursor < smokeSize) {
          const pyEnd = Math.min(smokeSize, rowCursor + 16);
          for (let py = rowCursor; py < pyEnd; py++) {
            const v = py * invSmoke;
            const rowOff = py * smokeSize;
            for (let px = 0; px < smokeSize; px++) {
              const u = px * invSmoke;
              _nIO[0] = u; _nIO[1] = v; periodicFbm2Buf(4, 4, 8101);
              const rCh = saturate(_nIO[2] * 1.15 + 0.45);
              _nIO[0] = u + 0.23; _nIO[1] = v; periodicFbm2Buf(4, 4, 8209);
              const gCh = saturate(_nIO[2] * 1.15 + 0.45);
              _nIO[0] = u + 0.57; _nIO[1] = v; periodicFbm2Buf(4, 4, 8317);
              const bCh = saturate(_nIO[2] * 1.15 + 0.45);
              const o = (rowOff + px) << 2;
              smokeBytes[o] = clamp(Math.round(Math.pow(rCh, 1.35) * 245), 0, 255);
              smokeBytes[o + 1] = clamp(Math.round(Math.pow(gCh, 1.35) * 245), 0, 255);
              smokeBytes[o + 2] = clamp(Math.round(Math.pow(bCh, 1.35) * 245), 0, 255);
              smokeBytes[o + 3] = 255;
            }
          }
          rowCursor = pyEnd;
          if (onProgress) onProgress(0.88 + (rowCursor / smokeSize) * 0.10);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 4;
      }

      // E. 3 Aurora/Mist Ribbon Geometries TRAIL_0..2
      const trailRanges = [
        [380, 40, 0.0],
        [140, -200, 1.8],
        [-120, -520, 3.6]
      ];
      const trailGeometries = trailRanges.map(([xStart, xEnd, phaseVal]) => {
        const steps = 110;
        const posArr = new Float32Array((steps + 1) * 2 * 3);
        const offArr = new Float32Array((steps + 1) * 2 * 3);
        const sideArr = new Float32Array((steps + 1) * 2);
        const distArr = new Float32Array((steps + 1) * 2);
        const idxArr = new Uint16Array(steps * 6);

        const ptsX = new Float32Array(steps + 1);
        const ptsY = new Float32Array(steps + 1);
        const ptsZ = new Float32Array(steps + 1);
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = mix(xStart, xEnd, t);
          ptsX[i] = x;
          ptsY[i] = 5.0 + Math.sin(t * Math.PI * 2.0 + phaseVal) * 1.2;
          ptsZ[i] = evalScene2RiverZ(x) + Math.sin(t * Math.PI * 3.0 + phaseVal) * 22;
        }

        let cumDist = 0;
        for (let i = 0; i <= steps; i++) {
          if (i > 0) {
            const ddx = ptsX[i] - ptsX[i - 1];
            const ddy = ptsY[i] - ptsY[i - 1];
            const ddz = ptsZ[i] - ptsZ[i - 1];
            cumDist += Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
          }
          const iPrev = i > 0 ? i - 1 : 0;
          const iNext = i < steps ? i + 1 : steps;
          const tx = ptsX[iNext] - ptsX[iPrev];
          const tz = ptsZ[iNext] - ptsZ[iPrev];
          const len = Math.sqrt(tx * tx + tz * tz) || 1;
          const nx = -tz / len;
          const nz = tx / len;

          for (let s = 0; s < 2; s++) {
            const sideVal = s === 0 ? -1 : 1;
            const vIdx = i * 2 + s;
            posArr[vIdx * 3] = ptsX[i];
            posArr[vIdx * 3 + 1] = ptsY[i];
            posArr[vIdx * 3 + 2] = ptsZ[i];
            offArr[vIdx * 3] = nx * sideVal;
            offArr[vIdx * 3 + 1] = 0;
            offArr[vIdx * 3 + 2] = nz * sideVal;
            sideArr[vIdx] = sideVal;
            distArr[vIdx] = cumDist;
          }
        }

        let ptr = 0;
        for (let i = 0; i < steps; i++) {
          const a = i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          idxArr[ptr++] = a;
          idxArr[ptr++] = b;
          idxArr[ptr++] = c;
          idxArr[ptr++] = b;
          idxArr[ptr++] = d;
          idxArr[ptr++] = c;
        }

        return { posArr, offArr, sideArr, distArr, idxArr };
      });

      if (onProgress) onProgress(1);
      result = {
        geometries,
        textures,
        flowTex: { data: flowBytes, width: flowW, height: flowH },
        trailsMaskTex: { data: maskBytes, width: flowW, height: flowH },
        smokeTex: { data: smokeBytes, width: smokeSize, height: smokeSize },
        trailGeometries
      };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

// ============================================================================
// 5. Scene 3 — Night Mirror Lake + Rocky Shores + Water Normal Map + Clouds
// ============================================================================
function evalScene3LandHeightBuf() {
  const x = _s3In[0];
  const z = _s3In[1];
  const ax = x < 0 ? -x : x;
  const foreBasin = smoothstep(240, 540, z);
  const lateralShore = smoothstep(mix(155, 640, foreBasin), mix(340, 960, foreBasin), ax);
  const farShoreBase = smoothstep(-640, -780, z);
  const farShore = farShoreBase > 0 ? farShoreBase * (1 - 0.55 * Math.exp(-(x * x) * (1 / 67600))) : 0;

  let islands = 0;
  if (z > -640 && z < 340 && ax < 520) {
    const d1x = (x + 225) * (1 / 72);
    const d1z = (z + 180) * (1 / 88);
    const d2x = (x - 235) * (1 / 68);
    const d2z = (z + 340) * (1 / 92);
    const d3x = (x + 195) * (1 / 56);
    const d3z = (z - 95) * (1 / 64);
    const d4x = (x - 205) * (1 / 58);
    const d4z = (z - 40) * (1 / 72);
    const isl1 = Math.exp(-(d1x * d1x + d1z * d1z));
    const isl2 = Math.exp(-(d2x * d2x + d2z * d2z));
    const isl3 = Math.exp(-(d3x * d3x + d3z * d3z));
    const isl4 = Math.exp(-(d4x * d4x + d4z * d4z));
    islands = saturate((isl1 + isl2 + isl3 + isl4) * 1.15);
  }

  let landMask = lateralShore > farShore ? lateralShore : farShore;
  if (islands > landMask) landMask = islands;
  if (landMask > 1) landMask = 1;

  if (landMask <= 1e-6) {
    _s3Out[0] = -50;
    _s3Out[1] = 0;
    _s3Out[2] = 1;
    _s3Out[3] = 0;
    return;
  }

  _nIO[0] = x * 0.0055 + 4.2; _nIO[1] = z * 0.0055 - 2.9; ridged2Buf(5, 9103);
  const ridge = _nIO[2];
  _nIO[0] = x * 0.018; _nIO[1] = z * 0.018; fbm2Buf(3, 9209);
  const rock = _nIO[2];
  const landElevation = (26 + ridge * 92 + rock * 14) * Math.pow(landMask, 1.15);
  const y = clamp(-50 + landElevation, -52, 88);
  _s3Out[0] = y;
  _s3Out[1] = landMask;
  _s3Out[2] = saturate(1 - smoothstep(-45, -33.5, y));
  _s3Out[3] = ridge;
}

function evalScene3LandHeightInto(x, z) {
  _s3In[0] = x; _s3In[1] = z;
  evalScene3LandHeightBuf();
}

export function evalScene3LandHeight(x, z) {
  evalScene3LandHeightInto(x, z);
  return {
    y: _s3Out[0],
    landMask: _s3Out[1],
    waterMask: _s3Out[2],
    ridge: _s3Out[3]
  };
}

export function createScene3AssetsStepper(cfg, onProgress) {
  const minX = -1750;
  const maxX = 1750;
  const minZ = -1150;
  const maxZ = 1180;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  const wSegX = cfg.scene3WaterSegX;
  const wSegZ = cfg.scene3WaterSegZ;
  const wCols = wSegX + 1;
  const wRows = wSegZ + 1;
  const wCount = wCols * wRows;

  const lSegX = cfg.scene3LandSegX;
  const lSegZ = cfg.scene3LandSegZ;
  const lCols = lSegX + 1;
  const lRows = lSegZ + 1;
  const lCount = lCols * lRows;

  const size = cfg.scene3LakeTexSize;
  const coarseN = cfg.scene3Coarse;
  const abysN = cfg.scene3Abys;
  const wnSize = cfg.scene3WaterNormalSize;

  const wPos = new Float32Array(wCount * 3);
  const wNor = new Float32Array(wCount * 3);
  const wUv = new Float32Array(wCount * 2);
  const wMask = new Float32Array(wCount);

  const lPos = new Float32Array(lCount * 3);
  const lNor = new Float32Array(lCount * 3);
  const lUv = new Float32Array(lCount * 2);

  const coarseY = new Float32Array(coarseN * coarseN);
  const coarseWMask = new Float32Array(coarseN * coarseN);
  const abysGrid = new Float32Array(abysN * abysN);
  const bytes = new Uint8Array(size * size * 4);
  const wnHeight = new Float32Array(wnSize * wnSize);
  const wnBytes = new Uint8Array(wnSize * wnSize * 4);

  const lx = 0.54;
  const ly = 0.68;
  const lz = 0.49;

  // Phases: 0=water geom, 1=land geom, 2=coarse land, 3=abys grid, 4=lakeTexture, 5=wnHeight, 6=wnBytes
  let phase = 0;
  let cursor = 0;
  let waterGeometry = null;
  let landGeometry = null;
  let result = null;

  const _reflIO = new Float64Array(3);
  const evalHeroReflectionSilhouetteBuf = () => {
    const sx = _reflIO[0];
    const sz = _reflIO[1];
    const mainCone = Math.max(0, 1 - Math.abs(sx) * (1 / 305));
    const mainH = mainCone > 0 ? Math.pow(mainCone, 1.48) * 308 : 0;
    const westCone = Math.max(0, 1 - Math.abs(sx + 355) * (1 / 235));
    const westH = westCone > 0 ? Math.pow(westCone, 1.62) * 168 : 0;
    const northCone = Math.max(0, 1 - Math.abs(sx + 75) * (1 / 240));
    const northH = northCone > 0 ? Math.pow(northCone, 1.52) * 215 : 0;
    const eastCone = Math.max(0, 1 - Math.abs(sx - 620) * (1 / 225));
    const eastH = eastCone > 0 ? Math.pow(eastCone, 1.6) * 172 : 0;

    let env = mainCone;
    if (northCone * 0.85 > env) env = northCone * 0.85;
    if (westCone > env) env = westCone;
    if (eastCone > env) env = eastCone;
    if (env <= 0) { _reflIO[2] = 0; return; }

    _nIO[0] = sx * 0.0036; _nIO[1] = sz * 0.0024; fbm2Buf(3, 9907);
    const smoothContour = _nIO[2] * 22 * env;
    let peak = mainH;
    const nH = northH * 0.92;
    const wH = westH + mainH * 0.16;
    const eH = eastH + mainH * 0.1;
    if (nH > peak) peak = nH;
    if (wH > peak) peak = wH;
    if (eH > peak) peak = eH;
    _reflIO[2] = peak + smoothContour;
  };

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        while (cursor < wRows) {
          const end = Math.min(wRows, cursor + 16);
          for (let iz = cursor; iz < end; iz++) {
            const vz = iz / wSegZ;
            const z = mix(minZ, maxZ, vz);
            const uvV = mix(0.98, 0.02, vz);
            const rowOff = iz * wCols;
            for (let ix = 0; ix < wCols; ix++) {
              const ux = ix / wSegX;
              const x = mix(minX, maxX, ux);
              const idx = rowOff + ix;
              evalScene3LandHeightInto(x, z);
              wPos[idx * 3] = x;
              wPos[idx * 3 + 1] = -35.0;
              wPos[idx * 3 + 2] = z;
              wNor[idx * 3] = 0;
              wNor[idx * 3 + 1] = 1;
              wNor[idx * 3 + 2] = 0;
              wUv[idx * 2] = ux;
              wUv[idx * 2 + 1] = uvV;
              wMask[idx] = _s3Out[2];
            }
          }
          cursor = end;
          if (onProgress) onProgress((cursor / wRows) * 0.08);
          if (deadline && getNow() >= deadline) return false;
        }
        const WIdxArr = wCount > 65535 ? Uint32Array : Uint16Array;
        const wIdx = new WIdxArr(wSegX * wSegZ * 6);
        let wPtr = 0;
        for (let iz = 0; iz < wSegZ; iz++) {
          const rowOff = iz * wCols;
          for (let ix = 0; ix < wSegX; ix++) {
            const a = rowOff + ix;
            const b = a + 1;
            const c = a + wCols;
            const d = c + 1;
            wIdx[wPtr++] = a; wIdx[wPtr++] = c; wIdx[wPtr++] = b;
            wIdx[wPtr++] = b; wIdx[wPtr++] = c; wIdx[wPtr++] = d;
          }
        }
        waterGeometry = { positions: wPos, normals: wNor, uvs: wUv, mask: wMask, indices: wIdx };
        phase = 1;
        cursor = 0;
      }

      if (phase === 1) {
        while (cursor < lRows) {
          const end = Math.min(lRows, cursor + 16);
          for (let iz = cursor; iz < end; iz++) {
            const vz = iz / lSegZ;
            const z = mix(minZ, maxZ, vz);
            const uvV = mix(0.98, 0.02, vz);
            const rowOff = iz * lCols;
            for (let ix = 0; ix < lCols; ix++) {
              const ux = ix / lSegX;
              const x = mix(minX, maxX, ux);
              const idx = rowOff + ix;
              evalScene3LandHeightInto(x, z);
              lPos[idx * 3] = x;
              lPos[idx * 3 + 1] = _s3Out[0];
              lPos[idx * 3 + 2] = z;
              lUv[idx * 2] = ux;
              lUv[idx * 2 + 1] = uvV;
            }
          }
          cursor = end;
          if (onProgress) onProgress(0.08 + (cursor / lRows) * 0.06);
          if (deadline && getNow() >= deadline) return false;
        }
        const inv2StepX = lSegX / (2 * spanX);
        const inv2StepZ = lSegZ / (2 * spanZ);
        for (let iz = 0; iz < lRows; iz++) {
          const iz0 = iz > 0 ? iz - 1 : 0;
          const iz1 = iz < lSegZ ? iz + 1 : lSegZ;
          const rowOff = iz * lCols;
          const row0 = iz0 * lCols;
          const row1 = iz1 * lCols;
          for (let ix = 0; ix < lCols; ix++) {
            const ix0 = ix > 0 ? ix - 1 : 0;
            const ix1 = ix < lSegX ? ix + 1 : lSegX;
            const idx = rowOff + ix;
            const yL = lPos[(rowOff + ix0) * 3 + 1];
            const yR = lPos[(rowOff + ix1) * 3 + 1];
            const yU = lPos[(row0 + ix) * 3 + 1];
            const yD = lPos[(row1 + ix) * 3 + 1];
            const dx = (yR - yL) * inv2StepX;
            const dz = (yD - yU) * inv2StepZ;
            const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
            lNor[idx * 3] = -dx * inv;
            lNor[idx * 3 + 1] = inv;
            lNor[idx * 3 + 2] = -dz * inv;
          }
        }
        const landIndices = [];
        for (let iz = 0; iz < lSegZ; iz++) {
          const rowOff = iz * lCols;
          for (let ix = 0; ix < lSegX; ix++) {
            const a = rowOff + ix;
            const b = a + 1;
            const c = a + lCols;
            const d = c + 1;
            if (lPos[a * 3 + 1] > -38.5 || lPos[b * 3 + 1] > -38.5 || lPos[c * 3 + 1] > -38.5 || lPos[d * 3 + 1] > -38.5) {
              landIndices.push(a, c, b, b, c, d);
            }
          }
        }
        const LIdxArr = lCount > 65535 ? Uint32Array : Uint16Array;
        landGeometry = { positions: lPos, normals: lNor, uvs: lUv, indices: new LIdxArr(landIndices) };
        phase = 2;
        cursor = 0;
      }

      if (phase === 2) {
        const invC = 1 / (coarseN - 1);
        while (cursor < coarseN) {
          const gyEnd = Math.min(coarseN, cursor + 16);
          for (let gy = cursor; gy < gyEnd; gy++) {
            const shaderV = 1 - gy * invC;
            const vz = saturate((0.98 - shaderV) / 0.96);
            const z = minZ + spanZ * vz;
            const rowOff = gy * coarseN;
            _s3In[1] = z;
            for (let gx = 0; gx < coarseN; gx++) {
              _s3In[0] = minX + spanX * (gx * invC);
              evalScene3LandHeightBuf();
              coarseY[rowOff + gx] = _s3Out[0];
              coarseWMask[rowOff + gx] = _s3Out[2];
            }
          }
          cursor = gyEnd;
          if (onProgress) onProgress(0.14 + (cursor / coarseN) * 0.24);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 3;
        cursor = 0;
      }

      if (phase === 3) {
        const invA = 1 / (abysN - 1);
        while (cursor < abysN) {
          const gyEnd = Math.min(abysN, cursor + 32);
          for (let gy = cursor; gy < gyEnd; gy++) {
            const shaderV = 1 - gy * invA;
            const vz = saturate((0.98 - shaderV) / 0.96);
            const z = minZ + spanZ * vz;
            const zFbm = z * 0.0022;
            const rowOff = gy * abysN;
            for (let gx = 0; gx < abysN; gx++) {
              const x = minX + spanX * (gx * invA);
              _nIO[0] = x * 0.0022; _nIO[1] = zFbm; fbm2Buf(3, 9949);
              abysGrid[rowOff + gx] = saturate(_nIO[2] * 0.85 + 0.5);
            }
          }
          cursor = gyEnd;
          if (onProgress) onProgress(0.38 + (cursor / abysN) * 0.08);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 4;
        cursor = 0;
      }

      if (phase === 4) {
        const invSize = 1 / (size - 1);
        const scaleC = (coarseN - 1) * invSize;
        const scaleA = (abysN - 1) * invSize;
        const cStepX = spanX / (coarseN - 1);
        const cStepZ = spanZ / (0.96 * (coarseN - 1));
        const invCStepX2 = 1 / (2 * cStepX);
        const invCStepX1 = 1 / cStepX;

        while (cursor < size) {
          const pyEnd = Math.min(size, cursor + 16);
          for (let py = cursor; py < pyEnd; py++) {
            const shaderV = 1 - py * invSize;
            const vz = saturate((0.98 - shaderV) / 0.96);
            const z = minZ + spanZ * vz;
            const outRow = py * size;

            const fyC = py * scaleC;
            const gy0 = fyC | 0;
            const gy1 = gy0 + 1 < coarseN ? gy0 + 1 : gy0;
            const tyC = fyC - gy0;
            const gyPrev = gy0 > 0 ? gy0 - 1 : 0;
            const gyNext = gy0 + 1 < coarseN ? gy0 + 1 : coarseN - 1;
            const invCStepZ = 1 / ((gyNext - gyPrev) * cStepZ || cStepZ);
            const cRow0 = gy0 * coarseN;
            const cRow1 = gy1 * coarseN;
            const cRowPrev = gyPrev * coarseN;
            const cRowNext = gyNext * coarseN;

            const fyA = py * scaleA;
            const ay0 = fyA | 0;
            const ay1 = ay0 + 1 < abysN ? ay0 + 1 : ay0;
            const tyA = fyA - ay0;
            const aRow0 = ay0 * abysN;
            const aRow1 = ay1 * abysN;

            const horizonGrad = smoothstep(520, -720, z);
            const hGradR = horizonGrad * 3;
            const hGradG = horizonGrad * 7;
            const hGradB = horizonGrad * 14;
            const dzMirror = z + 690 > 0 ? z + 690 : 0;
            const invMirrorScale = 1 / (1 + dzMirror * 0.00028);
            const reflElev = dzMirror * 0.34;
            const silZMask = smoothstep(-735, -595, z);
            const reflFade = 1 - smoothstep(50, 390, z);
            const canReflect = silZMask > 0.001 && reflFade > 0.001;

            const moonCenterX = 165 + (z + 320) * 0.34;
            const invSigmaX = 1 / mix(145, 290, smoothstep(-350, 750, z));
            const moonCoreZ = 1 - smoothstep(-80, 180, z);
            const moonZAtten = (1 - 0.58 * smoothstep(60, 680, z)) * smoothstep(-1020, -680, z);
            const zStrata = z * 0.03;

            for (let px = 0; px < size; px++) {
              const x = minX + spanX * (px * invSize);
              const fxC = px * scaleC;
              const gx0 = fxC | 0;
              const gx1 = gx0 + 1 < coarseN ? gx0 + 1 : gx0;
              const txC = fxC - gx0;

              const i00 = cRow0 + gx0;
              const i10 = cRow0 + gx1;
              const i01 = cRow1 + gx0;
              const i11 = cRow1 + gx1;

              const y0 = coarseY[i00] + (coarseY[i10] - coarseY[i00]) * txC;
              const y1 = coarseY[i01] + (coarseY[i11] - coarseY[i01]) * txC;
              const hy = y0 + (y1 - y0) * tyC;

              const o = (outRow + px) << 2;

              if (hy > -35.2) {
                const gxPrev = gx0 > 0 ? gx0 - 1 : 0;
                const gxNext = gx0 + 1 < coarseN ? gx0 + 1 : coarseN - 1;
                const dx = (coarseY[cRow0 + gxNext] - coarseY[cRow0 + gxPrev]) * (gxNext - gxPrev === 2 ? invCStepX2 : invCStepX1);
                const dz = (coarseY[cRowNext + gx0] - coarseY[cRowPrev + gx0]) * invCStepZ;
                const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
                const ndl = saturate((-dx * lx + ly - dz * lz) * inv);
                _nIO[0] = x * 0.03; _nIO[1] = zStrata; ridged2Buf(3, 9851);
                const strata = _nIO[2];
                const wetEdge = 1 - smoothstep(-35.2, -29.0, hy);

                const rockT = POW_12_LUT[(ndl * 256 + 0.5) | 0] * (0.5 + 0.5 * strata);
                let r = 9 + 109 * rockT;
                let g = 16 + 138 * rockT;
                let b = 32 + 174 * rockT;

                if (wetEdge > 0.001) {
                  const wMix = wetEdge * 0.55;
                  r += (18 - r) * wMix;
                  g += (62 - g) * wMix;
                  b += (96 - b) * wMix;
                }

                const cr = (r + 0.5) | 0;
                const cg = (g + 0.5) | 0;
                const cb = (b + 0.5) | 0;
                bytes[o] = cr < 0 ? 0 : cr > 255 ? 255 : cr;
                bytes[o + 1] = cg < 0 ? 0 : cg > 255 ? 255 : cg;
                bytes[o + 2] = cb < 0 ? 0 : cb > 255 ? 255 : cb;
                bytes[o + 3] = 255;
              } else {
                const fxA = px * scaleA;
                const ax0 = fxA | 0;
                const ax1 = ax0 + 1 < abysN ? ax0 + 1 : ax0;
                const txA = fxA - ax0;
                const a0 = abysGrid[aRow0 + ax0] + (abysGrid[aRow0 + ax1] - abysGrid[aRow0 + ax0]) * txA;
                const a1 = abysGrid[aRow1 + ax0] + (abysGrid[aRow1 + ax1] - abysGrid[aRow1 + ax0]) * txA;
                const abyssalFbm = a0 + (a1 - a0) * tyA;

                const baseMix = saturate(abyssalFbm * 0.58 + horizonGrad * 0.42);
                let r = 4 + 7 * baseMix + hGradR;
                let g = 11 + 21 * baseMix + hGradG;
                let b = 26 + 38 * baseMix + hGradB;

                if (canReflect) {
                  const xSample = x * invMirrorScale;
                  if (xSample > -610 && xSample < 870) {
                    _reflIO[0] = xSample; _reflIO[1] = z; evalHeroReflectionSilhouetteBuf();
                    const profileH = _reflIO[2];
                    const inSilhouette = smoothstep(-22, 46, profileH - reflElev) * silZMask;
                    if (inSilhouette > 0.001) {
                      const mtnHeightNorm = smoothstep(0, 295, Math.min(reflElev, profileH > 0 ? profileH : 0));
                      _reflIO[0] = xSample - 18; _reflIO[1] = z; evalHeroReflectionSilhouetteBuf();
                      const hLeft = _reflIO[2];
                      _reflIO[0] = xSample + 18; _reflIO[1] = z; evalHeroReflectionSilhouetteBuf();
                      const hRight = _reflIO[2];
                      const eastSlope = saturate(0.5 + (hLeft - hRight) * (1 / 52));
                      const eastAzimuth = smoothstep(-140, 120, xSample);
                      const eastFace = (eastSlope * 0.52 + eastAzimuth * 0.48) * 0.65 + 0.35;

                      const mtnLift = saturate(mtnHeightNorm * (0.38 + 0.62 * eastFace));
                      const mtnAlpha = inSilhouette * reflFade * 0.76;
                      r += (22 + 60 * mtnLift - r) * mtnAlpha;
                      g += (48 + 80 * mtnLift - g) * mtnAlpha;
                      b += (92 + 100 * mtnLift - b) * mtnAlpha;
                    }
                  }
                }

                if (moonZAtten > 0.001) {
                  const moonDx = (x - moonCenterX) * invSigmaX;
                  const mDx2 = moonDx * moonDx;
                  if (mDx2 < 12) {
                    const moonHalo = Math.exp(-mDx2);
                    const haloMix = moonHalo * moonZAtten * 0.48;
                    r += (34 - r) * haloMix;
                    g += (76 - g) * haloMix;
                    b += (134 - b) * haloMix;

                    if (moonCoreZ > 0.001) {
                      const coreMix = Math.exp(-mDx2 * 2.5) * moonCoreZ * moonZAtten * 0.42;
                      r += (74 - r) * coreMix;
                      g += (132 - g) * coreMix;
                      b += (198 - b) * coreMix;
                    }
                  }
                }

                const wm0 = coarseWMask[i00] + (coarseWMask[i10] - coarseWMask[i00]) * txC;
                const wm1 = coarseWMask[i01] + (coarseWMask[i11] - coarseWMask[i01]) * txC;
                const waterMask = wm0 + (wm1 - wm0) * tyC;
                const shoreShade = waterMask >= 0.999 ? 1.0 : 0.38 + 0.62 * Math.pow(waterMask, 0.75);
                const cr = (r * shoreShade + 0.5) | 0;
                const cg = (g * shoreShade + 0.5) | 0;
                const cb = (b * shoreShade + 0.5) | 0;
                bytes[o] = cr < 0 ? 0 : cr > 255 ? 255 : cr;
                bytes[o + 1] = cg < 0 ? 0 : cg > 255 ? 255 : cg;
                bytes[o + 2] = cb < 0 ? 0 : cb > 255 ? 255 : cb;
                bytes[o + 3] = 255;
              }
            }
          }
          cursor = pyEnd;
          if (onProgress) onProgress(0.46 + (cursor / size) * 0.34);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 5;
        cursor = 0;
      }

      if (phase === 5) {
        const invWn = 1 / wnSize;
        while (cursor < wnSize) {
          const pyEnd = Math.min(wnSize, cursor + 24);
          for (let py = cursor; py < pyEnd; py++) {
            const v = py * invWn;
            const rowOff = py * wnSize;
            for (let px = 0; px < wnSize; px++) {
              const u = px * invWn;
              _nIO[0] = u; _nIO[1] = v; periodicFbm2Buf(3, 3, 9967);
              const w1 = _nIO[2];
              _nIO[0] = u; _nIO[1] = v; periodicFbm2Buf(6, 2, 9973);
              wnHeight[rowOff + px] = w1 * 0.75 + _nIO[2] * 0.25;
            }
          }
          cursor = pyEnd;
          if (onProgress) onProgress(0.80 + (cursor / wnSize) * 0.14);
          if (deadline && getNow() >= deadline) return false;
        }
        phase = 6;
        cursor = 0;
      }

      if (phase === 6) {
        const mask = wnSize - 1;
        const gradScale = wnSize * 0.024;
        while (cursor < wnSize) {
          const pyEnd = Math.min(wnSize, cursor + 64);
          for (let py = cursor; py < pyEnd; py++) {
            const rowOff = py * wnSize;
            const rowNext = ((py + 1) & mask) * wnSize;
            for (let px = 0; px < wnSize; px++) {
              const h0 = wnHeight[rowOff + px];
              const hU = wnHeight[rowOff + ((px + 1) & mask)];
              const hV = wnHeight[rowNext + px];
              const dx = (hU - h0) * gradScale;
              const dy = (hV - h0) * gradScale;
              const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
              const o = (rowOff + px) << 2;
              wnBytes[o] = clamp(Math.round(((-dx * inv) * 0.5 + 0.5) * 255), 0, 255);
              wnBytes[o + 1] = clamp(Math.round(((-dy * inv) * 0.5 + 0.5) * 255), 0, 255);
              wnBytes[o + 2] = clamp(Math.round((inv * 0.5 + 0.5) * 255), 0, 255);
              wnBytes[o + 3] = 255;
            }
          }
          cursor = pyEnd;
          if (onProgress) onProgress(0.94 + (cursor / wnSize) * 0.06);
          if (deadline && getNow() >= deadline) return false;
        }

        result = {
          waterGeometry,
          landGeometry,
          lakeTex: { data: bytes, width: size, height: size },
          waterNormalTex: { data: wnBytes, width: wnSize, height: wnSize }
        };
        return true;
      }

      return true;
    },
    getResult() {
      return result;
    }
  };
}

export function createCloudTexturesStepper(cfg, onProgress) {
  const size = cfg.cloudTexSize;
  const invSize = 1 / (size - 1);
  const seeds = [10103, 10211, 10331];
  const textures = new Array(3);
  let idx = 0;
  let pyCursor = 0;
  let curData = null;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;
      while (idx < 3) {
        if (!curData) curData = new Uint8Array(size * size * 4);
        const seed = seeds[idx];
        const stretchX = idx === 1 ? 1.28 : 1.1;
        const stretchY = idx === 2 ? 1.35 : 1.55;
        const offX = idx * 3.1;
        const offY = -idx * 1.9;
        const billowSeed = seed + 71;

        while (pyCursor < size) {
          const pyEnd = Math.min(size, pyCursor + 32);
          for (let py = pyCursor; py < pyEnd; py++) {
            const ny = (py * invSize * 2 - 1) * stretchY;
            const ny2 = ny * ny;
            if (ny2 >= 1.0) continue;
            const rowOff = py * size;
            const fbmY = ny * 2.4 + offY;
            const billowY = ny * 3.1;
            for (let px = 0; px < size; px++) {
              const nx = (px * invSize * 2 - 1) * stretchX;
              const r2 = nx * nx + ny2;
              if (r2 >= 1.0) continue;
              const radial = Math.pow(1 - Math.sqrt(r2), 1.75);
              _nIO[0] = nx * 2.4 + offX; _nIO[1] = fbmY; fbm2Buf(5, seed);
              const fbm = _nIO[2] * 0.5 + 0.5;
              _nIO[0] = nx * 3.1; _nIO[1] = billowY; ridged2Buf(3, billowSeed);
              const billow = _nIO[2];
              const density = saturate(radial * (fbm * 0.85 + billow * 0.45) * 1.35);
              const val = clamp(Math.round(smoothstep(0.06, 0.88, density) * 255), 0, 255);
              const o = (rowOff + px) << 2;
              curData[o] = val;
              curData[o + 1] = val;
              curData[o + 2] = val;
              curData[o + 3] = val;
            }
          }
          pyCursor = pyEnd;
          if (onProgress) onProgress((idx + pyCursor / size) / 3);
          if (deadline && getNow() >= deadline) return false;
        }

        textures[idx] = { data: curData, width: size, height: size };
        curData = null;
        pyCursor = 0;
        idx++;
      }

      result = { textures };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

// ============================================================================
// 6. Sculpted Forest InstancedMesh Placement Generators (Pure Math)
// ============================================================================
function sampleTerrainNormalYInto(yFn, x, z, eps = 2.5) {
  const yL = yFn(x - eps, z);
  const yR = yFn(x + eps, z);
  const yU = yFn(x, z - eps);
  const yD = yFn(x, z + eps);
  const inv2Eps = 1 / (2 * eps);
  const dx = (yR - yL) * inv2Eps;
  const dz = (yD - yU) * inv2Eps;
  const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
  _tnOut[0] = -dx * inv;
  _tnOut[1] = inv;
  _tnOut[2] = -dz * inv;
}

const _qTilt = [0, 0, 0, 1];
const _qYaw = [0, 0, 0, 1];
const _qCombined = [0, 0, 0, 1];

function pushTreeInstanceMatrix(bucketList, x, y, z, nx, ny, nz, yaw, scale, heightVariance = 1.0, sinkY = 0.5) {
  let tx = nx * 0.14;
  let ty = mix(1.0, ny, 0.14);
  let tz = nz * 0.14;
  const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
  tx /= tLen; ty /= tLen; tz /= tLen;

  quatSetFromUpToUnit(_qTilt, tx, ty, tz);
  quatSetFromAxisAngle(_qYaw, 0, 1, 0, yaw);
  quatMultiplyInto(_qCombined, _qTilt, _qYaw);
  quatNormalize(_qCombined);

  pushComposedMat4(bucketList, x, y - sinkY, z, _qCombined, scale, scale * heightVariance, scale);
}

const SCENE1_FLIGHT_WAYPOINTS = [
  [0, 240], [66, 12], [145, -150], [232, -315], [298, -485], [340, -655],
  [275, -835], [176, -1015], [4, -1202], [-170, -1390], [-178, -1592],
  [-140, -1795], [-42, -1962], [64, -2120], [126, -2258], [168, -2390]
];
const _flightSegCount = SCENE1_FLIGHT_WAYPOINTS.length - 1;
const _flightAX = new Float64Array(_flightSegCount);
const _flightAZ = new Float64Array(_flightSegCount);
const _flightVX = new Float64Array(_flightSegCount);
const _flightVZ = new Float64Array(_flightSegCount);
const _flightInvLenSq = new Float64Array(_flightSegCount);
for (let i = 0; i < _flightSegCount; i++) {
  const ax = SCENE1_FLIGHT_WAYPOINTS[i][0];
  const az = SCENE1_FLIGHT_WAYPOINTS[i][1];
  const vx = SCENE1_FLIGHT_WAYPOINTS[i + 1][0] - ax;
  const vz = SCENE1_FLIGHT_WAYPOINTS[i + 1][1] - az;
  _flightAX[i] = ax; _flightAZ[i] = az; _flightVX[i] = vx; _flightVZ[i] = vz;
  _flightInvLenSq[i] = 1 / (vx * vx + vz * vz || 1);
}

function minLateralDistSqToCameraFlight(x, z) {
  let minDistSq = Infinity;
  for (let i = 0; i < _flightSegCount; i++) {
    const ax = _flightAX[i];
    const az = _flightAZ[i];
    const vx = _flightVX[i];
    const vz = _flightVZ[i];
    const rawT = ((x - ax) * vx + (z - az) * vz) * _flightInvLenSq[i];
    const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
    const dx = x - (ax + vx * t);
    const dz = z - (az + vz * t);
    const dSq = dx * dx + dz * dz;
    if (dSq < minDistSq) minDistSq = dSq;
  }
  return minDistSq;
}

function evalScene2YOnly(x, z) {
  evalScene2HeightInto(x, z);
  return _s2Out[0];
}

function evalScene3YOnly(x, z) {
  evalScene3LandHeightInto(x, z);
  return _s3Out[0];
}

export function createScene1TreeMatricesStepper(cfg, onProgress) {
  const target = cfg.scene1TreeTarget;
  const buckets = [[], [], []];
  const rand = mulberry32(303030);
  let planted = 0;
  let attempts = 0;
  const minFlightDistSq = 56 * 56;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;
      while (planted < target && attempts < 24000) {
        const batchEnd = Math.min(24000, attempts + 400);
        while (planted < target && attempts < batchEnd) {
          attempts++;
          const side = attempts % 2 === 0 ? -1 : 1;
          const z = mix(-1120, 140, rand());
          sampleRavineInto(z);
          const rvX = _rvOut[1];
          const x = rvX - 15 + side * (88 + Math.pow(rand(), 1.28) * 520);
          if (x < -660 || x > 760) continue;
          if (Math.abs(x - rvX) < 34) continue;
          if (minLateralDistSqToCameraFlight(x, z) < minFlightDistSq) continue;

          const hy = evalScene1CompositeY(x, z);
          if (hy < -242 || hy > 95) continue;

          const forestDensity = fbm2(x * 0.012, z * 0.012, 3, 2441) * 0.5 + 0.5;
          if (forestDensity < 0.24) continue;

          sampleTerrainNormalYInto(evalScene1CompositeY, x, z, 2.5);
          if (_tnOut[1] < 0.52) continue;

          const clampedScale = clamp(mix(1.85, 3.6, Math.pow(rand(), 0.7)), 1.85, 3.6);
          const treeTopY = hy + clampedScale * 17.0;
          const projScale = 310 / Math.max(25, 240 - z);
          const projX = x * projScale;
          const projTopY = 58 + (treeTopY - 58) * projScale;
          const projBaseY = 58 + (hy - 2 - 58) * projScale;
          if (Math.abs(projX) < 126 && projTopY > 50 && projBaseY < 98) continue;

          const sinkY = 0.75 + (1 - _tnOut[1]) * 2.4;
          const heightVar = 0.94 + rand() * 0.14;
          const yaw = rand() * Math.PI * 2;
          const spRoll = rand();
          const speciesIdx = spRoll < 0.46 ? 0 : spRoll < 0.75 ? 1 : 2;
          pushTreeInstanceMatrix(buckets[speciesIdx], x, hy, z, _tnOut[0], _tnOut[1], _tnOut[2], yaw, clampedScale, heightVar, sinkY);
          planted++;
        }
        if (onProgress) onProgress(planted / target);
        if (deadline && getNow() >= deadline && planted < target && attempts < 24000) return false;
      }

      if (onProgress) onProgress(1);
      result = {
        Tree_AlpineSpruce: new Float32Array(buckets[0]),
        Tree_GnarledPine: new Float32Array(buckets[1]),
        Tree_SanctuaryCedar: new Float32Array(buckets[2])
      };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

export function createScene2TreeMatricesStepper(cfg, onProgress) {
  const perTile = cfg.scene2TreesPerTile;
  let result = null;
  return {
    step() {
      if (result) return true;
      const buckets = [[], [], []];
      const WIDTH = 250;
      const rand = mulberry32(7307);

      for (let tile = 0; tile < 6; tile++) {
        const xMax = (3 - tile) * WIDTH;
        const xMin = (2 - tile) * WIDTH;
        let planted = 0;
        let tries = 0;
        while (planted < perTile && tries < 1400) {
          tries++;
          const px = mix(xMin + 8, xMax - 8, rand());
          const pz = mix(-116, 116, rand());
          evalScene2HeightInto(px, pz);
          if (_s2Out[1] > 0.08 || _s2Out[5] < 28 || _s2Out[2] < 0.42) continue;
          const hy = _s2Out[0];
          const density = fbm2(px * 0.03, pz * 0.03, 2, 7411) * 0.5 + 0.5;
          if (density < 0.32) continue;
          sampleTerrainNormalYInto(evalScene2YOnly, px, pz, 1.4);
          if (_tnOut[1] < 0.72) continue;
          const scale = mix(1.1, 2.0, Math.pow(rand(), 0.75));
          const heightVar = 0.94 + rand() * 0.12;
          const yaw = rand() * Math.PI * 2;
          const spRoll = rand();
          const speciesIdx = spRoll < 0.45 ? 0 : spRoll < 0.74 ? 1 : 2;
          pushTreeInstanceMatrix(buckets[speciesIdx], px, hy, pz, _tnOut[0], _tnOut[1], _tnOut[2], yaw, scale, heightVar, 1.45);
          planted++;
        }
      }
      if (onProgress) onProgress(1);
      result = {
        Tree_AlpineSpruce: new Float32Array(buckets[0]),
        Tree_GnarledPine: new Float32Array(buckets[1]),
        Tree_SanctuaryCedar: new Float32Array(buckets[2])
      };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

export function createScene3TreeMatricesStepper(cfg, onProgress) {
  const target = cfg.scene3TreeTarget;
  let result = null;
  return {
    step() {
      if (result) return true;
      const buckets = [[], [], []];
      const rand = mulberry32(9311);
      let planted = 0;
      let attempts = 0;
      while (planted < target && attempts < 6800) {
        attempts++;
        const side = attempts % 2 === 0 ? -1 : 1;
        const x = side * (168 + Math.pow(rand(), 0.72) * 880);
        const z = mix(-860, 460, rand());
        evalScene3LandHeightInto(x, z);
        if (_s3Out[0] < -33.2) continue;
        const hy = _s3Out[0];
        sampleTerrainNormalYInto(evalScene3YOnly, x, z, 3.0);
        if (_tnOut[1] < 0.72) continue;
        const scale = mix(1.6, 3.2, Math.pow(rand(), 0.68));
        const heightVar = 0.94 + rand() * 0.14;
        const yaw = rand() * Math.PI * 2;
        const spRoll = rand();
        const speciesIdx = spRoll < 0.44 ? 0 : spRoll < 0.72 ? 1 : 2;
        pushTreeInstanceMatrix(buckets[speciesIdx], x, hy, z, _tnOut[0], _tnOut[1], _tnOut[2], yaw, scale, heightVar);
        planted++;
      }
      if (onProgress) onProgress(1);
      result = {
        Tree_AlpineSpruce: new Float32Array(buckets[0]),
        Tree_GnarledPine: new Float32Array(buckets[1]),
        Tree_SanctuaryCedar: new Float32Array(buckets[2])
      };
      return true;
    },
    getResult() {
      return result;
    }
  };
}

// ============================================================================
// Stepper Registry & Zero-Copy Transferable Collector
// ============================================================================
export const PROCEDURAL_STEPPER_REGISTRY = {
  heroMountainGeom: createHeroMountainGeometryStepper,
  heroMountainTex: createHeroMountainTextureStepper,
  heroFogGeom: createHeroFogGeometryStepper,
  heroFogTex: createHeroFogTextureStepper,
  heroFogFlowTex: createHeroFogFlowTextureStepper,
  bgMountainsGeom: createBackgroundMountainsGeometryStepper,
  bgMountainsTex: createBackgroundMountainsTextureStepper,
  mountainRidgeGeom: createMountainRidgeGeometryStepper,
  mountainRidgeTex: createMountainRidgeTextureStepper,
  cracksGeom: createCracksGeometryStepper,
  trailSplineGeom: createTrailSplineGeometryStepper,
  birdAssets: createBirdAssetsStepper,
  scene2Assets: createScene2AssetsStepper,
  scene3Assets: createScene3AssetsStepper,
  cloudTextures: createCloudTexturesStepper,
  scene1TreeMatrices: createScene1TreeMatricesStepper,
  scene2TreeMatrices: createScene2TreeMatricesStepper,
  scene3TreeMatrices: createScene3TreeMatricesStepper
};

export function collectTransferables(obj, seen = new Set(), out = []) {
  if (!obj || typeof obj !== 'object') return out;
  if (ArrayBuffer.isView(obj)) {
    const buf = obj.buffer;
    if (buf && !seen.has(buf)) {
      seen.add(buf);
      out.push(buf);
    }
    return out;
  }
  if (obj instanceof ArrayBuffer) {
    if (!seen.has(obj)) {
      seen.add(obj);
      out.push(obj);
    }
    return out;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      collectTransferables(obj[i], seen, out);
    }
    return out;
  }
  const keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i++) {
    collectTransferables(obj[keys[i]], seen, out);
  }
  return out;
}

// ============================================================================
// Dedicated ES Module Web Worker Entrypoint (Isolated from Main Thread & Node)
// ============================================================================
const isWorkerScope =
  typeof WorkerGlobalScope !== 'undefined' &&
  typeof self !== 'undefined' &&
  self instanceof WorkerGlobalScope;

if (isWorkerScope) {
  self.onmessage = (event) => {
    const msg = event.data;
    if (!msg || msg.type !== 'run') return;

    const { taskId, key, isMobile } = msg;
    const factory = PROCEDURAL_STEPPER_REGISTRY[key];
    if (!factory) {
      self.postMessage({ type: 'error', taskId, key, message: `Unknown procedural task: ${key}` });
      return;
    }

    try {
      const cfg = getAssetTierConfig(Boolean(isMobile));
      let lastReportTime = 0;
      let lastReportProg = 0;

      const onProgress = (p) => {
        const now = getNow();
        if (p - lastReportProg >= 0.04 || now - lastReportTime >= 45) {
          lastReportProg = p;
          lastReportTime = now;
          self.postMessage({ type: 'progress', taskId, key, progress: p });
        }
      };

      const stepper = factory(cfg, onProgress);
      stepper.step(0);
      const payload = stepper.getResult();
      const transferList = collectTransferables(payload);

      self.postMessage({ type: 'result', taskId, key, payload }, transferList);
    } catch (err) {
      self.postMessage({
        type: 'error',
        taskId,
        key,
        message: err && err.message ? err.message : String(err)
      });
    }
  };
}
