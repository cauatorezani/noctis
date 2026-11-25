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

// Fast deterministic 2D & periodic-lattice gradient noise
function hash2i(ix, iy, seed = 1337) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const GRAD2 = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.70710678, 0.70710678], [-0.70710678, 0.70710678],
  [0.70710678, -0.70710678], [-0.70710678, -0.70710678],
  [0.92387953, 0.38268343], [-0.92387953, 0.38268343],
  [0.38268343, 0.92387953], [-0.38268343, -0.92387953]
];

function gradDot2(ix, iy, fx, fy, seed) {
  const idx = Math.floor(hash2i(ix, iy, seed) * 12) % 12;
  const g = GRAD2[idx];
  return g[0] * fx + g[1] * fy;
}

function noise2D(x, y, seed = 101) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const n00 = gradDot2(ix, iy, fx, fy, seed);
  const n10 = gradDot2(ix + 1, iy, fx - 1, fy, seed);
  const n01 = gradDot2(ix, iy + 1, fx, fy - 1, seed);
  const n11 = gradDot2(ix + 1, iy + 1, fx - 1, fy - 1, seed);
  return mix(mix(n00, n10, u), mix(n01, n11, u), v) * 1.4142;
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
  const wx0 = ((ix % periodX) + periodX) % periodX;
  const wx1 = (wx0 + 1) % periodX;
  const wy0 = ((iy % periodY) + periodY) % periodY;
  const wy1 = (wy0 + 1) % periodY;
  const n00 = gradDot2(wx0, wy0, fx, fy, seed);
  const n10 = gradDot2(wx1, wy0, fx - 1, fy, seed);
  const n01 = gradDot2(wx0, wy1, fx, fy - 1, seed);
  const n11 = gradDot2(wx1, wy1, fx - 1, fy - 1, seed);
  return mix(mix(n00, n10, uu), mix(n01, n11, uu), vv) * 1.4142;
}

function fbm2(x, y, octaves = 5, seed = 101, lacunarity = 2.03, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2D(x * freq, y * freq, seed + i * 37);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / (norm || 1);
}

function ridged2(x, y, octaves = 5, seed = 303) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let weight = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise2D(x * freq, y * freq, seed + i * 53));
    n = n * n * weight;
    weight = clamp(n * 1.85, 0.15, 1);
    sum += n * amp;
    norm += amp;
    freq *= 2.07;
    amp *= 0.5;
  }
  return sum / (norm || 1);
}

function periodicFbm2(u, v, basePeriod = 4, octaves = 5, seed = 404) {
  let sum = 0;
  let amp = 0.5;
  let p = basePeriod;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise2D(u, v, p, p, seed + i * 41);
    norm += amp;
    p *= 2;
    amp *= 0.52;
  }
  return sum / (norm || 1);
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

let _ravineCurve = null;
let _ravineLUT = null;

function getRavineCurve() {
  if (!_ravineCurve) {
    _ravineCurve = new CatmullRomCurve3(RAVINE_CONTROL_POINTS, false, 'catmullrom', 0.5);
  }
  return _ravineCurve;
}

