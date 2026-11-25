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
import { fboHelper, blueNoise } from './core/fboHelper.js';
import { screenPaint } from './core/screenPaint.js';
import { scene1 } from './webgl/scene1.js';
import { scene2 } from './webgl/scene2.js';
import { scene3 } from './webgl/scene3.js';
import { postprocessing, visuals } from './webgl/postprocessing.js';
import { scrollManager } from './scroll/scrollManager.js';
import { cameraControls } from './scroll/cameraControls.js';
import { homePage } from './sections/sections.js';
import { ui } from './ui/navigation.js';
import { perfMonitor } from './perf/perfMonitor.js';

let _needsResize = false;
let _needsScaleUpdate = false;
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

function init() {
  input.init();
  ui.init();
  homePage.init();

  postprocessing.updateSmaaTextures();
  cameraControls.init();
  visuals.init();

  if (properties.scene && visuals.container.parent !== properties.scene) {
    properties.scene.add(visuals.container);
  }

  properties.hasInitialized = true;
}

function start() {
  ui.start();
  properties.hasStarted = true;

  _onResize();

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
  properties.width = vw;
  properties.height = vh;
  properties.isMobileLayout = vw < 992;

  properties.canvas = document.getElementById('canvas');
  if (!(properties.canvas instanceof HTMLCanvasElement)) {
    docMarkNotSupported('canvas');
    return;
  }

  if (!initWebGLContext(properties.canvas)) {
    return;
  }

  properties.renderer = new WebGLRenderer({
    canvas: properties.canvas,
    context: properties.gl,
    ...properties.webglOpts
  });
  properties.renderer.setClearColor(properties.bgColorHex, 1);

  properties.scene = new Scene();
  properties.camera = new PerspectiveCamera(45, vw / vh, 1, 6500);
  properties.scene.add(properties.camera);

  // Ordem estrita de inicialização do pipeline FBO & Post-Processing
  fboHelper.init(properties.renderer, settings.RENDER_TARGET_FLOAT_TYPE);
  postprocessing.init(properties.scene, properties.camera);
  blueNoise.preInit();
  screenPaint.init();
  postprocessing.addQueue();
  perfMonitor.init({
    renderer: properties.renderer,
    onQualityChange: () => {
      _needsScaleUpdate = true;
    }
  });

  // Fase preInit dos subsistemas de input, scroll, UI, seções, câmera e cenas 3D
  input.preInit();
  scrollManager.init();
  ui.preInit();
  homePage.preInit(document.getElementById('home-page'));
  cameraControls.preInit();
  visuals.preInit();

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

  _onResize();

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

  ui.preload(init, start);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
