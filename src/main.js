// ============================================================================
// NOCTIS — Main Application Entrypoint & Lifecycle Orchestrator (WebGL2)
// ============================================================================

import {
  FloatType,
  HalfFloatType,
  PerspectiveCamera,
  Scene,
  WebGLRenderer
} from 'three';

import { browser, settings } from './core/settings.js';
import { properties } from './core/properties.js';
import { input } from './core/input.js';
import { fboHelper, blueNoise, blur } from './core/fboHelper.js';
import { screenPaint } from './core/screenPaint.js';
import { scene1 } from './webgl/scene1.js';
import { scene2 } from './webgl/scene2.js';
import { scene3 } from './webgl/scene3.js';
import { heroMountain } from './webgl/heroMountain.js';
import { postprocessing, visuals } from './webgl/postprocessing.js';
import { scrollManager } from './scroll/scrollManager.js';
import { cameraControls } from './scroll/cameraControls.js';
import { homePage } from './sections/sections.js';
import { ui } from './ui/navigation.js';
import { preloader } from './ui/preloader.js';
import { perfMonitor } from './perf/perfMonitor.js';

let _needsResize = false;
let _needsScaleUpdate = false;
let _hasInitialPostInitResize = false;
let _lastFrameTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

function setupEnvironmentClasses() {
  const docEl = document.documentElement;
  docEl.classList.remove('no-js');
  if (browser.isMobile) {
    docEl.classList.add('is-mobile');
    docEl.classList.remove('is-desktop');
  } else {
    docEl.classList.add('is-desktop');
    docEl.classList.remove('is-mobile');
  }
}

function initWebGLContext(canvas) {
  settings.RENDER_TARGET_FLOAT_TYPE = HalfFloatType;
  settings.DATA_FLOAT_TYPE = FloatType;

  let gl = null;
  if (settings.USE_WEBGL2 && typeof window.WebGL2RenderingContext !== 'undefined') {
    try {
      gl = canvas.getContext('webgl2', properties.webglOpts);
    } catch (_err) {
      gl = null;
    }
  }

  if (!gl) {
    settings.USE_WEBGL2 = false;
    try {
      gl =
        canvas.getContext('webgl', properties.webglOpts) ||
        canvas.getContext('experimental-webgl', properties.webglOpts);
    } catch (_err) {
      gl = null;
    }
  }

  if (!gl) {
    docMarkNotSupported('webgl');
    return false;
  }

  properties.gl = gl;
  properties.isSupported = true;
  properties._isSupported = true;
  return true;
}

function docMarkNotSupported(reason) {
  properties.isSupported = false;
  properties._isSupported = false;
  document.documentElement.classList.add('not-supported');
  if (reason) {
    document.documentElement.classList.add(`not-supported--${reason}`);
  }
}

function onResize() {
  _needsResize = true;
}

function _computeRenderDimensions(vw, vh) {
  const upScale = Math.max(1, settings.UP_SCALE || 1);
  let rawW = vw * settings.DPR;
  let rawH = vh * settings.DPR;

  if (settings.USE_PIXEL_LIMIT === true && rawW * rawH > settings.MAX_PIXEL_COUNT) {
    const aspect = rawW / Math.max(1, rawH);
    rawH = Math.sqrt(settings.MAX_PIXEL_COUNT / Math.max(1e-4, aspect));
    rawW = Math.ceil(rawH * aspect);
    rawH = Math.ceil(rawH);
  }

  const outW = Math.max(1, Math.ceil(rawW));
  const outH = Math.max(1, Math.ceil(rawH));
  const w = Math.max(1, Math.ceil(outW / upScale));
  const h = Math.max(1, Math.ceil(outH / upScale));

  const useFsrOutput =
    upScale > 1.001 && Boolean(postprocessing.upscaler && postprocessing.upscaler.enabled);
  const canvasW = useFsrOutput ? outW : w;
  const canvasH = useFsrOutput ? outH : h;

  return { w, h, canvasW, canvasH };
}

function _applyRenderScale() {
  if (!properties.renderer) return;
  const vw = Math.max(1, properties.viewportWidth || window.innerWidth || 1);
  const vh = Math.max(1, properties.viewportHeight || window.innerHeight || 1);
  const { w, h, canvasW, canvasH } = _computeRenderDimensions(vw, vh);

  properties.width = w;
  properties.height = h;
  properties.resolution.set(w, h);

  if (properties.renderer && properties.canvas && properties.camera) {
    properties.renderer.setSize(canvasW, canvasH, false);
    properties.camera.aspect = w / h;
    properties.camera.updateProjectionMatrix();

    postprocessing.setSize(w, h);
    screenPaint.resize(w, h);
    cameraControls.resize(w, h);
    visuals.resize(w, h);
  }
}

