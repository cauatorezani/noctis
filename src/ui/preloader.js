// ============================================================================
// NOCTIS — Preloader Diamond Canvas & Progressive Shader Compiler
// Máscara noturna #060b16, abertura losango 45° destination-out e stagger SVG.
// ============================================================================

import { Camera } from 'three';
import { properties } from '../core/properties.js';
import { settings } from '../core/settings.js';
import { math, ease } from '../core/math.js';
import { fboHelper } from '../core/fboHelper.js';
import { injectSVGs } from './svgs.js';

const MIN_PRELOAD_DURATION = 1.0;
const PERCENT_BETWEEN_INIT_AND_START = 0.15;
const MIN_DURATION_BETWEEN_INIT_AND_START = 0.25;
const HIDE_DURATION = 1.0;

const MASK_OBSIDIAN = '#060b16';
const LUNAR_RGB = '215, 238, 255';
const CYAN_RGB = '158, 231, 255';

class Preloader {
  constructor() {
    this.isActive = false;
    this.targetPercent = 0;
    this.percent = 0;
    this.initToStartPercent = 0;

    this.domContainer = null;
    this.domCanvas = null;
    this.domPercent = null;
    this.domLogoContainer = null;
    this.domLogo = null;
    this.domLogoPaths = [];
    this.domLogoLines = [];
    this.ctx = null;

    this._tmpCamera = new Camera();
    this._initCallback = null;
    this._startCallback = null;
    this._initQueue = [];
    this._totalInitCount = 1;
    this._hasTriggeredInit = false;
    this._hasTriggeredStart = false;
    this._fallbackStartTime = 0;
    this._postStartFrames = 0;
  }

  preInit() {
    if (typeof document === 'undefined') return;

    injectSVGs();

    this.domContainer = document.getElementById('preloader');
    this.domCanvas = document.getElementById('preloader-canvas');
    this.domPercent = document.getElementById('preloader-percent');
    this.domLogoContainer = document.getElementById('preloader-logo');
    this.ctx = this.domCanvas ? this.domCanvas.getContext('2d') : null;

    if (this.domLogoContainer) {
      this.domLogo = this.domLogoContainer.querySelector('svg');
      if (this.domLogo) {
        this.domLogoPaths = Array.from(this.domLogo.querySelectorAll('path'));
        this.domLogoLines = Array.from(this.domLogo.querySelectorAll('rect'));
      }
    }

    this.isActive = true;

    if (this.domCanvas && properties.viewportWidth > 0 && properties.viewportHeight > 0) {
      this.resize(properties.viewportWidth, properties.viewportHeight);
    }
  }

  show(initCallback, startCallback) {
    this._initCallback = initCallback;
    this._startCallback = startCallback;
    this._hasTriggeredInit = false;
    this._hasTriggeredStart = false;
    this._fallbackStartTime = 0;
    this._postStartFrames = 0;
    this.isActive = true;

    if (this.domContainer) {
      this.domContainer.style.display = 'block';
    }

    properties.loader.start((progressRatio) => {
      this.targetPercent = math.clamp(progressRatio, 0, 1);
    });
  }

  hide() {
    if (settings.SKIP_ANIMATION) {
      this.isActive = false;
      if (this.domContainer) {
        this.domContainer.style.display = 'none';
      }
    }
  }

  resize(width, height) {
    if (!this.isActive || !this.domCanvas) return;
    const dpr = settings.DPR || 1;
    this.domCanvas.width = Math.max(1, Math.round(width * dpr));
    this.domCanvas.height = Math.max(1, Math.round(height * dpr));
  }

  _compileNextItem(item) {
    if (!item) return;

    try {
      if (typeof item === 'function') {
        item();
        return;
      }

      const renderer = properties.renderer;
      if (!renderer || typeof renderer.compile !== 'function') return;

      if (item.isRawShaderMaterial || item.isShaderMaterial || item.isMaterial) {
        if (fboHelper && fboHelper._tri) {
          const prevMaterial = fboHelper._tri.material;
          fboHelper._tri.material = item;
          renderer.compile(fboHelper._tri, fboHelper._camera || this._tmpCamera);
          fboHelper._tri.material = prevMaterial;
        }
        return;
      }

      if (item.isObject3D) {
        renderer.compile(item, properties.camera || this._tmpCamera);
      }
    } catch (_err) {
      // Compilação defensiva: nunca bloqueia a inicialização da experiência.
    }
  }

