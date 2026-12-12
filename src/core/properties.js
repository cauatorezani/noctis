import { Color, Vector2, Vector3 } from 'three';

class Signal {
  constructor() {
    this._listeners = [];
  }

  add(fn, ctx = null) {
    if (typeof fn !== 'function') return fn;
    this._listeners.push({ fn, ctx, once: false });
    return fn;
  }

  addOnce(fn, ctx = null) {
    if (typeof fn !== 'function') return fn;
    this._listeners.push({ fn, ctx, once: true });
    return fn;
  }

  remove(fn) {
    this._listeners = this._listeners.filter((entry) => entry.fn !== fn);
  }

  removeAll() {
    this._listeners.length = 0;
  }

  dispatch(...args) {
    if (!this._listeners.length) return;
    const snapshot = this._listeners.slice();
    for (let i = 0; i < snapshot.length; i++) {
      const entry = snapshot[i];
      if (entry.once) {
        this.remove(entry.fn);
      }
      entry.fn.apply(entry.ctx, args);
    }
  }
}

class ProceduralLoader {
  constructor() {
    this.items = [];
    this.ITEM_CLASSES = {};
    this.crossOrigins = {};
    this.isLoaded = false;
  }

  register(ItemClass) {
    if (ItemClass && ItemClass.type) {
      this.ITEM_CLASSES[ItemClass.type] = ItemClass;
    }
  }

  setCrossOrigin(host, value) {
    this.crossOrigins[host] = value;
  }

  add(url, opts = {}) {
    const weight = Number.isFinite(opts.weight) && opts.weight > 0 ? opts.weight : 1;
    const item = {
      url,
      opts,
      weight,
      progress: 0,
      content: opts.content || null,
      isLoaded: false
    };
    this.items.push(item);
    return item;
  }

  start(onProgress) {
    if (this.items.length === 0) {
      this.isLoaded = true;
      if (typeof onProgress === 'function') {
        onProgress(1);
      }
      return;
    }

    const total = this.items.length;
    let totalWeight = 0;
    for (let i = 0; i < total; i++) {
      this.items[i].progress = this.items[i].isLoaded ? 1 : 0;
      totalWeight += this.items[i].weight;
    }
    const invTotalWeight = 1 / (totalWeight || 1);

    let completed = 0;
    let lastEmitted = -1;

    const emitProgress = (force = false) => {
      if (typeof onProgress !== 'function') return;
      let weightedSum = 0;
      for (let i = 0; i < total; i++) {
        weightedSum += this.items[i].weight * this.items[i].progress;
      }
      const ratio = completed >= total ? 1 : Math.min(1, Math.max(0, weightedSum * invTotalWeight));
      if (force || ratio >= 1 || ratio - lastEmitted >= 0.002) {
        lastEmitted = ratio;
        onProgress(ratio);
      }
    };

    for (let i = 0; i < total; i++) {
      const item = this.items[i];

      const onSubProgress = (subRatio) => {
        if (item.isLoaded) return;
        const clamped = Number.isFinite(subRatio)
          ? (subRatio < 0 ? 0 : subRatio > 0.995 ? 0.995 : subRatio)
          : 0;
        if (clamped > item.progress) {
          item.progress = clamped;
          emitProgress(false);
        }
      };

      const onDone = (res) => {
        if (item.isLoaded) return;
        item.content = res;
        item.isLoaded = true;
        item.progress = 1;
        completed++;
        if (typeof item.opts.onLoad === 'function') {
          item.opts.onLoad(res);
        }
        if (completed >= total) {
          this.isLoaded = true;
          emitProgress(true);
        } else {
          emitProgress(false);
        }
      };

      if (typeof item.opts.loadFunc === 'function') {
        item.opts.loadFunc(item.url, onDone, onSubProgress);
      } else {
        onDone(item.content);
      }
    }
  }
}

const initialWidth = typeof window !== 'undefined' ? window.innerWidth : 1920;
const initialHeight = typeof window !== 'undefined' ? window.innerHeight : 1080;

class Properties {
  constructor() {
    this.win = typeof window !== 'undefined' ? window : null;
    this.isSecureConnection = typeof window !== 'undefined' && window.location?.protocol === 'https:';
    this.isResizing = false;

    this.loader = new ProceduralLoader();
    this.percent = 0;
    this.easedPercent = 0;

    this._isSupportedDevice = true;
    this._isSupportedBrowser = true;
    this._isSupportedWebGL = true;
    this._isSupportedMobileOrientation = true;
    this._isSupported = true;
    this.isSupported = true;

    this.canvas = null;
    this.gl = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.postprocessing = null;

    this.viewportWidth = initialWidth;
    this.viewportHeight = initialHeight;
    this.width = initialWidth;
    this.height = initialHeight;

    this.resolution = new Vector2(initialWidth, initialHeight);
    this.viewportResolution = new Vector2(initialWidth, initialHeight);
    this.cameraDirection = new Vector3(0, 0, -1);

    this.bgColorHex = '#060b16';
    this.bgColor = new Color(this.bgColorHex);
    this.opacity = 1;
    this.debugAlpha = false;
    this.skipProfileUpdate = false;

    this.time = 0;
    this.deltaTime = 0.016;
    this.startTime = 0;
    this.timestamp = 0;
    this.hasInitialized = false;
    this.hasStarted = false;
    this.isMobileLayout = initialWidth < 992;

    this.webglOpts = {
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
      xrCompatible: false
    };

    this.cameraLookX = 0;
    this.cameraLookY = 0;
    this.cameraDistance = 5;
    this.cameraLookStrength = 0.01;
    this.cameraLookEaseDamp = 0.08;
    this.cameraShakePositionStrength = 0.15;
    this.cameraShakePositionSpeed = 0.35;
    this.cameraShakeRotationStrength = 0.0015;
    this.cameraShakeRotationSpeed = 0.3;

    this.initCallFuncList = [];

    this.sharedUniforms = {
      u_cameraDirection: { value: this.cameraDirection },
      u_time: { value: 0 },
      u_deltaTime: { value: 0.016 },
      u_resolution: { value: this.resolution },
      u_viewportResolution: { value: this.viewportResolution },
      u_bgColor: { value: this.bgColor }
    };

    this.exporterSignal = new Signal();
    this.onFirstClicked = new Signal();
  }
}

export { Signal };
export const properties = new Properties();