function _onResize() {
  properties.isResizing = true;

  const vw = Math.max(1, window.innerWidth || 1);
  const vh = Math.max(1, window.innerHeight || 1);

  properties.viewportWidth = vw;
  properties.viewportHeight = vh;
  properties.viewportResolution.set(vw, vh);
  properties.isMobileLayout = vw < 992;

  document.documentElement.style.setProperty('--vh', `${vh * 0.01}px`);

  const { w, h, canvasW, canvasH } = _computeRenderDimensions(vw, vh);

  properties.width = w;
  properties.height = h;
  properties.resolution.set(w, h);

  // During Web Worker loading (before WebGL/DOM initSteps run), resize only the Preloader canvas
  if (!properties.renderer) {
    preloader.resize(vw, vh);
    properties.isResizing = false;
    return;
  }

  input.resize(vw, vh);
  scrollManager.resize(vw, vh);
  homePage.resize(vw, vh);
  ui.resize(vw, vh);

  if (properties.renderer && properties.canvas && properties.camera) {
    properties.renderer.setSize(canvasW, canvasH, false);
    properties.canvas.style.width = `${vw}px`;
    properties.canvas.style.height = `${vh}px`;
    properties.camera.aspect = w / h;
    properties.camera.updateProjectionMatrix();

    postprocessing.setSize(w, h);
    screenPaint.resize(w, h);
    cameraControls.resize(w, h);
    visuals.resize(w, h);
  }

  // Segundo passe pós-layout para recalibrar ScrollDomRanges após SplitType & resize dos canvases
  scrollManager.resize(vw, vh);

  properties.isResizing = false;
}

const STANDARD_MATERIAL_TEX_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'alphaMap',
  'emissiveMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'envMap'
];

function _enqueueMaterialTextures(material, seen) {
  if (!material) return;
  if (Array.isArray(material)) {
    for (let i = 0; i < material.length; i++) {
      _enqueueMaterialTextures(material[i], seen);
    }
    return;
  }

  for (let i = 0; i < STANDARD_MATERIAL_TEX_KEYS.length; i++) {
    const tex = material[STANDARD_MATERIAL_TEX_KEYS[i]];
    if (
      tex &&
      tex.isTexture &&
      !tex.isRenderTargetTexture &&
      !tex.isDepthTexture &&
      !tex.isFramebufferTexture &&
      !seen.has(tex)
    ) {
      seen.add(tex);
      preloader.enqueueTextureWarmup?.(tex);
    }
  }

  const uniforms = material.uniforms;
  if (uniforms) {
    for (const key in uniforms) {
      const entry = uniforms[key];
      const tex = entry && entry.value;
      if (
        tex &&
        tex.isTexture &&
        !tex.isRenderTargetTexture &&
        !tex.isDepthTexture &&
        !tex.isFramebufferTexture &&
        !seen.has(tex)
      ) {
        seen.add(tex);
        preloader.enqueueTextureWarmup?.(tex);
      }
    }
  }
}

function _collectSceneTexturesForWarmup() {
  if (typeof preloader.enqueueTextureWarmup !== 'function') return;
  const seen = new Set();

  if (blueNoise.texture && !seen.has(blueNoise.texture)) {
    seen.add(blueNoise.texture);
    preloader.enqueueTextureWarmup(blueNoise.texture);
  }
  if (blueNoise.linearTexture && !seen.has(blueNoise.linearTexture)) {
    seen.add(blueNoise.linearTexture);
    preloader.enqueueTextureWarmup(blueNoise.linearTexture);
  }

  if (properties.scene) {
    properties.scene.traverse((obj) => {
      if (obj && obj.material) {
        _enqueueMaterialTextures(obj.material, seen);
      }
    });
  }

  if (postprocessing.queue) {
    for (let i = 0; i < postprocessing.queue.length; i++) {
      const fx = postprocessing.queue[i];
      if (fx && fx.material) {
        _enqueueMaterialTextures(fx.material, seen);
      }
    }
  }
}