  update(dt) {
    if (!this.isActive) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016;

    // 1) Evolução suave do carregamento de recursos
    const preloadStep = settings.SKIP_ANIMATION
      ? 1
      : (this.targetPercent > this.percent ? safeDt * 2 : 0) / MIN_PRELOAD_DURATION;
    this.percent = Math.min(this.targetPercent, this.percent + preloadStep);

    // 2) Inicialização da cena e compilação progressiva de shaders (1 por frame)
    if (this.targetPercent >= 1) {
      if (!properties.hasInitialized && !this._hasTriggeredInit) {
        this._hasTriggeredInit = true;
        if (typeof this._initCallback === 'function') {
          this._initCallback();
        }
        this._initQueue = properties.initCallFuncList.splice(
          0,
          properties.initCallFuncList.length
        );
        this._totalInitCount = Math.max(1, this._initQueue.length);
      } else if (properties.initCallFuncList.length > 0) {
        // Caso algum módulo adicione itens tardios à fila durante o init
        const extra = properties.initCallFuncList.splice(0, properties.initCallFuncList.length);
        this._initQueue.push(...extra);
        this._totalInitCount += extra.length;
      }

      if (this._initQueue.length > 0) {
        if (settings.SKIP_ANIMATION) {
          while (this._initQueue.length > 0) {
            this._compileNextItem(this._initQueue.shift());
          }
        } else {
          const now =
            typeof performance !== 'undefined' && typeof performance.now === 'function'
              ? () => performance.now()
              : () => Date.now();
          const t0 = now();
          do {
            this._compileNextItem(this._initQueue.shift());
          } while (this._initQueue.length > 0 && now() - t0 < 6);
        }
      }

      const compiledProgress =
        Math.max(0, this._totalInitCount - this._initQueue.length) / this._totalInitCount;

      const initStep = settings.SKIP_ANIMATION
        ? 1
        : (this.percent >= 1 ? safeDt : 0) / MIN_DURATION_BETWEEN_INIT_AND_START;

      this.initToStartPercent = Math.min(compiledProgress, this.initToStartPercent + initStep);

      if (
        !properties.hasStarted &&
        !this._hasTriggeredStart &&
        this.initToStartPercent >= 1 &&
        this._initQueue.length === 0
      ) {
        this._hasTriggeredStart = true;
        if (typeof this._startCallback === 'function') {
          this._startCallback();
        }
      }
    }

    // Sincroniza com properties.startTime (com fallback seguro se o loop externo atrasar 1 frame)
    let activeStartTime = properties.startTime;
    if (this._hasTriggeredStart || properties.hasStarted) {
      this._postStartFrames++;
      if (activeStartTime <= 0 && this._postStartFrames > 1) {
        this._fallbackStartTime += safeDt;
        activeStartTime = this._fallbackStartTime;
      }
    }

    // 3) Ratios mestres de revelação (t: 0 -> 1) e abertura da máscara (hideRatio: 0 -> 1)
    let t =
      this.initToStartPercent * PERCENT_BETWEEN_INIT_AND_START +
      this.percent * (1 - PERCENT_BETWEEN_INIT_AND_START);
    t = math.fit(t, 0.1, 1.0, 0, 1);

    const hideRatio = settings.SKIP_ANIMATION && (this._hasTriggeredStart || properties.hasStarted)
      ? 1
      : math.fit(activeStartTime, 0, HIDE_DURATION, 0, 1, ease.quartInOut);

    // 4) Renderização Canvas 2D da máscara #060b16 e portal losango a 45°
    this._drawDiamondMask(t, hideRatio);

    // 5) Atualização do contador 0% -> 100% e stagger cirúrgico dos paths/rects SVG
    this._updateDOM(t, hideRatio);

    if (hideRatio >= 1) {
      this.isActive = false;
      if (this.domContainer) {
        this.domContainer.style.display = 'none';
      }
    }
  }

