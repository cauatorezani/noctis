import { settings } from '../core/settings.js';
import { properties } from '../core/properties.js';

const RING_BUFFER_SIZE = 120;
const ADAPTIVE_WINDOW_FRAMES = 45;
const ADAPTIVE_MIN_FPS_THRESHOLD = 52;
const ADAPTIVE_RECOVERY_FPS_THRESHOLD = 58;
const ADAPTIVE_RECOVERY_WINDOWS_REQUIRED = 3;
const ADAPTIVE_START_TIME_GATE = 2.0;
const ADAPTIVE_COOLDOWN_FRAMES = 45;
const ADAPTIVE_RECOVERY_COOLDOWN_FRAMES = 90;

const MIN_VALID_FRAME_MS = 0.1;
const MAX_VALID_FRAME_MS = 250.0;
const DROPPED_FRAME_THRESHOLD_MS = 20.0;
const LONG_FRAME_THRESHOLD_MS = 50.0;
const BUDGET_60HZ_MS = 16.67;

const QUALITY_STEPS = new Float32Array([1.0, 1.15, 1.25, 1.4]);

const GLSL_ERROR_PATTERN =
  /\bERROR\b|error\s+C\d+|syntax\s+error|undeclared\s+identifier|no\s+matching\s+overloaded|cannot\s+convert|type\s+mismatch|link\s+failed/i;

function cleanShaderLog(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return '';
  return raw.replace(/\0/g, '').trim();
}

