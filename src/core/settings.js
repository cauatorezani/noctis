import { HalfFloatType, FloatType } from 'three';

const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || navigator.vendor || '').toLowerCase() : '';
const isIOS = /ipad|iphone|ipod/.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /android/.test(ua);
const isMobile = isIOS || isAndroid || /mobile|tablet/.test(ua);

const queryParams = {};
if (typeof window !== 'undefined' && window.location && window.location.search) {
  const searchParams = new URLSearchParams(window.location.search);
  for (const [key, val] of searchParams.entries()) {
    const lowerKey = key.toLowerCase();
    if (val === '' || val === 'true' || val === '1') {
      queryParams[lowerKey] = true;
    } else if (val === 'false' || val === '0') {
      queryParams[lowerKey] = false;
    } else if (!Number.isNaN(Number(val)) && val.trim() !== '') {
      queryParams[lowerKey] = Number(val);
    } else {
      queryParams[lowerKey] = val;
    }
  }
}

function queryValue(name, fallback) {
  const key = name.toLowerCase();
  return Object.prototype.hasOwnProperty.call(queryParams, key) ? queryParams[key] : fallback;
}

export const browser = {
  ua,
  isIOS,
  isAndroid,
  isMobile,
  isDesktop: !isMobile,
  isSafari: /safari/.test(ua) && !/chrome|chromium|crios|edg/.test(ua),
  isFirefox: /firefox|fxios/.test(ua),
  isChrome: /chrome|chromium|crios/.test(ua) && !/edg/.test(ua),
  isEdge: /edg/.test(ua),
  isOpera: /opr\//.test(ua),
  isIE: /msie|trident/.test(ua),
  isSupportMSAA: !isIOS
};

const defaultDpr = Math.min(
  isMobile ? 1.25 : 1.5,
  typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
);
const defaultMaxPixels = isMobile ? 1280 * 720 : 2240 * 1260;

export const settings = {
  DPR: Math.min(2, Math.max(0.5, Number(queryValue('dpr', defaultDpr)) || defaultDpr)),
  USE_WEBGL2: Boolean(queryValue('webgl2', true)),
  MAX_PIXEL_COUNT: Math.max(320 * 240, Number(queryValue('maxpixels', defaultMaxPixels)) || defaultMaxPixels),
  USE_PIXEL_LIMIT: Boolean(queryValue('pixellimit', true)),
  UP_SCALE: Number(queryValue('upscale', 1)) || 1,
  RENDER_TARGET_FLOAT_TYPE: HalfFloatType,
  DATA_FLOAT_TYPE: FloatType,
  USE_FLOAT_PACKING: false,
  MODEL_PATH: '/models/',
  IMAGE_PATH: '/images/',
  TEXTURE_PATH: '/textures/',
  CROSS_ORIGINS: {},
  IS_DEV: Boolean(queryValue('dev', false)),
  SKIP_ANIMATION: Boolean(queryValue('skip', false)),
  LOOK_DEV_MODE: Boolean(queryValue('lookdev', false)),
  HIDE_UI: Boolean(queryValue('hideui', false)),
  JUMP_SECTION: String(queryValue('section', '')),
  JUMP_OFFSET: Number(queryValue('offset', 0)) || 0,
  isMobile,
  isIOS,
  isAndroid,
  isSupportMSAA: browser.isSupportMSAA,
  queryParams,
  override(overrides = {}) {
    Object.assign(this, overrides);
    return this;
  }
};