  _drawDiamondMask(t, hideRatio) {
    const ctx = this.ctx;
    const canvas = this.domCanvas;
    if (!ctx || !canvas) return;

    const vw = Math.max(1, properties.viewportWidth || window.innerWidth || 1920);
    const vh = Math.max(1, properties.viewportHeight || window.innerHeight || 1080);
    const dpr = settings.DPR || 1;

    if (canvas.width <= 0 || canvas.height <= 0) {
      canvas.width = Math.max(1, Math.round(vw * dpr));
      canvas.height = Math.max(1, Math.round(vh * dpr));
    }

    const scaleX = canvas.width / vw;
    const scaleY = canvas.height / vh;
    const diag = Math.hypot(vw, vh);

    ctx.save();
    ctx.scale(scaleX, scaleY);
    ctx.clearRect(0, 0, vw, vh);

    // Camada base: Obsidiana Noturna Profunda (#060b16)
    ctx.fillStyle = MASK_OBSIDIAN;
    ctx.fillRect(0, 0, vw, vh);

    // Referencial central rotacionado a 45° para o losango
    ctx.translate(vw * 0.5, vh * 0.5);
    ctx.rotate(Math.PI * 0.25);

    const refWidth = properties.width || vw;
    const idleScale = math.fit(refWidth, 375, 1440, 0.25, 0.1);
    const side =
      diag * (math.fit(t, 0, 1, 0.075, idleScale) + math.fit(hideRatio, 0, 1, 0, 1 - idleScale));
    const half = side * 0.5;

    // Recorte progressivo em losango revelando o WebGL2 por baixo
    if (hideRatio > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(255, 255, 255, ${hideRatio})`;
      ctx.fillRect(-half, -half, side, side);
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }

    // Brilho radial interno sutil prateado/ciano-luar nas bordas do portal
    const glowStrength = t * (1 - hideRatio * 0.4);
    if (glowStrength > 0.001 && side > 1) {
      const radial = ctx.createRadialGradient(0, 0, side / 3, 0, 0, side * 2);
      radial.addColorStop(0, `rgba(${CYAN_RGB}, 0)`);
      radial.addColorStop(0.38, `rgba(${CYAN_RGB}, ${0.14 * glowStrength})`);
      radial.addColorStop(1, `rgba(${LUNAR_RGB}, ${0.46 * glowStrength})`);
      ctx.fillStyle = radial;
      ctx.fillRect(-half, -half, side, side);
    }

    // 4 linhas guias estendidas a 45° com gradiente linear
    const lineAlpha = math.saturate(t * (1 - hideRatio * 0.15));
    if (lineAlpha > 0.001) {
      const ext = 15 * t + 28 * hideRatio;

      const gradV = ctx.createLinearGradient(0, -half - ext, 0, half + ext);
      gradV.addColorStop(0, `rgba(${LUNAR_RGB}, 0)`);
      gradV.addColorStop(0.25, `rgba(${LUNAR_RGB}, ${lineAlpha})`);
      gradV.addColorStop(0.75, `rgba(${LUNAR_RGB}, ${lineAlpha})`);
      gradV.addColorStop(1, `rgba(${LUNAR_RGB}, 0)`);

      ctx.strokeStyle = gradV;
      ctx.lineWidth = 1;

      ctx.beginPath();
      ctx.moveTo(-half, -half - ext);
      ctx.lineTo(-half, half + ext);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(half, -half - ext);
      ctx.lineTo(half, half + ext);
      ctx.stroke();

      const gradH = ctx.createLinearGradient(-half - ext, 0, half + ext, 0);
      gradH.addColorStop(0, `rgba(${LUNAR_RGB}, 0)`);
      gradH.addColorStop(0.25, `rgba(${LUNAR_RGB}, ${lineAlpha})`);
      gradH.addColorStop(0.75, `rgba(${LUNAR_RGB}, ${lineAlpha})`);
      gradH.addColorStop(1, `rgba(${LUNAR_RGB}, 0)`);

      ctx.strokeStyle = gradH;

      ctx.beginPath();
      ctx.moveTo(-half - ext, -half);
      ctx.lineTo(half + ext, -half);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-half - ext, half);
      ctx.lineTo(half + ext, half);
      ctx.stroke();
    }

    ctx.restore();
  }

  _updateDOM(t, hideRatio) {
    if (this.domPercent) {
      this.domPercent.textContent = `${Math.round(t * 100)}%`;
      this.domPercent.style.opacity = String(math.fit(hideRatio, 0, 0.25, 1, 0));
      this.domPercent.style.transform = `translate3d(-50%, ${math.fit(hideRatio, 0, 0.25, 0, 1)}em, 0)`;
    }

    if (this.domLogoContainer) {
      const logoScale = math.fit(t, 0.25, 1.0, 0.45, 0.75);
      this.domLogoContainer.style.transform = `translate(-50%, -50%) scale(${logoScale})`;
      this.domLogoContainer.style.opacity = String(math.fit(hideRatio, 0, 1, 1, 0));
    }

    // Stagger cirúrgico nos <path> (0.0 + 0.05 * i, janela 0.5)
    const pathCount = this.domLogoPaths.length;
    for (let i = 0; i < pathCount; i++) {
      const start = 0.05 * i;
      const end = start + 0.5;
      this.domLogoPaths[i].style.opacity = String(math.fit(t, start, end, 0, 1));
    }

    // Stagger cirúrgico nos <rect> 45° (0.25 + 0.05 * i, janela 0.5)
    const rectCount = this.domLogoLines.length;
    for (let i = 0; i < rectCount; i++) {
      const start = 0.25 + 0.05 * i;
      const end = start + 0.5;
      this.domLogoLines[i].style.opacity = String(math.fit(t, start, end, 0, 1));
    }
  }
}

const preloader = new Preloader();

export { Preloader, preloader };