function sampleRavineByZ(z) {
  if (!_ravineLUT) {
    const curve = getRavineCurve();
    const N = 512;
    _ravineLUT = new Array(N);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const pt = curve.getPoint(u);
      _ravineLUT[i] = { u, x: pt.x, y: pt.y, z: pt.z };
    }
    _ravineLUT.sort((a, b) => a.z - b.z);
  }
  const lut = _ravineLUT;
  if (z <= lut[0].z) return lut[0];
  if (z >= lut[lut.length - 1].z) return lut[lut.length - 1];
  let lo = 0;
  let hi = lut.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lut[mid].z <= z) lo = mid;
    else hi = mid;
  }
  const a = lut[lo];
  const b = lut[hi];
  const t = saturate((z - a.z) / (b.z - a.z || 1e-5));
  return {
    u: mix(a.u, b.u, t),
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    z
  };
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
function evalHeroMountainHeight(x, z) {
  // Gateway Peak #1 centered at (0, 272, -680), westHorn (-355, -750), external eastHorn (+620, -690)
  const dx0 = x / 340;
  const dz0 = (z + 680) / 310;
  const d0 = Math.sqrt(dx0 * dx0 + dz0 * dz0);
  const mainCone = Math.max(0, 1 - d0 * 0.88);
  const mainPeak = Math.pow(mainCone, 1.55) * 442;

  const dxL = (x + 355) / 295;
  const dzL = (z + 750) / 275;
  const westHorn = Math.pow(Math.max(0, 1 - Math.hypot(dxL, dzL) * 0.95), 1.7) * 285;

  const dxR = (x - 620) / 255;
  const dzR = (z + 690) / 295;
  const eastHorn = Math.pow(Math.max(0, 1 - Math.hypot(dxR, dzR) * 0.95), 1.65) * 300;

  // Sculpted dorsal north crest (-55, -860) creating dramatic rear glacial cliffs when passing behind HeroMountain
  const dxN = (x + 55) / 260;
  const dzN = (z + 860) / 170;
  const northCone = Math.max(0, 1 - Math.hypot(dxN, dzN) * 0.92);
  const northRidge = Math.pow(northCone, 1.48) * 325;

  // Wide outer canyon shoulders pushed outside the eastern pass
  const shoulderZ = smoothstep(-980, -450, z) * (1 - smoothstep(-220, -100, z));
  const shoulderAnchorX = x < 0 ? -480 : 635;
  const shoulderX = Math.exp(-Math.pow((x - shoulderAnchorX) / 205, 2));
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
  const rv = sampleRavineByZ(z);
  const distToPass = Math.abs(x - rv.x);
  const innerHalf = 108;
  const outerHalf = 205;
  const carveProfile = 1 - smoothstep(innerHalf, outerHalf, distToPass);
  const passFloorY = mix(-96, -116, smoothstep(-1120, -100, z)) - fineRock * 8;
  y = mix(y, Math.min(y, passFloorY), carveProfile);
  const shadowmask = 1 - smoothstep(46, 170, distToPass);
  const trailRatio = rv.u;

  // Seamless perimeter skirt drop-off to -280 (-780..+820, Z: -1180..-90) merging cleanly into SC_01_MOUNTAIN_RIDGE
  const edgeFadeX = x < 0 ? smoothstep(780, 580, -x) : smoothstep(820, 650, x);
  const edgeFadeZ = smoothstep(-1180, -1020, z) * smoothstep(-90, -190, z);
  y = mix(-280, y, edgeFadeX * edgeFadeZ);

  return {
    y: clamp(y, -280, 278),
    ridge,
    fineRock,
    shadowmask: saturate(shadowmask),
    trailRatio: saturate(trailRatio)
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
    for (let ix = 0; ix < cols; ix++) {
      const u = ix / segX;
      const x = mix(minX, maxX, u);
      const idx = iz * cols + ix;
      const sample = evalHeroMountainHeight(x, z);

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = sample.y;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = 1 - v;

      shadowmasks[idx] = sample.shadowmask;
      trailRatios[idx] = sample.trailRatio;
    }
  }

  // Analytical grid finite-difference normals for crisp rock facets
  for (let iz = 0; iz < rows; iz++) {
    const iz0 = Math.max(0, iz - 1);
    const iz1 = Math.min(segZ, iz + 1);
    for (let ix = 0; ix < cols; ix++) {
      const ix0 = Math.max(0, ix - 1);
      const ix1 = Math.min(segX, ix + 1);
      const idx = iz * cols + ix;

      const xL = positions[(iz * cols + ix0) * 3];
      const yL = positions[(iz * cols + ix0) * 3 + 1];
      const xR = positions[(iz * cols + ix1) * 3];
      const yR = positions[(iz * cols + ix1) * 3 + 1];

      const zU = positions[(iz0 * cols + ix) * 3 + 2];
      const yU = positions[(iz0 * cols + ix) * 3 + 1];
      const zD = positions[(iz1 * cols + ix) * 3 + 2];
      const yD = positions[(iz1 * cols + ix) * 3 + 1];

      const dydx = (yR - yL) / (xR - xL || 1);
      const dydz = (yD - yU) / (zD - zU || 1);
      const nx = -dydx;
      const ny = 1;
      const nz = -dydz;
      const inv = 1 / Math.hypot(nx, ny, nz);
      normals[idx * 3] = nx * inv;
      normals[idx * 3 + 1] = ny * inv;
      normals[idx * 3 + 2] = nz * inv;
    }
  }

  const indices = new Uint32Array(segX * segZ * 6);
  let ptr = 0;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * cols + ix;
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

function buildHeroMountainTexture() {
  const size = 1024;
  const data = new Uint8Array(size * size * 4);
  const minX = -780;
  const maxX = 820;
  const minZ = -1180;
  const maxZ = -90;

  // Moonlight from upper-east-front: L = normalize(0.58, 0.64, 0.50)
  const lx = 0.58;
  const ly = 0.64;
  const lz = 0.50;
  const stepX = (maxX - minX) / size;
  const stepZ = (maxZ - minZ) / size;

  // Precompute heightfield at 1024x1024 for micro-normal rock strata baking
  const heights = new Float32Array(size * size);
  const ridges = new Float32Array(size * size);
  const masks = new Float32Array(size * size);

  for (let py = 0; py < size; py++) {
    // flipY = true -> row py corresponds to v = 1 - py/(size-1) -> grid v_grid = py/(size-1)
    const vGrid = py / (size - 1);
    const z = mix(minZ, maxZ, vGrid);
    for (let px = 0; px < size; px++) {
      const u = px / (size - 1);
      const x = mix(minX, maxX, u);
      const h = evalHeroMountainHeight(x, z);
      const strata = ridged2(x * 0.028, z * 0.028 + h.y * 0.014, 3, 907);
      const idx = py * size + px;
      heights[idx] = h.y + (strata - 0.45) * 4.2;
      ridges[idx] = h.ridge * 0.65 + strata * 0.35;
      masks[idx] = h.shadowmask;
    }
  }

  for (let py = 0; py < size; py++) {
    const py0 = Math.max(0, py - 1);
    const py1 = Math.min(size - 1, py + 1);
    for (let px = 0; px < size; px++) {
      const px0 = Math.max(0, px - 1);
      const px1 = Math.min(size - 1, px + 1);
      const idx = py * size + px;
      const y = heights[idx];

      const dx = (heights[py * size + px1] - heights[py * size + px0]) / (2 * stepX);
      const dz = (heights[py1 * size + px] - heights[py0 * size + px]) / (2 * stepZ);
      const invN = 1 / Math.hypot(-dx, 1, -dz);
      const nx = -dx * invN;
      const ny = invN;
      const nz = -dz * invN;

      // Primary front-east moonlight + north & west/northwest lunar sky-bounce for crisp strata from every angle
      const ndl = saturate(nx * lx + ny * ly + nz * lz);
      const ndlBack = saturate(-nx * 0.32 + ny * 0.72 - nz * 0.61) * 0.48;
      const ndlWest = saturate(-nx * 0.66 + ny * 0.50 + nz * 0.56) * 0.44;
      const effNdl = Math.max(ndl, ndlBack, ndlWest);

      const rimWest = saturate(-nx * 0.6 + ny * 0.35);
      const slope = 1 - ny;
      const alt = smoothstep(-220, 268, y);
      const crest = saturate((ridges[idx] - 0.38) * 2.1);
      const snowMask = saturate(smoothstep(65, 210, y) * smoothstep(0.58, 0.16, slope) + crest * smoothstep(95, 250, y) * 0.55);
      const ravine = masks[idx];
      const moss = saturate(ravine * smoothstep(0.55, 0.12, slope) * (0.5 + 0.5 * noise2D(px * 0.04, py * 0.04, 1201)));

      // Deep indigo-obsidian shadow basalt -> lunar slate -> silver-blue moonlit frost
      let r = mix(7, 26, alt * 0.6 + rimWest * 0.4);
      let g = mix(13, 45, alt * 0.6 + rimWest * 0.4);
      let b = mix(29, 82, alt * 0.65 + rimWest * 0.35);

      const litRock = Math.pow(effNdl, 1.25) * (0.65 + 0.55 * crest);
      r = mix(r, 122, saturate(litRock));
      g = mix(g, 158, saturate(litRock));
      b = mix(b, 214, saturate(litRock));

      // Crisp silver-blue lunar snow & frost highlights on both eastern and dorsal north arêtes
      const snowLight = snowMask * (0.38 + 0.72 * Math.pow(effNdl, 0.9));
      r = mix(r, 206, saturate(snowLight));
      g = mix(g, 229, saturate(snowLight));
      b = mix(b, 255, saturate(snowLight));

      // Subtle nocturnal lunar slate-indigo mineral tint inside ravine crevices
      r = mix(r, 24, moss * 0.34);
      g = mix(g, 74, moss * 0.36);
      b = mix(b, 128, moss * 0.42);

      // Ambient occlusion in deep gorge
      const ao = 1 - ravine * 0.28 * (1 - crest * 0.5);
      const o = idx * 4;
      data[o] = clamp(Math.round(r * ao), 0, 255);
      data[o + 1] = clamp(Math.round(g * ao), 0, 255);
      data[o + 2] = clamp(Math.round(b * ao), 0, 255);
      data[o + 3] = 255;
    }
  }

  return createRGBA2DTexture(data, size, size, { srgb: true, mipmaps: true, flipY: true });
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
    const xOffset = sampleRavineByZ(zCenter).x + (rand() - 0.5) * 260;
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
        const invN = 1 / Math.hypot(nx, ny, nz);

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

function buildHeroFogTexture() {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wx = periodicFbm2(u, v, 3, 3, 1401) * 0.12;
      const wy = periodicFbm2(u + 0.37, v + 0.61, 3, 3, 1453) * 0.12;
      const n1 = periodicFbm2(u + wx, v + wy, 4, 5, 1511);
      const streaks = periodicFbm2((u + wx) * 1.0, (v + wy) * 2.0, 4, 4, 1571);
      const wisp = saturate((n1 * 0.65 + streaks * 0.35) * 1.15 + 0.48);
      const val = clamp(Math.round(Math.pow(wisp, 1.45) * 235), 0, 255);
      const o = (y * size + x) * 4;
      data[o] = val;
      data[o + 1] = val;
      data[o + 2] = val;
      data[o + 3] = 255;
    }
  }
  return createRGBA2DTexture(data, size, size, { repeat: true, mipmaps: true });
}

function buildHeroFogFlowTexture() {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const eps = 1 / size;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Divergence-free curl flow around neutral 128
      const pU1 = periodicFbm2(u, (v + eps) % 1, 3, 4, 1609);
      const pU0 = periodicFbm2(u, (v - eps + 1) % 1, 3, 4, 1609);
      const pV1 = periodicFbm2((u + eps) % 1, v, 3, 4, 1609);
      const pV0 = periodicFbm2((u - eps + 1) % 1, v, 3, 4, 1609);
      const curlX = clamp(((pU1 - pU0) / (2 * eps)) * 0.22 + 0.32, -1, 1);
      const curlY = clamp((-(pV1 - pV0) / (2 * eps)) * 0.22 + 0.08, -1, 1);
      const o = (y * size + x) * 4;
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
function evalBackgroundMountainHeight(u, v) {
  // Distant horizon amphitheater crowning beyond Valley 3: radius [2450..3550], Z ~ -3000..-4370
  const ang = mix(-1.24, 1.24, u);
  const rad = mix(2450, 3550, v);
  const x = Math.sin(ang) * rad * 1.15;
  const z = -Math.cos(ang) * rad - 820;

  const ridge = ridged2(ang * 3.8 + 2.1, v * 2.6, 5, 1801);
  const macro = Math.sin(ang * 5.2 + 0.7) * 0.5 + 0.5;
  const centralDip = 1 - 0.24 * Math.exp(-ang * ang * 8.5);
  const depthEnvelope = Math.sin(Math.PI * clamp(v * 0.88 + 0.08, 0, 1));

  const y = -280 + (145 + ridge * 475 + macro * 115) * depthEnvelope * centralDip;
  const alpha = smoothstep(-275, -135, y) * smoothstep(0.0, 0.14, v);
  return { x, y: clamp(y, -280, 420), z, ridge, alpha };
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
    for (let iu = 0; iu < cols; iu++) {
      const u = iu / segU;
      const idx = iv * cols + iu;
      const s = evalBackgroundMountainHeight(u, v);
      positions[idx * 3] = s.x;
      positions[idx * 3 + 1] = s.y;
      positions[idx * 3 + 2] = s.z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = 1 - v;
      alphas[idx] = s.alpha;
    }
  }

  const indices = new Uint16Array(segU * segV * 6);
  let ptr = 0;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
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
  for (let py = 0; py < h; py++) {
    const v = py / (h - 1);
    for (let px = 0; px < w; px++) {
      const u = px / (w - 1);
      const s = evalBackgroundMountainHeight(u, v);
      const alt = smoothstep(-220, 395, s.y);
      const strata = ridged2(u * 18, v * 9, 3, 1907);
      const moon = saturate(alt * 0.72 + strata * 0.45);
      const r = mix(8, 128, moon * 0.85);
      const g = mix(15, 162, moon * 0.88);
      const b = mix(34, 218, moon * 0.92);
      const o = (py * w + px) * 4;
      data[o] = clamp(Math.round(r), 0, 255);
      data[o + 1] = clamp(Math.round(g), 0, 255);
      data[o + 2] = clamp(Math.round(b), 0, 255);
      data[o + 3] = 255;
    }
  }
  return createRGBA2DTexture(data, w, h, { srgb: true, mipmaps: true, flipY: true });
}

