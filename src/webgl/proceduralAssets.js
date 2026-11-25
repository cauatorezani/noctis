import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  ClampToEdgeWrapping,
  DataTexture,
  FloatType,
  LinearEncoding,
  LinearFilter,
  LinearMipMapLinearFilter,
  Matrix4,
  NearestFilter,
  Quaternion,
  RepeatWrapping,
  RGBAFormat,
  sRGBEncoding,
  UnsignedByteType,
  Vector3
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import noctisTitleContours from './noctisTitleContours.json' with { type: 'json' };

export const TREE_SPECIES_NAMES = [
  'Tree_AlpineSpruce',
  'Tree_GnarledPine',
  'Tree_SanctuaryCedar'
];

// ============================================================================
// NOCTIS — Procedural 3D Geometry, Rigging & Painterly Texture Engine
// All geometries, Houdini-style attributes, 21-bone Owl skinning DataTextures,
// 3D beveled "NOCTIS" title, night pine forests (3Dabsurdo arvores) & maps.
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

// Fast deterministic 2D & periodic-lattice gradient noise (flat typed tables, zero heap allocations)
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

// Precomputed 8-bit-exact power LUTs for [0..1] shading loops (avoids millions of libm Math.pow calls)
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

function noise2D(x, y, seed = 101) {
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
  return (a + (b - a) * v) * 1.4142;
}

function periodicNoise2D(u, v, periodX, periodY, seed = 202) {
  const x = u * periodX;
  const y = v * periodY;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const uu = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const vv = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const fx1 = fx - 1;
  const fy1 = fy - 1;

  let wx0 = ix % periodX;
  if (wx0 < 0) wx0 += periodX;
  const wx1 = wx0 + 1 === periodX ? 0 : wx0 + 1;

  let wy0 = iy % periodY;
  if (wy0 < 0) wy0 += periodY;
  const wy1 = wy0 + 1 === periodY ? 0 : wy0 + 1;

  const hs = Math.imul(seed, 1442695041);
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
  return (a + (b - a) * vv) * 1.4142;
}

function fbm2(x, y, octaves = 5, seed = 101, lacunarity = 2.03, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = x;
  let py = y;
  let s = seed;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2D(px, py, s);
    norm += amp;
    px *= lacunarity;
    py *= lacunarity;
    amp *= gain;
    s += 37;
  }
  return sum / norm;
}

function ridged2(x, y, octaves = 5, seed = 303) {
  let sum = 0;
  let amp = 0.5;
  let weight = 1;
  let norm = 0;
  let px = x;
  let py = y;
  let s = seed;
  for (let i = 0; i < octaves; i++) {
    const raw = noise2D(px, py, s);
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
  return sum / norm;
}

function periodicFbm2(u, v, basePeriod = 4, octaves = 5, seed = 404) {
  let sum = 0;
  let amp = 0.5;
  let p = basePeriod;
  let norm = 0;
  let s = seed;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise2D(u, v, p, p, s);
    norm += amp;
    p <<= 1;
    amp *= 0.52;
    s += 41;
  }
  return sum / norm;
}

function createRGBA2DTexture(data, width, height, {
  srgb = false,
  repeat = false,
  mipmaps = true,
  flipY = true,
  nearest = false
} = {}) {
  const tex = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType);
  tex.wrapS = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  tex.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  tex.magFilter = nearest ? NearestFilter : LinearFilter;
  tex.minFilter = nearest
    ? NearestFilter
    : mipmaps
      ? LinearMipMapLinearFilter
      : LinearFilter;
  tex.generateMipmaps = Boolean(mipmaps && !nearest);
  tex.encoding = srgb ? sRGBEncoding : LinearEncoding;
  tex.flipY = flipY;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// Shared Scene 1 Ravine & Light-Beam Spline Evaluator (3.2 km S-Curve Multi-Valley Pass Z: +90 -> -2760)
// ============================================================================
const RAVINE_CONTROL_POINTS = [
  new Vector3(68, -42, 90),
  new Vector3(108, -50, -120),
  new Vector3(190, -54, -340),
  new Vector3(330, -46, -560),
  new Vector3(355, -36, -760),
  new Vector3(195, -32, -980),
  new Vector3(-55, -36, -1220),
  new Vector3(-250, -40, -1480),
  new Vector3(-205, -36, -1770),
  new Vector3(40, -28, -2090),
  new Vector3(195, -20, -2440),
  new Vector3(145, -14, -2760)
];

const RAVINE_LUT_LEN = 512;
let _ravineCurve = null;
let _ravineZ = null;
let _ravineU = null;
let _ravineX = null;
let _ravineY = null;

// Zero-allocation scalar out slots for sampleRavineInto
let _rvU = 0;
let _rvX = 0;
let _rvY = 0;

function getRavineCurve() {
  if (!_ravineCurve) {
    _ravineCurve = new CatmullRomCurve3(RAVINE_CONTROL_POINTS, false, 'catmullrom', 0.5);
  }
  return _ravineCurve;
}

function ensureRavineLUT() {
  if (_ravineZ) return;
  const curve = getRavineCurve();
  const N = RAVINE_LUT_LEN;
  const tmp = new Array(N);
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    const pt = curve.getPoint(u);
    tmp[i] = { u, x: pt.x, y: pt.y, z: pt.z };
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

function sampleRavineInto(z) {
  if (!_ravineZ) ensureRavineLUT();
  const zArr = _ravineZ;
  const last = RAVINE_LUT_LEN - 1;
  if (z <= zArr[0]) {
    _rvU = _ravineU[0];
    _rvX = _ravineX[0];
    _rvY = _ravineY[0];
    return;
  }
  if (z >= zArr[last]) {
    _rvU = _ravineU[last];
    _rvX = _ravineX[last];
    _rvY = _ravineY[last];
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
  _rvU = _ravineU[lo] + (_ravineU[hi] - _ravineU[lo]) * t;
  _rvX = _ravineX[lo] + (_ravineX[hi] - _ravineX[lo]) * t;
  _rvY = _ravineY[lo] + (_ravineY[hi] - _ravineY[lo]) * t;
}

function sampleRavineByZ(z) {
  sampleRavineInto(z);
  return { u: _rvU, x: _rvX, y: _rvY, z };
}

// ============================================================================
// Dynamic Geometry Builder + Multi-Tiered Conical Night Pine Sculptor
// ============================================================================
class MeshBuilder {
  constructor(withScene1Attrs = false) {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.indices = [];
    this.withScene1Attrs = withScene1Attrs;
    this.shadowmasks = [];
    this.trailRatios = [];
    this.vertexCount = 0;
  }

  addVertex(px, py, pz, nx, ny, nz, u, v, shadowmask = 0, trailRatio = 0) {
    this.positions.push(px, py, pz);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    if (this.withScene1Attrs) {
      this.shadowmasks.push(shadowmask);
      this.trailRatios.push(trailRatio);
    }
    return this.vertexCount++;
  }

  addTri(a, b, c) {
    this.indices.push(a, b, c);
  }

  toBufferGeometry() {
    const geom = new BufferGeometry();
    geom.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geom.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geom.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
    if (this.withScene1Attrs) {
      geom.setAttribute('shadowmask', new BufferAttribute(new Float32Array(this.shadowmasks), 1));
      geom.setAttribute('trailRatio', new BufferAttribute(new Float32Array(this.trailRatios), 1));
    }
    const IndexArray = this.vertexCount > 65535 ? Uint32Array : Uint16Array;
    geom.setIndex(new BufferAttribute(new IndexArray(this.indices), 1));
    return geom;
  }
}

// ============================================================================
// 1. HeroMountain (Gateway Peak #1 at (0, 272, -680) with Sculpted North Dorsal Cliffs) + HeroFog
// ============================================================================
let _hmY = 0;
let _hmRidge = 0;
let _hmFineRock = 0;
let _hmShadow = 0;
let _hmTrail = 0;

function evalHeroMountainHeightInto(x, z, rvX, rvU) {
  // Gateway Peak #1 centered at (0, 272, -680), westHorn (-355, -750), external eastHorn (+620, -690)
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

  // Sculpted dorsal north crest (-55, -860) creating dramatic rear glacial cliffs when passing behind HeroMountain
  const dxN = (x + 55) * (1 / 260);
  const dzN = (z + 860) * (1 / 170);
  const dN = Math.sqrt(dxN * dxN + dzN * dzN);
  const northCone = dN < 1.086956522 ? Math.max(0, 1 - dN * 0.92) : 0;
  const northRidge = northCone > 0 ? Math.pow(northCone, 1.48) * 325 : 0;

  // Wide outer canyon shoulders pushed outside the eastern pass
  const shoulderZ = smoothstep(-980, -450, z) * (1 - smoothstep(-220, -100, z));
  const shoulderAnchorX = x < 0 ? -480 : 635;
  const sdX = (x - shoulderAnchorX) * (1 / 205);
  const shoulderX = Math.exp(-(sdX * sdX));
  const canyonShoulders = shoulderZ * shoulderX * 155;

  // Ridged glacial arêtes & FBM rock erosion
  const warpX = fbm2(x * 0.0024, z * 0.0024, 3, 71) * 65;
  const warpZ = fbm2(x * 0.0024 + 11.3, z * 0.0024 - 7.1, 3, 89) * 65;
  const ridge = ridged2((x + warpX) * 0.0032, (z + warpZ) * 0.0032, 5, 501);
  const fineRock = ridged2(x * 0.011, z * 0.011, 3, 613);
  const baseFbm = fbm2(x * 0.0018, z * 0.0018, 4, 733);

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

  // Wide curved alpine pass along sampleRavineByZ(z) curving around & behind HeroMountain
  const distToPass = Math.abs(x - rvX);
  const carveProfile = 1 - smoothstep(108, 205, distToPass);
  const passFloorY = mix(-96, -116, smoothstep(-1120, -100, z)) - fineRock * 8;
  y = mix(y, Math.min(y, passFloorY), carveProfile);
  const shadowmask = 1 - smoothstep(46, 170, distToPass);

  // Seamless perimeter skirt drop-off to -280 (-780..+820, Z: -1180..-90) merging cleanly into SC_01_MOUNTAIN_RIDGE
  const edgeFadeX = x < 0 ? smoothstep(780, 580, -x) : smoothstep(820, 650, x);
  const edgeFadeZ = smoothstep(-1180, -1020, z) * smoothstep(-90, -190, z);
  y = mix(-280, y, edgeFadeX * edgeFadeZ);

  _hmY = clamp(y, -280, 278);
  _hmRidge = ridge;
  _hmFineRock = fineRock;
  _hmShadow = saturate(shadowmask);
  _hmTrail = saturate(rvU);
}

function evalHeroMountainHeight(x, z) {
  sampleRavineInto(z);
  evalHeroMountainHeightInto(x, z, _rvX, _rvU);
  return {
    y: _hmY,
    ridge: _hmRidge,
    fineRock: _hmFineRock,
    shadowmask: _hmShadow,
    trailRatio: _hmTrail
  };
}

function buildHeroMountainGeometry() {
  const segX = 160;
  const segZ = 160;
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

  for (let iz = 0; iz < rows; iz++) {
    const v = iz / segZ;
    const z = mix(minZ, maxZ, v);
    sampleRavineInto(z);
    const rvX = _rvX;
    const rvU = _rvU;
    const rowBase = iz * cols;
    const uvV = 1 - v;
    for (let ix = 0; ix < cols; ix++) {
      const u = ix / segX;
      const x = mix(minX, maxX, u);
      const idx = rowBase + ix;
      evalHeroMountainHeightInto(x, z, rvX, rvU);

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = _hmY;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = uvV;

      shadowmasks[idx] = _hmShadow;
      trailRatios[idx] = _hmTrail;
    }
  }

  // Analytical grid finite-difference normals for crisp rock facets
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

  const indices = new Uint32Array(segX * segZ * 6);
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

  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(positions, 3));
  geom.setAttribute('normal', new BufferAttribute(normals, 3));
  geom.setAttribute('uv', new BufferAttribute(uvs, 2));
  geom.setAttribute('shadowmask', new BufferAttribute(shadowmasks, 1));
  geom.setAttribute('trailRatio', new BufferAttribute(trailRatios, 1));
  geom.setIndex(new BufferAttribute(indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function createHeroMountainTextureStepper() {
  const size = 1024;
  const coarseW = 513; // Half-res (2px spacing vs >=11px min wavelength) + full-res 1024x1024 strata
  const coarseH = 513;
  const data = new Uint8Array(size * size * 4);
  const minX = -780;
  const maxX = 820;
  const minZ = -1180;
  const maxZ = -90;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  // Moonlight from upper-east-front: L = normalize(0.58, 0.64, 0.50)
  const lx = 0.58;
  const ly = 0.64;
  const lz = 0.50;
  const inv2StepX = size / (2 * spanX);
  const inv2StepZ = size / (2 * spanZ);

  const coarseY = new Float32Array(coarseW * coarseH);
  const coarseRidge = new Float32Array(coarseW * coarseH);
  const coarseMask = new Float32Array(coarseW * coarseH);

  const heights = new Float32Array(size * size);
  const ridges = new Float32Array(size * size);
  const masks = new Float32Array(size * size);

  let phase = 0; // 0: coarse heightfield, 1: full-res strata + reconstruct, 2: normals + shade
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        const invCoarse = 1 / (coarseW - 1);
        while (cursor < coarseH) {
          const gyEnd = Math.min(coarseH, cursor + 16);
          for (let gy = cursor; gy < gyEnd; gy++) {
            const z = minZ + spanZ * (gy * invCoarse);
            sampleRavineInto(z);
            const rvX = _rvX;
            const rvU = _rvU;
            const rowOff = gy * coarseW;
            for (let gx = 0; gx < coarseW; gx++) {
              const x = minX + spanX * (gx * invCoarse);
              evalHeroMountainHeightInto(x, z, rvX, rvU);
              const ci = rowOff + gx;
              coarseY[ci] = _hmY;
              coarseRidge[ci] = _hmRidge;
              coarseMask[ci] = _hmShadow;
            }
          }
          cursor = gyEnd;
          if (deadline && performance.now() >= deadline) return false;
        }
        phase = 1;
        cursor = 0;
      }

      if (phase === 1) {
        const invSize = 1 / (size - 1);
        const scaleToCoarse = (coarseW - 1) * invSize;
        while (cursor < size) {
          const pyEnd = Math.min(size, cursor + 32);
          for (let py = cursor; py < pyEnd; py++) {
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
              const strata = ridged2(x * 0.028, zStrataBase + hy * 0.014, 3, 907);
              const idx = outRow + px;
              heights[idx] = hy + (strata - 0.45) * 4.2;
              ridges[idx] = hRidge * 0.65 + strata * 0.35;
              masks[idx] = hMask;
            }
          }
          cursor = pyEnd;
          if (deadline && performance.now() >= deadline) return false;
        }
        phase = 2;
        cursor = 0;
      }

      if (phase === 2) {
        while (cursor < size) {
          const pyEnd = Math.min(size, cursor + 64);
          for (let py = cursor; py < pyEnd; py++) {
            const py0 = py > 0 ? py - 1 : 0;
            const py1 = py + 1 < size ? py + 1 : size - 1;
            const rowOff = py * size;
            const rowUp = py0 * size;
            const rowDn = py1 * size;
            const mossY = py * 0.04;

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

              // Primary front-east moonlight + north & west/northwest lunar sky-bounce for crisp strata from every angle
              const ndl = saturate(nx * lx + ny * ly + nz * lz);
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
              const moss = ravine > 0.001
                ? saturate(ravine * smoothstep(0.55, 0.12, slope) * (0.5 + 0.5 * noise2D(px * 0.04, mossY, 1201)))
                : 0;

              // Deep indigo-obsidian shadow basalt -> lunar slate -> silver-blue moonlit frost
              const baseT = alt * 0.6 + rimWest * 0.4;
              let r = 7 + 19 * baseT;
              let g = 13 + 32 * baseT;
              let b = 29 + 53 * (alt * 0.65 + rimWest * 0.35);

              const litRock = saturate(effNdl * Math.sqrt(Math.sqrt(effNdl)) * (0.65 + 0.55 * crest));
              r += (122 - r) * litRock;
              g += (158 - g) * litRock;
              b += (214 - b) * litRock;

              // Crisp silver-blue lunar snow & frost highlights on both eastern and dorsal north arêtes
              if (snowMask > 0.001) {
                const snowLight = saturate(snowMask * (0.38 + 0.72 * POW_09_LUT[(effNdl * 256 + 0.5) | 0]));
                r += (206 - r) * snowLight;
                g += (229 - g) * snowLight;
                b += (255 - b) * snowLight;
              }

              // Subtle nocturnal lunar slate-indigo mineral tint inside ravine crevices
              if (moss > 0.001) {
                r += (24 - r) * (moss * 0.34);
                g += (74 - g) * (moss * 0.36);
                b += (128 - b) * (moss * 0.42);
              }

              // Ambient occlusion in deep gorge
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
          cursor = pyEnd;
          if (deadline && performance.now() >= deadline) return false;
        }
        result = createRGBA2DTexture(data, size, size, { srgb: true, mipmaps: true, flipY: true });
        return true;
      }

      return true;
    },
    getResult() {
      return result;
    }
  };
}

function buildHeroMountainTexture() {
  const stepper = createHeroMountainTextureStepper();
  stepper.step(0);
  return stepper.getResult();
}

function buildHeroFogGeometry() {
  const ribbonCount = 26;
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
  let vPtr = 0;
  let iPtr = 0;

  for (let r = 0; r < ribbonCount; r++) {
    const tLayer = r / (ribbonCount - 1);
    const zCenter = mix(-2480, -210, tLayer) + (rand() - 0.5) * 45;
    const spanX = mix(460, 340, tLayer) * (0.85 + rand() * 0.3);
    sampleRavineInto(zCenter);
    const xOffset = _rvX + (rand() - 0.5) * 260;
    const ribbonHalfH = mix(18, 13, tLayer) * (0.85 + rand() * 0.3);
    const randLift = rand() * 14;
    const driftDir = r % 2 === 0 ? 1 : -1;
    const baseVertex = vPtr;

    for (let iv = 0; iv < rows; iv++) {
      const fv = iv / segV; // 0..1 across width
      const edgeFromCenter = Math.abs(fv * 2 - 1);
      for (let iu = 0; iu < cols; iu++) {
        const fu = iu / segU; // 0..1 along length
        const endTaper = 1 - smoothstep(0.0, 0.22, fu) * smoothstep(1.0, 0.78, fu);
        const edgeRatio = saturate(Math.max(edgeFromCenter, endTaper));

        const arcAngle = (fu - 0.5) * 1.12;
        const px = xOffset + Math.sin(arcAngle) * spanX;
        const pz = zCenter - (1 - Math.cos(arcAngle)) * 120 + Math.sin(fu * Math.PI * 2 + r) * 18;
        const terrainY = evalScene1CompositeY(px, pz);

        // Keep front Hero veils low (<= -38 in center for z > -540) while Valleys 2 & 3 (z < -900) float at terrainY + 10..36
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

        // Normal facing camera-ward (+Z / +Y) so dot(viewDir, viewNormal) is positive and soft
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
  }

  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(positions, 3));
  geom.setAttribute('toPos', new BufferAttribute(toPositions, 3));
  geom.setAttribute('normal', new BufferAttribute(normals, 3));
  geom.setAttribute('uv', new BufferAttribute(uvs, 2));
  geom.setAttribute('curveu', new BufferAttribute(curveus, 1));
  geom.setAttribute('edgeRatio', new BufferAttribute(edgeRatios, 1));
  geom.setIndex(new BufferAttribute(indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function createHeroFogTextureStepper() {
  const size = 512;
  const warpSize = 256; // Low-frequency domain warp (period 3..12 -> 42px wavelength)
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
          const yEnd = Math.min(warpSize, cursor + 32);
          for (let y = cursor; y < yEnd; y++) {
            const v = y * invW;
            const row = y * warpSize;
            for (let x = 0; x < warpSize; x++) {
              const u = x * invW;
              warpXGrid[row + x] = periodicFbm2(u, v, 3, 3, 1401) * 0.12;
              warpYGrid[row + x] = periodicFbm2(u + 0.37, v + 0.61, 3, 3, 1453) * 0.12;
            }
          }
          cursor = yEnd;
          if (deadline && performance.now() >= deadline) return false;
        }
        phase = 1;
        cursor = 0;
      }

      if (phase === 1) {
        const invS = 1 / size;
        const mask = warpSize - 1;
        while (cursor < size) {
          const yEnd = Math.min(size, cursor + 32);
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
              const n1 = periodicFbm2(uu, vv, 4, 5, 1511);
              const streaks = periodicFbm2(uu, vv * 2.0, 4, 4, 1571);
              const wisp = saturate((n1 * 0.65 + streaks * 0.35) * 1.15 + 0.48);
              const val = clamp(Math.round(Math.pow(wisp, 1.45) * 235), 0, 255);
              const o = (outRow + x) << 2;
              data[o] = val;
              data[o + 1] = val;
              data[o + 2] = val;
              data[o + 3] = 255;
            }
          }
          cursor = yEnd;
          if (deadline && performance.now() >= deadline) return false;
        }
        result = createRGBA2DTexture(data, size, size, { repeat: true, mipmaps: true });
        return true;
      }

      return true;
    },
    getResult() {
      return result;
    }
  };
}

