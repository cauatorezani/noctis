import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataTexture,
  FloatType,
  LinearEncoding,
  LinearFilter,
  LinearMipMapLinearFilter,
  NearestFilter,
  RepeatWrapping,
  RGBAFormat,
  sRGBEncoding,
  UnsignedByteType
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { browser } from '../core/settings.js';
import { preloader } from '../ui/preloader.js';
import noctisTitleContours from './noctisTitleContours.json' with { type: 'json' };
import {
  PROCEDURAL_STEPPER_REGISTRY,
  evalHeroMountainHeight,
  evalScene1CompositeY,
  evalScene2Height,
  evalScene3LandHeight,
  evalValleyRidgeHeight,
  getAssetTierConfig,
  sampleRavineByZ,
  sampleRavineProgressByZ
} from './proceduralWorker.js';

export const TREE_SPECIES_NAMES = [
  'Tree_AlpineSpruce',
  'Tree_GnarledPine',
  'Tree_SanctuaryCedar'
];

// ============================================================================
// NOCTIS — Procedural Asset Coordinator (Web Worker Pool + Zero-Copy Transferables
// + Mobile Asset Tier + Strict 3.5ms Main-Thread Chunked Fallback)
// ============================================================================

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Pesos estimados para escalonamento LPT (Longest Processing Time First) e progresso ponderado
const TASK_WEIGHTS = {
  mountainRidgeTex: 10.0,
  scene2Assets: 9.0,
  scene3Assets: 8.0,
  heroMountainTex: 7.0,
  heroFogTex: 3.0,
  birdAssets: 3.0,
  bgMountainsTex: 2.0,
  cracksGeom: 2.0,
  mountainRidgeGeom: 2.0,
  heroMountainGeom: 2.0,
  heroFogGeom: 1.5,
  cloudTextures: 1.5,
  heroFogFlowTex: 1.0,
  bgMountainsGeom: 1.0,
  trailSplineGeom: 1.0,
  scene1TreeMatrices: 1.0,
  scene2TreeMatrices: 0.5,
  scene3TreeMatrices: 0.5
};

const FALLBACK_FRAME_BUDGET_MS = 3.5;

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
  preloader.enqueueTextureWarmup(tex);
  return tex;
}