function roundMetric(value, decimals = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function insertionSortFloat32(buffer, count) {
  for (let i = 1; i < count; i++) {
    const current = buffer[i];
    let j = i - 1;
    while (j >= 0 && buffer[j] > current) {
      buffer[j + 1] = buffer[j];
      j--;
    }
    buffer[j + 1] = current;
  }
}

class PerfMonitor {
  constructor() {
    // Pre-allocated typed arrays for zero-allocation hot-loop telemetry
    this._frameTimesMs = new Float32Array(RING_BUFFER_SIZE);
    this._scratchSortMs = new Float32Array(RING_BUFFER_SIZE);

    this._ringIndex = 0;
    this._sampleCount = 0;
    this._ringSumMs = 0;
    this._lastFrameTimeMs = 0;
    this._lastFrameTimestamp = 0;

    this._totalFrames = 0;
    this._droppedFrames = 0;
    this._longFrames = 0;
    this._occludedFrames = 0;

    // Adaptive Quality Guard primitive state (fast 45-frame step-down + hysteresis recovery)
    this.adaptiveEnabled = true;
    this._guardWindowFrames = 0;
    this._guardWindowTimeMs = 0;
    this._guardCooldownFrames = 0;
    this._lastWindowAvgFps = 0;
    this._qualityAdjustments = 0;
    this._lastQualityChangeTime = -1;
    this._recoveryStableWindows = 0;
    this._recoveryRequiredWindows = ADAPTIVE_RECOVERY_WINDOWS_REQUIRED;
    this._lastStepUpTime = -1;
    this._baselineScale = Math.max(1.0, this._ensureValidUpScale());

    // Cached primitive snapshots from WebGLRenderer.info
    this._renderer = null;
    this._boundCanvas = null;
    this._manualFrameReset = false;
    this._lastRenderCalls = 0;
    this._lastTriangles = 0;
    this._lastPoints = 0;
    this._lastLines = 0;
    this._lastRenderFrame = 0;
    this._lastGeometries = 0;
    this._lastTextures = 0;
    this._lastProgramsCount = 0;

    this._isContextLost = false;
    this._contextLostCount = 0;

    this._onQualityChange = null;
    this._hasVisibilityListener = false;

    this._handleVisibilityChange = this._handleVisibilityChange.bind(this);
    this._handleContextLost = this._handleContextLost.bind(this);
    this._handleContextRestored = this._handleContextRestored.bind(this);

    this._ensureValidUpScale();
    this._bindGlobalListeners();
    this._exposeGlobalApi();
  }

  get onQualityChange() {
    return this._onQualityChange;
  }

  set onQualityChange(callback) {
    this._onQualityChange = typeof callback === 'function' ? callback : null;
  }

  setOnQualityChange(callback) {
    this.onQualityChange = callback;
    return this;
  }

  setAdaptiveEnabled(enabled) {
    this.adaptiveEnabled = Boolean(enabled);
    this._guardWindowFrames = 0;
    this._guardWindowTimeMs = 0;
    return this.adaptiveEnabled;
  }

  init(optionsOrRenderer = null, onQualityChangeCallback = null) {
    this._ensureValidUpScale();
    this._bindGlobalListeners();

    if (optionsOrRenderer !== null && typeof optionsOrRenderer === 'object') {
      if (optionsOrRenderer.isWebGLRenderer || optionsOrRenderer.info) {
        this._attachRenderer(optionsOrRenderer);
        if (typeof onQualityChangeCallback === 'function') {
          this._onQualityChange = onQualityChangeCallback;
        }
      } else {
        if (optionsOrRenderer.renderer) {
          this._attachRenderer(optionsOrRenderer.renderer);
        } else if (properties.renderer) {
          this._attachRenderer(properties.renderer);
        }
        if (typeof optionsOrRenderer.onQualityChange === 'function') {
          this._onQualityChange = optionsOrRenderer.onQualityChange;
        }
        if (typeof optionsOrRenderer.adaptiveEnabled === 'boolean') {
          this.adaptiveEnabled = optionsOrRenderer.adaptiveEnabled;
        }
      }
    } else {
      if (typeof optionsOrRenderer === 'function') {
        this._onQualityChange = optionsOrRenderer;
      } else if (typeof onQualityChangeCallback === 'function') {
        this._onQualityChange = onQualityChangeCallback;
      }
      if (properties.renderer) {
        this._attachRenderer(properties.renderer);
      }
    }

    this._exposeGlobalApi();
    return this;
  }

  beginFrame(rendererArg = null) {
    const renderer = rendererArg || this._renderer || properties.renderer;
    if (renderer) {
      if (this._renderer !== renderer) {
        this._attachRenderer(renderer);
      }
      const info = renderer.info;
      if (info) {
        this._manualFrameReset = true;
        if (info.autoReset === true) {
          info.autoReset = false;
        }
        info.reset();
      }
    }
  }

  /**
   * Hot-loop telemetry tick. Strictly zero heap object allocations to prevent V8 GC pauses.
   * @param {number} [deltaTime] Optional frame delta in seconds (or ms if >= 2).
   * @param {import('three').WebGLRenderer} [rendererArg] Optional renderer reference.
   */
  update(deltaTime = 0, rendererArg = null) {
    if (typeof document !== 'undefined' && document.hidden) {
      this._lastFrameTimestamp = 0;
      this._guardWindowFrames = 0;
      this._guardWindowTimeMs = 0;
      return;
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prevTimestamp = this._lastFrameTimestamp;
    this._lastFrameTimestamp = now;

    const wallElapsedMs = prevTimestamp > 0 ? now - prevTimestamp : 0;

    if (wallElapsedMs > MAX_VALID_FRAME_MS) {
      // Chromium window-occlusion 1Hz throttling (~1000ms) or tab/OS resume spike:
      // intercept before deltaTime fallback so clamped 50ms dt never pollutes ring buffer or adaptive guard
      this._occludedFrames++;
      this._guardWindowFrames = 0;
      this._guardWindowTimeMs = 0;
      this._guardCooldownFrames = ADAPTIVE_COOLDOWN_FRAMES;
      this._captureRendererInfo(rendererArg);
      return;
    }

    let frameMs = 0;
    if (wallElapsedMs >= 0.5) {
      frameMs = wallElapsedMs;
    } else if (typeof deltaTime === 'number' && deltaTime > 0) {
      frameMs = deltaTime < 2.0 ? deltaTime * 1000.0 : deltaTime;
    }

    if (frameMs >= MIN_VALID_FRAME_MS && frameMs <= MAX_VALID_FRAME_MS) {
      this._recordFrameSample(frameMs);
      this._evaluateAdaptiveGuard(frameMs);
    }

    this._captureRendererInfo(rendererArg);
  }

  endFrame(deltaTime = 0, rendererArg = null) {
    this.update(deltaTime, rendererArg);
  }

  _recordFrameSample(frameMs) {
    const idx = this._ringIndex;
    const overwrittenMs = this._frameTimesMs[idx];
    this._frameTimesMs[idx] = frameMs;
    this._lastFrameTimeMs = frameMs;

    const nextIdx = idx + 1;
    if (nextIdx >= RING_BUFFER_SIZE) {
      this._ringIndex = 0;
      let exactSum = 0;
      const buf = this._frameTimesMs;
      for (let i = 0; i < RING_BUFFER_SIZE; i++) {
        exactSum += buf[i];
      }
      this._ringSumMs = exactSum;
    } else {
      this._ringIndex = nextIdx;
      this._ringSumMs += frameMs - overwrittenMs;
    }

    if (this._sampleCount < RING_BUFFER_SIZE) {
      this._sampleCount++;
    }

    this._totalFrames++;
    if (frameMs > DROPPED_FRAME_THRESHOLD_MS) {
      this._droppedFrames++;
    }
    if (frameMs > LONG_FRAME_THRESHOLD_MS) {
      this._longFrames++;
    }
  }

  _captureRendererInfo(rendererArg) {
    const renderer = rendererArg || this._renderer || properties.renderer;
    if (!renderer) return;

    if (this._renderer !== renderer) {
      this._attachRenderer(renderer);
    }

    const info = renderer.info;
    if (!info) return;

    // Disable per-pass autoReset so multi-pass FBO pipelines report full-frame draw calls & triangles
    if (info.autoReset === true) {
      info.autoReset = false;
    }

    const renderInfo = info.render;
    if (renderInfo) {
      this._lastRenderCalls = renderInfo.calls;
      this._lastTriangles = renderInfo.triangles;
      this._lastPoints = renderInfo.points;
      this._lastLines = renderInfo.lines;
      this._lastRenderFrame = renderInfo.frame;
    }

    const memoryInfo = info.memory;
    if (memoryInfo) {
      this._lastGeometries = memoryInfo.geometries;
      this._lastTextures = memoryInfo.textures;
    }

    const programs = info.programs;
    this._lastProgramsCount = programs ? programs.length : 0;

    if (!this._manualFrameReset) {
      info.reset();
    } else {
      this._manualFrameReset = false;
    }
  }

  _evaluateAdaptiveGuard(frameMs) {
    if (
      !this.adaptiveEnabled ||
      properties.hasStarted !== true ||
      !(properties.startTime > ADAPTIVE_START_TIME_GATE) ||
      properties.isResizing === true ||
      (typeof document !== 'undefined' && document.hidden)
    ) {
      this._guardWindowFrames = 0;
      this._guardWindowTimeMs = 0;
      return;
    }

    if (this._guardCooldownFrames > 0) {
      this._guardCooldownFrames--;
      return;
    }

    this._guardWindowFrames++;
    this._guardWindowTimeMs += frameMs;

    if (this._guardWindowFrames >= ADAPTIVE_WINDOW_FRAMES) {
      const windowAvgFps =
        this._guardWindowTimeMs > 0
          ? (this._guardWindowFrames * 1000.0) / this._guardWindowTimeMs
          : 60.0;

      this._lastWindowAvgFps = windowAvgFps;
      this._guardWindowFrames = 0;
      this._guardWindowTimeMs = 0;

      if (windowAvgFps < ADAPTIVE_MIN_FPS_THRESHOLD) {
        this._recoveryStableWindows = 0;
        const nowTime = properties.startTime || properties.time || 0;
        if (this._lastStepUpTime >= 0 && nowTime - this._lastStepUpTime < 8.0) {
          // Anti-oscillation backoff if stepping up quickly caused a drop
          this._recoveryRequiredWindows = Math.min(10, this._recoveryRequiredWindows + 2);
        }
        this._stepDownQuality(windowAvgFps);
      } else if (windowAvgFps >= ADAPTIVE_RECOVERY_FPS_THRESHOLD) {
        const currentScale = this._ensureValidUpScale();
        if (currentScale > this._baselineScale + 1e-4) {
          this._recoveryStableWindows++;
          if (this._recoveryStableWindows >= this._recoveryRequiredWindows) {
            this._recoveryStableWindows = 0;
            this._stepUpQuality(windowAvgFps);
          }
        } else {
          this._recoveryStableWindows = 0;
        }
      } else {
        this._recoveryStableWindows = 0;
      }
    }
  }

  _stepDownQuality(measuredAvgFps) {
    const currentScale = this._ensureValidUpScale();
    let nextScale = currentScale;

    for (let i = 0; i < QUALITY_STEPS.length; i++) {
      const candidate = QUALITY_STEPS[i];
      if (candidate > currentScale + 1e-4) {
        nextScale = candidate;
        break;
      }
    }

    if (nextScale <= currentScale + 1e-4) {
      // Already at maximum UP_SCALE budget floor (1.4)
      this._guardCooldownFrames = ADAPTIVE_COOLDOWN_FRAMES;
      return;
    }

    this._applyQualityScale(nextScale, true, measuredAvgFps, ADAPTIVE_COOLDOWN_FRAMES);
  }

  _stepUpQuality(measuredAvgFps) {
    const currentScale = this._ensureValidUpScale();
    let nextScale = this._baselineScale;

    for (let i = QUALITY_STEPS.length - 1; i >= 0; i--) {
      const candidate = QUALITY_STEPS[i];
      if (candidate < currentScale - 1e-4) {
        nextScale = Math.max(this._baselineScale, candidate);
        break;
      }
    }

    if (nextScale >= currentScale - 1e-4) {
      return;
    }

    this._lastStepUpTime = properties.startTime || properties.time || 0;
    this._applyQualityScale(nextScale, true, measuredAvgFps, ADAPTIVE_RECOVERY_COOLDOWN_FRAMES);
  }

  _applyQualityScale(
    targetScale,
    isAutomatic,
    measuredAvgFps = 0,
    cooldownFrames = ADAPTIVE_COOLDOWN_FRAMES
  ) {
    const prevScale = this._ensureValidUpScale();
    const clampedScale = Math.min(3.0, Math.max(0.5, Number(targetScale) || 1.0));
    const roundedScale = roundMetric(clampedScale, 3);

    settings.UP_SCALE = roundedScale;
    this._guardWindowFrames = 0;
    this._guardWindowTimeMs = 0;
    this._recoveryStableWindows = 0;
    this._guardCooldownFrames = cooldownFrames;

    if (!isAutomatic) {
      this._baselineScale = Math.max(1.0, roundedScale);
      this._recoveryRequiredWindows = ADAPTIVE_RECOVERY_WINDOWS_REQUIRED;
    }

    if (Math.abs(roundedScale - prevScale) > 1e-4) {
      if (isAutomatic) {
        this._qualityAdjustments++;
      }
      this._lastQualityChangeTime = properties.startTime || properties.time || 0;

      if (typeof this._onQualityChange === 'function') {
        try {
          this._onQualityChange(roundedScale, prevScale, {
            auto: isAutomatic,
            measuredAvgFps: roundMetric(measuredAvgFps, 2)
          });
        } catch (err) {
          console.error('[NOCTIS PerfMonitor] onQualityChange callback failed:', err);
        }
      } else if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        // Fallback: trigger standard engine resize pipeline on next animation frame
        window.dispatchEvent(new Event('resize'));
      }
    }

    return {
      previousScale: prevScale,
      currentScale: settings.UP_SCALE,
      changed: Math.abs(roundedScale - prevScale) > 1e-4,
      renderWidth: properties.width,
      renderHeight: properties.height
    };
  }

  setQualityScale(scale) {
    if (!Number.isFinite(Number(scale)) || Number(scale) <= 0) {
      return {
        previousScale: this._ensureValidUpScale(),
        currentScale: settings.UP_SCALE,
        changed: false,
        error: 'Invalid scale factor; expected a positive finite number (e.g. 1, 1.25, 1.5).'
      };
    }
    return this._applyQualityScale(Number(scale), false, 0);
  }

  /**
   * Inspects all compiled WebGL2 programs in `renderer.info.programs`,
   * validating `diagnostics` (`runnable`, `programLog`, `vertexShader.log`, `fragmentShader.log`)
   * and raw GL link status to catch silent GLSL issues immediately.
   */
  auditShaders(rendererOverride = null) {
    const renderer = rendererOverride || this._renderer || properties.renderer;
    if (!renderer) {
      return {
        ok: false,
        healthy: false,
        reason: 'WebGLRenderer not initialized',
        isWebGL2: false,
        contextLost: this._isContextLost,
        totalPrograms: 0,
        healthyPrograms: 0,
        errorCount: 0,
        warningCount: 0,
        errors: [],
        warnings: [],
        programs: []
      };
    }

    const gl =
      typeof renderer.getContext === 'function' ? renderer.getContext() : properties.gl;
    const contextLost = Boolean(
      this._isContextLost || (gl && typeof gl.isContextLost === 'function' && gl.isContextLost())
    );
    const isWebGL2 = Boolean(renderer.capabilities && renderer.capabilities.isWebGL2);
    const rawPrograms = Array.isArray(renderer.info?.programs) ? renderer.info.programs : [];

    const errors = [];
    const warnings = [];
    const programSummaries = [];
    let healthyCount = 0;

    for (let i = 0; i < rawPrograms.length; i++) {
      const prog = rawPrograms[i];
      if (!prog) continue;

      const diag = prog.diagnostics || null;
      let runnable = diag && typeof diag.runnable === 'boolean' ? diag.runnable : true;
      let programLog = diag ? cleanShaderLog(diag.programLog) : '';
      const vertexLog = diag && diag.vertexShader ? cleanShaderLog(diag.vertexShader.log) : '';
      const fragmentLog =
        diag && diag.fragmentShader ? cleanShaderLog(diag.fragmentShader.log) : '';

      // Secondary hardware verification when Three.js omits diagnostics
      if (!diag && gl && !contextLost && prog.program) {
        const linked = gl.getProgramParameter(prog.program, gl.LINK_STATUS);
        if (linked === false) {
          runnable = false;
          programLog = cleanShaderLog(gl.getProgramInfoLog(prog.program));
        }
      }

      const hasErrorLog =
        GLSL_ERROR_PATTERN.test(programLog) ||
        GLSL_ERROR_PATTERN.test(vertexLog) ||
        GLSL_ERROR_PATTERN.test(fragmentLog);
      const isFatal = !runnable || hasErrorLog;
      const isWarning =
        !isFatal && (programLog.length > 0 || vertexLog.length > 0 || fragmentLog.length > 0);

      const summary = {
        id: prog.id ?? i,
        name: prog.name || 'CustomShader',
        usedTimes: prog.usedTimes ?? 0,
        runnable,
        status: isFatal ? 'error' : isWarning ? 'warning' : 'ok'
      };
      programSummaries.push(summary);

      if (isFatal) {
        errors.push({
          id: summary.id,
          name: summary.name,
          cacheKey: typeof prog.cacheKey === 'string' ? prog.cacheKey.slice(0, 180) : '',
          runnable,
          programLog,
          vertexLog,
          fragmentLog
        });
      } else if (isWarning) {
        healthyCount++;
        warnings.push({
          id: summary.id,
          name: summary.name,
          runnable,
          programLog,
          vertexLog,
          fragmentLog
        });
      } else {
        healthyCount++;
      }
    }

    const ok = !contextLost && errors.length === 0;
    return {
      ok,
      healthy: ok,
      isWebGL2,
      contextLost,
      checkShaderErrorsEnabled: Boolean(renderer.debug?.checkShaderErrors),
      totalPrograms: rawPrograms.length,
      healthyPrograms: healthyCount,
      errorCount: errors.length,
      warningCount: warnings.length,
      errors,
      warnings,
      programs: programSummaries
    };
  }

  getReport() {
    const renderer = this._renderer || properties.renderer;
    const count = this._sampleCount;

    let avgFrameTimeMs = 0;
    let minFrameTimeMs = 0;
    let maxFrameTimeMs = 0;
    let p50FrameTimeMs = 0;
    let p95FrameTimeMs = 0;
    let p99FrameTimeMs = 0;
    let avgFps = 0;
    let minFps = 0;
    let maxFps = 0;
    let currentFps = 0;

    if (count > 0) {
      let sum = 0;
      for (let i = 0; i < count; i++) {
        const val = this._frameTimesMs[i];
        this._scratchSortMs[i] = val;
        sum += val;
      }

      insertionSortFloat32(this._scratchSortMs, count);

      avgFrameTimeMs = sum / count;
      minFrameTimeMs = this._scratchSortMs[0];
      maxFrameTimeMs = this._scratchSortMs[count - 1];

      const p50Idx = Math.min(count - 1, Math.max(0, Math.ceil(count * 0.5) - 1));
      const p95Idx = Math.min(count - 1, Math.max(0, Math.ceil(count * 0.95) - 1));
      const p99Idx = Math.min(count - 1, Math.max(0, Math.ceil(count * 0.99) - 1));

      p50FrameTimeMs = this._scratchSortMs[p50Idx];
      p95FrameTimeMs = this._scratchSortMs[p95Idx];
      p99FrameTimeMs = this._scratchSortMs[p99Idx];

      avgFps = avgFrameTimeMs > 0 ? 1000.0 / avgFrameTimeMs : 0;
      minFps = maxFrameTimeMs > 0 ? 1000.0 / maxFrameTimeMs : 0;
      maxFps = minFrameTimeMs > 0 ? 1000.0 / minFrameTimeMs : 0;
      currentFps = this._lastFrameTimeMs > 0 ? 1000.0 / this._lastFrameTimeMs : 0;
    }

    let calls = this._lastRenderCalls;
    let triangles = this._lastTriangles;
    let points = this._lastPoints;
    let lines = this._lastLines;
    let renderFrame = this._lastRenderFrame;
    let geometries = this._lastGeometries;
    let textures = this._lastTextures;
    let programsCount = this._lastProgramsCount;

    if (renderer && renderer.info) {
      const info = renderer.info;
      if (this._totalFrames === 0 || (calls === 0 && info.render && info.render.calls > 0)) {
        calls = info.render.calls;
        triangles = info.render.triangles;
        points = info.render.points;
        lines = info.render.lines;
        renderFrame = info.render.frame;
      }
      if (info.memory) {
        geometries = info.memory.geometries;
        textures = info.memory.textures;
      }
      if (Array.isArray(info.programs)) {
        programsCount = info.programs.length;
      }
    }

    const gl =
      renderer && typeof renderer.getContext === 'function'
        ? renderer.getContext()
        : properties.gl;
    const contextLost = Boolean(
      this._isContextLost || (gl && typeof gl.isContextLost === 'function' && gl.isContextLost())
    );

    const upScale = this._ensureValidUpScale();
    const renderWidth = properties.width || 0;
    const renderHeight = properties.height || 0;

    let jsHeapMB = null;
    if (typeof performance !== 'undefined' && performance.memory) {
      const mem = performance.memory;
      jsHeapMB = {
        used: roundMetric(mem.usedJSHeapSize / (1024 * 1024), 2),
        total: roundMetric(mem.totalJSHeapSize / (1024 * 1024), 2),
        limit: roundMetric(mem.jsHeapSizeLimit / (1024 * 1024), 2)
      };
    }

    return {
      // Flat convenience metrics for quick automated assertions
      avgFps: roundMetric(avgFps, 2),
      minFps: roundMetric(minFps, 2),
      maxFps: roundMetric(maxFps, 2),
      currentFps: roundMetric(currentFps, 2),
      avgFrameTimeMs: roundMetric(avgFrameTimeMs, 3),
      p95FrameTimeMs: roundMetric(p95FrameTimeMs, 3),
      upScale,
      sampleCount: count,
      ringBufferCapacity: RING_BUFFER_SIZE,
      totalFrames: this._totalFrames,
      droppedFrames: this._droppedFrames,
      longFrames: this._longFrames,
      occludedFrames: this._occludedFrames,

      // Structured telemetry sections
      fps: {
        avg: roundMetric(avgFps, 2),
        min: roundMetric(minFps, 2),
        max: roundMetric(maxFps, 2),
        current: roundMetric(currentFps, 2),
        lastAdaptiveWindowAvg: roundMetric(this._lastWindowAvgFps, 2)
      },
      frameTimeMs: {
        avg: roundMetric(avgFrameTimeMs, 3),
        min: roundMetric(minFrameTimeMs, 3),
        max: roundMetric(maxFrameTimeMs, 3),
        p50: roundMetric(p50FrameTimeMs, 3),
        p95: roundMetric(p95FrameTimeMs, 3),
        p99: roundMetric(p99FrameTimeMs, 3),
        last: roundMetric(this._lastFrameTimeMs, 3),
        budget60HzMs: BUDGET_60HZ_MS,
        within60HzBudget: count > 0 ? avgFrameTimeMs <= 16.8 : true
      },
      webgl: {
        isWebGL2: Boolean(renderer?.capabilities?.isWebGL2),
        contextLost,
        contextLostCount: this._contextLostCount,
        precision: renderer?.capabilities?.precision || 'highp',
        maxTextureSize: renderer?.capabilities?.maxTextureSize || 0,
        render: {
          frame: renderFrame,
          calls,
          triangles,
          points,
          lines
        },
        memory: {
          geometries,
          textures
        },
        programs: programsCount
      },
      quality: {
        upScale,
        baselineScale: this._baselineScale,
        dpr: settings.DPR,
        adaptiveEnabled: this.adaptiveEnabled,
        minFpsThreshold: ADAPTIVE_MIN_FPS_THRESHOLD,
        recoveryFpsThreshold: ADAPTIVE_RECOVERY_FPS_THRESHOLD,
        windowFrames: ADAPTIVE_WINDOW_FRAMES,
        qualityAdjustments: this._qualityAdjustments,
        lastQualityChangeTime: roundMetric(
          this._lastQualityChangeTime >= 0 ? this._lastQualityChangeTime : 0,
          3
        ),
        viewportWidth: properties.viewportWidth || 0,
        viewportHeight: properties.viewportHeight || 0,
        renderWidth,
        renderHeight,
        pixelCount: renderWidth * renderHeight,
        maxPixelCount: settings.MAX_PIXEL_COUNT
      },
      lifecycle: {
        hasInitialized: Boolean(properties.hasInitialized),
        hasStarted: Boolean(properties.hasStarted),
        startTime: roundMetric(properties.startTime || 0, 3),
        time: roundMetric(properties.time || 0, 3),
        hidden: typeof document !== 'undefined' ? Boolean(document.hidden) : false,
        occludedFrames: this._occludedFrames
      },
      jsHeapMB
    };
  }

  reset() {
    this._frameTimesMs.fill(0);
    this._scratchSortMs.fill(0);
    this._ringIndex = 0;
    this._sampleCount = 0;
    this._ringSumMs = 0;
    this._lastFrameTimeMs = 0;
    this._lastFrameTimestamp = 0;

    this._totalFrames = 0;
    this._droppedFrames = 0;
    this._longFrames = 0;
    this._occludedFrames = 0;

    this._guardWindowFrames = 0;
    this._guardWindowTimeMs = 0;
    this._guardCooldownFrames = 0;
    this._lastWindowAvgFps = 0;
    this._recoveryStableWindows = 0;
    this._recoveryRequiredWindows = ADAPTIVE_RECOVERY_WINDOWS_REQUIRED;
    this._lastStepUpTime = -1;

    return {
      ok: true,
      upScale: this._ensureValidUpScale(),
      sampleCount: 0,
      occludedFrames: 0
    };
  }

  dispose() {
    if (this._hasVisibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._handleVisibilityChange);
      this._hasVisibilityListener = false;
    }
    this._detachCanvasListeners();
    this._renderer = null;
    this._onQualityChange = null;
  }

  _ensureValidUpScale() {
    if (
      typeof settings.UP_SCALE !== 'number' ||
      !Number.isFinite(settings.UP_SCALE) ||
      settings.UP_SCALE <= 0
    ) {
      settings.UP_SCALE = 1.0;
    }
    return settings.UP_SCALE;
  }

  _attachRenderer(renderer) {
    if (!renderer || this._renderer === renderer) return;
    this._renderer = renderer;

    const canvas = renderer.domElement || properties.canvas;
    if (canvas && canvas !== this._boundCanvas && typeof canvas.addEventListener === 'function') {
      this._detachCanvasListeners();
      this._boundCanvas = canvas;
      canvas.addEventListener('webglcontextlost', this._handleContextLost, false);
      canvas.addEventListener('webglcontextrestored', this._handleContextRestored, false);
    }
  }

  _detachCanvasListeners() {
    if (this._boundCanvas && typeof this._boundCanvas.removeEventListener === 'function') {
      this._boundCanvas.removeEventListener('webglcontextlost', this._handleContextLost, false);
      this._boundCanvas.removeEventListener(
        'webglcontextrestored',
        this._handleContextRestored,
        false
      );
    }
    this._boundCanvas = null;
  }

  _bindGlobalListeners() {
    if (
      !this._hasVisibilityListener &&
      typeof document !== 'undefined' &&
      typeof document.addEventListener === 'function'
    ) {
      document.addEventListener('visibilitychange', this._handleVisibilityChange, false);
      this._hasVisibilityListener = true;
    }
  }

  _handleVisibilityChange() {
    this._lastFrameTimestamp = 0;
    this._guardWindowFrames = 0;
    this._guardWindowTimeMs = 0;
    this._guardCooldownFrames = ADAPTIVE_COOLDOWN_FRAMES;
  }

  _handleContextLost() {
    this._isContextLost = true;
    this._contextLostCount++;
  }

  _handleContextRestored() {
    this._isContextLost = false;
    this._guardWindowFrames = 0;
    this._guardWindowTimeMs = 0;
    this._guardCooldownFrames = ADAPTIVE_COOLDOWN_FRAMES;
  }

  _exposeGlobalApi() {
    if (typeof window === 'undefined') return;
    window.__NOCTIS_PERF__ = {
      getReport: () => this.getReport(),
      auditShaders: (renderer) => this.auditShaders(renderer),
      setQualityScale: (scale) => this.setQualityScale(scale),
      reset: () => this.reset(),
      setAdaptiveEnabled: (enabled) => this.setAdaptiveEnabled(enabled),
      monitor: this
    };
  }
}

export const perfMonitor = new PerfMonitor();