function buildHeroFogTexture() {
  const stepper = createHeroFogTextureStepper();
  stepper.step(0);
  return stepper.getResult();
}

function buildHeroFogFlowTexture() {
  const size = 256;
  const mask = size - 1;
  const data = new Uint8Array(size * size * 4);
  const pot = new Float32Array(size * size);
  const invSize = 1 / size;

  // Single-pass potential field (4x faster than 4-tap per-texel re-evaluation, bit-exact)
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      pot[row + x] = periodicFbm2(x * invSize, v, 3, 4, 1609);
    }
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
  return createRGBA2DTexture(data, size, size, { repeat: true, mipmaps: false });
}

// ============================================================================
// 2. Scene 1 — Distant Horizon Amphitheater, 5 Colossal Alpine Massifs, Cracks & 3.2 km Spline
// ============================================================================
let _bgX = 0;
let _bgY = 0;
let _bgZ = 0;
let _bgRidge = 0;
let _bgAlpha = 0;

function evalBackgroundMountainHeightInto(u, v) {
  // Distant horizon amphitheater crowning beyond Valley 3: radius [2450..3550], Z ~ -3000..-4370
  const ang = -1.24 + 2.48 * u;
  const rad = 2450 + 1100 * v;
  const x = Math.sin(ang) * rad * 1.15;
  const z = -Math.cos(ang) * rad - 820;

  const ridge = ridged2(ang * 3.8 + 2.1, v * 2.6, 5, 1801);
  const macro = Math.sin(ang * 5.2 + 0.7) * 0.5 + 0.5;
  const centralDip = 1 - 0.24 * Math.exp(-ang * ang * 8.5);
  const depthEnvelope = Math.sin(Math.PI * clamp(v * 0.88 + 0.08, 0, 1));

  const y = -280 + (145 + ridge * 475 + macro * 115) * depthEnvelope * centralDip;
  const alpha = smoothstep(-275, -135, y) * smoothstep(0.0, 0.14, v);
  _bgX = x;
  _bgY = clamp(y, -280, 420);
  _bgZ = z;
  _bgRidge = ridge;
  _bgAlpha = alpha;
}