// ============================================================================
// Zero-Copy Main-Thread Reconstructors (TypedArrays -> Three.js BufferGeometry/DataTexture)
// ============================================================================
function reconstructHeroMountainGeometry(p) {
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(p.positions, 3));
  geom.setAttribute('normal', new BufferAttribute(p.normals, 3));
  geom.setAttribute('uv', new BufferAttribute(p.uvs, 2));
  geom.setAttribute('shadowmask', new BufferAttribute(p.shadowmasks, 1));
  geom.setAttribute('trailRatio', new BufferAttribute(p.trailRatios, 1));
  geom.setIndex(new BufferAttribute(p.indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function reconstructHeroMountainTexture(p) {
  return createRGBA2DTexture(p.data, p.width, p.height, { srgb: true, mipmaps: true, flipY: true });
}

function reconstructHeroFogGeometry(p) {
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(p.positions, 3));
  geom.setAttribute('toPos', new BufferAttribute(p.toPositions, 3));
  geom.setAttribute('normal', new BufferAttribute(p.normals, 3));
  geom.setAttribute('uv', new BufferAttribute(p.uvs, 2));
  geom.setAttribute('curveu', new BufferAttribute(p.curveus, 1));
  geom.setAttribute('edgeRatio', new BufferAttribute(p.edgeRatios, 1));
  geom.setIndex(new BufferAttribute(p.indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function reconstructHeroFogTexture(p) {
  return createRGBA2DTexture(p.data, p.width, p.height, { repeat: true, mipmaps: true });
}

function reconstructHeroFogFlowTexture(p) {
  return createRGBA2DTexture(p.data, p.width, p.height, { repeat: true, mipmaps: false });
}

function reconstructBackgroundMountainsGeometry(p) {
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(p.positions, 3));
  geom.setAttribute('normal', new BufferAttribute(p.normals, 3));
  geom.setAttribute('uv', new BufferAttribute(p.uvs, 2));
  geom.setAttribute('alpha', new BufferAttribute(p.alphas, 1));
  geom.setAttribute('shadowmask', new BufferAttribute(p.shadowmasks, 1));
  geom.setAttribute('trailRatio', new BufferAttribute(p.trailRatios, 1));
  geom.setIndex(new BufferAttribute(p.indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function reconstructBackgroundMountainsTexture(p) {
  return createRGBA2DTexture(p.data, p.width, p.height, { srgb: true, mipmaps: true, flipY: true });
}

function reconstructMountainRidgeGeometry(p) {
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(p.positions, 3));
  geom.setAttribute('normal', new BufferAttribute(p.normals, 3));
  geom.setAttribute('uv', new BufferAttribute(p.uvs, 2));
  geom.setAttribute('shadowmask', new BufferAttribute(p.shadowmasks, 1));
  geom.setAttribute('trailRatio', new BufferAttribute(p.trailRatios, 1));
  geom.setIndex(new BufferAttribute(p.indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function reconstructMountainRidgeTexture(p) {
  return createRGBA2DTexture(p.data, p.width, p.height, { srgb: true, mipmaps: true, flipY: true });
}

function reconstructCracksGeometry(p) {
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(p.positions, 3));
  geom.setAttribute('OP', new BufferAttribute(p.ops, 3));
  geom.setAttribute('normal', new BufferAttribute(p.normals, 3));
  geom.setAttribute('uv', new BufferAttribute(p.uvs, 2));
  geom.setAttribute('side', new BufferAttribute(p.sides, 1));
  geom.setAttribute('dist', new BufferAttribute(p.dists, 1));
  geom.setAttribute('curveu', new BufferAttribute(p.curveus, 1));
  geom.setAttribute('Cd', new BufferAttribute(p.cds, 1));
  geom.setAttribute('shadowmask', new BufferAttribute(p.shadowmasks, 1));
  geom.setAttribute('trailRatio', new BufferAttribute(p.trailRatios, 1));
  geom.setIndex(new BufferAttribute(p.indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function reconstructTrailSplineGeometry(p) {
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(p.positions, 3));
  geom.setAttribute('curveu', new BufferAttribute(p.curveus, 1));
  geom.setAttribute('orient', new BufferAttribute(p.orients, 4));
  return geom;
}

function reconstructBirdAssets(p) {
  const m = p.mesh;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(m.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(m.normals, 3));
  geometry.setAttribute('uv', new BufferAttribute(m.uvs, 2));
  geometry.setAttribute('boneIndices', new BufferAttribute(m.boneIndices, 2));
  geometry.setAttribute('boneWeights', new BufferAttribute(m.boneWeights, 2));
  geometry.setAttribute('Cd', new BufferAttribute(m.cds, 1));
  geometry.setAttribute('a_spiritMeta', new BufferAttribute(m.spiritMetas, 3));
  geometry.setIndex(new BufferAttribute(m.indices, 1));
  geometry.computeBoundingSphere();

  const positionTexture = new DataTexture(p.posTexData, p.boneCount, p.frameCount, RGBAFormat, FloatType);
  positionTexture.minFilter = NearestFilter;
  positionTexture.magFilter = NearestFilter;
  positionTexture.wrapS = ClampToEdgeWrapping;
  positionTexture.wrapT = ClampToEdgeWrapping;
  positionTexture.generateMipmaps = false;
  positionTexture.needsUpdate = true;
  preloader.enqueueTextureWarmup(positionTexture);

  const orientTexture = new DataTexture(p.orientTexData, p.boneCount, p.frameCount, RGBAFormat, FloatType);
  orientTexture.minFilter = NearestFilter;
  orientTexture.magFilter = NearestFilter;
  orientTexture.wrapS = ClampToEdgeWrapping;
  orientTexture.wrapT = ClampToEdgeWrapping;
  orientTexture.generateMipmaps = false;
  orientTexture.needsUpdate = true;
  preloader.enqueueTextureWarmup(orientTexture);

  const texture = createRGBA2DTexture(p.texData, p.texSize, p.texSize, {
    srgb: true,
    mipmaps: true,
    flipY: true
  });

  return {
    geometry,
    positionTexture,
    orientTexture,
    pathPositionArray: p.pathPositionArray,
    pathOrientArray: p.pathOrientArray,
    pathFrameCount: p.pathFrameCount,
    texture,
    boneCount: p.boneCount,
    frameCount: p.frameCount
  };
}

function reconstructScene2Assets(p) {
  const geometries = p.geometries.map((g) => {
    const geom = new BufferGeometry();
    geom.setAttribute('position', new BufferAttribute(g.positions, 3));
    geom.setAttribute('normal', new BufferAttribute(g.normals, 3));
    geom.setAttribute('uv', new BufferAttribute(g.uvs, 2));
    geom.setIndex(new BufferAttribute(g.indices, 1));
    geom.computeBoundingSphere();
    return geom;
  });

  const textures = p.textures.map((t) =>
    createRGBA2DTexture(t.data, t.width, t.height, {
      srgb: true,
      mipmaps: false,
      flipY: false
    })
  );

  const flowTexture = createRGBA2DTexture(p.flowTex.data, p.flowTex.width, p.flowTex.height, {
    srgb: false,
    mipmaps: false,
    flipY: false
  });
  const trailsMaskTexture = createRGBA2DTexture(
    p.trailsMaskTex.data,
    p.trailsMaskTex.width,
    p.trailsMaskTex.height,
    { srgb: false, mipmaps: false, flipY: false }
  );
  const smokeTexture = createRGBA2DTexture(p.smokeTex.data, p.smokeTex.width, p.smokeTex.height, {
    repeat: true,
    mipmaps: false
  });

  const trailGeometries = p.trailGeometries.map((tg) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(tg.posArr, 3));
    g.setAttribute('offset', new BufferAttribute(tg.offArr, 3));
    g.setAttribute('side', new BufferAttribute(tg.sideArr, 1));
    g.setAttribute('dist', new BufferAttribute(tg.distArr, 1));
    g.setIndex(new BufferAttribute(tg.idxArr, 1));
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

function reconstructScene3Assets(p) {
  const wg = p.waterGeometry;
  const waterGeometry = new BufferGeometry();
  waterGeometry.setAttribute('position', new BufferAttribute(wg.positions, 3));
  waterGeometry.setAttribute('normal', new BufferAttribute(wg.normals, 3));
  waterGeometry.setAttribute('uv', new BufferAttribute(wg.uvs, 2));
  waterGeometry.setAttribute('mask', new BufferAttribute(wg.mask, 1));
  waterGeometry.setIndex(new BufferAttribute(wg.indices, 1));
  waterGeometry.computeBoundingSphere();

  const lg = p.landGeometry;
  const landGeometry = new BufferGeometry();
  landGeometry.setAttribute('position', new BufferAttribute(lg.positions, 3));
  landGeometry.setAttribute('normal', new BufferAttribute(lg.normals, 3));
  landGeometry.setAttribute('uv', new BufferAttribute(lg.uvs, 2));
  landGeometry.setIndex(new BufferAttribute(lg.indices, 1));
  landGeometry.computeBoundingSphere();

  const lakeTexture = createRGBA2DTexture(p.lakeTex.data, p.lakeTex.width, p.lakeTex.height, {
    srgb: true,
    mipmaps: true,
    flipY: true
  });
  const waterNormalTexture = createRGBA2DTexture(
    p.waterNormalTex.data,
    p.waterNormalTex.width,
    p.waterNormalTex.height,
    { repeat: true, mipmaps: true }
  );

  return {
    waterGeometry,
    landGeometry,
    lakeTexture,
    waterNormalTexture
  };
}

function reconstructCloudTextures(p) {
  return p.textures.map((t) =>
    createRGBA2DTexture(t.data, t.width, t.height, { srgb: false, mipmaps: true })
  );
}

function reconstructTreeMatrices(p) {
  return p;
}

const RECONSTRUCTORS = {
  heroMountainGeom: reconstructHeroMountainGeometry,
  heroMountainTex: reconstructHeroMountainTexture,
  heroFogGeom: reconstructHeroFogGeometry,
  heroFogTex: reconstructHeroFogTexture,
  heroFogFlowTex: reconstructHeroFogFlowTexture,
  bgMountainsGeom: reconstructBackgroundMountainsGeometry,
  bgMountainsTex: reconstructBackgroundMountainsTexture,
  mountainRidgeGeom: reconstructMountainRidgeGeometry,
  mountainRidgeTex: reconstructMountainRidgeTexture,
  cracksGeom: reconstructCracksGeometry,
  trailSplineGeom: reconstructTrailSplineGeometry,
  birdAssets: reconstructBirdAssets,
  scene2Assets: reconstructScene2Assets,
  scene3Assets: reconstructScene3Assets,
  cloudTextures: reconstructCloudTextures,
  scene1TreeMatrices: reconstructTreeMatrices,
  scene2TreeMatrices: reconstructTreeMatrices,
  scene3TreeMatrices: reconstructTreeMatrices
};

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
// Singleton ProceduralAssets Manager (Web Worker Pool + LPT + Fallback Chunked)
// ============================================================================
class ProceduralAssets {
  constructor() {
    this._cache = Object.create(null);
    this._glbAssets = null;
    this._glbEnqueued = false;
    this._glbCallbacks = [];

    // Web Worker Pool state (LPT scheduling + zero-copy Transferables)
    this._workers = [];
    this._workerQueue = [];
    this._inFlightTasks = new Map();
    this._nextTaskId = 1;
    this._batchScheduled = false;
    this._workerFailed = false;

    // Fallback cooperative main-thread chunked queue (strict <= 3.5ms/frame)
    this._fallbackQueue = [];
    this._fallbackCursor = 0;
    this._fallbackDraining = false;
    this._activeFallbackTask = null;
  }

  _getTierConfig() {
    return getAssetTierConfig(Boolean(browser && browser.isMobile));
  }

  _buildSyncByKey(key) {
    if (this._cache[key]) return this._cache[key];
    const factory = PROCEDURAL_STEPPER_REGISTRY[key];
    const reconstruct = RECONSTRUCTORS[key];
    if (!factory || !reconstruct) return null;
    const stepper = factory(this._getTierConfig(), null);
    stepper.step(0);
    const asset = reconstruct(stepper.getResult());
    this._cache[key] = asset;
    return asset;
  }

  _getOrBuild(key, builderFn) {
    if (!this._cache[key]) {
      this._cache[key] = builderFn();
    }
    return this._cache[key];
  }

  // --------------------------------------------------------------------------
  // Web Worker Pool (LPT scheduling, zero-copy Transferables, auto-terminate)
  // --------------------------------------------------------------------------
  _canUseWorkers() {
    return (
      !this._workerFailed &&
      typeof window !== 'undefined' &&
      typeof Worker !== 'undefined'
    );
  }

  _getDesiredPoolSize(taskCount) {
    // Pool fixo de 2 workers (Desktop e Mobile) deixa folga de cores para compositor, GPU Process e Main Thread
    return Math.max(1, Math.min(2, taskCount));
  }

  _spawnWorkerSlot() {
    const worker = new Worker(new URL('./proceduralWorker.js', import.meta.url), {
      type: 'module'
    });
    const slot = { worker, busy: false, currentTask: null };

    worker.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'progress') {
        const task = this._inFlightTasks.get(msg.taskId);
        if (task && typeof task.onSubProgress === 'function') {
          task.onSubProgress(msg.progress);
        }
        return;
      }

      const task = this._inFlightTasks.get(msg.taskId);
      this._inFlightTasks.delete(msg.taskId);
      slot.busy = false;
      slot.currentTask = null;

      if (msg.type === 'result' && task) {
        const reconstruct = RECONSTRUCTORS[task.key];
        const asset = reconstruct ? reconstruct(msg.payload) : msg.payload;
        this._cache[task.key] = asset;
        task.done(asset);
      } else if (task) {
        this._enqueueFallbackTask(task);
      }

      this._dispatchToWorkers();
    };

    worker.onerror = (_err) => {
      const failedTask = slot.currentTask;
      if (failedTask) {
        this._inFlightTasks.delete(failedTask.taskId);
        slot.currentTask = null;
      }
      slot.busy = false;
      this._workerFailed = true;
      this._terminateWorkerPool();

      if (failedTask) {
        this._enqueueFallbackTask(failedTask);
      }
      while (this._workerQueue.length > 0) {
        this._enqueueFallbackTask(this._workerQueue.shift());
      }
    };

    return slot;
  }

  _terminateWorkerPool() {
    for (let i = 0; i < this._workers.length; i++) {
      try {
        this._workers[i].worker.terminate();
      } catch (_err) {
        // Ignore termination errors
      }
    }
    this._workers.length = 0;
  }

  _dispatchToWorkers() {
    if (this._workerQueue.length === 0) {
      if (this._inFlightTasks.size === 0 && this._workers.length > 0) {
        this._terminateWorkerPool();
      }
      return;
    }

    if (!this._canUseWorkers()) {
      while (this._workerQueue.length > 0) {
        this._enqueueFallbackTask(this._workerQueue.shift());
      }
      return;
    }

    const desired = this._getDesiredPoolSize(this._workerQueue.length + this._inFlightTasks.size);
    while (this._workers.length < desired) {
      try {
        this._workers.push(this._spawnWorkerSlot());
      } catch (_err) {
        this._workerFailed = true;
        this._terminateWorkerPool();
        while (this._workerQueue.length > 0) {
          this._enqueueFallbackTask(this._workerQueue.shift());
        }
        return;
      }
    }

    const isMobile = Boolean(browser && browser.isMobile);
    for (let i = 0; i < this._workers.length && this._workerQueue.length > 0; i++) {
      const slot = this._workers[i];
      if (slot.busy) continue;

      let nextTask = null;
      while (this._workerQueue.length > 0) {
        const candidate = this._workerQueue.shift();
        if (this._cache[candidate.key]) {
          candidate.done(this._cache[candidate.key]);
          continue;
        }
        nextTask = candidate;
        break;
      }
      if (!nextTask) break;

      const taskId = this._nextTaskId++;
      nextTask.taskId = taskId;
      slot.busy = true;
      slot.currentTask = nextTask;
      this._inFlightTasks.set(taskId, nextTask);
      slot.worker.postMessage({
        type: 'run',
        taskId,
        key: nextTask.key,
        isMobile
      });
    }

    if (this._workerQueue.length === 0 && this._inFlightTasks.size === 0 && this._workers.length > 0) {
      this._terminateWorkerPool();
    }
  }

  _scheduleWorkerBatch() {
    if (this._batchScheduled) return;
    this._batchScheduled = true;

    const flush = () => {
      this._batchScheduled = false;
      // Escalonamento LPT (Longest Processing Time First): tarefas mais pesadas iniciam primeiro
      this._workerQueue.sort((a, b) => b.weight - a.weight);
      this._dispatchToWorkers();
    };

    if (typeof queueMicrotask === 'function') {
      queueMicrotask(flush);
    } else {
      Promise.resolve().then(flush);
    }
  }

  // --------------------------------------------------------------------------
  // Strict <= 3.5ms Main-Thread Chunked Fallback (if Workers unavailable/fail)
  // --------------------------------------------------------------------------
  _enqueueFallbackTask(task) {
    this._fallbackQueue.push(task);
    this._scheduleFallbackSlice();
  }

  _scheduleFallbackSlice() {
    if (this._fallbackDraining) return;
    this._fallbackDraining = true;

    const tick = () => {
      this._fallbackDraining = false;
      this._drainFallbackSlice();
    };

    if (typeof window !== 'undefined') {
      if (typeof window.requestAnimationFrame === 'function') {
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

  _drainFallbackSlice() {
    const hasPerf = typeof performance !== 'undefined' && typeof performance.now === 'function';
    const isBrowser = typeof window !== 'undefined';
    const deadline = isBrowser && hasPerf ? performance.now() + FALLBACK_FRAME_BUDGET_MS : 0;

    while (this._activeFallbackTask || this._fallbackCursor < this._fallbackQueue.length) {
      if (!this._activeFallbackTask) {
        const next = this._fallbackQueue[this._fallbackCursor];
        this._fallbackQueue[this._fallbackCursor++] = null;
        if (!next) continue;

        if (this._cache[next.key]) {
          next.done(this._cache[next.key]);
          continue;
        }

        const factory = PROCEDURAL_STEPPER_REGISTRY[next.key];
        const reconstruct = RECONSTRUCTORS[next.key];
        if (factory && reconstruct) {
          this._activeFallbackTask = {
            key: next.key,
            stepper: factory(this._getTierConfig(), next.onSubProgress),
            reconstruct,
            done: next.done
          };
        } else {
          const res = this._getOrBuild(next.key, next.builderFn);
          next.done(res);
          if (deadline && performance.now() >= deadline) {
            this._scheduleFallbackSlice();
            return;
          }
          continue;
        }
      }

      const task = this._activeFallbackTask;
      const finished = task.stepper.step(deadline);
      if (finished) {
        const asset = task.reconstruct(task.stepper.getResult());
        this._cache[task.key] = asset;
        this._activeFallbackTask = null;
        task.done(asset);
      }

      if (deadline && performance.now() >= deadline) {
        if (this._activeFallbackTask || this._fallbackCursor < this._fallbackQueue.length) {
          this._scheduleFallbackSlice();
        }
        return;
      }
    }

    if (this._fallbackCursor >= this._fallbackQueue.length) {
      this._fallbackQueue.length = 0;
      this._fallbackCursor = 0;
    }
  }

  // --------------------------------------------------------------------------
  // GLB Preload & Loader Queue Integration
  // --------------------------------------------------------------------------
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

    const runLoad = (done, onSubProgress) => {
      const gltfLoader = new GLTFLoader();
      gltfLoader.load(
        '/models/noctis_assets.glb',
        (gltf) => {
          const parsed = this._extractGlbScene(gltf);
          finish(parsed);
          if (done) done(parsed);
        },
        (xhr) => {
          if (onSubProgress && xhr && xhr.total > 0) {
            onSubProgress(xhr.loaded / xhr.total);
          }
        },
        (err) => {
          console.error('[NOCTIS] Error loading /models/noctis_assets.glb:', err);
          finish(null);
          if (done) done(null);
        }
      );
    };

    if (loader && typeof loader.add === 'function') {
      loader.add('/models/noctis_assets.glb', {
        weight: 2.5,
        loadFunc: (_url, done, onSubProgress) => runLoad(done, onSubProgress)
      });
    } else {
      runLoad(null, null);
    }

    return null;
  }

  enqueue(loader, key, builderFn, onLoad) {
    if (!loader || typeof loader.add !== 'function') {
      const res = this._getOrBuild(key, builderFn);
      if (typeof onLoad === 'function') onLoad(res);
      return res;
    }

    const weight = TASK_WEIGHTS[key] || 1;
    loader.add(`procedural://${key}`, {
      weight,
      loadFunc: (_url, done, onSubProgress) => {
        if (this._cache[key]) {
          done(this._cache[key]);
          return;
        }

        const task = { key, weight, builderFn, done, onSubProgress };
        if (this._canUseWorkers() && PROCEDURAL_STEPPER_REGISTRY[key]) {
          this._workerQueue.push(task);
          this._scheduleWorkerBatch();
        } else if (typeof window !== 'undefined') {
          this._enqueueFallbackTask(task);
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
    return this._buildSyncByKey('scene1TreeMatrices');
  }

  getScene2TreeMatrices() {
    return this._buildSyncByKey('scene2TreeMatrices');
  }

  getScene3TreeMatrices() {
    return this._buildSyncByKey('scene3TreeMatrices');
  }

  getHeroMountainGeometry() {
    return this._buildSyncByKey('heroMountainGeom');
  }

  getHeroMountainTexture() {
    return this._buildSyncByKey('heroMountainTex');
  }

  getHeroFogGeometry() {
    return this._buildSyncByKey('heroFogGeom');
  }

  getHeroFogTexture() {
    return this._buildSyncByKey('heroFogTex');
  }

  getHeroFogFlowTexture() {
    return this._buildSyncByKey('heroFogFlowTex');
  }

  getBackgroundMountainsGeometry() {
    return this._buildSyncByKey('bgMountainsGeom');
  }

  getBackgroundMountainsTexture() {
    return this._buildSyncByKey('bgMountainsTex');
  }

  getMountainRidgeGeometry() {
    return this._buildSyncByKey('mountainRidgeGeom');
  }

  getMountainRidgeTexture() {
    return this._buildSyncByKey('mountainRidgeTex');
  }

  getCracksGeometry() {
    return this._buildSyncByKey('cracksGeom');
  }

  sampleRavineProgressByZ(z) {
    return sampleRavineProgressByZ(z);
  }

  getTrailSplineGeometry() {
    return this._buildSyncByKey('trailSplineGeom');
  }

  getBirdAssets() {
    return this._buildSyncByKey('birdAssets');
  }

  getTitleAssets() {
    const glbTitle = this._glbAssets ? this._glbAssets.titleGeometry : null;
    if (!this._cache.titleAssets) {
      this._cache.titleAssets = buildTitleAssets(glbTitle);
    }
    return this._cache.titleAssets;
  }

  getScene2Assets() {
    return this._buildSyncByKey('scene2Assets');
  }

  getScene3Assets() {
    return this._buildSyncByKey('scene3Assets');
  }

  getCloudTextures() {
    return this._buildSyncByKey('cloudTextures');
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