function evalMassifCone(x, z, cx, cz, rx, rz, boost, power, arêteFactor) {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d >= 1.12) return 0;
  const cone = Math.max(0, 1 - d * 0.89);
  return Math.pow(cone, power) * boost * arêteFactor;
}

function evalValleyRidgeHeight(x, z) {
  const rv = sampleRavineByZ(z);
  const dxGorge = Math.abs(x - rv.x);

  // Wide front Hero vista basin (z > -430) combined with the 3.2 km S-curve canyon (+/-112m clear corridor)
  const centralVistaOpen = 1 - smoothstep(-620, -410, z);
  const dxHeroVista = Math.abs(x - 25) + centralVistaOpen * 330;
  const dxFromGorgeCenter = Math.min(dxGorge, dxHeroVista);
  const gorgeWall = Math.pow(smoothstep(112, 290, dxFromGorgeCenter), 1.28);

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
    // 1. East Sentinel (+700, -700, r~340, boost +230m -> peak ~+355m): right wall of Pass 1 opposite HeroMountain
    const m1 = evalMassifCone(x, z, 700, -700, 330, 350, 266, 1.50, arête);
    // 2. Citadel Peak / Massif III (+295, -1480, r~370, boost +285m -> peak ~+410m): right of Valley 2 behind HeroMountain
    const m2 = evalMassifCone(x, z, 295, -1480, 375, 365, 308, 1.46, arête);
    // 3. Western Glacial Wall / Massif IV (-680, -1400, r~390, boost +255m -> peak ~+385m): left wall of Valley 2
    const m3 = evalMassifCone(x, z, -680, -1400, 380, 410, 254, 1.48, arête);
    // 4. Far Sanctuary Spire / Massif V (-385, -2120, r~360, boost +300m -> peak ~+430m): spire between Valley 2 & Valley 3
    const m4 = evalMassifCone(x, z, -385, -2120, 355, 365, 301, 1.42, arête);
    // 5. Abyssal Twin Peaks / Massif VI (+565, -2340, r~400, boost +310m -> peak ~+445m): twin peaks right of Valley 3
    const m5a = evalMassifCone(x, z, 520, -2265, 355, 345, 309, 1.44, arête);
    const m5b = evalMassifCone(x, z, 635, -2435, 345, 360, 298, 1.46, arête);
    ridgeY += Math.max(m1, m2, m3, m4, m5a, m5b);

    y = mix(floorY, Math.max(floorY + 14, ridgeY), gorgeWall);
  }

  // Lower SC_01_MOUNTAIN_RIDGE ONLY under HeroMountain's central/western footprint so HeroMountain shines cleanly at Z=-680
  // while Valleys 2 & 3 and Massifs III..VI rise directly behind Z=-940..-2920
  const heroPocket =
    (1 - smoothstep(140, 250, x)) *
    smoothstep(-940, -800, z) *
    (1 - smoothstep(-510, -390, z));
  y = mix(y, -262, heroPocket);

  // Smooth perimeter skirt only at extreme mesh borders (|x| -> 1080 and z -> -2920)
  const edgeSkirtX = smoothstep(1080, 880, Math.abs(x));
  const edgeSkirtZ = smoothstep(-2920, -2680, z);
  const edgeSkirt = edgeSkirtX * edgeSkirtZ;
  y = mix(-275, y, edgeSkirt);

  y = clamp(y, -275, 455);
  const shadowmask = (1 - smoothstep(46, 175, dxGorge)) * (1 - heroPocket) * edgeSkirtZ;
  return { y, ridgeCrest, gorgeWall, shadowmask, trailRatio: rv.u };
}

function evalScene1CompositeY(x, z) {
  const ridgeY = evalValleyRidgeHeight(x, z).y;
  if (z >= -1180 && z <= -90 && x >= -780 && x <= 820) {
    return Math.max(ridgeY, evalHeroMountainHeight(x, z).y);
  }
  return ridgeY;
}

function buildMountainRidgeGeometry() {
  const builder = new MeshBuilder(true);
  const segX = 184;
  const segZ = 248;
  const cols = segX + 1;
  const rows = segZ + 1;
  const minX = -1080;
  const maxX = 1080;
  const minZ = -2920;
  const maxZ = 240;

  const gridPos = new Float32Array(cols * rows * 3);
  const gridMeta = new Array(cols * rows);

  for (let iz = 0; iz < rows; iz++) {
    const vz = iz / segZ;
    const z = mix(minZ, maxZ, vz);
    for (let ix = 0; ix < cols; ix++) {
      const ux = ix / segX;
      const x = mix(minX, maxX, ux);
      const h = evalValleyRidgeHeight(x, z);
      const idx = iz * cols + ix;
      gridPos[idx * 3] = x;
      gridPos[idx * 3 + 1] = h.y;
      gridPos[idx * 3 + 2] = z;
      gridMeta[idx] = { ux, vz, shadowmask: h.shadowmask, trailRatio: h.trailRatio };
    }
  }

  for (let iz = 0; iz < rows; iz++) {
    const iz0 = Math.max(0, iz - 1);
    const iz1 = Math.min(segZ, iz + 1);
    for (let ix = 0; ix < cols; ix++) {
      const ix0 = Math.max(0, ix - 1);
      const ix1 = Math.min(segX, ix + 1);
      const idx = iz * cols + ix;
      const xL = gridPos[(iz * cols + ix0) * 3];
      const yL = gridPos[(iz * cols + ix0) * 3 + 1];
      const xR = gridPos[(iz * cols + ix1) * 3];
      const yR = gridPos[(iz * cols + ix1) * 3 + 1];
      const zU = gridPos[(iz0 * cols + ix) * 3 + 2];
      const yU = gridPos[(iz0 * cols + ix) * 3 + 1];
      const zD = gridPos[(iz1 * cols + ix) * 3 + 2];
      const yD = gridPos[(iz1 * cols + ix) * 3 + 1];

      const nx = -(yR - yL) / (xR - xL || 1);
      const ny = 1;
      const nz = -(yD - yU) / (zD - zU || 1);
      const inv = 1 / Math.hypot(nx, ny, nz);
      const meta = gridMeta[idx];

      builder.addVertex(
        gridPos[idx * 3],
        gridPos[idx * 3 + 1],
        gridPos[idx * 3 + 2],
        nx * inv,
        ny * inv,
        nz * inv,
        meta.ux,
        mix(0.98, 0.02, meta.vz),
        meta.shadowmask,
        meta.trailRatio
      );
    }
  }

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      builder.addTri(a, c, b);
      builder.addTri(b, c, d);
    }
  }

  const geom = builder.toBufferGeometry();
  geom.computeBoundingSphere();
  return geom;
}