function buildBackgroundMountainsGeometry() {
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

  for (let iv = 0; iv < rows; iv++) {
    const v = iv / segV;
    const uvV = 1 - v;
    const rowBase = iv * cols;
    for (let iu = 0; iu < cols; iu++) {
      const u = iu / segU;
      const idx = rowBase + iu;
      evalBackgroundMountainHeightInto(u, v);
      positions[idx * 3] = _bgX;
      positions[idx * 3 + 1] = _bgY;
      positions[idx * 3 + 2] = _bgZ;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = uvV;
      alphas[idx] = _bgAlpha;
    }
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

  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(positions, 3));
  geom.setAttribute('normal', new BufferAttribute(normals, 3));
  geom.setAttribute('uv', new BufferAttribute(uvs, 2));
  geom.setAttribute('alpha', new BufferAttribute(alphas, 1));
  geom.setAttribute('shadowmask', new BufferAttribute(shadowmasks, 1));
  geom.setAttribute('trailRatio', new BufferAttribute(trailRatios, 1));
  geom.setIndex(new BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

function buildBackgroundMountainsTexture() {
  const w = 512;
  const h = 256;
  const data = new Uint8Array(w * h * 4);
  const invW = 1 / (w - 1);
  const invH = 1 / (h - 1);
  for (let py = 0; py < h; py++) {
    const v = py * invH;
    const row = py * w;
    for (let px = 0; px < w; px++) {
      const u = px * invW;
      evalBackgroundMountainHeightInto(u, v);
      const alt = smoothstep(-220, 395, _bgY);
      const strata = ridged2(u * 18, v * 9, 3, 1907);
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
  return createRGBA2DTexture(data, w, h, { srgb: true, mipmaps: true, flipY: true });
}

function evalMassifCone(x, z, cx, cz, invRx, invRz, boost, power, arêteFactor) {
  const dx = (x - cx) * invRx;
  const dz = (z - cz) * invRz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= 1.2544) return 0; // 1.12^2
  const cone = 1 - Math.sqrt(d2) * 0.89;
  return cone > 0 ? Math.pow(cone, power) * boost * arêteFactor : 0;
}

let _vrY = 0;
let _vrCrest = 0;
let _vrWall = 0;
let _vrShadow = 0;
let _vrTrail = 0;

function evalValleyRidgeHeightInto(x, z, rvX, rvU) {
  const dxGorge = Math.abs(x - rvX);

  // Wide front Hero vista basin (z > -430) combined with the 3.2 km S-curve canyon (+/-112m clear corridor)
  const centralVistaOpen = 1 - smoothstep(-620, -410, z);
  const dxHeroVista = Math.abs(x - 25) + centralVistaOpen * 330;
  const dxFromGorgeCenter = dxGorge < dxHeroVista ? dxGorge : dxHeroVista;
  const gorgeWall = Math.pow(smoothstep(112, 290, dxFromGorgeCenter), 1.28);

  // Early-out when strictly buried under HeroMountain pocket or extreme border skirt
  const heroPocket =
    (1 - smoothstep(140, 250, x)) *
    smoothstep(-940, -800, z) *
    (1 - smoothstep(-510, -390, z));
  const edgeSkirtX = smoothstep(1080, 880, Math.abs(x));
  const edgeSkirtZ = smoothstep(-2920, -2680, z);
  const edgeSkirt = edgeSkirtX * edgeSkirtZ;

  if (edgeSkirt <= 0) {
    _vrY = -275;
    _vrCrest = 0.45;
    _vrWall = gorgeWall;
    _vrShadow = 0;
    _vrTrail = rvU;
    return;
  }

  if (heroPocket >= 1) {
    _vrY = clamp(mix(-275, -262, edgeSkirt), -275, 455);
    _vrCrest = 0.45;
    _vrWall = gorgeWall;
    _vrShadow = 0;
    _vrTrail = rvU;
    return;
  }

  const rockDetail = fbm2(x * 0.013, z * 0.013, 3, 2203);
  let floorY = mix(-78, -122, smoothstep(-2800, 180, z));
  if (gorgeWall < 0.999) {
    const floorRelief =
      (ridged2(x * 0.011 + 1.4, z * 0.009, 4, 2311) - 0.45) * 28 + (rockDetail - 0.5) * 12;
    floorY += floorRelief * 0.65;
  }

  let ridgeCrest = 0.45;
  let y = floorY;

  if (gorgeWall > 0.0) {
    const warpX = fbm2(x * 0.0022, z * 0.0022, 2, 2053) * 48;
    const warpZ = fbm2(x * 0.0022 + 7.9, z * 0.0022 - 5.3, 2, 2081) * 48;
    ridgeCrest = ridged2((x + warpX) * 0.0042 + 3.1, (z + warpZ) * 0.0042 - 1.7, 5, 2111);

    const outerDrop = 1 - 0.34 * smoothstep(780, 1060, Math.abs(x));
    const wallHeight = (102 + ridgeCrest * 120 + rockDetail * 20) * outerDrop;
    const zSlope = mix(-14, -92, smoothstep(-2800, 200, z));
    let ridgeY = zSlope + wallHeight - 6;

    // 5 colossal alpine massifs flanking the 3 S-curve valleys (strictly gated by gorgeWall)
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

  // Lower SC_01_MOUNTAIN_RIDGE ONLY under HeroMountain's central/western footprint
  y = mix(y, -262, heroPocket);
  // Smooth perimeter skirt only at extreme mesh borders
  y = mix(-275, y, edgeSkirt);

  _vrY = clamp(y, -275, 455);
  _vrCrest = ridgeCrest;
  _vrWall = gorgeWall;
  _vrShadow = (1 - smoothstep(46, 175, dxGorge)) * (1 - heroPocket) * edgeSkirtZ;
  _vrTrail = rvU;
}

function evalValleyRidgeHeight(x, z) {
  sampleRavineInto(z);
  evalValleyRidgeHeightInto(x, z, _rvX, _rvU);
  return {
    y: _vrY,
    ridgeCrest: _vrCrest,
    gorgeWall: _vrWall,
    shadowmask: _vrShadow,
    trailRatio: _vrTrail
  };
}

function evalScene1CompositeY(x, z) {
  sampleRavineInto(z);
  const rvX = _rvX;
  const rvU = _rvU;
  evalValleyRidgeHeightInto(x, z, rvX, rvU);
  const ridgeY = _vrY;
  if (z >= -1180 && z <= -90 && x >= -780 && x <= 820) {
    evalHeroMountainHeightInto(x, z, rvX, rvU);
    return _hmY > ridgeY ? _hmY : ridgeY;
  }
  return ridgeY;
}

function buildMountainRidgeGeometry() {
  const segX = 184;
  const segZ = 248;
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

  for (let iz = 0; iz < rows; iz++) {
    const vz = iz / segZ;
    const z = mix(minZ, maxZ, vz);
    sampleRavineInto(z);
    const rvX = _rvX;
    const rvU = _rvU;
    const rowBase = iz * cols;
    const uvV = mix(0.98, 0.02, vz);
    for (let ix = 0; ix < cols; ix++) {
      const ux = ix / segX;
      const x = mix(minX, maxX, ux);
      evalValleyRidgeHeightInto(x, z, rvX, rvU);
      const idx = rowBase + ix;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = _vrY;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = ux;
      uvs[idx * 2 + 1] = uvV;
      shadowmasks[idx] = _vrShadow;
      trailRatios[idx] = _vrTrail;
    }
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

  const indices = new Uint32Array(segX * segZ * 6);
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

  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(positions, 3));
  geom.setAttribute('normal', new BufferAttribute(normals, 3));
  geom.setAttribute('uv', new BufferAttribute(uvs, 2));
  geom.setAttribute('shadowmask', new BufferAttribute(shadowmasks, 1));
  geom.setAttribute('trailRatio', new BufferAttribute(trailRatios, 1));
  geom.setIndex(new BufferAttribute(indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function createMountainRidgeTextureStepper() {
  const w = 1024;
  const h = 2048;
  const coarseW = 513; // Half-res base heightfield + full-res 1024x2048 strata detail
  const coarseH = 1025;
  const total = w * h;
  const data = new Uint8Array(total * 4);
  const minX = -1080;
  const maxX = 1080;
  const minZ = -2920;
  const maxZ = 240;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const lx = 0.55;
  const ly = 0.68;
  const lz = 0.48;
  const stepX = spanX / (w - 1);
  const stepZ = spanZ / (0.96 * (h - 1));

  const coarseY = new Float32Array(coarseW * coarseH);
  const coarseCrest = new Float32Array(coarseW * coarseH);
  const coarseWall = new Float32Array(coarseW * coarseH);

  const heights = new Float32Array(total);
  const crests = new Float32Array(total);
  const walls = new Float32Array(total);
  const stratas = new Float32Array(total);

  let phase = 0; // 0: coarse 513x1025, 1: full-res 1024x2048 strata, 2: normals + shading
  let cursor = 0;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        const invCW = 1 / (coarseW - 1);
        const invCH = 1 / (coarseH - 1);
        while (cursor < coarseH) {
          const gyEnd = Math.min(coarseH, cursor + 16);
          for (let gy = cursor; gy < gyEnd; gy++) {
            const shaderV = 1 - gy * invCH;
            const vz = saturate((0.98 - shaderV) / 0.96);
            const z = minZ + spanZ * vz;
            sampleRavineInto(z);
            const rvX = _rvX;
            const rvU = _rvU;
            const rowOff = gy * coarseW;
            for (let gx = 0; gx < coarseW; gx++) {
              const x = minX + spanX * (gx * invCW);
              evalValleyRidgeHeightInto(x, z, rvX, rvU);
              const ci = rowOff + gx;
              coarseY[ci] = _vrY;
              coarseCrest[ci] = _vrCrest;
              coarseWall[ci] = _vrWall;
            }
          }
          cursor = gyEnd;
          if (deadline && performance.now() >= deadline) return false;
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
          const pyEnd = Math.min(h, cursor + 32);
          for (let py = cursor; py < pyEnd; py++) {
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
              const strata = ridged2(x * 0.028, zStrataBase + sy * 0.016, 3, 3313);
              const idx = outRow + px;
              heights[idx] = sy + (strata - 0.45) * 3.8;
              crests[idx] = sCrest * 0.65 + strata * 0.35;
              walls[idx] = sWall;
              stratas[idx] = strata;
            }
          }
          cursor = pyEnd;
          if (deadline && performance.now() >= deadline) return false;
        }
        phase = 2;
        cursor = 0;
      }

      if (phase === 2) {
        const invStepX1 = 1 / stepX;
        const invStepX2 = 1 / (2 * stepX);
        while (cursor < h) {
          const pyEnd = Math.min(h, cursor + 64);
          for (let py = cursor; py < pyEnd; py++) {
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

              const ndl = saturate(nx * lx + ny * ly + nz * lz);
              const ndlBack = saturate(-nx * 0.32 + ny * 0.72 - nz * 0.61) * 0.50;
              const ndlWest = saturate(-nx * 0.66 + ny * 0.50 + nz * 0.56) * 0.46;
              const effNdl = ndl > ndlBack ? (ndl > ndlWest ? ndl : ndlWest) : (ndlBack > ndlWest ? ndlBack : ndlWest);
              const rimWest = saturate(-nx * 0.58 + ny * 0.34);
              const slope = 1 - ny;
              const alt = smoothstep(-210, 410, y);
              const crest = saturate((crests[idx] - 0.38) * 2.1);

              // Midnight-blue basalt base -> lunar slate -> silver-blue frost arêtes on high peaks (y > 105)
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

              // Dark mineral basalt canyon floor in the valleys (RGB < 36)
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
          cursor = pyEnd;
          if (deadline && performance.now() >= deadline) return false;
        }
        result = createRGBA2DTexture(data, w, h, { srgb: true, mipmaps: true, flipY: true });
        return true;
      }

      return true;
    },
    getResult() {
      return result;
    }
  };
}

function buildMountainRidgeTexture() {
  const stepper = createMountainRidgeTextureStepper();
  stepper.step(0);
  return stepper.getResult();
}

function sampleRavineProgressByZ(z) {
  sampleRavineInto(z);
  return _rvU;
}

function buildCracksGeometry() {
  // Tectonic bioluminescent fissure network along 3.2 km S-curve gorge:
  // Attributes: OP (closed), position (open), normal, uv, side, dist, curveu, Cd, shadowmask, trailRatio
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

  function addFissurePath(pts, curveuStart, curveuEnd, maxHalfWidth, seed, isBranch = false) {
    const rand = mulberry32(seed);
    // 7 cross-section profile columns positioned above the uncut terrain triangle chord (+2.0m jagged basalt rims framing recessed magma trough):
    const profileOffsets = [-1.0, -0.64, -0.34, 0.0, 0.34, 0.64, 1.0];
    const profileCds = [1.0, 0.84, 0.34, 0.0, 0.34, 0.84, 1.0];
    const profileDepths = [2.2, 5.8, 3.4, 3.1, 3.4, 5.8, 2.2];
    const profileClosedDepths = [1.2, 1.4, 1.25, 1.2, 1.25, 1.4, 1.2];
    const cols = profileOffsets.length;
    const baseVert = vCount;

    for (let i = 0; i < pts.length; i++) {
      const t = i / (pts.length - 1);
      const cu = clamp(mix(curveuStart, curveuEnd, t), 0, 0.995);
      const p = pts[i];
      const pPrev = pts[Math.max(0, i - 1)];
      const pNext = pts[Math.min(pts.length - 1, i + 1)];
      const tx = pNext.x - pPrev.x;
      const tz = pNext.z - pPrev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      // Lateral perpendicular in XZ plane
      const lx = -tz / tLen;
      const lz = tx / tLen;

      // Sharp ridged2 tectonic jagging (0.55..1.45) pinching into razor rock splits & swelling into glowing pockets
      const tipTaper = isBranch
        ? mix(0.88, 1.0, smoothstep(0.0, 0.14, t)) * Math.pow(clamp(1.0 - t * 0.96, 0.04, 1.0), 0.56)
        : Math.sin(Math.PI * clamp(t, 0.02, 0.98));
      const jag = 0.55 + 0.90 * ridged2(p.x * 0.062, p.z * 0.062, 3, seed);
      const halfW = maxHalfWidth * Math.pow(tipTaper, 0.62) * jag;
      const jitter = (rand() - 0.5) * halfW * 0.28;

      const rvU = sampleRavineProgressByZ(p.z);

      for (let c = 0; c < cols; c++) {
        const sOff = profileOffsets[c];
        const openX = p.x + lx * (sOff * halfW + jitter);
        const openZ = p.z + lz * (sOff * halfW + jitter);
        const localSurfaceY = evalScene1CompositeY(openX, openZ) + 0.45;
        const openY = localSurfaceY + profileDepths[c] * (0.55 + 0.45 * tipTaper);

        const closedSpread = sOff * 0.18;
        const closedX = p.x + lx * (closedSpread + jitter * 0.35);
        const closedZ = p.z + lz * (closedSpread + jitter * 0.35);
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

  // Dominant main central tectonic chasm (maxHalfWidth = 9.2m) + braided companion fault across all 3 S-curve valleys
  const mainCount = 320;
  const mainPts = [];
  const companionPts = [];
  for (let i = 0; i < mainCount; i++) {
    const u = i / (mainCount - 1);
    const z = mix(65, -2680, u);
    const rv = sampleRavineByZ(z);
    const meanderMain =
      Math.sin(z * 0.0085 + 0.6) * 14.0 +
      noise2D(z * 0.036, 3.7, 4101) * 13.5 +
      (ridged2(z * 0.085, 1.3, 2, 4127) - 0.5) * 9.0;
    const meanderComp =
      -Math.sin(z * 0.0092 - 0.9) * 16.0 +
      noise2D(z * 0.038, -6.3, 4159) * 12.5;
    const xMain = rv.x + 4 + meanderMain;
    const xComp = rv.x - 24 + meanderComp;
    const yMain = evalScene1CompositeY(xMain, z) + 0.45;
    const yComp = evalScene1CompositeY(xComp, z) + 0.45;
    mainPts.push(new Vector3(xMain, yMain, z));
    companionPts.push(new Vector3(xComp, yComp, z));
  }
  addFissurePath(mainPts, 0.0, 0.975, 11.5, 4201, false);
  addFissurePath(companionPts, 0.012, 0.982, 8.2, 4253, false);

  // 44 dramatic primary branching tributary fractures (halfW = 5.4..8.4m, length 85..190m, angling 28..52 deg outward)
  const branchRand = mulberry32(4309);
  const primaryTributaries = [];
  for (let b = 0; b < 44; b++) {
    const isRight = b % 2 === 1;
    const dirSide = isRight ? 1 : -1;
    const useMain = b % 3 !== 2;
    const sourcePts = useMain ? mainPts : companionPts;
    const u0 = clamp(0.025 + (b / 44) * 0.91 + (branchRand() - 0.5) * 0.018, 0.02, 0.95);
    const idx0 = clamp(Math.floor(u0 * (mainCount - 1)), 2, mainCount - 4);
    const startPt = sourcePts[idx0];
    const prevPt = sourcePts[idx0 - 1];
    const nextPt = sourcePts[idx0 + 1];

    // Local canyon forward tangent along S-curve
    let ftx = nextPt.x - prevPt.x;
    let ftz = nextPt.z - prevPt.z;
    const fLen = Math.hypot(ftx, ftz) || 1;
    ftx /= fLen;
    ftz /= fLen;

    // Rotate outward by 28..52 deg toward left or right canyon floor/lower bank
    const angleDeg = 28 + branchRand() * 24;
    const angleRad = dirSide * angleDeg * (Math.PI / 180);
    let dirX = ftx * Math.cos(angleRad) - ftz * Math.sin(angleRad);
    let dirZ = ftx * Math.sin(angleRad) + ftz * Math.cos(angleRad);

    const totalLen = 85 + branchRand() * 105;
    const segs = 18;
    const stepLen = totalLen / (segs - 1);
    const bPts = [];
    let bx = startPt.x;
    let bz = startPt.z;
    for (let s = 0; s < segs; s++) {
      if (s > 0) {
        const kink = (branchRand() - 0.46) * 0.42;
        const cosK = Math.cos(kink);
        const sinK = Math.sin(kink);
        const ndx = dirX * cosK - dirZ * sinK;
        const ndz = dirX * sinK + dirZ * cosK;
        dirX = mix(dirX, ndx, 0.65);
        dirZ = mix(dirZ, ndz, 0.65);
        const dNorm = Math.hypot(dirX, dirZ) || 1;
        dirX /= dNorm;
        dirZ /= dNorm;
        bx += dirX * stepLen;
        bz += dirZ * stepLen;
      }
      const by = evalScene1CompositeY(bx, bz) + 0.45;
      bPts.push(new Vector3(bx, by, bz));
    }
    const tribHalfW = 5.4 + branchRand() * 3.0;
    const uEnd = Math.min(0.992, u0 + (totalLen / 3150) * 1.35 + 0.032);
    addFissurePath(bPts, u0, uEnd, tribHalfW, 4400 + b * 31, true);
    primaryTributaries.push({ pts: bPts, uStart: u0, uEnd, dirSide });
  }

  // 32 secondary sub-branches forking off the primary tributaries (halfW = 3.0..4.8m, length 36..80m)
  const subRand = mulberry32(5717);
  for (let s = 0; s < 32; s++) {
    const parent = primaryTributaries[(s * 7 + 3) % primaryTributaries.length];
    const pPts = parent.pts;
    const tFork = 0.26 + subRand() * 0.46;
    const idxFork = clamp(Math.floor(tFork * (pPts.length - 1)), 2, pPts.length - 3);
    const forkPt = pPts[idxFork];
    const pPrev = pPts[idxFork - 1];
    const pNext = pPts[idxFork + 1];

    let ptx = pNext.x - pPrev.x;
    let ptz = pNext.z - pPrev.z;
    const pLen = Math.hypot(ptx, ptz) || 1;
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
    let sx = forkPt.x;
    let sz = forkPt.z;
    for (let k = 0; k < subSegs; k++) {
      if (k > 0) {
        const kink = (subRand() - 0.5) * 0.46;
        const cosK = Math.cos(kink);
        const sinK = Math.sin(kink);
        const nxDir = sdx * cosK - sdz * sinK;
        const nzDir = sdx * sinK + sdz * cosK;
        const dNorm = Math.hypot(nxDir, nzDir) || 1;
        sdx = nxDir / dNorm;
        sdz = nzDir / dNorm;
        sx += sdx * subStep;
        sz += sdz * subStep;
      }
      const sy = evalScene1CompositeY(sx, sz) + 0.45;
      sPts.push(new Vector3(sx, sy, sz));
    }
    const subHalfW = 3.0 + subRand() * 1.8;
    const uSubStart = mix(parent.uStart, parent.uEnd, tFork);
    const uSubEnd = Math.min(0.995, uSubStart + (subLen / 3150) * 1.45 + 0.024);
    addFissurePath(sPts, uSubStart, uSubEnd, subHalfW, 6100 + s * 37, true);
  }

  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geom.setAttribute('OP', new BufferAttribute(new Float32Array(ops), 3));
  geom.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geom.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geom.setAttribute('side', new BufferAttribute(new Float32Array(sides), 1));
  geom.setAttribute('dist', new BufferAttribute(new Float32Array(dists), 1));
  geom.setAttribute('curveu', new BufferAttribute(new Float32Array(curveus), 1));
  geom.setAttribute('Cd', new BufferAttribute(new Float32Array(cds), 1));
  geom.setAttribute('shadowmask', new BufferAttribute(new Float32Array(shadowmasks), 1));
  geom.setAttribute('trailRatio', new BufferAttribute(new Float32Array(trailRatios), 1));
  const CracksIndexArray = vCount > 65535 ? Uint32Array : Uint16Array;
  geom.setIndex(new BufferAttribute(new CracksIndexArray(indices), 1));
  geom.computeBoundingSphere();
  return geom;
}

function buildTrailSplineGeometry() {
  const count = 256;
  const curve = getRavineCurve();
  const positions = new Float32Array(count * 3);
  const curveus = new Float32Array(count);
  const orients = new Float32Array(count * 4);

  // Parallel Transport Frame along the 256-node 3.2 km spline (Z: +90 -> -2760) so GPGPU tubes never twist-flip
  const tangents = new Array(count);
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const pt = curve.getPoint(u);
    // Guarantee Light Beam spline soars >= 28m above composite canyon/HeroMountain pass floor
    const surfaceY = evalScene1CompositeY(pt.x, pt.z);
    positions[i * 3] = pt.x;
    positions[i * 3 + 1] = Math.max(pt.y, surfaceY + 28);
    positions[i * 3 + 2] = pt.z;
    curveus[i] = u;
    tangents[i] = curve.getTangent(u).normalize();
  }

  const normal = new Vector3(0, 1, 0);
  if (Math.abs(tangents[0].dot(normal)) > 0.95) normal.set(1, 0, 0);
  const binormal = new Vector3().crossVectors(tangents[0], normal).normalize();
  normal.crossVectors(binormal, tangents[0]).normalize();

  const rotAxis = new Vector3();
  const stepQ = new Quaternion();
  const basisMat = new Matrix4();
  const frameQ = new Quaternion();
  const prevQ = new Quaternion();

  for (let i = 0; i < count; i++) {
    if (i > 0) {
      rotAxis.crossVectors(tangents[i - 1], tangents[i]);
      const sinA = rotAxis.length();
      if (sinA > 1e-6) {
        rotAxis.divideScalar(sinA);
        const angle = Math.atan2(sinA, clamp(tangents[i - 1].dot(tangents[i]), -1, 1));
        stepQ.setFromAxisAngle(rotAxis, angle);
        normal.applyQuaternion(stepQ).normalize();
      }
      binormal.crossVectors(tangents[i], normal).normalize();
      normal.crossVectors(binormal, tangents[i]).normalize();
    }

    // positionFrag rotates local XY offset vec3(radius, 0, 0) via splineOrient around Z tangent
    basisMat.makeBasis(binormal, normal, tangents[i]);
    frameQ.setFromRotationMatrix(basisMat).normalize();
    if (i > 0 && prevQ.dot(frameQ) < 0) {
      frameQ.set(-frameQ.x, -frameQ.y, -frameQ.z, -frameQ.w);
    }
    prevQ.copy(frameQ);

    orients[i * 4] = frameQ.x;
    orients[i * 4 + 1] = frameQ.y;
    orients[i * 4 + 2] = frameQ.z;
    orients[i * 4 + 3] = frameQ.w;
  }

  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(positions, 3));
  geom.setAttribute('curveu', new BufferAttribute(curveus, 1));
  geom.setAttribute('orient', new BufferAttribute(orients, 4));
  return geom;
}

// ============================================================================
// Spiritual Astral Guardian Bird (Scene1Bird): Anatomical Feathered 3D Sculpt,
// 21-Bone GPU Rig, 158-Frame FK DataTextures & 240-Frame Flight Path
// ============================================================================
function buildBirdAssets() {
  const BONE_COUNT = 21;
  const FRAME_COUNT = 158;
  const PATH_FRAMES = 240;

  // 21-bone hierarchy:
  // 0: pelvis/root, 1: chest, 2: head, 3: tailBase, 4: tailFan
  // Left Wing (-X):  5..12 (8 articulated segments from shoulder to outer primary phalanges)
  // Right Wing (+X): 13..20 (8 articulated segments from shoulder to outer primary phalanges)
  const parents = [
    -1, 0, 1, 0, 3,
    1, 5, 6, 7, 8, 9, 10, 11,
    1, 13, 14, 15, 16, 17, 18, 19
  ];

  // ~1.28x majestic guardian scale baked into skeleton & anatomical sub-meshes
  const wingSpanSegs = [0.54, 0.86, 0.98, 1.04, 1.02, 0.96, 0.90, 0.84];
  const pivots = new Array(BONE_COUNT);
  pivots[0] = new Vector3(0, 0.02, 0.20);
  pivots[1] = new Vector3(0, 0.14, -0.76);
  pivots[2] = new Vector3(0, 0.38, -1.72);
  pivots[3] = new Vector3(0, -0.02, 1.28);
  pivots[4] = new Vector3(0, -0.06, 2.38);

  let lx = 0;
  let rx = 0;
  for (let w = 0; w < 8; w++) {
    lx -= wingSpanSegs[w];
    rx += wingSpanSegs[w];
    const sweepZ = -0.56 + Math.pow(w / 7, 1.55) * 1.15;
    const archY = 0.20 + Math.sin((w / 7) * Math.PI) * 0.22;
    pivots[5 + w] = new Vector3(lx, archY, sweepZ);
    pivots[13 + w] = new Vector3(rx, archY, sweepZ);
  }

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
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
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

  // Guarantees 100% outward-facing CCW triangle winding aligned with vertex normals (even across mirrored wings)
  function pushTriChecked(i0, i1, i2) {
    const p0x = positions[i0 * 3];
    const p0y = positions[i0 * 3 + 1];
    const p0z = positions[i0 * 3 + 2];
    const e1x = positions[i1 * 3] - p0x;
    const e1y = positions[i1 * 3 + 1] - p0y;
    const e1z = positions[i1 * 3 + 2] - p0z;
    const e2x = positions[i2 * 3] - p0x;
    const e2y = positions[i2 * 3 + 1] - p0y;
    const e2z = positions[i2 * 3 + 2] - p0z;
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

  // Continuous wing-span skinning evaluator (reusable scratch object to avoid heap churn)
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

  // Reusable 3D Sculpted Feather Blade (preallocated cross-section scratch arrays)
  const _fFwd = new Vector3();
  const _fUp = new Vector3();
  const _fLat = new Vector3();
  const _fN = new Vector3();
  const _latCoords = new Float64Array(6);
  const _upCoords = new Float64Array(6);
  const _nLatW = new Float64Array([-0.92, -0.05, 0.20, 0.92, 0.16, -0.05]);
  const _nUpW = new Float64Array([0.28, 0.98, 0.95, 0.18, -0.96, -0.98]);
  const _metaEdges = new Float64Array([0.72, 1.0, 0.06, 0.76, 0.06, 0.90]);
  const _aoMods = new Float64Array([0.92, 1.0, 0.95, 0.88, 0.68, 0.76]);

  function addSculptedFeather(opts) {
    const {
      root,
      dir,
      upHint,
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

    _fFwd.copy(dir).normalize();
    _fLat.crossVectors(upHint, _fFwd);
    if (_fLat.lengthSq() < 1e-6) _fLat.set(1, 0, 0);
    _fLat.normalize();
    _fUp.crossVectors(_fFwd, _fLat).normalize();

    if (Math.abs(rollAngle) > 1e-4) {
      const cR = Math.cos(rollAngle);
      const sR = Math.sin(rollAngle);
      const lx0 = _fLat.x;
      const ly0 = _fLat.y;
      const lz0 = _fLat.z;
      _fLat.set(
        lx0 * cR + _fUp.x * sR,
        ly0 * cR + _fUp.y * sR,
        lz0 * cR + _fUp.z * sR
      ).normalize();
      _fUp.crossVectors(_fFwd, _fLat).normalize();
    }

    const baseStart = vPtr;
    const ringVerts = 6; // closed 3D airfoil + raised dorsal/ventral rachis
    const isWingUv = uvRegion === 'wing';

    // Root quill cap vertex (t = 0)
    const skRoot = skinFn(root.x, root.y, root.z, 0);
    const uBase = isWingUv ? 0.56 : 0.14;
    const rootIdx = pushVert(
      root.x,
      root.y,
      root.z,
      -_fFwd.x * 0.7 + _fUp.x * 0.7,
      -_fFwd.y * 0.7 + _fUp.y * 0.7,
      -_fFwd.z * 0.7 + _fUp.z * 0.7,
      uBase,
      0.04,
      skRoot.b0,
      skRoot.b1,
      skRoot.w0,
      aoBase * 0.58,
      metaType,
      0.0,
      1.0
    );

    const ringBaseIdx = vPtr;
    const innerRings = rings - 1;
    for (let ir = 1; ir <= innerRings; ir++) {
      const t = ir / rings; // (0..1)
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

      const cx = root.x + _fFwd.x * (length * t) + _fUp.x * bendUp + _fLat.x * bendLat;
      const cy = root.y + _fFwd.y * (length * t) + _fUp.y * bendUp + _fLat.y * bendLat;
      const cz = root.z + _fFwd.z * (length * t) + _fUp.z * bendUp + _fLat.z * bendLat;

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
        const vx = cx + _fLat.x * lc + _fUp.x * uc;
        const vy = cy + _fLat.y * lc + _fUp.y * uc;
        const vz = cz + _fLat.z * lc + _fUp.z * uc;

        const nlw = _nLatW[k];
        const nuw = _nUpW[k];
        _fN.set(
          _fLat.x * nlw + _fUp.x * nuw,
          _fLat.y * nlw + _fUp.y * nuw,
          _fLat.z * nlw + _fUp.z * nuw
        );
        const sk = skinFn(vx, vy, vz, t);
        const uCoord = isWingUv ? wingU : mix(0.06, 0.44, k / ringVerts);
        const vCoord = isWingUv ? mix(0.10, 0.92, k / ringVerts) : bodyV;
        const vertAo = clamp(aoT * _aoMods[k], 0.15, 1.0);

        pushVert(
          vx,
          vy,
          vz,
          _fN.x,
          _fN.y,
          _fN.z,
          uCoord,
          vCoord,
          sk.b0,
          sk.b1,
          sk.w0,
          vertAo,
          metaType,
          t,
          _metaEdges[k]
        );
      }
    }

    // Razor tip vertex (t = 1.0)
    const tipBendUp = -archDrop + archDrop * 0.04;
    const tipBendLat = curveSweep;
    const tx = root.x + _fFwd.x * length + _fUp.x * tipBendUp + _fLat.x * tipBendLat;
    const ty = root.y + _fFwd.y * length + _fUp.y * tipBendUp + _fLat.y * tipBendLat;
    const tz = root.z + _fFwd.z * length + _fUp.z * tipBendUp + _fLat.z * tipBendLat;
    const skTip = skinFn(tx, ty, tz, 1.0);
    const tipIdx = pushVert(
      tx,
      ty,
      tz,
      _fFwd.x * 0.8 + _fUp.x * 0.6,
      _fFwd.y * 0.8 + _fUp.y * 0.6,
      _fFwd.z * 0.8 + _fUp.z * 0.6,
      uvRegion === 'wing' ? 0.97 : 0.25,
      0.96,
      skTip.b0,
      skTip.b1,
      skTip.w0,
      1.0,
      metaType,
      1.0,
      1.0
    );

    // Connect root cap to ring 0
    for (let k = 0; k < ringVerts; k++) {
      const nk = (k + 1) % ringVerts;
      pushTriChecked(rootIdx, ringBaseIdx + k, ringBaseIdx + nk);
    }

    // Connect intermediate rings
    for (let ir = 0; ir < innerRings - 1; ir++) {
      const r0 = ringBaseIdx + ir * ringVerts;
      const r1 = r0 + ringVerts;
      for (let k = 0; k < ringVerts; k++) {
        const nk = (k + 1) % ringVerts;
        pushQuadChecked(r0 + k, r0 + nk, r1 + k, r1 + nk);
      }
    }

    // Connect last ring to sharp tip
    const lastRing = ringBaseIdx + (innerRings - 1) * ringVerts;
    for (let k = 0; k < ringVerts; k++) {
      const nk = (k + 1) % ringVerts;
      pushTriChecked(lastRing + k, lastRing + nk, tipIdx);
    }
    return baseStart;
  }

  // ==========================================================================
  // A. Sculpted Cranium + Supraorbital Brow Ridges + Muscular Neck + Deep Keeled Torso
  // ==========================================================================
  const bodyProfile = [
    // [z, rx, ryDorsal, ryVentral, yCenter, keelSharpness, browFlare, b0, b1, w0, metaAlong]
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

      // Keeled avian sternum pinch on ventral chest + flattened dorsal shoulder shelf
      const ventralPinch = sn < 0 ? 1.0 - keel * Math.pow(-sn, 1.55) : 1.0;
      const dorsalShelf = sn > 0 ? 1.0 + 0.08 * Math.sin(sn * Math.PI) : 1.0;
      let px = cs * rxB * ventralPinch * dorsalShelf;
      let py = yC + sn * ry;

      // Expressive supraorbital brow ridges overhanging eye sockets + recessed orbital hollow
      let ridgeMask = 0.0;
      if (brow > 0.01) {
        const browBand =
          smoothstep(0.18, 0.56, sn) *
          smoothstep(0.92, 0.60, sn) *
          smoothstep(0.36, 0.78, Math.abs(cs));
        const eyeSocket =
          smoothstep(-0.18, 0.22, sn) *
          smoothstep(0.48, 0.18, sn) *
          smoothstep(0.55, 0.88, Math.abs(cs));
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
      const b = a + 1;
      const c = a + bodyStride;
      const d = c + 1;
      pushQuadChecked(a, b, c, d);
    }
  }

  // Anterior & posterior cap fans on body
  const frontCapIdx = pushVert(0, 0.37, -2.51, 0, 0, -1, 0.25, 0.97, 2, 1, 1.0, 0.88, 0.0, 0.98, 0.5);
  const backCapIdx = pushVert(0, -0.02, 1.62, 0, 0, 1, 0.25, 0.04, 3, 4, 0.65, 0.65, 0.0, 0.01, 0.3);
  const lastBodyRing = bodyBase + (bodyRingCount - 1) * bodyStride;
  for (let is = 0; is < radialSegs; is++) {
    pushTriChecked(frontCapIdx, bodyBase + is, bodyBase + is + 1);
    pushTriChecked(backCapIdx, lastBodyRing + is, lastBodyRing + is + 1);
  }

  // ==========================================================================
  // A2. Sculpted Hooked Raptor/Owl Beak (Faceted Culmen Ridge & Sharp Hook Tip)
  // ==========================================================================
  const beakBase = vPtr;
  const beakRings = [
    // [z, halfW, topY, midY, botY]
    [-2.40, 0.23, 0.53, 0.38, 0.29],
    [-2.57, 0.18, 0.50, 0.36, 0.29],
    [-2.74, 0.13, 0.45, 0.33, 0.28],
    [-2.90, 0.082, 0.38, 0.28, 0.24],
    [-3.03, 0.040, 0.28, 0.22, 0.19]
  ];
  for (let ir = 0; ir < beakRings.length; ir++) {
    const [bz, hw, topY, midY, botY] = beakRings[ir];
    const bt = ir / beakRings.length;
    // 6-faceted raptor maxilla: 0:culmenTop, 1:rightUpper, 2:rightTomium, 3:palateBottom, 4:leftTomium, 5:leftUpper
    const pts = [
      [0, topY, 0, 0.95, -0.3, 1.0],
      [hw * 0.72, mix(midY, topY, 0.52), 0.78, 0.58, -0.25, 0.45],
      [hw, midY, 0.92, -0.18, -0.22, 0.85],
      [0, botY, 0, -0.96, -0.2, 0.5],
      [-hw, midY, -0.92, -0.18, -0.22, 0.85],
      [-hw * 0.72, mix(midY, topY, 0.52), -0.78, 0.58, -0.25, 0.45]
    ];
    for (let k = 0; k < 6; k++) {
      pushVert(
        pts[k][0],
        pts[k][1],
        bz,
        pts[k][2],
        pts[k][3],
        pts[k][4],
        0.24 + k * 0.03,
        0.96,
        2,
        1,
        1.0,
        0.92,
        0.0,
        0.85 + bt * 0.15,
        pts[k][5]
      );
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

  // ==========================================================================
  // A3. Sculpted Almond Spirit Eyes Under Supraorbital Brow Overhangs (metaType = 2.0)
  // ==========================================================================
  for (const sideSign of [-1, 1]) {
    const ex = sideSign * 0.40;
    const ey = 0.43;
    const ez = -2.14;
    const eyeCenter = pushVert(
      ex + sideSign * 0.065,
      ey,
      ez - 0.045,
      sideSign * 0.78,
      0.12,
      -0.61,
      0.25,
      0.92,
      2,
      1,
      1.0,
      1.0,
      2.0,
      1.0,
      1.0
    );
    const eyeRingBase = vPtr;
    const eyeSegs = 8;
    for (let k = 0; k < eyeSegs; k++) {
      const ang = (k / eyeSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // Forward-slanted fierce almond eye contour
      const localF = ca * 0.13;
      const localU = sa * 0.068 + ca * 0.025;
      const vx = ex + sideSign * 0.022 + localF * (-sideSign * 0.42);
      const vy = ey + localU;
      const vz = ez + localF * 0.90;
      pushVert(
        vx,
        vy,
        vz,
        sideSign * 0.82 - ca * 0.25,
        sa * 0.55,
        -0.52 - ca * 0.35,
        0.25,
        0.90,
        2,
        1,
        1.0,
        1.0,
        2.0,
        0.96,
        0.85
      );
    }
    for (let k = 0; k < eyeSegs; k++) {
      pushTriChecked(eyeCenter, eyeRingBase + k, eyeRingBase + ((k + 1) % eyeSegs));
    }
  }

  // ==========================================================================
  // A4. 4 Mythical Astral Crown Plumes / Horns (2 Long Primary + 2 Temporal, metaType = 2.0)
  // ==========================================================================
  const headSkin = (_x, _y, _z, t) => ({ b0: 2, b1: 1, w0: 1.0 - t * 0.18 });
  for (const sideSign of [-1, 1]) {
    // Primary swept astral horn plume
    addSculptedFeather({
      root: new Vector3(sideSign * 0.24, 0.56, -1.96),
      dir: new Vector3(sideSign * 0.26, 0.46, 0.85),
      upHint: new Vector3(sideSign * 0.35, 0.92, -0.15),
      length: 1.68,
      wLead: 0.065,
      wTrail: 0.145,
      thickness: 0.042,
      archDrop: -0.18,
      curveSweep: sideSign * 0.14,
      rollAngle: sideSign * 0.32,
      rings: 7,
      metaType: 2.0,
      aoBase: 0.96,
      uvRegion: 'body',
      skinFn: headSkin
    });

    // Secondary temporal crest plume
    addSculptedFeather({
      root: new Vector3(sideSign * 0.34, 0.48, -1.86),
      dir: new Vector3(sideSign * 0.42, 0.32, 0.85),
      upHint: new Vector3(sideSign * 0.45, 0.88, -0.10),
      length: 1.08,
      wLead: 0.052,
      wTrail: 0.115,
      thickness: 0.032,
      archDrop: -0.08,
      curveSweep: sideSign * 0.09,
      rollAngle: sideSign * 0.42,
      rings: 6,
      metaType: 2.0,
      aoBase: 0.92,
      uvRegion: 'body',
      skinFn: headSkin
    });
  }

  // ==========================================================================
  // B. 26 Overlapping Broad 3D Dorsal Mantle, Scapular & Shoulder-Cape Feathers
  // ==========================================================================
  const mantleRows = [
    { z: -1.42, y: 0.62, count: 5, spreadX: 0.44, len: 0.84, b0: 1, b1: 2, w0: 0.72 },
    { z: -1.00, y: 0.70, count: 7, spreadX: 0.74, len: 1.08, b0: 1, b1: 0, w0: 0.86 },
    { z: -0.48, y: 0.67, count: 7, spreadX: 0.78, len: 1.14, b0: 1, b1: 0, w0: 0.62 },
    { z: 0.10, y: 0.55, count: 7, spreadX: 0.60, len: 1.02, b0: 0, b1: 3, w0: 0.78 }
  ];
  for (let r = 0; r < mantleRows.length; r++) {
    const row = mantleRows[r];
    for (let j = 0; j < row.count; j++) {
      const u = row.count > 1 ? (j / (row.count - 1)) * 2 - 1 : 0; // -1..+1
      const fx = u * row.spreadX;
      const fy = row.y - u * u * 0.18 + r * 0.015;
      const fz = row.z + Math.abs(u) * 0.15;
      const mSkin = () => ({ b0: row.b0, b1: row.b1, w0: row.w0 });
      addSculptedFeather({
        root: new Vector3(fx, fy, fz),
        dir: new Vector3(u * 0.28, 0.03, 0.96),
        upHint: new Vector3(u * 0.35, 0.94, 0.0),
        length: row.len * (1.0 - Math.abs(u) * 0.10),
        wLead: 0.16,
        wTrail: 0.25,
        thickness: 0.052,
        archDrop: 0.13,
        rollAngle: u * 0.22,
        rings: 5,
        metaType: 1.0,
        aoBase: 0.78 + r * 0.05,
        uvRegion: 'body',
        skinFn: mSkin
      });
    }
  }

  // ==========================================================================
  // C. Multi-Layered Articulated Wings:
  //    C1. Cambered Aerodynamic Wing Core Canopy (68% chord solid patagium — zero comb/fishbone gaps!)
  //    C2. Alula Thumb Feather
  //    C3. 11 Broad Imbricated 3D Primary Remiges (solid palm + 6 emarginated outer wingtip fingers)
  //    C4. 16 Broad Shingled 3D Secondary Remiges (2.5x overlap ratio — 100% sealed trailing plumage)
  //    C5. 16 Dorsal Greater Coverts + C6. 13 Dorsal Median Coverts + C7. 14 Ventral Underwing Coverts
  // ==========================================================================
  function evalWingLeadingEdge(s, sideSign) {
    const x = sideSign * (0.42 + s * 6.52);
    const wristBend = Math.sin(s * Math.PI * 1.12) * 0.28;
    const z = -0.88 - wristBend + Math.pow(s, 1.72) * 1.42;
    const y = 0.26 + Math.sin(s * Math.PI * 0.90) * 0.28 - Math.pow(Math.max(0, s - 0.65), 1.6) * 0.18;
    return new Vector3(x, y, z);
  }

  function buildFeatheredWing(sideSign) {
    const wingSkinFn = (vx) => evalWingSkin(vx, sideSign);
    const upDorsal = new Vector3(0, 1, 0);

    // C1. Solid Cambered Wing Core Canopy / Patagium Membrane (covers inner/frontal ~68% of wing chord
    // from shoulder socket s = 0.0 out to metacarpal palm s = 0.87 so background NEVER leaks through wing!)
    const canopySpanSteps = 22;
    const canopyChordSegs = 12; // closed airfoil loop around chord (dorsal cambered arch + ventral concave vault)
    const canopyBase = vPtr;
    for (let is = 0; is <= canopySpanSteps; is++) {
      const sNorm = is / canopySpanSteps;
      const s = sNorm * 0.87;
      const le = evalWingLeadingEdge(s, sideSign);

      // Sweeps outward slightly at outer palm to follow primary feather fan while stopping before finger slots
      const palmFanAngle = smoothstep(0.44, 0.87, s) * 0.72;
      const chordDirX = sideSign * Math.sin(palmFanAngle);
      const chordDirZ = Math.cos(palmFanAngle);

      // ~68-72% of full feathered wing chord (~2.45m inner -> ~1.65m wrist -> ~0.48m outer metacarpal tip)
      const canopyChord = s < 0.46
        ? mix(1.74, 1.66, s / 0.46)
        : mix(1.66, 0.46, Math.pow((s - 0.46) / 0.41, 1.15));
      const maxThick = mix(0.22, 0.052, Math.pow(sNorm, 0.75));
      const camberArch = mix(0.16, 0.04, sNorm);

      for (let ic = 0; ic <= canopyChordSegs; ic++) {
        const theta = (ic / canopyChordSegs) * Math.PI * 2;
        // cFrac = 0 at leading edge -> 1 at trailing membrane edge
        const cFrac = 0.5 - 0.5 * Math.cos(theta);
        const isDorsal = Math.sin(theta) >= 0;

        // Real avian cambered airfoil cross-section: thick rounded leading bone, arched dorsal canopy, vaulted underwing
        const camberY = Math.sin(Math.pow(cFrac, 0.72) * Math.PI) * camberArch - cFrac * cFrac * 0.11;
        const halfThick = Math.sin(theta) * maxThick * Math.pow(1.0 - cFrac * 0.92, 0.65);

        const vx = le.x + chordDirX * (cFrac * canopyChord);
        const vy = le.y + camberY + halfThick;
        const vz = le.z + chordDirZ * (cFrac * canopyChord);
        const sk = evalWingSkin(vx, sideSign);

        const ny = isDorsal ? (0.85 + 0.15 * Math.sin(theta)) : (-0.85 + 0.15 * Math.sin(theta));
        const nz = -Math.cos(theta) * 0.48 + (cFrac - 0.35) * 0.25;
        const nx = sideSign * 0.12;
        const ao = isDorsal
          ? clamp(0.62 + 0.28 * (1.0 - cFrac * 0.65), 0.32, 0.92)
          : clamp(0.34 + 0.22 * (1.0 - cFrac * 0.5), 0.20, 0.62);

        pushVert(
          vx,
          vy,
          vz,
          nx,
          ny,
          nz,
          mix(0.52, 0.90, s),
          mix(0.06, 0.52, cFrac),
          sk.b0,
          sk.b1,
          sk.w0,
          ao,
          0.0,
          s,
          cFrac < 0.12 ? 0.68 : 0.08
        );
      }
    }
    const canopyStride = canopyChordSegs + 1;
    for (let is = 0; is < canopySpanSteps; is++) {
      for (let ic = 0; ic < canopyChordSegs; ic++) {
        const a = canopyBase + is * canopyStride + ic;
        const b = a + 1;
        const c = a + canopyStride;
        const d = c + 1;
        pushQuadChecked(a, b, c, d);
      }
    }
    // Cap outer metacarpal end of canopy cleanly
    const outerTipLe = evalWingLeadingEdge(0.87, sideSign);
    const outerSk = evalWingSkin(outerTipLe.x, sideSign);
    const canopyCapIdx = pushVert(
      outerTipLe.x + sideSign * 0.16,
      outerTipLe.y,
      outerTipLe.z + 0.22,
      sideSign,
      0.1,
      0.2,
      0.90,
      0.25,
      outerSk.b0,
      outerSk.b1,
      outerSk.w0,
      0.72,
      0.0,
      0.87,
      0.4
    );
    const lastCanopyRing = canopyBase + canopySpanSteps * canopyStride;
    for (let ic = 0; ic < canopyChordSegs; ic++) {
      pushTriChecked(lastCanopyRing + ic, lastCanopyRing + ic + 1, canopyCapIdx);
    }

    // C2. Alula Thumb Feather Cluster at Wrist (s ~ 0.42)
    const alulaRoot = evalWingLeadingEdge(0.41, sideSign);
    alulaRoot.y += 0.10;
    alulaRoot.z -= 0.03;
    addSculptedFeather({
      root: alulaRoot,
      dir: new Vector3(sideSign * 0.80, 0.03, 0.60),
      upHint: upDorsal,
      length: 1.24,
      wLead: sideSign > 0 ? 0.22 : 0.13,
      wTrail: sideSign > 0 ? 0.13 : 0.22,
      thickness: 0.056,
      archDrop: 0.09,
      rollAngle: -sideSign * 0.15,
      rings: 5,
      metaType: 1.0,
      aoBase: 0.95,
      uvRegion: 'wing',
      skinFn: wingSkinFn
    });

    // C3. 11 Broad Imbricated 3D Primary Remiges (s = 0.46 .. 0.95):
    //     Basal 58% is wide and fully shingled (zero inner holes!), while outer 6 primaries narrow
    //     beyond t = 0.58 into sculpted aerodynamic raptor/owl wingtip finger slots!
    const primaryCount = 11;
    const primaryLengths = [2.42, 2.56, 2.70, 2.84, 2.98, 3.10, 3.18, 3.12, 2.94, 2.60, 2.08];
    for (let p = 0; p < primaryCount; p++) {
      const pt = p / (primaryCount - 1); // 0 = innermost primary -> 1 = outermost 11th primary
      const s = mix(0.46, 0.95, Math.pow(pt, 0.92));
      const le = evalWingLeadingEdge(s, sideSign);

      const fanOutAngle = mix(0.32, 1.28, Math.pow(pt, 1.06)); // ~18 deg -> ~73 deg spanwise sweep
      const dirX = sideSign * Math.sin(fanOutAngle);
      const dirZ = Math.cos(fanOutAngle);
      const dirY = mix(-0.03, 0.09, pt);

      const rootPos = new Vector3(
        le.x,
        le.y + 0.02 + p * 0.005,
        le.z + mix(0.34, 0.08, pt)
      );

      // Note: _fLat points toward +X (right). Outboard vane is narrower, inboard trailing vane is wide & overlapping!
      const wOutboard = mix(0.18, 0.12, pt);
      const wInboard = mix(0.36, 0.24, pt);
      const wLead = sideSign > 0 ? wInboard : wOutboard;
      const wTrail = sideSign > 0 ? wOutboard : wInboard;
      const slotEmarginate = smoothstep(0.34, 0.86, pt) * 0.50;

      addSculptedFeather({
        root: rootPos,
        dir: new Vector3(dirX, dirY, dirZ),
        upHint: upDorsal,
        length: primaryLengths[p],
        wLead,
        wTrail,
        thickness: 0.074,
        archDrop: mix(0.22, -0.09, pt),
        curveSweep: -sideSign * mix(0.04, 0.15, pt),
        rollAngle: -sideSign * 0.12,
        emarginate: slotEmarginate,
        rings: 7,
        metaType: 1.0,
        aoBase: 0.85 + pt * 0.15,
        uvRegion: 'wing',
        skinFn: wingSkinFn
      });
    }

    // C4. 16 Broad Shingled 3D Secondary Remiges (s = 0.01 .. 0.45, width ~0.50m vs 0.19m spacing = 2.6x overlap!)
    const secondaryCount = 16;
    for (let q = 0; q < secondaryCount; q++) {
      const qt = q / (secondaryCount - 1);
      const s = mix(0.01, 0.45, qt);
      const le = evalWingLeadingEdge(s, sideSign);
      const secAngle = mix(0.03, 0.30, qt);
      const rootPos = new Vector3(le.x, le.y + 0.015 + q * 0.003, le.z + 0.36);
      const secLen = 2.12 + Math.sin(qt * Math.PI) * 0.34;
      const wOutboard = 0.18;
      const wInboard = 0.33;
      const wLead = sideSign > 0 ? wInboard : wOutboard;
      const wTrail = sideSign > 0 ? wOutboard : wInboard;

      addSculptedFeather({
        root: rootPos,
        dir: new Vector3(sideSign * Math.sin(secAngle), -0.04, Math.cos(secAngle)),
        upHint: upDorsal,
        length: secLen,
        wLead,
        wTrail,
        thickness: 0.068,
        archDrop: 0.24,
        rollAngle: -sideSign * 0.11,
        rings: 6,
        metaType: 1.0,
        aoBase: 0.78 + qt * 0.10,
        uvRegion: 'wing',
        skinFn: wingSkinFn
      });
    }

    // C5. 16 Broad Dorsal Greater Coverts (distinct stepped 3D tier clothing mid-wing canopy)
    const greaterCount = 16;
    for (let g = 0; g < greaterCount; g++) {
      const gt = g / (greaterCount - 1);
      const s = mix(0.02, 0.85, gt);
      const le = evalWingLeadingEdge(s, sideSign);
      const covAngle = mix(0.05, 0.94, Math.pow(gt, 1.12));
      const rootPos = new Vector3(le.x, le.y + 0.095 + g * 0.002, le.z + 0.16);
      const covLen = mix(1.48, 0.96, gt);
      const wOutboard = 0.17;
      const wInboard = 0.30;
      const wLead = sideSign > 0 ? wInboard : wOutboard;
      const wTrail = sideSign > 0 ? wOutboard : wInboard;

      addSculptedFeather({
        root: rootPos,
        dir: new Vector3(sideSign * Math.sin(covAngle), -0.025, Math.cos(covAngle)),
        upHint: upDorsal,
        length: covLen,
        wLead,
        wTrail,
        thickness: 0.058,
        archDrop: 0.15,
        rollAngle: -sideSign * 0.10,
        rings: 5,
        metaType: 1.0,
        aoBase: 0.90,
        uvRegion: 'wing',
        skinFn: wingSkinFn
      });
    }

    // C6. 13 Broad Dorsal Median & Marginal Coverts (uppermost cambered shoulder-to-wrist armour)
    const medianCount = 13;
    for (let m = 0; m < medianCount; m++) {
      const mt = m / (medianCount - 1);
      const s = mix(0.02, 0.72, mt);
      const le = evalWingLeadingEdge(s, sideSign);
      const medAngle = mix(0.08, 0.72, mt);
      const rootPos = new Vector3(le.x, le.y + 0.145, le.z + 0.03);
      const medLen = mix(0.98, 0.68, mt);
      const wOutboard = 0.16;
      const wInboard = 0.27;
      const wLead = sideSign > 0 ? wInboard : wOutboard;
      const wTrail = sideSign > 0 ? wOutboard : wInboard;

      addSculptedFeather({
        root: rootPos,
        dir: new Vector3(sideSign * Math.sin(medAngle), -0.015, Math.cos(medAngle)),
        upHint: upDorsal,
        length: medLen,
        wLead,
        wTrail,
        thickness: 0.050,
        archDrop: 0.10,
        rollAngle: -sideSign * 0.09,
        rings: 5,
        metaType: 1.0,
        aoBase: 0.97,
        uvRegion: 'wing',
        skinFn: wingSkinFn
      });
    }

    // C7. 14 Broad Ventral Underwing Coverts (lush concave feather relief when soaring overhead!)
    const ventralCount = 14;
    for (let vc = 0; vc < ventralCount; vc++) {
      const vt = vc / (ventralCount - 1);
      const s = mix(0.03, 0.78, vt);
      const le = evalWingLeadingEdge(s, sideSign);
      const vAngle = mix(0.06, 0.80, vt);
      const rootPos = new Vector3(le.x, le.y - 0.045, le.z + 0.14);
      const vLen = mix(1.26, 0.82, vt);
      const wOutboard = 0.16;
      const wInboard = 0.28;
      const wLead = sideSign > 0 ? wInboard : wOutboard;
      const wTrail = sideSign > 0 ? wOutboard : wInboard;

      addSculptedFeather({
        root: rootPos,
        dir: new Vector3(sideSign * Math.sin(vAngle), -0.025, Math.cos(vAngle)),
        upHint: upDorsal,
        length: vLen,
        wLead,
        wTrail,
        thickness: 0.046,
        archDrop: 0.12,
        rollAngle: -sideSign * 0.09,
        rings: 5,
        metaType: 1.0,
        aoBase: 0.70,
        uvRegion: 'wing',
        skinFn: wingSkinFn
      });
    }
  }

  buildFeatheredWing(-1);
  buildFeatheredWing(1);

  // ==========================================================================
  // D. Broad Imbricated Fan Tail of 11 Sculpted 3D Rectrices + 6 Tail Coverts + 2 Astral Streamers
  // ==========================================================================
  const tailSkinFn = (_x, _y, _z, t) => ({
    b0: t < 0.42 ? 3 : 4,
    b1: t < 0.42 ? 4 : 3,
    w0: t < 0.42 ? 1.0 - t * 1.1 : clamp((t - 0.42) * 1.5, 0.5, 1.0)
  });

  const rectrixCount = 11;
  for (let tr = 0; tr < rectrixCount; tr++) {
    const u = (tr / (rectrixCount - 1)) * 2 - 1; // -1 .. +1
    const fanRad = u * (32 * Math.PI / 180); // cohesive -32..+32 deg majestic raptor fan
    const absU = Math.abs(u);
    const rootPos = new Vector3(
      u * 0.24,
      0.055 - absU * 0.075,
      1.24 + absU * 0.06
    );
    const recLen = mix(2.68, 2.20, Math.pow(absU, 1.35));

    addSculptedFeather({
      root: rootPos,
      dir: new Vector3(Math.sin(fanRad), -0.04 + absU * 0.02, Math.cos(fanRad)),
      upHint: new Vector3(u * 0.16, 1.0, 0.0),
      length: recLen,
      wLead: u >= 0 ? 0.28 : 0.20,
      wTrail: u >= 0 ? 0.20 : 0.28,
      thickness: 0.058,
      archDrop: 0.14,
      rollAngle: u * 0.15,
      rings: 7,
      metaType: 1.0,
      aoBase: 0.94 - absU * 0.14,
      uvRegion: 'wing',
      skinFn: tailSkinFn
    });
  }

  // 6 Broad Upper Tail Coverts clothing the rectrix sockets cleanly
  for (let tc = 0; tc < 6; tc++) {
    const u = (tc / 5) * 2 - 1;
    addSculptedFeather({
      root: new Vector3(u * 0.24, 0.12 - Math.abs(u) * 0.03, 1.08),
      dir: new Vector3(u * 0.24, -0.03, 0.97),
      upHint: new Vector3(0, 1, 0),
      length: 1.18,
      wLead: 0.16,
      wTrail: 0.24,
      thickness: 0.046,
      archDrop: 0.09,
      rollAngle: u * 0.15,
      rings: 5,
      metaType: 1.0,
      aoBase: 0.90,
      uvRegion: 'body',
      skinFn: () => ({ b0: 3, b1: 4, w0: 0.78 })
    });
  }

  // 2 Long Undulating Astral Spirit Streamers (metaType = 3.0) trailing behind the tail coverts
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

      // 4-point closed diamond ribbon cross-section
      const offsets = [
        [-ribHalfW, 0, -0.85, 0.25, 0.9],
        [0, ribThick, 0, 1.0, 1.0],
        [ribHalfW, 0, 0.85, 0.25, 0.9],
        [0, -ribThick, 0, -1.0, 1.0]
      ];
      for (let k = 0; k < 4; k++) {
        pushVert(
          sx + offsets[k][0],
          sy + offsets[k][1],
          sz,
          offsets[k][2],
          offsets[k][3],
          0.1,
          0.75,
          t,
          sk.b0,
          sk.b1,
          sk.w0,
          1.0,
          3.0,
          t,
          offsets[k][4]
        );
      }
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

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute('boneIndices', new BufferAttribute(new Float32Array(boneIndices), 2));
  geometry.setAttribute('boneWeights', new BufferAttribute(new Float32Array(boneWeights), 2));
  geometry.setAttribute('Cd', new BufferAttribute(new Float32Array(cds), 1));
  geometry.setAttribute('a_spiritMeta', new BufferAttribute(new Float32Array(spiritMetas), 3));
  const BirdIndexArray = vPtr > 65535 ? Uint32Array : Uint16Array;
  geometry.setIndex(new BufferAttribute(new BirdIndexArray(indices), 1));
  geometry.computeBoundingSphere();

  // ==========================================================================
  // E. 158-Frame x 21-Bone Hierarchical FK Animation (3 Majestic Wingstrokes + Glide)
  // ==========================================================================
  const posTexData = new Float32Array(FRAME_COUNT * BONE_COUNT * 4);
  const orientTexData = new Float32Array(FRAME_COUNT * BONE_COUNT * 4);

  const worldPivots = Array.from({ length: BONE_COUNT }, () => new Vector3());
  const worldQuats = Array.from({ length: BONE_COUNT }, () => new Quaternion());
  const localQuat = new Quaternion();
  const tmpVec = new Vector3();
  const axisZ = new Vector3(0, 0, 1);
  const axisX = new Vector3(1, 0, 0);
  const axisY = new Vector3(0, 1, 0);
  const qPitch = new Quaternion();
  const qYaw = new Quaternion();

  for (let f = 0; f < FRAME_COUNT; f++) {
    const cyc = f / FRAME_COUNT; // [0..1) seamless loop
    const tau = cyc * Math.PI * 2;
    // Commanding guardian flight: 3 deep powerful wingbeats transitioning into a regal outstretched glide
    const flapEnv = 0.36 + 0.64 * (0.5 + 0.5 * Math.cos(tau));
    const strokePhase = cyc * 3 * Math.PI * 2;

    const bodyBob = -Math.sin(strokePhase) * 0.22 * flapEnv;
    const bodyPitch = Math.cos(strokePhase) * 0.062 * flapEnv;

    for (let b = 0; b < BONE_COUNT; b++) {
      localQuat.identity();

      if (b === 0) {
        localQuat.setFromAxisAngle(axisX, bodyPitch);
      } else if (b === 1) {
        localQuat.setFromAxisAngle(axisX, bodyPitch * 0.42);
      } else if (b === 2) {
        // Raptor/Owl head stays gyroscopically locked on flight horizon while torso surges
        localQuat.setFromAxisAngle(axisX, -bodyPitch * 1.18);
      } else if (b === 3 || b === 4) {
        const tailLag = b === 3 ? 0.75 : 1.15;
        const tailLift = Math.sin(strokePhase - tailLag) * (b === 3 ? 0.09 : 0.12) * flapEnv + 0.035;
        localQuat.setFromAxisAngle(axisX, tailLift);
      } else {
        // Articulated 8-segment wing chain with fluid travelling phase wave & primary supination
        const isLeft = b < 13;
        const segIdx = isLeft ? b - 5 : b - 13; // 0..7
        const sideSign = isLeft ? 1 : -1;
        const phaseLag = segIdx * 0.34;
        const wave = Math.sin(strokePhase - phaseLag);
        const upstrokeFold = Math.max(0, Math.cos(strokePhase - phaseLag - 0.32));

        const segAmp = (segIdx === 0 ? 0.48 : 0.145) * (1 + segIdx * 0.045);
        const glideDihedral = segIdx === 0 ? 0.095 : segIdx < 4 ? 0.012 : -0.022;
        const flapAngle = sideSign * (wave * segAmp * flapEnv + glideDihedral);
        const foldSweep = sideSign * upstrokeFold * (0.042 + segIdx * 0.008) * flapEnv;
        const featherTwist = -Math.cos(strokePhase - phaseLag) * (0.045 + segIdx * 0.022) * flapEnv;

        localQuat.setFromAxisAngle(axisZ, flapAngle - sideSign * upstrokeFold * 0.055 * segIdx * 0.16 * flapEnv);
        qPitch.setFromAxisAngle(axisX, featherTwist);
        qYaw.setFromAxisAngle(axisY, foldSweep);
        localQuat.multiply(qYaw).multiply(qPitch);
      }

      const pIdx = parents[b];
      if (pIdx < 0) {
        worldQuats[b].copy(localQuat);
        worldPivots[b].copy(pivots[b]);
        worldPivots[b].y += bodyBob;
      } else {
        worldQuats[b].multiplyQuaternions(worldQuats[pIdx], localQuat).normalize();
        tmpVec.subVectors(pivots[b], pivots[pIdx]).applyQuaternion(worldQuats[pIdx]);
        worldPivots[b].addVectors(worldPivots[pIdx], tmpVec);
      }

      tmpVec.copy(pivots[b]).applyQuaternion(worldQuats[b]);
      const tx = worldPivots[b].x - tmpVec.x;
      const ty = worldPivots[b].y - tmpVec.y;
      const tz = worldPivots[b].z - tmpVec.z;

      const texIdx = (f * BONE_COUNT + b) * 4;
      posTexData[texIdx] = tx;
      posTexData[texIdx + 1] = ty;
      posTexData[texIdx + 2] = tz;
      posTexData[texIdx + 3] = 1.0;

      orientTexData[texIdx] = worldQuats[b].x;
      orientTexData[texIdx + 1] = worldQuats[b].y;
      orientTexData[texIdx + 2] = worldQuats[b].z;
      orientTexData[texIdx + 3] = worldQuats[b].w;
    }
  }

  const positionTexture = new DataTexture(posTexData, BONE_COUNT, FRAME_COUNT, RGBAFormat, FloatType);
  positionTexture.minFilter = NearestFilter;
  positionTexture.magFilter = NearestFilter;
  positionTexture.wrapS = ClampToEdgeWrapping;
  positionTexture.wrapT = ClampToEdgeWrapping;
  positionTexture.generateMipmaps = false;
  positionTexture.needsUpdate = true;

  const orientTexture = new DataTexture(orientTexData, BONE_COUNT, FRAME_COUNT, RGBAFormat, FloatType);
  orientTexture.minFilter = NearestFilter;
  orientTexture.magFilter = NearestFilter;
  orientTexture.wrapS = ClampToEdgeWrapping;
  orientTexture.wrapT = ClampToEdgeWrapping;
  orientTexture.generateMipmaps = false;
  orientTexture.needsUpdate = true;

  // ==========================================================================
  // F. 240-Frame View-Space Flight Path (Off-Frustum Entry -> Hero Soar -> Camera Overtake & Bottom-Right Frustum Clip)
  // ==========================================================================
  const birdPathKeyframes = [
    { t: 0.00, pos: new Vector3(38.0, 19.5, -22.0) },
    { t: 0.07, pos: new Vector3(21.0, 10.2, -27.5) },
    { t: 0.14, pos: new Vector3(7.2, 4.4, -32.5) },
    { t: 0.24, pos: new Vector3(-3.8, 3.2, -39.5) },
    { t: 0.36, pos: new Vector3(3.6, 0.4, -46.0) },
    { t: 0.50, pos: new Vector3(11.8, -5.6, -40.0) },
    { t: 0.64, pos: new Vector3(15.6, -9.2, -30.0) },
    { t: 0.76, pos: new Vector3(17.2, -8.8, -20.5) },
    { t: 0.88, pos: new Vector3(23.5, -12.6, -10.5) },
    { t: 0.95, pos: new Vector3(31.0, -17.5, 4.0) },
    { t: 1.00, pos: new Vector3(39.0, -22.5, 20.0) }
  ];

  const knotCount = birdPathKeyframes.length;
  const knotTangents = Array.from({ length: knotCount }, () => new Vector3());
  for (let k = 0; k < knotCount; k++) {
    if (k === 0) {
      const dt = birdPathKeyframes[1].t - birdPathKeyframes[0].t;
      knotTangents[0].subVectors(birdPathKeyframes[1].pos, birdPathKeyframes[0].pos).divideScalar(dt);
    } else if (k === knotCount - 1) {
      const dt = birdPathKeyframes[k].t - birdPathKeyframes[k - 1].t;
      knotTangents[k].subVectors(birdPathKeyframes[k].pos, birdPathKeyframes[k - 1].pos).divideScalar(dt);
    } else {
      const dt0 = birdPathKeyframes[k].t - birdPathKeyframes[k - 1].t;
      const dt1 = birdPathKeyframes[k + 1].t - birdPathKeyframes[k].t;
      const dtSum = dt0 + dt1;
      const pPrev = birdPathKeyframes[k - 1].pos;
      const pMid = birdPathKeyframes[k].pos;
      const pAfter = birdPathKeyframes[k + 1].pos;
      knotTangents[k].set(
        (((pMid.x - pPrev.x) / dt0) * dt1 + ((pAfter.x - pMid.x) / dt1) * dt0) / dtSum,
        (((pMid.y - pPrev.y) / dt0) * dt1 + ((pAfter.y - pMid.y) / dt1) * dt0) / dtSum,
        (((pMid.z - pPrev.z) / dt0) * dt1 + ((pAfter.z - pMid.z) / dt1) * dt0) / dtSum
      );
    }
  }

  function evalBirdPathPoint(u, out) {
    if (u <= birdPathKeyframes[0].t) {
      return out.copy(birdPathKeyframes[0].pos);
    }
    if (u >= birdPathKeyframes[knotCount - 1].t) {
      return out.copy(birdPathKeyframes[knotCount - 1].pos);
    }
    let seg = 0;
    while (seg < knotCount - 2 && u > birdPathKeyframes[seg + 1].t) {
      seg++;
    }
    const t0 = birdPathKeyframes[seg].t;
    const h = birdPathKeyframes[seg + 1].t - t0;
    const s = (u - t0) / h;
    const s2 = s * s;
    const s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = (s3 - 2 * s2 + s) * h;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = (s3 - s2) * h;
    const p0 = birdPathKeyframes[seg].pos;
    const p1 = birdPathKeyframes[seg + 1].pos;
    const m0 = knotTangents[seg];
    const m1 = knotTangents[seg + 1];
    return out.set(
      h00 * p0.x + h10 * m0.x + h01 * p1.x + h11 * m1.x,
      h00 * p0.y + h10 * m0.y + h01 * p1.y + h11 * m1.y,
      h00 * p0.z + h10 * m0.z + h01 * p1.z + h11 * m1.z
    );
  }

  const pathPositionArray = new Float32Array(PATH_FRAMES * 3);
  const pathOrientArray = new Float32Array(PATH_FRAMES * 4);
  const lookMat = new Matrix4();
  const upVec = new Vector3();
  const pCurr = new Vector3();
  const pNext = new Vector3();
  const pAim = new Vector3();
  const qPath = new Quaternion();
  const qPrev = new Quaternion();
  const dtStep = 1 / (PATH_FRAMES - 1);

  for (let i = 0; i < PATH_FRAMES; i++) {
    const t = i / (PATH_FRAMES - 1);
    evalBirdPathPoint(t, pCurr);
    if (i < PATH_FRAMES - 1) {
      evalBirdPathPoint(t + dtStep, pNext);
    } else {
      pNext.copy(pCurr).addScaledVector(knotTangents[knotCount - 1], dtStep);
    }

    // In world space the guardian always dives forward (-Z) into the canyon alongside the light stream;
    // in view space z increases for t > 0.36 only because the drone camera overtakes the bird.
    const forwardZ = Math.min(-0.38, (pNext.z - pCurr.z) - 0.48);
    pAim.set(pNext.x, pNext.y, pCurr.z + forwardZ);

    const bankAngle = Math.sin(t * Math.PI * 2.1) * 0.34 * (1 - t * 0.45);
    upVec.set(Math.sin(bankAngle), Math.cos(bankAngle), 0).normalize();
    lookMat.lookAt(pCurr, pAim, upVec);
    qPath.setFromRotationMatrix(lookMat).normalize();
    if (i > 0 && qPrev.dot(qPath) < 0) {
      qPath.set(-qPath.x, -qPath.y, -qPath.z, -qPath.w);
    }
    qPrev.copy(qPath);

    pathPositionArray[i * 3] = pCurr.x;
    pathPositionArray[i * 3 + 1] = pCurr.y;
    pathPositionArray[i * 3 + 2] = pCurr.z;

    pathOrientArray[i * 4] = qPath.x;
    pathOrientArray[i * 4 + 1] = qPath.y;
    pathOrientArray[i * 4 + 2] = qPath.z;
    pathOrientArray[i * 4 + 3] = qPath.w;
  }

  // ==========================================================================
  // G. 512x512 RGBA Astral Sapphire-Obsidian Barb & Constellation Detail Texture
  // ==========================================================================
  const texSize = 512;
  const texBytes = new Uint8Array(texSize * texSize * 4);
  for (let py = 0; py < texSize; py++) {
    const v = 1 - py / (texSize - 1);
    for (let px = 0; px < texSize; px++) {
      const u = px / (texSize - 1);
      const o = (py * texSize + px) * 4;

      // Micro feather barbules + subtle astral filament grain (NO opaque grey clay stripes!)
      const barbA = 0.5 + 0.5 * Math.sin((u * 130.0 + v * 52.0));
      const barbB = ridged2(u * 28.0, v * 36.0, 3, 6109);
      const nebula = fbm2(u * 7.5, v * 7.5, 3, 6221) * 0.5 + 0.5;

      const r = mix(6, 46, nebula * 0.55 + barbB * 0.45);
      const g = mix(18, 128, nebula * 0.45 + barbB * 0.35 + barbA * 0.20);
      const b = mix(46, 215, nebula * 0.45 + barbB * 0.35 + barbA * 0.20);

      texBytes[o] = clamp(Math.round(r), 0, 255);
      texBytes[o + 1] = clamp(Math.round(g), 0, 255);
      texBytes[o + 2] = clamp(Math.round(b), 0, 255);
      texBytes[o + 3] = 255;
    }
  }

  const texture = createRGBA2DTexture(texBytes, texSize, texSize, {
    srgb: true,
    mipmaps: true,
    flipY: true
  });

  return {
    geometry,
    positionTexture,
    orientTexture,
    pathPositionArray,
    pathOrientArray,
    pathFrameCount: PATH_FRAMES,
    texture,
    boneCount: BONE_COUNT,
    frameCount: FRAME_COUNT
  };
}

// ============================================================================
// 3. 3D Display Typography "NOCTIS" (Real Blender Palatino Beveled GLB + Exact 7-Contour Outline)
// ============================================================================
function buildTitleOutlineGeometry(contours, halfWidth = 0.0022, zOut = 0.0245) {
  const outlinePos = [];
  const outlineOP = [];
  const outlineCurveu = [];
  const outlinePerim = [];
  const outlineRadius = [];
  const outlineId = [];
  const outlineIndices = [];
  let ovCount = 0;

  for (let cid = 0; cid < contours.length; cid++) {
    const rawPts = contours[cid];
    if (!rawPts || rawPts.length < 3) continue;

    // Deduplicate consecutive near-identical vertices so miter tangents stay numerically rock-solid
    const pts = [];
    for (let i = 0; i < rawPts.length; i++) {
      const p = rawPts[i];
      const prev = pts.length > 0 ? pts[pts.length - 1] : rawPts[rawPts.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-6) {
        pts.push(p);
      }
    }
    const n = pts.length;
    if (n < 3) continue;

    const cum = new Float32Array(n + 1);
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    const totalPerim = Math.max(0.02, cum[n]);
    const scaledPerim = totalPerim * 4.2;
    const base = ovCount;

    for (let i = 0; i <= n; i++) {
      const idx = i % n;
      const prev = pts[(idx - 1 + n) % n];
      const curr = pts[idx];
      const next = pts[(idx + 1) % n];

      let t0x = curr[0] - prev[0];
      let t0y = curr[1] - prev[1];
      const l0 = Math.hypot(t0x, t0y) || 1;
      t0x /= l0;
      t0y /= l0;

      let t1x = next[0] - curr[0];
      let t1y = next[1] - curr[1];
      const l1 = Math.hypot(t1x, t1y) || 1;
      t1x /= l1;
      t1y /= l1;

      let mx = -(t0y + t1y);
      let my = t0x + t1x;
      const ml = Math.hypot(mx, my);
      if (ml > 1e-5) {
        mx /= ml;
        my /= ml;
      } else {
        mx = -t1y;
        my = t1x;
      }

      const miterScale = clamp(1 / Math.max(0.45, mx * (-t1y) + my * t1x), 1, 1.85);
      const offX = mx * halfWidth * miterScale;
      const offY = my * halfWidth * miterScale;
      const cu = cum[i] / totalPerim;

      outlinePos.push(
        curr[0] - offX, curr[1] - offY, zOut,
        curr[0], curr[1], zOut,
        curr[0] + offX, curr[1] + offY, zOut
      );
      outlineOP.push(
        curr[0], curr[1], zOut,
        curr[0], curr[1], zOut,
        curr[0], curr[1], zOut
      );
      outlineCurveu.push(cu, cu, cu);
      outlinePerim.push(scaledPerim, scaledPerim, scaledPerim);
      outlineRadius.push(1.0, 0.0, 1.0);
      outlineId.push(cid, cid, cid);
      ovCount += 3;
    }

    for (let i = 0; i < n; i++) {
      const r0 = base + i * 3;
      const r1 = r0 + 3;
      outlineIndices.push(
        r0, r0 + 1, r1 + 1,
        r0, r1 + 1, r1,
        r0 + 1, r0 + 2, r1 + 2,
        r0 + 1, r1 + 2, r1 + 1
      );
    }
  }

  const outlineGeometry = new BufferGeometry();
  outlineGeometry.setAttribute('position', new BufferAttribute(new Float32Array(outlinePos), 3));
  outlineGeometry.setAttribute('OP', new BufferAttribute(new Float32Array(outlineOP), 3));
  outlineGeometry.setAttribute('curveu', new BufferAttribute(new Float32Array(outlineCurveu), 1));
  outlineGeometry.setAttribute('perimeter', new BufferAttribute(new Float32Array(outlinePerim), 1));
  outlineGeometry.setAttribute('radius', new BufferAttribute(new Float32Array(outlineRadius), 1));
  outlineGeometry.setAttribute('id', new BufferAttribute(new Float32Array(outlineId), 1));
  const OutlineIdx = ovCount > 65535 ? Uint32Array : Uint16Array;
  outlineGeometry.setIndex(new BufferAttribute(new OutlineIdx(outlineIndices), 1));
  outlineGeometry.computeBoundingSphere();
  return outlineGeometry;
}

function buildFallbackTitleGeometryFromContours(contours) {
  // Minimal flat cap fallback only used if GLB failed to load in offline test environments
  const positions = [];
  const normals = [];
  const indices = [];
  let vBase = 0;
  for (let cid = 0; cid < contours.length; cid++) {
    const pts = contours[cid];
    if (!pts || pts.length < 3) continue;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < pts.length; i++) {
      cx += pts[i][0];
      cy += pts[i][1];
    }
    cx /= pts.length;
    cy /= pts.length;
    const centerIdx = vBase++;
    positions.push(cx, cy, 0.02);
    normals.push(0, 0, 1);
    for (let i = 0; i < pts.length; i++) {
      positions.push(pts[i][0], pts[i][1], 0.02);
      normals.push(0, 0, 1);
    }
    for (let i = 0; i < pts.length; i++) {
      const a = centerIdx + 1 + i;
      const b = centerIdx + 1 + ((i + 1) % pts.length);
      indices.push(centerIdx, a, b);
    }
    vBase += pts.length;
  }
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geom.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geom.setIndex(new BufferAttribute(new Uint16Array(indices), 1));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

function buildTitleAssets(glbTitleGeometry) {
  const aspect =
    noctisTitleContours && typeof noctisTitleContours.aspect === 'number'
      ? noctisTitleContours.aspect
      : 5.71096;
  const contours =
    noctisTitleContours && Array.isArray(noctisTitleContours.contours)
      ? noctisTitleContours.contours
      : [];

  let titleGeometry = glbTitleGeometry;
  if (titleGeometry) {
    if (!titleGeometry.boundingBox) titleGeometry.computeBoundingBox();
    if (!titleGeometry.boundingSphere) titleGeometry.computeBoundingSphere();
  } else {
    titleGeometry = buildFallbackTitleGeometryFromContours(contours);
  }

  const frontZ =
    titleGeometry.boundingBox && Number.isFinite(titleGeometry.boundingBox.max.z)
      ? titleGeometry.boundingBox.max.z + 0.0005
      : 0.0245;

  const outlineGeometry = buildTitleOutlineGeometry(contours, 0.0022, frontZ);
  return { titleGeometry, outlineGeometry, aspect };
}

// ============================================================================
// 4. Scene 2 — 6 Seamless Top-Down Canyon/River/Pine Tiles + Flowmap + 3 Ribbons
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

let _s2Y = 0;
let _s2Channel = 0;
let _s2Terrace = 0;
let _s2Ridge = 0;
let _s2Rz = 0;
let _s2Dist = 0;

function evalScene2HeightWithRowInto(x, z, rz, riverWidth) {
  const dist = Math.abs(z - rz);
  const channel = 1 - smoothstep(riverWidth * 0.35, riverWidth * 1.45, dist);
  const canyonTerrace = smoothstep(riverWidth * 1.1, riverWidth * 3.2, dist);
  const ridge = canyonTerrace > 0 ? ridged2(x * 0.016, z * 0.016, 4, 7103) : 0;
  const detail = fbm2(x * 0.042, z * 0.042, 3, 7211);

  let y = -4.5 + canyonTerrace * (9.5 + ridge * 9.0) + detail * 2.2;
  y = mix(y, -16.5 + detail * 1.2, channel);
  _s2Y = clamp(y, -18, 12.5);
  _s2Channel = channel;
  _s2Terrace = canyonTerrace;
  _s2Ridge = ridge;
  _s2Rz = rz;
  _s2Dist = dist;
}

function evalScene2HeightInto(x, z) {
  const rz = evalScene2RiverZ(x);
  const riverWidth = 22 + 6 * Math.sin(x * 0.011 + 1.7);
  evalScene2HeightWithRowInto(x, z, rz, riverWidth);
}

function evalScene2Height(x, z) {
  evalScene2HeightInto(x, z);
  return {
    y: _s2Y,
    channel: _s2Channel,
    canyonTerrace: _s2Terrace,
    ridge: _s2Ridge,
    rz: _s2Rz,
    dist: _s2Dist
  };
}

function createScene2AssetsStepper() {
  const WIDTH = 250;
  const HEIGHT = 1500;
  const geometries = new Array(6);
  const textures = new Array(6);

  const texSize = 512;
  const coarseN = 257; // Half-res heightfield grid (0.98m spacing vs >=5.8m min wavelength) + full-res 512x512 detail
  const coarseY = new Float32Array(coarseN * coarseN);
  const coarseCh = new Float32Array(coarseN * coarseN);
  const coarseTer = new Float32Array(coarseN * coarseN);
  const coarseDist = new Float32Array(coarseN * coarseN);

  const lx = 0.52;
  const ly = 0.72;
  const lz = 0.46;

  let phase = 0; // 0: 6 geometries, 1: 6 tile textures (tileIdx 0..5, subPhase 0 coarse / 1 full-res), 2: flow+mask+smoke+trails
  let tileIdx = 0;
  let tileSubPhase = 0;
  let rowCursor = 0;
  let currentBytes = null;
  let flowTexture = null;
  let trailsMaskTexture = null;
  let smokeTexture = null;
  let trailGeometries = null;
  let result = null;

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        const segX = 64;
        const segZ = 64;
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
              gridY[rowOff + iz] = _s2Y;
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

          const geom = new BufferGeometry();
          geom.setAttribute('position', new BufferAttribute(positions, 3));
          geom.setAttribute('normal', new BufferAttribute(normals, 3));
          geom.setAttribute('uv', new BufferAttribute(uvs, 2));
          geom.setIndex(new BufferAttribute(indices, 1));
          geom.computeBoundingSphere();
          geometries[tileIdx] = geom;
          tileIdx++;
          if (deadline && performance.now() >= deadline) return false;
        }

        phase = 1;
        tileIdx = 0;
        tileSubPhase = 0;
        rowCursor = 0;
      }

      if (phase === 1) {
        const invTex = 1 / texSize;
        const tileStepX = HEIGHT / 6;
        const coarseStepM = tileStepX / (coarseN - 1); // ~0.9766m (close to original eps = 1.2m)
        const invCoarseSpan = 1 / (coarseN - 1);
        const invCoarseStep2 = 1 / (2 * coarseStepM);
        const invCoarseStep1 = 1 / coarseStepM;

        while (tileIdx < 6) {
          const tileBaseX = ((5 - tileIdx) / 6 - 0.5) * HEIGHT;

          if (tileSubPhase === 0) {
            if (!currentBytes) currentBytes = new Uint8Array(texSize * texSize * 4);
            while (rowCursor < coarseN) {
              const gyEnd = Math.min(coarseN, rowCursor + 32);
              for (let gy = rowCursor; gy < gyEnd; gy++) {
                const localV = gy * invCoarseSpan;
                const x = tileBaseX + localV * tileStepX;
                const rz = evalScene2RiverZ(x);
                const riverWidth = 22 + 6 * Math.sin(x * 0.011 + 1.7);
                const rowOff = gy * coarseN;
                for (let gx = 0; gx < coarseN; gx++) {
                  const z = (gx * invCoarseSpan - 0.5) * WIDTH;
                  evalScene2HeightWithRowInto(x, z, rz, riverWidth);
                  const ci = rowOff + gx;
                  coarseY[ci] = _s2Y;
                  coarseCh[ci] = _s2Channel;
                  coarseTer[ci] = _s2Terrace;
                  coarseDist[ci] = _s2Dist;
                }
              }
              rowCursor = gyEnd;
              if (deadline && performance.now() >= deadline) return false;
            }
            tileSubPhase = 1;
            rowCursor = 0;
          }

          if (tileSubPhase === 1) {
            const bytes = currentBytes;
            const scaleToCoarse = (coarseN - 1) * invTex;
            while (rowCursor < texSize) {
              const pyEnd = Math.min(texSize, rowCursor + 32);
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

                  // Smooth normal directly from heightfield grid (12x fewer evaluations)
                  const dx = (coarseY[rowNext + gx0] - coarseY[rowPrev + gx0]) * invStepX;
                  const dz = (coarseY[row0 + gxNext] - coarseY[row0 + gxPrev]) * invStepZ;
                  const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
                  const ndl = saturate((-dx * lx + ly - dz * lz) * inv);

                  const canopyNoise = canyonTerrace > 0.001 ? ridged2(xCanopy, z * 0.14, 3, 7717) : 0;
                  const baseMix = canyonTerrace * canopyNoise;
                  let r = 6 + 14 * baseMix;
                  let g = 11 + 27 * baseMix;
                  let b = 24 + 38 * baseMix;

                  if (ndl > 0.001 && channel < 0.999) {
                    const strata = ridged2(xStrata, z * 0.055, 3, 7603);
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
                      const riverCurrent = 0.5 + 0.5 * Math.sin((z - rz) * 0.42 + fbm2(xRiver, z * 0.05, 3, 7823) * 4.5);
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
              if (deadline && performance.now() >= deadline) return false;
            }

            textures[tileIdx] = createRGBA2DTexture(bytes, texSize, texSize, {
              srgb: true,
              mipmaps: false,
              flipY: false
            });
            currentBytes = null;
            tileIdx++;
            tileSubPhase = 0;
            rowCursor = 0;
          }
        }
        phase = 2;
      }

      if (phase === 2) {
        // C. FLOW RG Texture & TRAILS Mask (256x512, analytical channel/dist -> zero terrain noise calls, bit-exact)
        const flowW = 256;
        const flowH = 512;
        const flowBytes = new Uint8Array(flowW * flowH * 4);
        const maskBytes = new Uint8Array(flowW * flowH * 4);
        const aspectRatio = (HEIGHT / WIDTH) * 0.16;

        for (let py = 0; py < flowH; py++) {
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
              const organic = 0.72 + 0.28 * (noise2D(xOrg, z * 0.025, 7901) * 0.5 + 0.5);
              const radOrg = radialMask * organic;
              maskBytes[o] = clamp(Math.round(saturate(xMaskR * radOrg) * 255), 0, 255);
              maskBytes[o + 1] = clamp(Math.round(saturate(xMaskG * radOrg) * 255), 0, 255);
              maskBytes[o + 2] = clamp(Math.round(saturate(xMaskB * radOrg) * 255), 0, 255);
            }
            maskBytes[o + 3] = 255;
          }
        }

        flowTexture = createRGBA2DTexture(flowBytes, flowW, flowH, {
          srgb: false,
          mipmaps: false,
          flipY: false
        });
        trailsMaskTexture = createRGBA2DTexture(maskBytes, flowW, flowH, {
          srgb: false,
          mipmaps: false,
          flipY: false
        });

        // D. SMOKE Seamless Wispy Aurora Texture (256x256, RepeatWrapping)
        const smokeSize = 256;
        const smokeBytes = new Uint8Array(smokeSize * smokeSize * 4);
        const invSmoke = 1 / smokeSize;
        for (let py = 0; py < smokeSize; py++) {
          const v = py * invSmoke;
          const rowOff = py * smokeSize;
          for (let px = 0; px < smokeSize; px++) {
            const u = px * invSmoke;
            const rCh = saturate(periodicFbm2(u, v, 4, 4, 8101) * 1.15 + 0.45);
            const gCh = saturate(periodicFbm2(u + 0.23, v, 4, 4, 8209) * 1.15 + 0.45);
            const bCh = saturate(periodicFbm2(u + 0.57, v, 4, 4, 8317) * 1.15 + 0.45);
            const o = (rowOff + px) << 2;
            smokeBytes[o] = clamp(Math.round(Math.pow(rCh, 1.35) * 245), 0, 255);
            smokeBytes[o + 1] = clamp(Math.round(Math.pow(gCh, 1.35) * 245), 0, 255);
            smokeBytes[o + 2] = clamp(Math.round(Math.pow(bCh, 1.35) * 245), 0, 255);
            smokeBytes[o + 3] = 255;
          }
        }
        smokeTexture = createRGBA2DTexture(smokeBytes, smokeSize, smokeSize, {
          repeat: true,
          mipmaps: false
        });

        // E. 3 Aurora/Mist Ribbon Geometries TRAIL_0..2 at y = 5
        const trailRanges = [
          [380, 40, 0.0],
          [140, -200, 1.8],
          [-120, -520, 3.6]
        ];
        trailGeometries = trailRanges.map(([xStart, xEnd, phaseVal]) => {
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

          const g = new BufferGeometry();
          g.setAttribute('position', new BufferAttribute(posArr, 3));
          g.setAttribute('offset', new BufferAttribute(offArr, 3));
          g.setAttribute('side', new BufferAttribute(sideArr, 1));
          g.setAttribute('dist', new BufferAttribute(distArr, 1));
          g.setIndex(new BufferAttribute(idxArr, 1));
          g.computeBoundingSphere();
          return g;
        });

        result = {
          geometries,
          textures,
          flowTexture,
          trailsMaskTexture,
          smokeTexture,
          trailGeometries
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

function buildScene2Assets() {
  const stepper = createScene2AssetsStepper();
  stepper.step(0);
  return stepper.getResult();
}

// ============================================================================
// 5. Scene 3 — Night Mirror Lake (SC_03_WATER z up to +1180 + SC_03_LAND) & Clouds
// ============================================================================
let _s3Y = 0;
let _s3LandMask = 0;
let _s3WaterMask = 1;
let _s3Ridge = 0;

function evalScene3LandHeightInto(x, z) {
  // Open central mirror lake channel reflecting HeroMountain + wide pure-water foreground basin (z: +260..+1180)
  const ax = x < 0 ? -x : x;
  const foreBasin = smoothstep(240, 540, z);
  const lateralShore = smoothstep(mix(155, 640, foreBasin), mix(340, 960, foreBasin), ax);
  const farShoreBase = smoothstep(-640, -780, z);
  const farShore = farShoreBase > 0 ? farShoreBase * (1 - 0.55 * Math.exp(-(x * x) * (1 / 67600))) : 0;

  // Scenic rocky pine islands flanking the mid-lake reflection corridor (only nonzero near z in [-620..+320])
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

  // Exact early-out over open mirror water: landMask === 0 => landElevation === 0, y === -50, waterMask === 1
  if (landMask <= 1e-6) {
    _s3Y = -50;
    _s3LandMask = 0;
    _s3WaterMask = 1;
    _s3Ridge = 0;
    return;
  }

  const ridge = ridged2(x * 0.0055 + 4.2, z * 0.0055 - 2.9, 5, 9103);
  const rock = fbm2(x * 0.018, z * 0.018, 3, 9209);

  const landElevation = (26 + ridge * 92 + rock * 14) * Math.pow(landMask, 1.15);
  const y = clamp(-50 + landElevation, -52, 88);
  _s3Y = y;
  _s3LandMask = landMask;
  _s3WaterMask = saturate(1 - smoothstep(-45, -33.5, y));
  _s3Ridge = ridge;
}

function evalScene3LandHeight(x, z) {
  evalScene3LandHeightInto(x, z);
  return {
    y: _s3Y,
    landMask: _s3LandMask,
    waterMask: _s3WaterMask,
    ridge: _s3Ridge
  };
}

function createScene3AssetsStepper() {
  const minX = -1750;
  const maxX = 1750;
  const minZ = -1150;
  const maxZ = 1180;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  const size = 1024;
  const coarseN = 513; // Half-res land heightfield + full-res 1024x1024 shoreline strata & lake reflection
  const abysN = 257;   // Ultra-low-frequency abyssal FBM (freq 0.0022 -> ~130px wavelength)
  const wnSize = 512;

  let phase = 0; // 0: water+land geom, 1: coarse land + abyssal grids, 2: 1024x1024 lakeTexture, 3: 512x512 waterNormalTexture
  let cursor = 0;
  let waterGeometry = null;
  let landGeometry = null;
  let lakeTexture = null;
  let result = null;

  const coarseY = new Float32Array(coarseN * coarseN);
  const coarseWMask = new Float32Array(coarseN * coarseN);
  const abysGrid = new Float32Array(abysN * abysN);
  const bytes = new Uint8Array(size * size * 4);
  const wnHeight = new Float32Array(wnSize * wnSize);
  const wnBytes = new Uint8Array(wnSize * wnSize * 4);

  const lx = 0.54;
  const ly = 0.68;
  const lz = 0.49;

  const evalHeroReflectionSilhouette = (sx, sz) => {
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
    if (env <= 0) return 0;

    const smoothContour = fbm2(sx * 0.0036, sz * 0.0024, 3, 9907) * 22 * env;
    let peak = mainH;
    const nH = northH * 0.92;
    const wH = westH + mainH * 0.16;
    const eH = eastH + mainH * 0.1;
    if (nH > peak) peak = nH;
    if (wH > peak) peak = wH;
    if (eH > peak) peak = eH;
    return peak + smoothContour;
  };

  return {
    step(deadline) {
      if (result) return true;

      if (phase === 0) {
        // A. SC_03_WATER at y = -35 covering z in [-1150, +1180]
        const wSegX = 160;
        const wSegZ = 148;
        const wCols = wSegX + 1;
        const wRows = wSegZ + 1;
        const wCount = wCols * wRows;

        const wPos = new Float32Array(wCount * 3);
        const wNor = new Float32Array(wCount * 3);
        const wUv = new Float32Array(wCount * 2);
        const wMask = new Float32Array(wCount);

        for (let iz = 0; iz < wRows; iz++) {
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
            wMask[idx] = _s3WaterMask;
          }
        }

        const wIdx = new Uint32Array(wSegX * wSegZ * 6);
        let wPtr = 0;
        for (let iz = 0; iz < wSegZ; iz++) {
          const rowOff = iz * wCols;
          for (let ix = 0; ix < wSegX; ix++) {
            const a = rowOff + ix;
            const b = a + 1;
            const c = a + wCols;
            const d = c + 1;
            wIdx[wPtr++] = a;
            wIdx[wPtr++] = c;
            wIdx[wPtr++] = b;
            wIdx[wPtr++] = b;
            wIdx[wPtr++] = c;
            wIdx[wPtr++] = d;
          }
        }

        waterGeometry = new BufferGeometry();
        waterGeometry.setAttribute('position', new BufferAttribute(wPos, 3));
        waterGeometry.setAttribute('normal', new BufferAttribute(wNor, 3));
        waterGeometry.setAttribute('uv', new BufferAttribute(wUv, 2));
        waterGeometry.setAttribute('mask', new BufferAttribute(wMask, 1));
        waterGeometry.setIndex(new BufferAttribute(wIdx, 1));
        waterGeometry.computeBoundingSphere();

        // B. SC_03_LAND Rocky Shores, Promontories & Islands
        const lSegX = 128;
        const lSegZ = 96;
        const lCols = lSegX + 1;
        const lRows = lSegZ + 1;
        const lCount = lCols * lRows;
        const lPos = new Float32Array(lCount * 3);
        const lNor = new Float32Array(lCount * 3);
        const lUv = new Float32Array(lCount * 2);

        for (let iz = 0; iz < lRows; iz++) {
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
            lPos[idx * 3 + 1] = _s3Y;
            lPos[idx * 3 + 2] = z;
            lUv[idx * 2] = ux;
            lUv[idx * 2 + 1] = uvV;
          }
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
            if (
              lPos[a * 3 + 1] > -38.5 ||
              lPos[b * 3 + 1] > -38.5 ||
              lPos[c * 3 + 1] > -38.5 ||
              lPos[d * 3 + 1] > -38.5
            ) {
              landIndices.push(a, c, b, b, c, d);
            }
          }
        }

        landGeometry = new BufferGeometry();
        landGeometry.setAttribute('position', new BufferAttribute(lPos, 3));
        landGeometry.setAttribute('normal', new BufferAttribute(lNor, 3));
        landGeometry.setAttribute('uv', new BufferAttribute(lUv, 2));
        landGeometry.setIndex(new BufferAttribute(new Uint16Array(landIndices), 1));
        landGeometry.computeBoundingSphere();

        phase = 1;
        cursor = 0;
        if (deadline && performance.now() >= deadline) return false;
      }

      if (phase === 1) {
        // Precompute coarse 513x513 land heightfield (early-out over open mirror water!)
        const invC = 1 / (coarseN - 1);
        while (cursor < coarseN) {
          const gyEnd = Math.min(coarseN, cursor + 32);
          for (let gy = cursor; gy < gyEnd; gy++) {
            const shaderV = 1 - gy * invC;
            const vz = saturate((0.98 - shaderV) / 0.96);
            const z = minZ + spanZ * vz;
            const rowOff = gy * coarseN;
            for (let gx = 0; gx < coarseN; gx++) {
              const x = minX + spanX * (gx * invC);
              evalScene3LandHeightInto(x, z);
              coarseY[rowOff + gx] = _s3Y;
              coarseWMask[rowOff + gx] = _s3WaterMask;
            }
          }
          cursor = gyEnd;
          if (deadline && performance.now() >= deadline) return false;
        }

        // Precompute 257x257 ultra-low-frequency abyssal lake FBM (freq 0.0022)
        const invA = 1 / (abysN - 1);
        for (let gy = 0; gy < abysN; gy++) {
          const shaderV = 1 - gy * invA;
          const vz = saturate((0.98 - shaderV) / 0.96);
          const z = minZ + spanZ * vz;
          const zFbm = z * 0.0022;
          const rowOff = gy * abysN;
          for (let gx = 0; gx < abysN; gx++) {
            const x = minX + spanX * (gx * invA);
            abysGrid[rowOff + gx] = saturate(fbm2(x * 0.0022, zFbm, 3, 9949) * 0.85 + 0.5);
          }
        }

        phase = 2;
        cursor = 0;
        if (deadline && performance.now() >= deadline) return false;
      }

      if (phase === 2) {
        // C. 1024x1024 Deep Nocturnal Mirror Lake & Moonlit Rocky Shore Texture
        const invSize = 1 / (size - 1);
        const scaleC = (coarseN - 1) * invSize;
        const scaleA = (abysN - 1) * invSize;
        const cStepX = spanX / (coarseN - 1);
        const cStepZ = spanZ / (0.96 * (coarseN - 1));
        const invCStepX2 = 1 / (2 * cStepX);
        const invCStepX1 = 1 / cStepX;

        while (cursor < size) {
          const pyEnd = Math.min(size, cursor + 32);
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

            // Row-constant lake & reflection parameters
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
                const strata = ridged2(x * 0.03, zStrata, 3, 9851);
                const wetEdge = 1 - smoothstep(-35.2, -29.0, hy);

                const rockT = Math.pow(ndl, 1.2) * (0.5 + 0.5 * strata);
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
                    const profileH = evalHeroReflectionSilhouette(xSample, z);
                    const inSilhouette = smoothstep(-22, 46, profileH - reflElev) * silZMask;
                    if (inSilhouette > 0.001) {
                      const mtnHeightNorm = smoothstep(0, 295, Math.min(reflElev, profileH > 0 ? profileH : 0));
                      const hLeft = evalHeroReflectionSilhouette(xSample - 18, z);
                      const hRight = evalHeroReflectionSilhouette(xSample + 18, z);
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
          if (deadline && performance.now() >= deadline) return false;
        }

        lakeTexture = createRGBA2DTexture(bytes, size, size, {
          srgb: true,
          mipmaps: true,
          flipY: true
        });
        phase = 3;
        cursor = 0;
        if (deadline && performance.now() >= deadline) return false;
      }

      if (phase === 3) {
        // D. 512x512 Low-Frequency Silky Swell Water Normal Map (single-pass 3x faster, bit-exact)
        const invWn = 1 / wnSize;
        while (cursor < wnSize) {
          const pyEnd = Math.min(wnSize, cursor + 64);
          for (let py = cursor; py < pyEnd; py++) {
            const v = py * invWn;
            const rowOff = py * wnSize;
            for (let px = 0; px < wnSize; px++) {
              const u = px * invWn;
              wnHeight[rowOff + px] =
                periodicFbm2(u, v, 3, 3, 9967) * 0.75 +
                periodicFbm2(u, v, 6, 2, 9973) * 0.25;
            }
          }
          cursor = pyEnd;
          if (deadline && performance.now() >= deadline) return false;
        }

        const mask = wnSize - 1;
        const gradScale = wnSize * 0.024;
        for (let py = 0; py < wnSize; py++) {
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
        const waterNormalTexture = createRGBA2DTexture(wnBytes, wnSize, wnSize, {
          repeat: true,
          mipmaps: true
        });

        result = {
          waterGeometry,
          landGeometry,
          lakeTexture,
          waterNormalTexture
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

function buildScene3Assets() {
  const stepper = createScene3AssetsStepper();
  stepper.step(0);
  return stepper.getResult();
}

function buildCloudTextures() {
  const size = 256;
  const invSize = 1 / (size - 1);
  const seeds = [10103, 10211, 10331];
  return seeds.map((seed, idx) => {
    const data = new Uint8Array(size * size * 4);
    const stretchX = idx === 1 ? 1.28 : 1.1;
    const stretchY = idx === 2 ? 1.35 : 1.55;
    const offX = idx * 3.1;
    const offY = -idx * 1.9;
    const billowSeed = seed + 71;
    for (let py = 0; py < size; py++) {
      const ny = (py * invSize * 2 - 1) * stretchY;
      const ny2 = ny * ny;
      if (ny2 >= 1.0) continue; // Exact early-out: radial === 0 outside unit ellipse
      const rowOff = py * size;
      const fbmY = ny * 2.4 + offY;
      const billowY = ny * 3.1;
      for (let px = 0; px < size; px++) {
        const nx = (px * invSize * 2 - 1) * stretchX;
        const r2 = nx * nx + ny2;
        if (r2 >= 1.0) continue;
        const radial = Math.pow(1 - Math.sqrt(r2), 1.75);
        const fbm = fbm2(nx * 2.4 + offX, fbmY, 5, seed) * 0.5 + 0.5;
        const billow = ridged2(nx * 3.1, billowY, 3, billowSeed);
        const density = saturate(radial * (fbm * 0.85 + billow * 0.45) * 1.35);
        const val = clamp(Math.round(smoothstep(0.06, 0.88, density) * 255), 0, 255);
        const o = (rowOff + px) << 2;
        data[o] = val;
        data[o + 1] = val;
        data[o + 2] = val;
        data[o + 3] = val;
      }
    }
    return createRGBA2DTexture(data, size, size, { srgb: false, mipmaps: true });
  });
}

// ============================================================================
// 6. Sculpted Blender Forest InstancedMesh Placement Generators (3 Species)
//    Rules: ny >= 0.72 (< 44 deg slope), base y - 0.5, upright mix(UP, N, 0.14),
//    yaw 0..2pi, Scene 1 & 3 scale ~1.6..3.2, Scene 2 scale ~1.1..2.0,
//    Scene 1 Hero sightline clear (z > -660 && |x| < 380).
// ============================================================================
const _treeUp = new Vector3(0, 1, 0);
const _treeTiltAxis = new Vector3();
const _treePos = new Vector3();
const _treeScale = new Vector3();
const _treeQuatTilt = new Quaternion();
const _treeQuatYaw = new Quaternion();
const _treeQuat = new Quaternion();
const _treeMat = new Matrix4();

let _tnNx = 0;
let _tnNy = 1;
let _tnNz = 0;

function sampleTerrainNormalYInto(yFn, x, z, eps = 2.5) {
  const yL = yFn(x - eps, z);
  const yR = yFn(x + eps, z);
  const yU = yFn(x, z - eps);
  const yD = yFn(x, z + eps);
  const inv2Eps = 1 / (2 * eps);
  const dx = (yR - yL) * inv2Eps;
  const dz = (yD - yU) * inv2Eps;
  const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
  _tnNx = -dx * inv;
  _tnNy = inv;
  _tnNz = -dz * inv;
}

function pushTreeInstanceMatrix(bucketList, x, y, z, nx, ny, nz, yaw, scale, heightVariance = 1.0, sinkY = 0.5) {
  // Orient predominantly upright: normalize(mix(vec3(0,1,0), terrainNormal, 0.14))
  _treeTiltAxis.set(nx * 0.14, mix(1.0, ny, 0.14), nz * 0.14).normalize();
  _treeQuatTilt.setFromUnitVectors(_treeUp, _treeTiltAxis);
  _treeQuatYaw.setFromAxisAngle(_treeUp, yaw);
  _treeQuat.multiplyQuaternions(_treeQuatTilt, _treeQuatYaw).normalize();

  // Sink base so the solid -2.2m fluted root skirt anchors 100% into rock
  _treePos.set(x, y - sinkY, z);
  _treeScale.set(scale, scale * heightVariance, scale);
  _treeMat.compose(_treePos, _treeQuat, _treeScale);

  const e = _treeMat.elements;
  for (let i = 0; i < 16; i++) {
    bucketList.push(e[i]);
  }
}

function finalizeTreeMatrixBuckets(buckets) {
  return {
    Tree_AlpineSpruce: new Float32Array(buckets[0]),
    Tree_GnarledPine: new Float32Array(buckets[1]),
    Tree_SanctuaryCedar: new Float32Array(buckets[2])
  };
}

const SCENE1_FLIGHT_WAYPOINTS = [
  [0, 240],
  [66, 12],
  [145, -150],
  [232, -315],
  [298, -485],
  [340, -655],
  [275, -835],
  [176, -1015],
  [4, -1202],
  [-170, -1390],
  [-178, -1592],
  [-140, -1795],
  [-42, -1962],
  [64, -2120],
  [126, -2258],
  [168, -2390]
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
  _flightAX[i] = ax;
  _flightAZ[i] = az;
  _flightVX[i] = vx;
  _flightVZ[i] = vz;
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
  return _s2Y;
}

function evalScene3YOnly(x, z) {
  evalScene3LandHeightInto(x, z);
  return _s3Y;
}

function buildScene1TreeMatrices() {
  const buckets = [[], [], []];
  const rand = mulberry32(303030);
  let planted = 0;
  let attempts = 0;
  const minFlightDistSq = 56 * 56;

  while (planted < 680 && attempts < 24000) {
    attempts++;
    const side = attempts % 2 === 0 ? -1 : 1;
    const z = mix(-1120, 140, rand());
    sampleRavineInto(z);
    const rvX = _rvX;
    const x = rvX - 15 + side * (88 + Math.pow(rand(), 1.28) * 520);
    if (x < -660 || x > 760) continue;

    // Keep trees cleanly outside the Light Beam tube & >= 56m from the curved CatmullRom camera flight
    if (Math.abs(x - rvX) < 34) continue;
    if (minLateralDistSqToCameraFlight(x, z) < minFlightDistSq) continue;

    const hy = evalScene1CompositeY(x, z);
    if (hy < -242 || hy > 95) continue;

    const forestDensity = fbm2(x * 0.012, z * 0.012, 3, 2441) * 0.5 + 0.5;
    if (forestDensity < 0.24) continue;

    sampleTerrainNormalYInto(evalScene1CompositeY, x, z, 2.5);
    if (_tnNy < 0.52) continue;

    const clampedScale = clamp(mix(1.85, 3.6, Math.pow(rand(), 0.7)), 1.85, 3.6);

    // Exact 3D sightline cone from Hero camera (0, 58, 240) across all letters N-O-C-T-I-S across the entire depth range
    const treeTopY = hy + clampedScale * 17.0;
    const projScale = 310 / Math.max(25, 240 - z);
    const projX = x * projScale;
    const projTopY = 58 + (treeTopY - 58) * projScale;
    const projBaseY = 58 + (hy - 2 - 58) * projScale;
    if (Math.abs(projX) < 126 && projTopY > 50 && projBaseY < 98) continue;

    const sinkY = 0.75 + (1 - _tnNy) * 2.4;
    const heightVar = 0.94 + rand() * 0.14;
    const yaw = rand() * Math.PI * 2;

    // Species distribution: 46% AlpineSpruce, 29% GnarledPine, 25% SanctuaryCedar
    const spRoll = rand();
    const speciesIdx = spRoll < 0.46 ? 0 : spRoll < 0.75 ? 1 : 2;
    pushTreeInstanceMatrix(buckets[speciesIdx], x, hy, z, _tnNx, _tnNy, _tnNz, yaw, clampedScale, heightVar, sinkY);
    planted++;
  }

  return finalizeTreeMatrixBuckets(buckets);
}

function buildScene2TreeMatrices() {
  const buckets = [[], [], []];
  const WIDTH = 250;
  const rand = mulberry32(7307);

  for (let tile = 0; tile < 6; tile++) {
    const xMax = (3 - tile) * WIDTH;
    const xMin = (2 - tile) * WIDTH;
    let planted = 0;
    let tries = 0;

    while (planted < 58 && tries < 1400) {
      tries++;
      const px = mix(xMin + 8, xMax - 8, rand());
      const pz = mix(-116, 116, rand());
      evalScene2HeightInto(px, pz);
      if (_s2Channel > 0.08 || _s2Dist < 28 || _s2Terrace < 0.42) continue;

      const hy = _s2Y;
      const density = fbm2(px * 0.03, pz * 0.03, 2, 7411) * 0.5 + 0.5;
      if (density < 0.32) continue;

      sampleTerrainNormalYInto(evalScene2YOnly, px, pz, 1.4);
      if (_tnNy < 0.72) continue;

      const scale = mix(1.1, 2.0, Math.pow(rand(), 0.75));
      const heightVar = 0.94 + rand() * 0.12;
      const yaw = rand() * Math.PI * 2;
      const spRoll = rand();
      const speciesIdx = spRoll < 0.45 ? 0 : spRoll < 0.74 ? 1 : 2;

      pushTreeInstanceMatrix(buckets[speciesIdx], px, hy, pz, _tnNx, _tnNy, _tnNz, yaw, scale, heightVar, 1.45);
      planted++;
    }
  }

  return finalizeTreeMatrixBuckets(buckets);
}

function buildScene3TreeMatrices() {
  const buckets = [[], [], []];
  const rand = mulberry32(9311);
  let planted = 0;
  let attempts = 0;

  while (planted < 360 && attempts < 6800) {
    attempts++;
    const side = attempts % 2 === 0 ? -1 : 1;
    const x = side * (168 + Math.pow(rand(), 0.72) * 880);
    const z = mix(-860, 460, rand());
    evalScene3LandHeightInto(x, z);
    if (_s3Y < -33.2) continue;
    const hy = _s3Y;

    sampleTerrainNormalYInto(evalScene3YOnly, x, z, 3.0);
    if (_tnNy < 0.72) continue;

    const scale = mix(1.6, 3.2, Math.pow(rand(), 0.68));
    const heightVar = 0.94 + rand() * 0.14;
    const yaw = rand() * Math.PI * 2;
    const spRoll = rand();
    const speciesIdx = spRoll < 0.44 ? 0 : spRoll < 0.72 ? 1 : 2;

    pushTreeInstanceMatrix(buckets[speciesIdx], x, hy, z, _tnNx, _tnNy, _tnNz, yaw, scale, heightVar);
    planted++;
  }

  return finalizeTreeMatrixBuckets(buckets);
}

function normalizeGlbTreeGeometry(srcGeom) {
  const geom = srcGeom.clone();
  const colorAttr = geom.attributes.color || geom.attributes.COLOR_0;
  const count = geom.attributes.position.count;
  const rgb = new Float32Array(count * 3);

  if (colorAttr) {
    for (let i = 0; i < count; i++) {
      rgb[i * 3] = clamp(colorAttr.getX(i), 0, 1);
      rgb[i * 3 + 1] = clamp(colorAttr.getY(i), 0, 1);
      rgb[i * 3 + 2] = clamp(colorAttr.getZ(i), 0, 1);
    }
  } else {
    for (let i = 0; i < count; i++) {
      rgb[i * 3] = 1.0;
      rgb[i * 3 + 1] = 0.7;
      rgb[i * 3 + 2] = 0.5;
    }
  }

  if (geom.attributes.COLOR_0) {
    geom.deleteAttribute('COLOR_0');
  }
  geom.setAttribute('color', new BufferAttribute(rgb, 3));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

// ============================================================================
// Singleton ProceduralAssets Manager (Lazy Cached + Frame-Budgeted Cooperative Scheduler)
// ============================================================================
const PROCEDURAL_FRAME_BUDGET_MS = 8;

const _CHUNKED_STEPPER_FACTORIES = {
  heroMountainTex: createHeroMountainTextureStepper,
  heroFogTex: createHeroFogTextureStepper,
  mountainRidgeTex: createMountainRidgeTextureStepper,
  scene2Assets: createScene2AssetsStepper,
  scene3Assets: createScene3AssetsStepper
};

class ProceduralAssets {
  constructor() {
    this._cache = Object.create(null);
    this._glbAssets = null;
    this._glbEnqueued = false;
    this._glbCallbacks = [];
    this._taskQueue = [];
    this._taskCursor = 0;
    this._isDraining = false;
    this._activeTask = null;
  }

  _getOrBuild(key, builderFn) {
    if (!this._cache[key]) {
      this._cache[key] = builderFn();
    }
    return this._cache[key];
  }

  _scheduleNextSlice() {
    if (this._isDraining) return;
    this._isDraining = true;

    const tick = () => {
      this._isDraining = false;
      this._drainQueueSlice();
    };

    if (typeof window !== 'undefined') {
      if (typeof window.requestAnimationFrame === 'function') {
        // rAF alinha o trabalho entre frames do Preloader; fallback timer protege abas em background
        let fired = false;
        const rafId = window.requestAnimationFrame(() => {
          if (fired) return;
          fired = true;
          window.clearTimeout(fallbackId);
          tick();
        });
        const fallbackId = window.setTimeout(() => {
          if (fired) return;
          fired = true;
          window.cancelAnimationFrame(rafId);
          tick();
        }, 50);
        return;
      }
      if (typeof window.setTimeout === 'function') {
        window.setTimeout(tick, 0);
        return;
      }
    }
    tick();
  }

  _drainQueueSlice() {
    const hasPerf = typeof performance !== 'undefined' && typeof performance.now === 'function';
    const isBrowser = typeof window !== 'undefined';
    const deadline = isBrowser && hasPerf ? performance.now() + PROCEDURAL_FRAME_BUDGET_MS : 0;

    while (this._activeTask || this._taskCursor < this._taskQueue.length) {
      if (!this._activeTask) {
        const next = this._taskQueue[this._taskCursor];
        this._taskQueue[this._taskCursor++] = null;
        if (!next) continue;

        if (this._cache[next.key]) {
          next.done(this._cache[next.key]);
          continue;
        }

        const stepperFactory = isBrowser ? _CHUNKED_STEPPER_FACTORIES[next.key] : null;
        if (stepperFactory) {
          this._activeTask = {
            key: next.key,
            stepper: stepperFactory(),
            done: next.done
          };
        } else {
          const res = this._getOrBuild(next.key, next.builderFn);
          next.done(res);
          if (deadline && performance.now() >= deadline) {
            this._scheduleNextSlice();
            return;
          }
          continue;
        }
      }

      // Avanca o builder chunked respeitando estritamente o orcamento do frame
      const task = this._activeTask;
      const finished = task.stepper.step(deadline);
      if (finished) {
        const res = task.stepper.getResult();
        this._cache[task.key] = res;
        this._activeTask = null;
        task.done(res);
      }

      if (deadline && performance.now() >= deadline) {
        if (this._activeTask || this._taskCursor < this._taskQueue.length) {
          this._scheduleNextSlice();
        }
        return;
      }
    }

    if (this._taskCursor >= this._taskQueue.length) {
      this._taskQueue.length = 0;
      this._taskCursor = 0;
    }
  }

  _extractGlbScene(gltf) {
    const trees = Object.create(null);
    let titleGeometry = null;

    if (gltf && gltf.scene) {
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((obj) => {
        if (!obj || !obj.isMesh || !obj.geometry) return;
        if (TREE_SPECIES_NAMES.includes(obj.name)) {
          trees[obj.name] = normalizeGlbTreeGeometry(obj.geometry);
        } else if (obj.name === 'Noctis_Title_3D') {
          const tg = obj.geometry.clone();
          tg.computeBoundingBox();
          tg.computeBoundingSphere();
          titleGeometry = tg;
        }
      });
    }

    this._glbAssets = {
      trees,
      titleGeometry
    };
    delete this._cache.titleAssets;
    return this._glbAssets;
  }

  preloadGlb(loader, onLoad) {
    if (this._glbAssets) {
      if (typeof onLoad === 'function') onLoad(this._glbAssets);
      return this._glbAssets;
    }
    if (typeof onLoad === 'function') {
      this._glbCallbacks.push(onLoad);
    }
    if (this._glbEnqueued) {
      return null;
    }
    this._glbEnqueued = true;

    const finish = (assets) => {
      const cbs = this._glbCallbacks.splice(0, this._glbCallbacks.length);
      for (let i = 0; i < cbs.length; i++) {
        cbs[i](assets);
      }
    };

    const runLoad = (done) => {
      const gltfLoader = new GLTFLoader();
      gltfLoader.load(
        '/models/noctis_assets.glb',
        (gltf) => {
          const parsed = this._extractGlbScene(gltf);
          finish(parsed);
          if (done) done(parsed);
        },
        undefined,
        (err) => {
          console.error('[NOCTIS] Error loading /models/noctis_assets.glb:', err);
          finish(null);
          if (done) done(null);
        }
      );
    };

    if (loader && typeof loader.add === 'function') {
      loader.add('/models/noctis_assets.glb', {
        loadFunc: (_url, done) => runLoad(done)
      });
    } else {
      runLoad(null);
    }

    return null;
  }

  enqueue(loader, key, builderFn, onLoad) {
    if (!loader || typeof loader.add !== 'function') {
      const res = this._getOrBuild(key, builderFn);
      if (typeof onLoad === 'function') onLoad(res);
      return res;
    }
    loader.add(`procedural://${key}`, {
      loadFunc: (_url, done) => {
        if (this._cache[key]) {
          done(this._cache[key]);
          return;
        }
        if (typeof window !== 'undefined') {
          this._taskQueue.push({ key, builderFn, done });
          this._scheduleNextSlice();
        } else {
          done(this._getOrBuild(key, builderFn));
        }
      },
      onLoad
    });
    return null;
  }

  getTreeGeometries() {
    return (this._glbAssets && this._glbAssets.trees) || Object.create(null);
  }

  getScene1TreeMatrices() {
    return this._getOrBuild('scene1TreeMatrices', buildScene1TreeMatrices);
  }

  getScene2TreeMatrices() {
    return this._getOrBuild('scene2TreeMatrices', buildScene2TreeMatrices);
  }

  getScene3TreeMatrices() {
    return this._getOrBuild('scene3TreeMatrices', buildScene3TreeMatrices);
  }

  getHeroMountainGeometry() {
    return this._getOrBuild('heroMountainGeom', buildHeroMountainGeometry);
  }

  getHeroMountainTexture() {
    return this._getOrBuild('heroMountainTex', buildHeroMountainTexture);
  }

  getHeroFogGeometry() {
    return this._getOrBuild('heroFogGeom', buildHeroFogGeometry);
  }

  getHeroFogTexture() {
    return this._getOrBuild('heroFogTex', buildHeroFogTexture);
  }

  getHeroFogFlowTexture() {
    return this._getOrBuild('heroFogFlowTex', buildHeroFogFlowTexture);
  }

  getBackgroundMountainsGeometry() {
    return this._getOrBuild('bgMountainsGeom', buildBackgroundMountainsGeometry);
  }

  getBackgroundMountainsTexture() {
    return this._getOrBuild('bgMountainsTex', buildBackgroundMountainsTexture);
  }

  getMountainRidgeGeometry() {
    return this._getOrBuild('mountainRidgeGeom', buildMountainRidgeGeometry);
  }

  getMountainRidgeTexture() {
    return this._getOrBuild('mountainRidgeTex', buildMountainRidgeTexture);
  }

  getCracksGeometry() {
    return this._getOrBuild('cracksGeom', buildCracksGeometry);
  }

  sampleRavineProgressByZ(z) {
    return sampleRavineProgressByZ(z);
  }

  getTrailSplineGeometry() {
    return this._getOrBuild('trailSplineGeom', buildTrailSplineGeometry);
  }

  getBirdAssets() {
    return this._getOrBuild('birdAssets', buildBirdAssets);
  }

  getTitleAssets() {
    const glbTitle = this._glbAssets ? this._glbAssets.titleGeometry : null;
    if (!this._cache.titleAssets) {
      this._cache.titleAssets = buildTitleAssets(glbTitle);
    }
    return this._cache.titleAssets;
  }

  getScene2Assets() {
    return this._getOrBuild('scene2Assets', buildScene2Assets);
  }

  getScene3Assets() {
    return this._getOrBuild('scene3Assets', buildScene3Assets);
  }

  getCloudTextures() {
    return this._getOrBuild('cloudTextures', buildCloudTextures);
  }
}

export const proceduralAssets = new ProceduralAssets();
export {
  evalHeroMountainHeight,
  evalValleyRidgeHeight,
  evalScene1CompositeY,
  evalScene2Height,
  evalScene3LandHeight,
  sampleRavineByZ,
  sampleRavineProgressByZ
};
