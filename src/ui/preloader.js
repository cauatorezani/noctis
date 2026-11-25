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
const SHADER_COMPILE_BUDGET_MS = 6;

const getNow =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now();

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
    this._initQueueIdx = 0;
    this._totalInitCount = 1;
    this._hasTriggeredInit = false;
    this._hasTriggeredStart = false;
    this._fallbackStartTime = 0;
    this._postStartFrames = 0;

    // Dirty-checking caches para evitar trabalho redundante em Canvas 2D e DOM
    this._lastCanvasW = 0;
    this._lastCanvasH = 0;
    this._lastVw = 0;
    this._lastVh = 0;
    this._cachedDiag = 0;
    this._lastDrawT = -1;
    this._lastDrawHide = -1;
    this._lastDrawRefW = -1;

    this._lastPctInt = -1;
    this._lastPercentOpacity = -1;
    this._lastPercentTy = -1;
    this._lastLogoScale = -1;
    this._lastLogoOpacity = -1;
    this._lastPathOpacities = [];
    this._lastLineOpacities = [];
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
        this._lastPathOpacities = new Float32Array(this.domLogoPaths.length).fill(-1);
        this._lastLineOpacities = new Float32Array(this.domLogoLines.length).fill(-1);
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
    this._initQueue.length = 0;
    this._initQueueIdx = 0;
    this._lastDrawT = -1;
    this._lastDrawHide = -1;
    this._lastPctInt = -1;
    this._lastPercentOpacity = -1;
    this._lastPercentTy = -1;
    this._lastLogoScale = -1;
    this._lastLogoOpacity = -1;
    if (this._lastPathOpacities.length) this._lastPathOpacities.fill(-1);
    if (this._lastLineOpacities.length) this._lastLineOpacities.fill(-1);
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
    const dpr = Math.min(settings.DPR || 1, 2);
    const cw = Math.max(1, Math.round(width * dpr));
    const ch = Math.max(1, Math.round(height * dpr));
    if (cw !== this._lastCanvasW || ch !== this._lastCanvasH) {
      this.domCanvas.width = cw;
      this.domCanvas.height = ch;
      this._lastCanvasW = cw;
      this._lastCanvasH = ch;
      this._lastDrawT = -1;
    }
    this._lastVw = Math.max(1, width);
    this._lastVh = Math.max(1, height);
    this._cachedDiag = Math.hypot(this._lastVw, this._lastVh);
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

    // 2) Inicialização da cena e compilação progressiva de shaders respeitando orçamento de frame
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
        this._initQueueIdx = 0;
        this._totalInitCount = Math.max(1, this._initQueue.length);
      } else if (properties.initCallFuncList.length > 0) {
        // Caso algum módulo adicione itens tardios à fila durante o init
        const extra = properties.initCallFuncList.splice(0, properties.initCallFuncList.length);
        for (let i = 0; i < extra.length; i++) {
          this._initQueue.push(extra[i]);
        }
        this._totalInitCount += extra.length;
      }

      const remainingBefore = this._initQueue.length - this._initQueueIdx;
      if (remainingBefore > 0) {
        if (settings.SKIP_ANIMATION) {
          while (this._initQueueIdx < this._initQueue.length) {
            const item = this._initQueue[this._initQueueIdx];
            this._initQueue[this._initQueueIdx++] = null;
            this._compileNextItem(item);
          }
        } else {
          const t0 = getNow();
          do {
            const item = this._initQueue[this._initQueueIdx];
            this._initQueue[this._initQueueIdx++] = null;
            this._compileNextItem(item);
          } while (
            this._initQueueIdx < this._initQueue.length &&
            getNow() - t0 < SHADER_COMPILE_BUDGET_MS
          );
        }
        if (this._initQueueIdx >= this._initQueue.length) {
          this._initQueue.length = 0;
          this._initQueueIdx = 0;
        }
      }

      const remainingAfter = this._initQueue.length - this._initQueueIdx;
      const compiledProgress =
        Math.max(0, this._totalInitCount - remainingAfter) / this._totalInitCount;

      const initStep = settings.SKIP_ANIMATION
        ? 1
        : (this.percent >= 1 ? safeDt : 0) / MIN_DURATION_BETWEEN_INIT_AND_START;

      this.initToStartPercent = Math.min(compiledProgress, this.initToStartPercent + initStep);

      if (
        !properties.hasStarted &&
        !this._hasTriggeredStart &&
        this.initToStartPercent >= 1 &&
        remainingAfter === 0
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
    if (hideRatio >= 1) return;

    const vw = Math.max(1, properties.viewportWidth || window.innerWidth || 1920);
    const vh = Math.max(1, properties.viewportHeight || window.innerHeight || 1080);
    const refWidth = properties.width || vw;

    if (canvas.width <= 0 || canvas.height <= 0 || vw !== this._lastVw || vh !== this._lastVh) {
      const dpr = Math.min(settings.DPR || 1, 2);
      const cw = Math.max(1, Math.round(vw * dpr));
      const ch = Math.max(1, Math.round(vh * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        this._lastCanvasW = cw;
        this._lastCanvasH = ch;
      }
      this._lastVw = vw;
      this._lastVh = vh;
      this._cachedDiag = Math.hypot(vw, vh);
      this._lastDrawT = -1;
    }

    // Dirty-check: pula redraw completo quando o estado visual nao mudou
    if (
      Math.abs(t - this._lastDrawT) < 1e-4 &&
      Math.abs(hideRatio - this._lastDrawHide) < 1e-4 &&
      refWidth === this._lastDrawRefW
    ) {
      return;
    }
    this._lastDrawT = t;
    this._lastDrawHide = hideRatio;
    this._lastDrawRefW = refWidth;

    const scaleX = canvas.width / vw;
    const scaleY = canvas.height / vh;
    const diag = this._cachedDiag || Math.hypot(vw, vh);

    // Reseta transform sem push/pop da stack e preenche base opaca diretamente (sem clearRect redundante)
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = MASK_OBSIDIAN;
    ctx.fillRect(0, 0, vw, vh);

    // Referencial central rotacionado a 45° para o losango
    const cos45 = 0.7071067811865476;
    ctx.setTransform(
      scaleX * cos45,
      scaleY * cos45,
      -scaleX * cos45,
      scaleY * cos45,
      scaleX * vw * 0.5,
      scaleY * vh * 0.5
    );

    const idleScale = math.fit(refWidth, 375, 1440, 0.25, 0.1);
    const side =
      diag * (math.fit(t, 0, 1, 0.075, idleScale) + math.fit(hideRatio, 0, 1, 0, 1 - idleScale));
    const half = side * 0.5;

    // Recorte progressivo em losango revelando o WebGL2 por baixo
    if (hideRatio > 0) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(255, 255, 255, ${hideRatio})`;
      ctx.fillRect(-half, -half, side, side);
      ctx.globalCompositeOperation = 'source-over';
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

    // 4 linhas guias estendidas a 45° agrupadas em 2 paths (vertical + horizontal)
    const lineAlpha = math.saturate(t * (1 - hideRatio * 0.15));
    if (lineAlpha > 0.001) {
      const ext = 15 * t + 28 * hideRatio;
      const span = half + ext;
      const stopClear = `rgba(${LUNAR_RGB}, 0)`;
      const stopSolid = `rgba(${LUNAR_RGB}, ${lineAlpha})`;

      ctx.lineWidth = 1;

      const gradV = ctx.createLinearGradient(0, -span, 0, span);
      gradV.addColorStop(0, stopClear);
      gradV.addColorStop(0.25, stopSolid);
      gradV.addColorStop(0.75, stopSolid);
      gradV.addColorStop(1, stopClear);

      ctx.strokeStyle = gradV;
      ctx.beginPath();
      ctx.moveTo(-half, -span);
      ctx.lineTo(-half, span);
      ctx.moveTo(half, -span);
      ctx.lineTo(half, span);
      ctx.stroke();

      const gradH = ctx.createLinearGradient(-span, 0, span, 0);
      gradH.addColorStop(0, stopClear);
      gradH.addColorStop(0.25, stopSolid);
      gradH.addColorStop(0.75, stopSolid);
      gradH.addColorStop(1, stopClear);

      ctx.strokeStyle = gradH;
      ctx.beginPath();
      ctx.moveTo(-span, -half);
      ctx.lineTo(span, -half);
      ctx.moveTo(-span, half);
      ctx.lineTo(span, half);
      ctx.stroke();
    }
  }

  _updateDOM(t, hideRatio) {
    if (this.domPercent) {
      const pctInt = Math.round(t * 100);
      if (pctInt !== this._lastPctInt) {
        this._lastPctInt = pctInt;
        this.domPercent.textContent = `${pctInt}%`;
      }
      const pOpacity = Math.round(math.fit(hideRatio, 0, 0.25, 1, 0) * 1000) / 1000;
      if (pOpacity !== this._lastPercentOpacity) {
        this._lastPercentOpacity = pOpacity;
        this.domPercent.style.opacity = String(pOpacity);
      }
      const pTy = Math.round(math.fit(hideRatio, 0, 0.25, 0, 1) * 1000) / 1000;
      if (pTy !== this._lastPercentTy) {
        this._lastPercentTy = pTy;
        this.domPercent.style.transform = `translate3d(-50%, ${pTy}em, 0)`;
      }
    }

    if (this.domLogoContainer) {
      const logoScale = Math.round(math.fit(t, 0.25, 1.0, 0.45, 0.75) * 10000) / 10000;
      if (logoScale !== this._lastLogoScale) {
        this._lastLogoScale = logoScale;
        this.domLogoContainer.style.transform = `translate(-50%, -50%) scale(${logoScale})`;
      }
      const logoOpacity = Math.round(math.fit(hideRatio, 0, 1, 1, 0) * 1000) / 1000;
      if (logoOpacity !== this._lastLogoOpacity) {
        this._lastLogoOpacity = logoOpacity;
        this.domLogoContainer.style.opacity = String(logoOpacity);
      }
    }

    // Stagger cirúrgico nos <path> (0.0 + 0.05 * i, janela 0.5) com dirty-check
    const pathCount = this.domLogoPaths.length;
    for (let i = 0; i < pathCount; i++) {
      const start = 0.05 * i;
      const op = Math.round(math.fit(t, start, start + 0.5, 0, 1) * 1000) / 1000;
      if (op !== this._lastPathOpacities[i]) {
        this._lastPathOpacities[i] = op;
        this.domLogoPaths[i].style.opacity = String(op);
      }
    }

    // Stagger cirúrgico nos <rect> 45° (0.25 + 0.05 * i, janela 0.5) com dirty-check
    const rectCount = this.domLogoLines.length;
    for (let i = 0; i < rectCount; i++) {
      const start = 0.25 + 0.05 * i;
      const op = Math.round(math.fit(t, start, start + 0.5, 0, 1) * 1000) / 1000;
      if (op !== this._lastLineOpacities[i]) {
        this._lastLineOpacities[i] = op;
        this.domLogoLines[i].style.opacity = String(op);
      }
    }
  }
}

const preloader = new Preloader();

export { Preloader, preloader };