function buildMountainRidgeTexture() {
  const w = 1024;
  const h = 2048;
  const total = w * h;
  const data = new Uint8Array(total * 4);
  const minX = -1080;
  const maxX = 1080;
  const minZ = -2920;
  const maxZ = 240;
  const lx = 0.55;
  const ly = 0.68;
  const lz = 0.48;
  const stepX = (maxX - minX) / (w - 1);
  const stepZ = (maxZ - minZ) / (0.96 * (h - 1));

  // Single-pass heightfield precomputation (3x faster than per-texel 3-tap noise re-evaluation)
  const heights = new Float32Array(total);
  const crests = new Float32Array(total);
  const walls = new Float32Array(total);
  const stratas = new Float32Array(total);

  for (let py = 0; py < h; py++) {
    const shaderV = 1 - py / (h - 1);
    const vz = saturate((0.98 - shaderV) / 0.96);
    const z = mix(minZ, maxZ, vz);
    const rowOff = py * w;
    for (let px = 0; px < w; px++) {
      const u = px / (w - 1);
      const x = mix(minX, maxX, u);
      const s = evalValleyRidgeHeight(x, z);
      const strata = ridged2(x * 0.028, z * 0.028 + s.y * 0.016, 3, 3313);
      const idx = rowOff + px;
      heights[idx] = s.y + (strata - 0.45) * 3.8;
      crests[idx] = s.ridgeCrest * 0.65 + strata * 0.35;
      walls[idx] = s.gorgeWall;
      stratas[idx] = strata;
    }
  }

  for (let py = 0; py < h; py++) {
    const py0 = Math.max(0, py - 1);
    const py1 = Math.min(h - 1, py + 1);
    const rowOff = py * w;
    const zSpan = (py1 - py0) * stepZ || stepZ;
    for (let px = 0; px < w; px++) {
      const px0 = Math.max(0, px - 1);
      const px1 = Math.min(w - 1, px + 1);
      const idx = rowOff + px;
      const y = heights[idx];
      const wall = walls[idx];
      const strata = stratas[idx];

      const dx = (heights[rowOff + px1] - heights[rowOff + px0]) / ((px1 - px0) * stepX || stepX);
      const dz = (heights[py1 * w + px] - heights[py0 * w + px]) / zSpan;
      const inv = 1 / Math.hypot(-dx, 1, -dz);
      const nx = -dx * inv;
      const ny = inv;
      const nz = -dz * inv;

      const ndl = saturate(nx * lx + ny * ly + nz * lz);
      const ndlBack = saturate(-nx * 0.32 + ny * 0.72 - nz * 0.61) * 0.50;
      const ndlWest = saturate(-nx * 0.66 + ny * 0.50 + nz * 0.56) * 0.46;
      const effNdl = Math.max(ndl, ndlBack, ndlWest);
      const rimWest = saturate(-nx * 0.58 + ny * 0.34);
      const slope = 1 - ny;
      const alt = smoothstep(-210, 410, y);
      const crest = saturate((crests[idx] - 0.38) * 2.1);

      // Midnight-blue basalt base -> lunar slate -> silver-blue frost arêtes on high peaks (y > 105)
      let r = mix(6, 24, (alt * 0.6 + rimWest * 0.4) * wall);
      let g = mix(11, 42, (alt * 0.6 + rimWest * 0.4) * wall);
      let b = mix(22, 78, (alt * 0.65 + rimWest * 0.35) * wall);

      const moonRock = Math.pow(effNdl, 1.2) * (0.58 + 0.56 * crest) * wall;
      r = mix(r, 124, saturate(moonRock));
      g = mix(g, 160, saturate(moonRock));
      b = mix(b, 214, saturate(moonRock));

      const snowMask =
        wall *
        saturate(
          smoothstep(105, 275, y) * smoothstep(0.60, 0.16, slope) +
            crest * smoothstep(125, 330, y) * 0.58
        );
      const snowLight = snowMask * (0.36 + 0.72 * Math.pow(effNdl, 0.9));
      r = mix(r, 206, saturate(snowLight));
      g = mix(g, 229, saturate(snowLight));
      b = mix(b, 255, saturate(snowLight));

      // Dark mineral basalt canyon floor in the valleys (RGB < 36)
      const gorgeFloor = 1 - wall;
      const lunarFacet = effNdl * strata * 20;
      r = mix(r, 5 + strata * 3.0 + lunarFacet * 0.32, gorgeFloor * 0.72);
      g = mix(g, 9 + strata * 4.8 + lunarFacet * 0.44, gorgeFloor * 0.72);
      b = mix(b, 16 + strata * 7.0 + lunarFacet * 0.46, gorgeFloor * 0.72);

      const o = idx * 4;
      data[o] = clamp(Math.round(r), 0, 255);
      data[o + 1] = clamp(Math.round(g), 0, 255);
      data[o + 2] = clamp(Math.round(b), 0, 255);
      data[o + 3] = 255;
    }
  }

  return createRGBA2DTexture(data, w, h, { srgb: true, mipmaps: true, flipY: true });
}