function _collectPostMaterialsForCompile() {
  if (typeof preloader.enqueuePostMaterialCompile !== 'function') return;

  const mats = [];
  const seen = new Set();
  const addMat = (mat) => {
    if (mat && mat.isMaterial && !seen.has(mat)) {
      seen.add(mat);
      mats.push(mat);
    }
  };

  addMat(fboHelper.copyMaterial);
  addMat(fboHelper.clearMaterial);
  addMat(blur.getBlur9Material());

  if (typeof screenPaint.getCompileMaterials === 'function') {
    const spMats = screenPaint.getCompileMaterials();
    for (let i = 0; i < spMats.length; i++) addMat(spMats[i]);
  }

  if (typeof postprocessing.getCompileMaterials === 'function') {
    const ppMats = postprocessing.getCompileMaterials();
    for (let i = 0; i < ppMats.length; i++) addMat(ppMats[i]);
  }

  if (scene1 && scene1.trails && scene1.trails.positionMaterial) {
    addMat(scene1.trails.positionMaterial);
  }

  if (mats.length > 0) {
    preloader.enqueuePostMaterialCompile(mats, fboHelper._camera, fboHelper.triGeom);
  }
}

const initSteps = [
  () => {
    // Step 0: WebGL2 context & renderer initialized AFTER Worker loading so Preloader loading runs 60-120fps
    if (!properties.renderer && properties.canvas) {
      if (!initWebGLContext(properties.canvas)) {
        preloader.isActive = false;
        return;
      }
      properties.renderer = new WebGLRenderer({
        canvas: properties.canvas,
        context: properties.gl,
        ...properties.webglOpts
      });
      properties.renderer.setClearColor(properties.bgColorHex, 1);
    }
  },
  () => {
    if (!properties.renderer) return;
    fboHelper.init(properties.renderer, settings.RENDER_TARGET_FLOAT_TYPE);
    blueNoise.preInit();
  },
  () => {
    if (!properties.renderer) return;
    postprocessing.init(properties.scene, properties.camera);
    postprocessing.addQueue();
    postprocessing.updateSmaaTextures();
  },
  () => {
    if (!properties.renderer) return;
    screenPaint.init();
    perfMonitor.init({
      renderer: properties.renderer,
      onQualityChange: () => {
        _needsScaleUpdate = true;
      }
    });
    input.init();
    ui.init();
    cameraControls.init();
  },
  () => {
    if (!properties.renderer) return;
    scene1.init();
  },
  () => {
    if (!properties.renderer) return;
    scene2.init();
  },
  () => {
    if (!properties.renderer) return;
    scene3.init();
  },
  () => {
    if (!properties.renderer) return;
    heroMountain.init();
    if (properties.scene && visuals.container.parent !== properties.scene) {
      properties.scene.add(visuals.container);
    }
    homePage.init();
  },
  () => {
    if (!properties.renderer) return;
    _onResize();
    _hasInitialPostInitResize = true;
    properties.hasInitialized = true;
  },
  () => {
    if (!properties.renderer) return;
    _collectSceneTexturesForWarmup();
    _collectPostMaterialsForCompile();
  }
];

function warmupRender() {
  if (!properties.renderer) return;
  if (_needsResize) {
    _onResize();
    _needsResize = false;
    _needsScaleUpdate = false;
  } else if (_needsScaleUpdate) {
    _applyRenderScale();
    _needsScaleUpdate = false;
  }

  screenPaint.ensureCleared();
  blueNoise.update(0);
  scrollManager.update(0);
  homePage.update(0);
  visuals.preUpdate(0);
  screenPaint.update(0);
  cameraControls.update(0);
  visuals.update(0);
  postprocessing.render(properties.scene, properties.camera, true);

  // Flush warmup draw calls immediately so GPU completes first-frame FBO/VBO rasterization before reveal starts
  if (properties.gl && typeof properties.gl.flush === 'function') {
    properties.gl.flush();
  }
}

function start() {
  ui.start();
  properties.hasStarted = true;

  const vw = Math.max(1, window.innerWidth || 1);
  const vh = Math.max(1, window.innerHeight || 1);
  if (
    !_hasInitialPostInitResize ||
    vw !== properties.viewportWidth ||
    vh !== properties.viewportHeight
  ) {
    _onResize();
    _hasInitialPostInitResize = true;
  }

  const ctaNodes = document.querySelectorAll(
    '#site-header__cta, #site-header__mobile-cta, #home-pool__cta'
  );
  for (let i = 0; i < ctaNodes.length; i++) {
    ctaNodes[i].addEventListener('click', () => {
      ctaNodes[i].classList.add('tooltip-enabled');
    });
  }

  scrollManager.isActive = true;

  if (settings.JUMP_SECTION !== '') {
    scrollManager.scrollTo(settings.JUMP_SECTION, settings.JUMP_OFFSET, true);
  }
}

function update(dt) {
  const isPreloaderOpaque =
    typeof preloader.isOpaque === 'boolean'
      ? preloader.isOpaque
      : !properties.hasStarted && !preloader.isReady && preloader.isActive;

  if (isPreloaderOpaque) {
    properties.deltaTime = properties.sharedUniforms.u_deltaTime.value = dt;
    properties.time = properties.sharedUniforms.u_time.value += dt;
    preloader.update(dt);
    return;
  }

  perfMonitor.beginFrame(properties.renderer);

  input.update(dt);
  scrollManager.update(dt);
  homePage.update(dt);
  ui.update(dt);

  properties.time = properties.sharedUniforms.u_time.value += dt;
  properties.deltaTime = properties.sharedUniforms.u_deltaTime.value = dt;

  blueNoise.update(dt);
  visuals.preUpdate(dt);
  screenPaint.update(dt);
  cameraControls.update(dt);
  visuals.update(dt);

  postprocessing.render(properties.scene, properties.camera, true);

  input.postUpdate(dt);
  perfMonitor.update(dt);
}

function loop(timestamp) {
  properties.timestamp = timestamp;
  window.requestAnimationFrame(loop);

  const now = performance.now();
  let dt = (now - _lastFrameTime) / 1000;
  _lastFrameTime = now;

  if (!Number.isFinite(dt) || dt <= 0) {
    dt = 0.016;
  } else if (dt > 1 / 20) {
    dt = 1 / 20;
  }

  if (_needsResize) {
    _onResize();
    _needsResize = false;
    _needsScaleUpdate = false;
  } else if (_needsScaleUpdate) {
    _applyRenderScale();
    _needsScaleUpdate = false;
  }

  if (properties.hasStarted) {
    properties.startTime += dt;
  }

  update(dt);
}

function bootstrap() {
  setupEnvironmentClasses();

  const vw = Math.max(1, window.innerWidth || 1);
  const vh = Math.max(1, window.innerHeight || 1);
  properties.viewportWidth = vw;
  properties.viewportHeight = vh;
  properties.viewportResolution.set(vw, vh);
  properties.width = vw;
  properties.height = vh;
  properties.resolution.set(vw, vh);
  properties.isMobileLayout = vw < 992;
  document.documentElement.style.setProperty('--vh', `${vh * 0.01}px`);

  properties.canvas = document.getElementById('canvas');
  if (!(properties.canvas instanceof HTMLCanvasElement)) {
    docMarkNotSupported('canvas');
    return;
  }

  // Pure JS/DOM bootstrap (<10ms, zero WebGL): defer WebGL context, FBOs & scene init into staged initSteps
  // so the Preloader Canvas 2D & Web Worker pool launch immediately at smooth 60-120fps from frame 0
  properties.scene = new Scene();
  properties.camera = new PerspectiveCamera(45, vw / vh, 1, 6500);
  properties.scene.add(properties.camera);

  input.preInit();
  scrollManager.init();
  ui.preInit();
  homePage.preInit(document.getElementById('home-page'));
  cameraControls.preInit();
  visuals.preInit();
  preloader.resize(vw, vh);

  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener(
    'wheel',
    (event) => {
      if (event.cancelable) event.preventDefault();
    },
    { passive: false }
  );

  const preventGestureZoom = (event) => {
    if (event.cancelable) event.preventDefault();
  };
  document.addEventListener('gesturestart', preventGestureZoom, { passive: false });
  document.addEventListener('gesturechange', preventGestureZoom, { passive: false });
  document.addEventListener('gestureend', preventGestureZoom, { passive: false });

  // Exposição global para inspeção automatizada e telemetria no portal
  window.__NOCTIS__ = {
    properties,
    settings,
    scrollManager,
    get lenis() {
      return scrollManager.lenis;
    },
    cameraControls,
    visuals,
    postprocessing,
    homePage,
    preloader,
    perfMonitor,
    scene1,
    scene2,
    scene3,
    step(dt = 0.016) {
      let safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0.016;
      if (safeDt > 1 / 20) {
        safeDt = 1 / 20;
      }
      if (_needsResize) {
        _onResize();
        _needsResize = false;
        _needsScaleUpdate = false;
      } else if (_needsScaleUpdate) {
        _applyRenderScale();
        _needsScaleUpdate = false;
      }
      if (properties.hasStarted) {
        properties.startTime += safeDt;
      }
      update(safeDt);
    }
  };

  _lastFrameTime = performance.now();
  window.requestAnimationFrame(loop);

  if (typeof preloader.init === 'function') {
    preloader.init(initSteps, start, warmupRender);
  } else {
    preloader.show(initSteps, start, warmupRender);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