function sampleRavineProgressByZ(z) {
  return sampleRavineByZ(z).u;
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

      const rv = sampleRavineByZ(p.z);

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
        const invN = 1 / Math.hypot(nx, ny, nz);

        positions.push(openX, openY, openZ);
        ops.push(closedX, closedY, closedZ);
        normals.push(nx * invN, ny * invN, nz * invN);
        uvs.push(uTex, vTex);
        sides.push(Math.sign(sOff));
        dists.push(Math.abs(sOff));
        curveus.push(cu);
        cds.push(profileCds[c]);
        shadowmasks.push(1.0);
        trailRatios.push(rv.u);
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

  // Continuous wing-span skinning evaluator so individual 3D flight feathers flex organically across wing joints
  function evalWingSkin(px, sideSign) {
    const firstBone = sideSign < 0 ? 5 : 13;
    const xAbs = Math.abs(px);
    if (xAbs <= 0.56) {
      const t = saturate((xAbs - 0.24) / 0.32);
      return { b0: 1, b1: firstBone, w0: 1 - t * 0.65 };
    }
    const s = clamp((xAbs - 0.54) / 6.65, 0, 1);
    const boneFloat = clamp(s * 7.25, 0, 7);
    const idx0 = Math.min(7, Math.floor(boneFloat));
    const idx1 = Math.min(7, idx0 + 1);
    const frac = boneFloat - idx0;
    return {
      b0: firstBone + idx0,
      b1: firstBone + idx1,
      w0: 1 - frac
    };
  }

  // Reusable 3D Sculpted Feather Blade (asymmetric leading/trailing vanes + raised 3D central rachis shaft + sharp tip)
  const _fFwd = new Vector3();
  const _fUp = new Vector3();
  const _fLat = new Vector3();
  const _fP = new Vector3();
  const _fN = new Vector3();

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

    // Root quill cap vertex (t = 0)
    const skRoot = skinFn(root.x, root.y, root.z, 0);
    const uBase = uvRegion === 'wing' ? 0.56 : 0.14;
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
      // Broad ornithological vane profile: full imbricated width across basal/mid span (t = 0.10..0.72),
      // tapering only in the distal 28%, with realistic outer-primary emargination notch at t > 0.56!
      const rootGrow = smoothstep(0.0, 0.12, t);
      const distalT = Math.max(0, (t - 0.58) / 0.42);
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

      // 6 perimeter points around feather cross-section:
      // 0: leading razor edge (-curLead, metaEdge = 0.72 for shingle contour)
      // 1: dorsal raised rachis shaft (0, +curThick, metaEdge = 1.0 for glowing shaft)
      // 2: dorsal trailing vane arch (+0.56*curTrail, +curThick*0.46, metaEdge = 0.06 sapphire interior)
      // 3: trailing razor edge (+curTrail, -curThick*0.16, metaEdge = 0.76 for shingle contour)
      // 4: ventral trailing vane concavity (+0.52*curTrail, -curThick*0.24, metaEdge = 0.06)
      // 5: ventral rachis keel (0, -curThick*0.58, metaEdge = 0.90)
      const latCoords = [-curLead, 0.0, curTrail * 0.56, curTrail, curTrail * 0.52, 0.0];
      const upCoords = [0.0, curThick, curThick * 0.46, -curThick * 0.16, -curThick * 0.24, -curThick * 0.58];
      const nLatW = [-0.92, -0.05, 0.20, 0.92, 0.16, -0.05];
      const nUpW = [0.28, 0.98, 0.95, 0.18, -0.96, -0.98];
      const metaEdges = [0.72, 1.0, 0.06, 0.76, 0.06, 0.90];
      const aoMods = [0.92, 1.0, 0.95, 0.88, 0.68, 0.76];

      for (let k = 0; k < ringVerts; k++) {
        const vx = cx + _fLat.x * latCoords[k] + _fUp.x * upCoords[k];
        const vy = cy + _fLat.y * latCoords[k] + _fUp.y * upCoords[k];
        const vz = cz + _fLat.z * latCoords[k] + _fUp.z * upCoords[k];

        _fN.set(
          _fLat.x * nLatW[k] + _fUp.x * nUpW[k],
          _fLat.y * nLatW[k] + _fUp.y * nUpW[k],
          _fLat.z * nLatW[k] + _fUp.z * nUpW[k]
        );
        const sk = skinFn(vx, vy, vz, t);
        const uCoord = uvRegion === 'wing' ? mix(0.54, 0.96, t) : mix(0.06, 0.44, k / ringVerts);
        const vCoord = uvRegion === 'wing' ? mix(0.10, 0.92, k / ringVerts) : mix(0.12, 0.94, t);
        const vertAo = clamp(aoBase * aoMods[k] * (0.72 + 0.28 * t), 0.15, 1.0);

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
          metaEdges[k]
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
  return (evalScene2RiverZ(x + eps) - evalScene2RiverZ(x - eps)) / (2 * eps);
}

function evalScene2Height(x, z) {
  const rz = evalScene2RiverZ(x);
  const dist = Math.abs(z - rz);
  const riverWidth = 22 + 6 * Math.sin(x * 0.011 + 1.7);
  const channel = 1 - smoothstep(riverWidth * 0.35, riverWidth * 1.45, dist);
  const canyonTerrace = smoothstep(riverWidth * 1.1, riverWidth * 3.2, dist);
  const ridge = ridged2(x * 0.016, z * 0.016, 4, 7103);
  const detail = fbm2(x * 0.042, z * 0.042, 3, 7211);

  let y = -4.5 + canyonTerrace * (9.5 + ridge * 9.0) + detail * 2.2;
  y = mix(y, -16.5 + detail * 1.2, channel);
  return {
    y: clamp(y, -18, 12.5),
    channel,
    canyonTerrace,
    ridge,
    rz,
    dist
  };
}

function buildScene2Assets() {
  const WIDTH = 250;
  const HEIGHT = 1500;
  const geometries = new Array(6);
  const textures = new Array(6);

  // A. 6 Seamless Terrain Pieces (i = 0..5, x in [(2-i)*250 .. (3-i)*250], z in [-125 .. +125])
  const segX = 64;
  const segZ = 64;
  const cols = segZ + 1;
  const rows = segX + 1;
  const rand = mulberry32(7307);

  for (let tile = 0; tile < 6; tile++) {
    const xMax = (3 - tile) * WIDTH;
    const xMin = (2 - tile) * WIDTH;
    const builder = new MeshBuilder(false);

    const gridY = new Float32Array(rows * cols);
    for (let ix = 0; ix < rows; ix++) {
      const x = mix(xMin, xMax, ix / segX);
      for (let iz = 0; iz < cols; iz++) {
        const z = mix(-125, 125, iz / segZ);
        gridY[ix * cols + iz] = evalScene2Height(x, z).y;
      }
    }

    for (let ix = 0; ix < rows; ix++) {
      const ix0 = Math.max(0, ix - 1);
      const ix1 = Math.min(segX, ix + 1);
      const x = mix(xMin, xMax, ix / segX);
      for (let iz = 0; iz < cols; iz++) {
        const iz0 = Math.max(0, iz - 1);
        const iz1 = Math.min(segZ, iz + 1);
        const z = mix(-125, 125, iz / segZ);
        const y = gridY[ix * cols + iz];

        const dx = (gridY[ix1 * cols + iz] - gridY[ix0 * cols + iz]) / ((2 * WIDTH) / segX);
        const dz = (gridY[ix * cols + iz1] - gridY[ix * cols + iz0]) / ((2 * WIDTH) / segZ);
        const inv = 1 / Math.hypot(-dx, 1, -dz);
        builder.addVertex(x, y, z, -dx * inv, inv, -dz * inv, iz / segZ, ix / segX);
      }
    }

    for (let ix = 0; ix < segX; ix++) {
      for (let iz = 0; iz < segZ; iz++) {
        const a = ix * cols + iz;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        builder.addTri(a, b, c);
        builder.addTri(b, d, c);
      }
    }

    const geom = builder.toBufferGeometry();
    geom.computeBoundingSphere();
    geometries[tile] = geom;
  }

  // B. 6 Seamless 512x512 Painterly Night Textures (flipY = false for exact frag$6 cross-tile UV alignment)
  const texSize = 512;
  const lx = 0.52;
  const ly = 0.72;
  const lz = 0.46;

  for (let tile = 0; tile < 6; tile++) {
    const bytes = new Uint8Array(texSize * texSize * 4);
    for (let py = 0; py < texSize; py++) {
      const localV = (py + 0.5) / texSize;
      const fullV = (localV + (5 - tile)) / 6;
      const x = (fullV - 0.5) * HEIGHT;
      for (let px = 0; px < texSize; px++) {
        const fullU = (px + 0.5) / texSize;
        const z = (fullU - 0.5) * WIDTH;

        const eps = 1.2;
        const hC = evalScene2Height(x, z);
        const hX = evalScene2Height(x + eps, z);
        const hZ = evalScene2Height(x, z + eps);
        const dx = (hX.y - hC.y) / eps;
        const dz = (hZ.y - hC.y) / eps;
        const inv = 1 / Math.hypot(-dx, 1, -dz);
        const nx = -dx * inv;
        const ny = inv;
        const nz = -dz * inv;
        const ndl = saturate(nx * lx + ny * ly + nz * lz);

        const strata = ridged2(x * 0.055, z * 0.055, 3, 7603);
        const canopyNoise = ridged2(x * 0.14, z * 0.14, 3, 7717);
        const riverCore = Math.pow(hC.channel, 1.45);
        const riverCurrent = 0.5 + 0.5 * Math.sin((z - hC.rz) * 0.42 + fbm2(x * 0.05, z * 0.05, 3, 7823) * 4.5);

        // Dark forest obsidian & moonlit canyon slate + midnight spruce canopy highlights
        let r = mix(6, 20, hC.canyonTerrace * canopyNoise);
        let g = mix(11, 38, hC.canyonTerrace * canopyNoise);
        let b = mix(24, 62, hC.canyonTerrace * canopyNoise);

        const moonSlate = Math.pow(ndl, 1.3) * (0.45 + 0.55 * strata) * (1 - hC.channel * 0.85);
        r = mix(r, 98, saturate(moonSlate));
        g = mix(g, 138, saturate(moonSlate));
        b = mix(b, 192, saturate(moonSlate));

        // Bioluminescent subterranean river veins (cyan -> emerald -> electric indigo)
        const bioMix = 0.5 + 0.5 * Math.sin(x * 0.0055);
        const bioR = mix(24, 92, bioMix);
        const bioG = mix(212, 168, bioMix);
        const bioB = mix(248, 255, bioMix);
        const glow = saturate(riverCore * (0.48 + 0.68 * riverCurrent) + smoothstep(8, 0, Math.abs(hC.dist - 16)) * 0.22);

        r = mix(r, bioR, glow);
        g = mix(g, bioG, glow);
        b = mix(b, bioB, glow);

        // Note: frag$6 reads linear sRGB texture and applies pow(rgb, 1/2.2) at end,
        // so sRGBEncoding converts our painterly bytes to linear automatically!
        const o = (py * texSize + px) * 4;
        bytes[o] = clamp(Math.round(r), 0, 255);
        bytes[o + 1] = clamp(Math.round(g), 0, 255);
        bytes[o + 2] = clamp(Math.round(b), 0, 255);
        bytes[o + 3] = 255;
      }
    }

    textures[tile] = createRGBA2DTexture(bytes, texSize, texSize, {
      srgb: true,
      mipmaps: false,
      flipY: false
    });
  }

  // C. FLOW RG Texture (256x512, flipY = false, neutral 128 outside river, downstream -X tangent inside river)
  const flowW = 256;
  const flowH = 512;
  const flowBytes = new Uint8Array(flowW * flowH * 4);
  const maskBytes = new Uint8Array(flowW * flowH * 4);

  for (let py = 0; py < flowH; py++) {
    const fullV = (py + 0.5) / flowH;
    const x = (fullV - 0.5) * HEIGHT;
    const dzdx = evalScene2RiverDeriv(x);
    for (let px = 0; px < flowW; px++) {
      const fullU = (px + 0.5) / flowW;
      const z = (fullU - 0.5) * WIDTH;
      const h = evalScene2Height(x, z);

      // River flows from +X to -X (matching top-down camera scroll direction):
      // fullUv.x maps to Z, fullUv.y maps to X -> flow tangent in UV space is (-dzdx * aspect, -1)
      const tU = -dzdx * (HEIGHT / WIDTH) * 0.16;
      const tV = -1.0;
      const tLen = Math.hypot(tU, tV) || 1;
      const speed = h.channel * 0.92;
      const fu = clamp((tU / tLen) * speed, -1, 1);
      const fv = clamp((tV / tLen) * speed, -1, 1);

      const o = (py * flowW + px) * 4;
      flowBytes[o] = clamp(Math.round(128 + fu * 124), 1, 255);
      flowBytes[o + 1] = clamp(Math.round(128 + fv * 124), 1, 255);
      flowBytes[o + 2] = 128;
      flowBytes[o + 3] = 255;

      // TRAILS RGB Mask Texture:
      // R: Raízes x in [40, 380], G: Correntes x in [-200, 140], B: Vagalumes x in [-520, -120]
      const radialMask = 1 - smoothstep(18, 108, h.dist);
      const organic = 0.72 + 0.28 * (noise2D(x * 0.025, z * 0.025, 7901) * 0.5 + 0.5);
      const maskR = smoothstep(10, 110, x) * (1 - smoothstep(290, 410, x)) * radialMask * organic;
      const maskG = smoothstep(-230, -130, x) * (1 - smoothstep(50, 170, x)) * radialMask * organic;
      const maskB = smoothstep(-550, -440, x) * (1 - smoothstep(-200, -90, x)) * radialMask * organic;

      maskBytes[o] = clamp(Math.round(saturate(maskR) * 255), 0, 255);
      maskBytes[o + 1] = clamp(Math.round(saturate(maskG) * 255), 0, 255);
      maskBytes[o + 2] = clamp(Math.round(saturate(maskB) * 255), 0, 255);
      maskBytes[o + 3] = 255;
    }
  }

  const flowTexture = createRGBA2DTexture(flowBytes, flowW, flowH, {
    srgb: false,
    mipmaps: false,
    flipY: false
  });
  const trailsMaskTexture = createRGBA2DTexture(maskBytes, flowW, flowH, {
    srgb: false,
    mipmaps: false,
    flipY: false
  });

  // D. SMOKE Seamless Wispy Aurora Texture (256x256, RepeatWrapping)
  const smokeSize = 256;
  const smokeBytes = new Uint8Array(smokeSize * smokeSize * 4);
  for (let py = 0; py < smokeSize; py++) {
    const v = py / smokeSize;
    for (let px = 0; px < smokeSize; px++) {
      const u = px / smokeSize;
      const rCh = saturate(periodicFbm2(u, v, 4, 4, 8101) * 1.15 + 0.45);
      const gCh = saturate(periodicFbm2(u + 0.23, v * 1.0, 4, 4, 8209) * 1.15 + 0.45);
      const bCh = saturate(periodicFbm2(u + 0.57, v * 1.0, 4, 4, 8317) * 1.15 + 0.45);
      const o = (py * smokeSize + px) * 4;
      smokeBytes[o] = clamp(Math.round(Math.pow(rCh, 1.35) * 245), 0, 255);
      smokeBytes[o + 1] = clamp(Math.round(Math.pow(gCh, 1.35) * 245), 0, 255);
      smokeBytes[o + 2] = clamp(Math.round(Math.pow(bCh, 1.35) * 245), 0, 255);
      smokeBytes[o + 3] = 255;
    }
  }
  const smokeTexture = createRGBA2DTexture(smokeBytes, smokeSize, smokeSize, {
    repeat: true,
    mipmaps: false
  });

  // E. 3 Aurora/Mist Ribbon Geometries TRAIL_0..2 at y = 5 (attributes: position, offset, side, dist)
  const trailRanges = [
    [380, 40, 0.0],
    [140, -200, 1.8],
    [-120, -520, 3.6]
  ];
  const trailGeometries = trailRanges.map(([xStart, xEnd, phase]) => {
    const steps = 110;
    const posArr = new Float32Array((steps + 1) * 2 * 3);
    const offArr = new Float32Array((steps + 1) * 2 * 3);
    const sideArr = new Float32Array((steps + 1) * 2);
    const distArr = new Float32Array((steps + 1) * 2);
    const idxArr = new Uint16Array(steps * 6);

    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = mix(xStart, xEnd, t);
      const z = evalScene2RiverZ(x) + Math.sin(t * Math.PI * 3.0 + phase) * 22;
      const y = 5.0 + Math.sin(t * Math.PI * 2.0 + phase) * 1.2;
      pts.push(new Vector3(x, y, z));
    }

    let cumDist = 0;
    for (let i = 0; i <= steps; i++) {
      if (i > 0) cumDist += pts[i].distanceTo(pts[i - 1]);
      const pPrev = pts[Math.max(0, i - 1)];
      const pNext = pts[Math.min(steps, i + 1)];
      const tx = pNext.x - pPrev.x;
      const tz = pNext.z - pPrev.z;
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;

      for (let s = 0; s < 2; s++) {
        const sideVal = s === 0 ? -1 : 1;
        const vIdx = i * 2 + s;
        posArr[vIdx * 3] = pts[i].x;
        posArr[vIdx * 3 + 1] = pts[i].y;
        posArr[vIdx * 3 + 2] = pts[i].z;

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

  return {
    geometries,
    textures,
    flowTexture,
    trailsMaskTexture,
    smokeTexture,
    trailGeometries
  };
}

// ============================================================================
// 5. Scene 3 — Night Mirror Lake (SC_03_WATER z up to +1180 + SC_03_LAND) & Clouds
// ============================================================================
function evalScene3LandHeight(x, z) {
  // Open central mirror lake channel reflecting HeroMountain + wide pure-water foreground basin (z: +260..+1180)
  const ax = Math.abs(x);
  const foreBasin = smoothstep(240, 540, z);
  const lateralShore = smoothstep(mix(155, 640, foreBasin), mix(340, 960, foreBasin), ax);
  const farShore = smoothstep(-640, -780, z) * (1 - 0.55 * Math.exp(-(x * x) / (260 * 260)));

  // Scenic rocky pine islands flanking the mid-lake reflection corridor (z < +160 so pure foreground water stays 100% open)
  const isl1 = Math.exp(-(Math.pow((x + 225) / 72, 2) + Math.pow((z + 180) / 88, 2)));
  const isl2 = Math.exp(-(Math.pow((x - 235) / 68, 2) + Math.pow((z + 340) / 92, 2)));
  const isl3 = Math.exp(-(Math.pow((x + 195) / 56, 2) + Math.pow((z - 95) / 64, 2)));
  const isl4 = Math.exp(-(Math.pow((x - 205) / 58, 2) + Math.pow((z - 40) / 72, 2)));
  const islands = saturate((isl1 + isl2 + isl3 + isl4) * 1.15);

  const landMask = saturate(Math.max(lateralShore, farShore, islands));
  const ridge = ridged2(x * 0.0055 + 4.2, z * 0.0055 - 2.9, 5, 9103);
  const rock = fbm2(x * 0.018, z * 0.018, 3, 9209);

  // Water sits at y = -35; submerged lakebed at -52 rises smoothly above -35 on shores/islands
  const landElevation = (26 + ridge * 92 + rock * 14) * Math.pow(landMask, 1.15);
  const y = -50 + landElevation;
  // Water coastal mask: 0 right against rocky shores/islands -> 1 in open mirror water
  const waterMask = saturate(1 - smoothstep(-45, -33.5, y));
  return { y: clamp(y, -52, 88), landMask, waterMask, ridge };
}

function buildScene3Assets() {
  const minX = -1750;
  const maxX = 1750;
  const minZ = -1150;
  const maxZ = 1180;

  // A. SC_03_WATER at y = -35 covering z in [-1150, +1180] with high-density mesh for 3D close-up waves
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
    for (let ix = 0; ix < wCols; ix++) {
      const ux = ix / wSegX;
      const x = mix(minX, maxX, ux);
      const idx = iz * wCols + ix;
      const h = evalScene3LandHeight(x, z);

      wPos[idx * 3] = x;
      wPos[idx * 3 + 1] = -35.0;
      wPos[idx * 3 + 2] = z;

      wNor[idx * 3] = 0;
      wNor[idx * 3 + 1] = 1;
      wNor[idx * 3 + 2] = 0;

      wUv[idx * 2] = ux;
      wUv[idx * 2 + 1] = mix(0.98, 0.02, vz);
      wMask[idx] = h.waterMask;
    }
  }

  const wIdx = new Uint32Array(wSegX * wSegZ * 6);
  let wPtr = 0;
  for (let iz = 0; iz < wSegZ; iz++) {
    for (let ix = 0; ix < wSegX; ix++) {
      const a = iz * wCols + ix;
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

  const waterGeometry = new BufferGeometry();
  waterGeometry.setAttribute('position', new BufferAttribute(wPos, 3));
  waterGeometry.setAttribute('normal', new BufferAttribute(wNor, 3));
  waterGeometry.setAttribute('uv', new BufferAttribute(wUv, 2));
  waterGeometry.setAttribute('mask', new BufferAttribute(wMask, 1));
  waterGeometry.setIndex(new BufferAttribute(wIdx, 1));
  waterGeometry.computeBoundingSphere();

  // B. SC_03_LAND Rocky Shores, Promontories & Islands + ~380 3D Night Pines
  const landBuilder = new MeshBuilder(false);
  const lSegX = 128;
  const lSegZ = 96;
  const lCols = lSegX + 1;
  const lRows = lSegZ + 1;
  const lGrid = new Float32Array(lCols * lRows * 3);

  for (let iz = 0; iz < lRows; iz++) {
    const vz = iz / lSegZ;
    const z = mix(minZ, maxZ, vz);
    for (let ix = 0; ix < lCols; ix++) {
      const ux = ix / lSegX;
      const x = mix(minX, maxX, ux);
      const idx = iz * lCols + ix;
      lGrid[idx * 3] = x;
      lGrid[idx * 3 + 1] = evalScene3LandHeight(x, z).y;
      lGrid[idx * 3 + 2] = z;
    }
  }

  for (let iz = 0; iz < lRows; iz++) {
    const iz0 = Math.max(0, iz - 1);
    const iz1 = Math.min(lSegZ, iz + 1);
    const vz = iz / lSegZ;
    for (let ix = 0; ix < lCols; ix++) {
      const ix0 = Math.max(0, ix - 1);
      const ix1 = Math.min(lSegX, ix + 1);
      const ux = ix / lSegX;
      const idx = iz * lCols + ix;

      const yL = lGrid[(iz * lCols + ix0) * 3 + 1];
      const yR = lGrid[(iz * lCols + ix1) * 3 + 1];
      const yU = lGrid[(iz0 * lCols + ix) * 3 + 1];
      const yD = lGrid[(iz1 * lCols + ix) * 3 + 1];
      const dx = (yR - yL) / ((2 * (maxX - minX)) / lSegX);
      const dz = (yD - yU) / ((2 * (maxZ - minZ)) / lSegZ);
      const inv = 1 / Math.hypot(-dx, 1, -dz);

      landBuilder.addVertex(
        lGrid[idx * 3],
        lGrid[idx * 3 + 1],
        lGrid[idx * 3 + 2],
        -dx * inv,
        inv,
        -dz * inv,
        ux,
        mix(0.98, 0.02, vz)
      );
    }
  }

  for (let iz = 0; iz < lSegZ; iz++) {
    for (let ix = 0; ix < lSegX; ix++) {
      const a = iz * lCols + ix;
      const b = a + 1;
      const c = a + lCols;
      const d = c + 1;
      // Only emit triangles where at least one vertex emerges near/above waterline (-38)
      if (
        lGrid[a * 3 + 1] > -38.5 ||
        lGrid[b * 3 + 1] > -38.5 ||
        lGrid[c * 3 + 1] > -38.5 ||
        lGrid[d * 3 + 1] > -38.5
      ) {
        landBuilder.addTri(a, c, b);
        landBuilder.addTri(b, c, d);
      }
    }
  }

  const landGeometry = landBuilder.toBufferGeometry();
  landGeometry.computeBoundingSphere();

  // C. 1024x1024 Deep Nocturnal Mirror Lake & Moonlit Rocky Shore Texture
  const size = 1024;
  const bytes = new Uint8Array(size * size * 4);
  const lx = 0.54;
  const ly = 0.68;
  const lz = 0.49;

  // Smooth low-frequency analytical silhouette of HeroMountain above waterline (y = -35) for silky lake reflection
  const evalHeroReflectionSilhouette = (sx, sz) => {
    const mainCone = Math.max(0, 1 - Math.abs(sx) / 305);
    const mainH = Math.pow(mainCone, 1.48) * 308;

    const westCone = Math.max(0, 1 - Math.abs(sx + 355) / 235);
    const westH = Math.pow(westCone, 1.62) * 168;

    const northCone = Math.max(0, 1 - Math.abs(sx + 75) / 240);
    const northH = Math.pow(northCone, 1.52) * 215;

    const eastCone = Math.max(0, 1 - Math.abs(sx - 620) / 225);
    const eastH = Math.pow(eastCone, 1.6) * 172;

    const env = Math.max(mainCone, northCone * 0.85, westCone, eastCone);
    const smoothContour = fbm2(sx * 0.0036, sz * 0.0024, 3, 9907) * 22 * env;
    return Math.max(mainH, northH * 0.92, westH + mainH * 0.16, eastH + mainH * 0.1) + smoothContour;
  };

  for (let py = 0; py < size; py++) {
    const shaderV = 1 - py / (size - 1);
    const vz = saturate((0.98 - shaderV) / 0.96);
    const z = mix(minZ, maxZ, vz);
    for (let px = 0; px < size; px++) {
      const u = px / (size - 1);
      const o = (py * size + px) * 4;
      const x = mix(minX, maxX, u);
      const hC = evalScene3LandHeight(x, z);

      if (hC.y > -35.2) {
        // Rocky Lakeside Shore & Wet Moonlit Pebbles/Cliffs
        const eps = 4.5;
        const hX = evalScene3LandHeight(x + eps, z);
        const hZ = evalScene3LandHeight(x, z + eps);
        const dx = (hX.y - hC.y) / eps;
        const dz = (hZ.y - hC.y) / eps;
        const inv = 1 / Math.hypot(-dx, 1, -dz);
        const ndl = saturate((-dx * lx + ly - dz * lz) * inv);
        const strata = ridged2(x * 0.03, z * 0.03, 3, 9851);
        const wetEdge = 1 - smoothstep(-35.2, -29.0, hC.y);

        let r = mix(9, 118, Math.pow(ndl, 1.2) * (0.5 + 0.5 * strata));
        let g = mix(16, 154, Math.pow(ndl, 1.2) * (0.5 + 0.5 * strata));
        let b = mix(32, 206, Math.pow(ndl, 1.2) * (0.5 + 0.5 * strata));

        // Wet shoreline obsidian reflection & subtle cyan lichen
        r = mix(r, 18, wetEdge * 0.55);
        g = mix(g, 62, wetEdge * 0.55);
        b = mix(b, 96, wetEdge * 0.55);

        bytes[o] = clamp(Math.round(r), 0, 255);
        bytes[o + 1] = clamp(Math.round(g), 0, 255);
        bytes[o + 2] = clamp(Math.round(b), 0, 255);
        bytes[o + 3] = 255;
      } else {
        // 1. Silky Abyssal Lake Base (#040b1a -> #0b2040) — zero high-frequency noise, zero ridged stippling
        const abyssalFbm = saturate(fbm2(x * 0.0022, z * 0.0022, 3, 9949) * 0.85 + 0.5);
        const horizonGrad = smoothstep(520, -720, z);
        const baseMix = saturate(abyssalFbm * 0.58 + horizonGrad * 0.42);

        let r = mix(4, 11, baseMix) + horizonGrad * 3;
        let g = mix(11, 32, baseMix) + horizonGrad * 7;
        let b = mix(26, 64, baseMix) + horizonGrad * 14;

        // 2. Inverted Painterly Mirror Reflection of Central HeroMountain (RGB(22,48,92) base -> RGB(82,128,192) moonlit crest)
        const dzMirror = Math.max(0, z + 690);
        const xSample = x / (1 + dzMirror * 0.00028);
        const reflElev = dzMirror * 0.34;
        const profileH = evalHeroReflectionSilhouette(xSample, z);
        const inSilhouette =
          smoothstep(-22, 46, profileH - reflElev) * smoothstep(-735, -595, z);
        const reflFade = 1 - smoothstep(50, 390, z);

        if (inSilhouette > 0.001 && reflFade > 0.001) {
          const mtnHeightNorm = smoothstep(0, 295, Math.min(reflElev, Math.max(0, profileH)));
          const hLeft = evalHeroReflectionSilhouette(xSample - 18, z);
          const hRight = evalHeroReflectionSilhouette(xSample + 18, z);
          const eastSlope = saturate(0.5 + (hLeft - hRight) / 52);
          const eastAzimuth = smoothstep(-140, 120, xSample);
          const eastFace = (eastSlope * 0.52 + eastAzimuth * 0.48) * 0.65 + 0.35;

          const mtnLift = saturate(mtnHeightNorm * (0.38 + 0.62 * eastFace));
          const mtnR = mix(22, 82, mtnLift);
          const mtnG = mix(48, 128, mtnLift);
          const mtnB = mix(92, 192, mtnLift);
          const mtnAlpha = inSilhouette * reflFade * 0.76;

          r = mix(r, mtnR, mtnAlpha);
          g = mix(g, mtnG, mtnAlpha);
          b = mix(b, mtnB, mtnAlpha);
        }

        // 3. Velvety Diffuse Lunar Reflection Column aligned to real moon azimuth (+X, -Z)
        const moonCenterX = 165 + (z + 320) * 0.34;
        const sigmaX = mix(145, 290, smoothstep(-350, 750, z));
        const moonDx = (x - moonCenterX) / sigmaX;
        const moonHalo = Math.exp(-(moonDx * moonDx));
        const moonAxisCore =
          Math.exp(-(moonDx * moonDx) * 2.5) * (1 - smoothstep(-80, 180, z));
        const moonZAtten =
          (1 - 0.58 * smoothstep(60, 680, z)) * smoothstep(-1020, -680, z);

        const haloMix = moonHalo * moonZAtten * 0.48;
        const coreMix = moonAxisCore * moonZAtten * 0.42;
        r = mix(r, 34, haloMix);
        g = mix(g, 76, haloMix);
        b = mix(b, 134, haloMix);
        r = mix(r, 74, coreMix);
        g = mix(g, 132, coreMix);
        b = mix(b, 198, coreMix);

        // 4. Soft Coastal Shadow along rocky shores & pine islands
        const shoreFactor = Math.pow(hC.waterMask, 0.75);
        const shoreShade = 0.38 + 0.62 * shoreFactor;
        r *= shoreShade;
        g *= shoreShade;
        b *= shoreShade;

        bytes[o] = clamp(Math.round(r), 0, 255);
        bytes[o + 1] = clamp(Math.round(g), 0, 255);
        bytes[o + 2] = clamp(Math.round(b), 0, 255);
        bytes[o + 3] = 255;
      }
    }
  }

  const lakeTexture = createRGBA2DTexture(bytes, size, size, {
    srgb: true,
    mipmaps: true,
    flipY: true
  });

  // D. 512x512 Low-Frequency Silky Swell Water Normal Map (Broad Waves Only, Zero Grain)
  const wnSize = 512;
  const wnBytes = new Uint8Array(wnSize * wnSize * 4);
  const eps = 1 / wnSize;
  const evalWaterWaveH = (uu, vv) =>
    periodicFbm2(uu, vv, 3, 3, 9967) * 0.75 +
    periodicFbm2(uu, vv, 6, 2, 9973) * 0.25;

  for (let py = 0; py < wnSize; py++) {
    const v = py / wnSize;
    for (let px = 0; px < wnSize; px++) {
      const u = px / wnSize;
      const h0 = evalWaterWaveH(u, v);
      const hU = evalWaterWaveH((u + eps) % 1, v);
      const hV = evalWaterWaveH(u, (v + eps) % 1);
      const dx = ((hU - h0) / eps) * 0.024;
      const dy = ((hV - h0) / eps) * 0.024;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const o = (py * wnSize + px) * 4;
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

  return {
    waterGeometry,
    landGeometry,
    lakeTexture,
    waterNormalTexture
  };
}

function buildCloudTextures() {
  const size = 256;
  const seeds = [10103, 10211, 10331];
  return seeds.map((seed, idx) => {
    const data = new Uint8Array(size * size * 4);
    const stretchX = idx === 1 ? 1.28 : 1.1;
    const stretchY = idx === 2 ? 1.35 : 1.55;
    for (let py = 0; py < size; py++) {
      const ny = ((py / (size - 1)) * 2 - 1) * stretchY;
      for (let px = 0; px < size; px++) {
        const nx = ((px / (size - 1)) * 2 - 1) * stretchX;
        const r2 = nx * nx + ny * ny;
        const radial = Math.pow(saturate(1 - Math.sqrt(r2)), 1.75);
        const fbm = fbm2(nx * 2.4 + idx * 3.1, ny * 2.4 - idx * 1.9, 5, seed) * 0.5 + 0.5;
        const billow = ridged2(nx * 3.1, ny * 3.1, 3, seed + 71);
        const density = saturate(radial * (fbm * 0.85 + billow * 0.45) * 1.35);
        const val = clamp(Math.round(smoothstep(0.06, 0.88, density) * 255), 0, 255);
        const o = (py * size + px) * 4;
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

function sampleTerrainNormal(heightFn, x, z, eps = 2.5) {
  const yL = heightFn(x - eps, z).y;
  const yR = heightFn(x + eps, z).y;
  const yU = heightFn(x, z - eps).y;
  const yD = heightFn(x, z + eps).y;
  const dx = (yR - yL) / (2 * eps);
  const dz = (yD - yU) / (2 * eps);
  const inv = 1 / Math.hypot(-dx, 1, -dz);
  return { nx: -dx * inv, ny: inv, nz: -dz * inv };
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

function minLateralDistToCameraFlight(x, z) {
  let minDist = Infinity;
  for (let i = 0; i < SCENE1_FLIGHT_WAYPOINTS.length - 1; i++) {
    const ax = SCENE1_FLIGHT_WAYPOINTS[i][0];
    const az = SCENE1_FLIGHT_WAYPOINTS[i][1];
    const bx = SCENE1_FLIGHT_WAYPOINTS[i + 1][0];
    const bz = SCENE1_FLIGHT_WAYPOINTS[i + 1][1];
    const vx = bx - ax;
    const vz = bz - az;
    const lenSq = vx * vx + vz * vz || 1;
    const t = saturate(((x - ax) * vx + (z - az) * vz) / lenSq);
    const cx = ax + vx * t;
    const cz = az + vz * t;
    const d = Math.hypot(x - cx, z - cz);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

function buildScene1TreeMatrices() {
  const buckets = [[], [], []];
  const rand = mulberry32(303030);
  let planted = 0;
  let attempts = 0;

  const evalScene1Surface = (px, pz) => ({
    y: evalScene1CompositeY(px, pz)
  });

  while (planted < 680 && attempts < 24000) {
    attempts++;
    const side = attempts % 2 === 0 ? -1 : 1;
    const z = mix(-1120, 140, rand());
    const rv = sampleRavineByZ(z);
    const x = rv.x - 15 + side * (88 + Math.pow(rand(), 1.28) * 520);
    if (x < -660 || x > 760) continue;

    // Keep trees cleanly outside the Light Beam tube & >= 56m from the curved CatmullRom camera flight
    if (Math.abs(x - rv.x) < 34) continue;
    if (minLateralDistToCameraFlight(x, z) < 56) continue;

    const h = evalScene1Surface(x, z);
    if (h.y < -242 || h.y > 95) continue;

    const forestDensity = fbm2(x * 0.012, z * 0.012, 3, 2441) * 0.5 + 0.5;
    if (forestDensity < 0.24) continue;

    const nrm = sampleTerrainNormal(evalScene1Surface, x, z, 2.5);
    if (nrm.ny < 0.52) continue;

    const clampedScale = clamp(mix(1.85, 3.6, Math.pow(rand(), 0.7)), 1.85, 3.6);

    // Exact 3D sightline cone from Hero camera (0, 58, 240) across all letters N-O-C-T-I-S across the entire depth range
    const treeTopY = h.y + clampedScale * 17.0;
    const projScale = 310 / Math.max(25, 240 - z);
    const projX = x * projScale;
    const projTopY = 58 + (treeTopY - 58) * projScale;
    const projBaseY = 58 + (h.y - 2 - 58) * projScale;
    if (Math.abs(projX) < 126 && projTopY > 50 && projBaseY < 98) continue;

    const sinkY = 0.75 + (1 - nrm.ny) * 2.4;
    const heightVar = 0.94 + rand() * 0.14;
    const yaw = rand() * Math.PI * 2;

    // Species distribution: 46% AlpineSpruce, 29% GnarledPine, 25% SanctuaryCedar
    const spRoll = rand();
    const speciesIdx = spRoll < 0.46 ? 0 : spRoll < 0.75 ? 1 : 2;
    pushTreeInstanceMatrix(buckets[speciesIdx], x, h.y, z, nrm.nx, nrm.ny, nrm.nz, yaw, clampedScale, heightVar, sinkY);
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
      const h = evalScene2Height(px, pz);
      if (h.channel > 0.08 || h.dist < 28 || h.canyonTerrace < 0.42) continue;

      const density = fbm2(px * 0.03, pz * 0.03, 2, 7411) * 0.5 + 0.5;
      if (density < 0.32) continue;

      const nrm = sampleTerrainNormal(evalScene2Height, px, pz, 1.4);
      if (nrm.ny < 0.72) continue;

      const scale = mix(1.1, 2.0, Math.pow(rand(), 0.75));
      const heightVar = 0.94 + rand() * 0.12;
      const yaw = rand() * Math.PI * 2;
      const spRoll = rand();
      const speciesIdx = spRoll < 0.45 ? 0 : spRoll < 0.74 ? 1 : 2;

      pushTreeInstanceMatrix(buckets[speciesIdx], px, h.y, pz, nrm.nx, nrm.ny, nrm.nz, yaw, scale, heightVar, 1.45);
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
    const h = evalScene3LandHeight(x, z);
    if (h.y < -33.2) continue;

    const nrm = sampleTerrainNormal(evalScene3LandHeight, x, z, 3.0);
    if (nrm.ny < 0.72) continue;

    const scale = mix(1.6, 3.2, Math.pow(rand(), 0.68));
    const heightVar = 0.94 + rand() * 0.14;
    const yaw = rand() * Math.PI * 2;
    const spRoll = rand();
    const speciesIdx = spRoll < 0.44 ? 0 : spRoll < 0.72 ? 1 : 2;

    pushTreeInstanceMatrix(buckets[speciesIdx], x, h.y, z, nrm.nx, nrm.ny, nrm.nz, yaw, scale, heightVar);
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
// Singleton ProceduralAssets Manager (Lazy Cached + GLB & Loader Queue Integration)
// ============================================================================
class ProceduralAssets {
  constructor() {
    this._cache = Object.create(null);
    this._glbAssets = null;
    this._glbEnqueued = false;
    this._glbCallbacks = [];
  }

  _getOrBuild(key, builderFn) {
    if (!this._cache[key]) {
      this._cache[key] = builderFn();
    }
    return this._cache[key];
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
        const run = () => done(this._getOrBuild(key, builderFn));
        if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
          window.setTimeout(run, 0);
        } else {
          run();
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
    return sampleRavineByZ(z).u;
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
