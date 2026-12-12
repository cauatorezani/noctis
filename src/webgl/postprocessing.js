import {
  Color,
  DepthStencilFormat,
  DepthTexture,
  HalfFloatType,
  Matrix4,
  NearestFilter,
  NoBlending,
  Object3D,
  Quaternion,
  UnsignedInt248Type,
  UnsignedIntType,
  Vector2,
  Vector3
} from 'three';
import { browser, settings } from '../core/settings.js';
import { properties, Signal } from '../core/properties.js';
import { math, ease } from '../core/math.js';
import { fboHelper, blueNoise, blur } from '../core/fboHelper.js';
import { screenPaint } from '../core/screenPaint.js';
import { cameraControls } from '../scroll/cameraControls.js';
import { scene1, scene1Title } from './scene1.js';
import { scene2 } from './scene2.js';
import { scene3 } from './scene3.js';
import { heroMountain } from './heroMountain.js';

// ============================================================================
// PostEffect Base Class & Nocturnal PostProfile
// ============================================================================
class PostEffect {
  constructor() {
    this.enabled = true;
    this.renderOrder = 0;
    this.material = null;
  }

  init(_opts) {}

  dispose() {}

  needsRender() {
    return true;
  }

  render(postproc, toScreen = false) {
    if (!this.material) return;
    if (this.material.uniforms && this.material.uniforms.u_texture) {
      this.material.uniforms.u_texture.value = postproc.fromTexture;
    }
    fboHelper.render(this.material, toScreen ? null : postproc.toRenderTarget, !toScreen);
    postproc.swap();
  }
}

const PROFILE_NUMERIC_KEYS = [
  'smaaThreshold',
  'bokehAmount',
  'bokehFNumber',
  'bokehFocusDistance',
  'bokehFocalLength',
  'bokehKFilmHeight',
  'bloomAmount',
  'bloomRadius',
  'bloomThreshold',
  'bloomSmoothWidth',
  'bloomLumaStrength',
  'bloomSelectiveStrength',
  'bloomSaturation',
  'haloWidth',
  'haloRGBShift',
  'haloStrength',
  'haloMaskInner',
  'haloMaskOuter',
  'radialBlurAmount',
  'radialBlurCenterX',
  'radialBlurCenterY',
  'radialBlurFromRadius',
  'radialBlurFromStrength',
  'radialBlurToRadius',
  'radialBlurToStrength',
  'screenPaintDistortionAmount',
  'screenPaintDistortionRGBShift',
  'screenPaintDistortionMultiplier',
  'screenPaintDistortionColorMultiplier',
  'cameraMotionBlurAmount',
  'vignetteFrom',
  'vignetteTo',
  'saturation',
  'contrast',
  'brightness',
  'tintOpacity',
  'blurRatio',
  'upscalerSharpness'
];

const PROFILE_COLOR_KEYS = [
  'haloLeftColorHex',
  'haloMidColorHex',
  'haloRightColorHex',
  'vignetteColorHex',
  'tintColorHex'
];

const _blendColorA = new Color();
const _blendColorB = new Color();

class PostProfile {
  constructor() {
    this.smaaThreshold = 0.5;

    // Bokeh DoF
    this.bokehAmount = 1;
    this.bokehFNumber = 3;
    this.bokehFocusDistance = 800;
    this.bokehFocalLength = 16;
    this.bokehKFilmHeight = 25;

    // Selective + Luma Bloom & Nocturnal Chromatic Halo
    this.bloomAmount = 1.05;
    this.bloomRadius = 0.08969;
    this.bloomThreshold = 0.58;
    this.bloomSmoothWidth = 0.42;
    this.bloomLumaStrength = 0.22;
    this.bloomSelectiveStrength = 0.54;
    this.bloomSaturation = 0.80744;

    this.haloWidth = 0.8;
    this.haloRGBShift = 0.03;
    this.haloLeftColorHex = '#38bdf8';
    this.haloMidColorHex = '#818cf8';
    this.haloRightColorHex = '#c084fc';
    this.haloStrength = 0.15;
    this.haloMaskInner = 0.3;
    this.haloMaskOuter = 0.5;

    // Radial Blur
    this.radialBlurAmount = 0;
    this.radialBlurCenterX = 0;
    this.radialBlurCenterY = 0;
    this.radialBlurFromRadius = 1;
    this.radialBlurFromStrength = 0;
    this.radialBlurToRadius = 2;
    this.radialBlurToStrength = 2;

    // ScreenPaint Fluid Distortion
    this.screenPaintDistortionAmount = 0;
    this.screenPaintDistortionRGBShift = 1;
    this.screenPaintDistortionMultiplier = 1.25;
    this.screenPaintDistortionColorMultiplier = 1;

    // Camera Depth Reprojection Motion Blur
    this.cameraMotionBlurAmount = 0.35;

    // Nocturnal Color Grading & Vignette
    this.vignetteFrom = 0.54278;
    this.vignetteTo = 1.6;
    this.vignetteColorHex = '#03060e';
    this.saturation = 1.04;
    this.contrast = 0.04;
    this.brightness = 1.0;
    this.tintColorHex = '#1a2f5c';
    this.tintOpacity = 0.07;
    this.blurRatio = 0;

    // FSR Upscaler (AMD RCAS: 0.45 yields crisp, artifact-free edge reconstruction)
    this.upscalerSharpness = 0.45;
  }

  copy(source) {
    return this.blend(source, 1);
  }

  blend(target, ratio = 1) {
    if (!target || ratio <= 0) return this;
    if (ratio >= 1) {
      for (let i = 0; i < PROFILE_NUMERIC_KEYS.length; i++) {
        const k = PROFILE_NUMERIC_KEYS[i];
        if (target[k] !== undefined) this[k] = target[k];
      }
      for (let i = 0; i < PROFILE_COLOR_KEYS.length; i++) {
        const k = PROFILE_COLOR_KEYS[i];
        if (target[k] !== undefined) this[k] = target[k];
      }
      return this;
    }

    for (let i = 0; i < PROFILE_NUMERIC_KEYS.length; i++) {
      const k = PROFILE_NUMERIC_KEYS[i];
      if (target[k] !== undefined) {
        this[k] = math.mix(this[k], target[k], ratio);
      }
    }
    for (let i = 0; i < PROFILE_COLOR_KEYS.length; i++) {
      const k = PROFILE_COLOR_KEYS[i];
      if (target[k] !== undefined && this[k] !== target[k]) {
        _blendColorA.setStyle(this[k]);
        _blendColorB.setStyle(target[k]);
        _blendColorA.lerp(_blendColorB, ratio);
        this[k] = `#${_blendColorA.getHexString()}`;
      }
    }
    return this;
  }
}

// ============================================================================
// 1. Bokeh — Circle-of-Confusion & Multi-Ring Disc Depth of Field
// ============================================================================
const BOKEH_COC_FRAG = `
uniform sampler2D u_texture;
uniform sampler2D u_depthTexture;
uniform vec2 u_texelSize;
uniform float u_focusDistance;
uniform float u_lensCoeff;
uniform float u_maxCoC;
uniform float u_rcpMaxCoC;
uniform float u_cameraNear;
uniform float u_cameraFar;
varying vec2 v_uv;

float max3(vec3 xyz) {
  return max(xyz.x, max(xyz.y, xyz.z));
}

#ifndef USE_FLOAT
uniform float u_hashNoise;
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
#endif

float getViewZ(vec2 uv) {
  float depth = texture2D(u_depthTexture, uv).r * 2.0 - 1.0;
  float denom = max(u_cameraFar + u_cameraNear - depth * (u_cameraFar - u_cameraNear), 1e-4);
  return (2.0 * u_cameraNear * u_cameraFar) / denom;
}

void main() {
  vec3 duv = u_texelSize.xyx * vec3(0.5, 0.5, -0.5);
  vec3 c0 = texture2D(u_texture, v_uv - duv.xy).rgb;
  vec3 c1 = texture2D(u_texture, v_uv - duv.zy).rgb;
  vec3 c2 = texture2D(u_texture, v_uv + duv.zy).rgb;
  vec3 c3 = texture2D(u_texture, v_uv + duv.xy).rgb;

  float d0 = getViewZ(v_uv - duv.xy);
  float d1 = getViewZ(v_uv - duv.zy);
  float d2 = getViewZ(v_uv + duv.zy);
  float d3 = getViewZ(v_uv + duv.xy);
  vec4 depths = max(vec4(d0, d1, d2, d3), vec4(1e-3));

  vec4 cocs = (depths - u_focusDistance) * u_lensCoeff / depths;
  cocs = clamp(cocs, -u_maxCoC, u_maxCoC);

  vec4 weights = clamp(abs(cocs) * u_rcpMaxCoC, vec4(0.0), vec4(1.0));
  weights.x *= 1.0 / (max3(c0) + 1.0);
  weights.y *= 1.0 / (max3(c1) + 1.0);
  weights.z *= 1.0 / (max3(c2) + 1.0);
  weights.w *= 1.0 / (max3(c3) + 1.0);

  float wSum = dot(weights, vec4(1.0));
  vec3 avg = wSum > 1e-5
    ? (c0 * weights.x + c1 * weights.y + c2 * weights.z + c3 * weights.w) / wSum
    : (c0 + c1 + c2 + c3) * 0.25;

  float coc = dot(cocs, vec4(0.25));
  avg *= smoothstep(0.0, u_texelSize.y * 2.0, abs(coc));
  gl_FragColor = vec4(avg, coc);

  #ifndef USE_FLOAT
  gl_FragColor = sign(gl_FragColor) * sqrt(abs(gl_FragColor));
  gl_FragColor = gl_FragColor * 0.5 + 0.5 + hash13(vec3(gl_FragCoord.xy, u_hashNoise)) / 255.0;
  #endif
}
`;

const BOKEH_SIM_FRAG = `
uniform sampler2D u_cocTexture;
uniform vec2 u_cocTexelSize;
uniform float u_rcpAspect;
uniform float u_maxCoC;
varying vec2 v_uv;

vec4 fetchCoC(vec2 uv) {
  vec4 s = texture2D(u_cocTexture, uv);
  #ifndef USE_FLOAT
  s = s * 2.0 - 1.0;
  s = sign(s) * s * s;
  #endif
  return s;
}

void accumSample(
  vec4 samp,
  float centerCoC,
  float dist,
  float invMargin,
  float texelY,
  inout vec4 bgAcc,
  inout vec4 fgAcc
) {
  float bgCoC = max(min(centerCoC, samp.a), 0.0);
  float bgWeight = clamp((bgCoC - dist) * invMargin + 1.0, 0.0, 1.0);
  float fgWeight = clamp((-samp.a - dist) * invMargin + 1.0, 0.0, 1.0);
  fgWeight *= step(texelY, -samp.a);
  bgAcc += vec4(samp.rgb, 1.0) * bgWeight;
  fgAcc += vec4(samp.rgb, 1.0) * fgWeight;
}

void main() {
  float texelY = u_cocTexelSize.y;
  float margin = max(texelY * 2.0, 1e-5);
  float invMargin = 1.0 / margin;
  vec2 scale = vec2(u_maxCoC * u_rcpAspect, u_maxCoC);

  vec4 samp0 = fetchCoC(v_uv);
  float centerCoC = samp0.a;

  vec4 bgAcc = vec4(0.0);
  vec4 fgAcc = vec4(0.0);
  accumSample(samp0, centerCoC, 0.0, invMargin, texelY, bgAcc, fgAcc);

  float rOuter = u_maxCoC;
  float outerGate = rOuter - margin;
  float maxFgInner = 0.0;
  float maxFgOuter = 0.0;
  vec4 s;

#if QUALITY == 0
  const float kSampleCountF = 16.0;
  float rInner = 0.54545456 * u_maxCoC;

  // Inner ring (5 taps)
  s = fetchCoC(v_uv + vec2(0.54545456, 0.0) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(0.16855472, 0.5187581) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-0.44128203, 0.3206101) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-0.44128197, -0.3206102) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(0.1685548, -0.5187581) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);

  // Outer cardinal probes (4 taps)
  s = fetchCoC(v_uv + vec2(1.0, 0.0) * scale); maxFgOuter = max(maxFgOuter, -s.a); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(0.30901697, 0.95105654) * scale); maxFgOuter = max(maxFgOuter, -s.a); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-1.0, 0.0) * scale); maxFgOuter = max(maxFgOuter, -s.a); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-0.30901664, -0.9510566) * scale); maxFgOuter = max(maxFgOuter, -s.a); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);

  // Fast-path 1: sharp in-focus region with no foreground bleed
  if (abs(centerCoC) <= texelY && max(maxFgInner, maxFgOuter) <= texelY) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Remaining outer ring (6 taps) only when outer ring can contribute to bg or fg
  if (centerCoC > outerGate || max(maxFgInner, maxFgOuter) > outerGate) {
    s = fetchCoC(v_uv + vec2(0.809017, 0.58778524) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(-0.30901703, 0.9510565) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(-0.80901706, 0.5877852) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(-0.80901694, -0.58778536) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(0.30901712, -0.9510565) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(0.80901694, -0.5877853) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
  }
#else
  const float kSampleCountF = 22.0;
  float rInner = 0.53333336 * u_maxCoC;

  // Stage 1: 4 inner + 4 outer compass probes (exact kernel samples, zero wasted fetches)
  s = fetchCoC(v_uv + vec2(0.53333336, 0.0) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-0.11867785, 0.5199616) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-0.48051673, -0.23140468) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(0.33252785, -0.4169769) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);

  s = fetchCoC(v_uv + vec2(1.0, 0.0) * scale); maxFgOuter = max(maxFgOuter, -s.a); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(0.22252098, 0.9749279) * scale); maxFgOuter = max(maxFgOuter, -s.a); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-1.0, 0.0) * scale); maxFgOuter = max(maxFgOuter, -s.a); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-0.22252055, -0.974928) * scale); maxFgOuter = max(maxFgOuter, -s.a); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);

  // Fast-path 1: sharp in-focus region with no foreground bleed (9 taps instead of 23)
  if (abs(centerCoC) <= texelY && max(maxFgInner, maxFgOuter) <= texelY) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Stage 2: remaining 3 inner taps
  s = fetchCoC(v_uv + vec2(0.3325279, 0.4169768) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-0.48051673, 0.2314047) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);
  s = fetchCoC(v_uv + vec2(-0.11867763, -0.51996166) * scale); maxFgInner = max(maxFgInner, -s.a); accumSample(s, centerCoC, rInner, invMargin, texelY, bgAcc, fgAcc);

  // Stage 3: remaining 10 outer taps only when outer ring can contribute to bg or fg (12 vs 22 taps)
  if (centerCoC > outerGate || max(maxFgInner, maxFgOuter) > outerGate) {
    s = fetchCoC(v_uv + vec2(0.90096885, 0.43388376) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(0.6234898, 0.7818315) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(-0.22252095, 0.9749279) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(-0.62349, 0.7818314) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(-0.90096885, 0.43388382) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(-0.90096885, -0.43388376) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(-0.6234896, -0.7818316) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(0.2225215, -0.9749278) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(0.6234897, -0.7818316) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
    s = fetchCoC(v_uv + vec2(0.90096885, -0.43388376) * scale); accumSample(s, centerCoC, rOuter, invMargin, texelY, bgAcc, fgAcc);
  }
#endif

  bgAcc.rgb /= bgAcc.a + step(bgAcc.a, 0.0);
  fgAcc.rgb /= fgAcc.a + step(fgAcc.a, 0.0);
  bgAcc.a = smoothstep(texelY, texelY * 2.0, centerCoC);
  fgAcc.a *= 3.14159265359 / kSampleCountF;

  float bgA = clamp(bgAcc.a, 0.0, 1.0);
  float fgA = clamp(fgAcc.a, 0.0, 1.0);
  vec3 rgb = mix(vec3(0.0), bgAcc.rgb, bgA);
  rgb = mix(rgb, fgAcc.rgb, fgA);
  float alpha = (1.0 - bgA) * (1.0 - fgA);
  gl_FragColor = vec4(rgb, alpha);
}
`;

const BOKEH_BLUR_FRAG = `
uniform sampler2D u_bokehTexture;
uniform vec2 u_bokehTexelSize;
varying vec2 v_uv;

void main() {
  vec4 duv = u_bokehTexelSize.xyxy * vec4(1.0, 1.0, -1.0, 0.0);
  vec4 acc = texture2D(u_bokehTexture, v_uv - duv.xy);
  acc += texture2D(u_bokehTexture, v_uv - duv.wy) * 2.0;
  acc += texture2D(u_bokehTexture, v_uv - duv.zy);
  acc += texture2D(u_bokehTexture, v_uv + duv.zw) * 2.0;
  acc += texture2D(u_bokehTexture, v_uv) * 4.0;
  acc += texture2D(u_bokehTexture, v_uv + duv.xw) * 2.0;
  acc += texture2D(u_bokehTexture, v_uv + duv.zy);
  acc += texture2D(u_bokehTexture, v_uv + duv.wy) * 2.0;
  acc += texture2D(u_bokehTexture, v_uv + duv.xy);
  gl_FragColor = acc * 0.0625;
}
`;

const BOKEH_COMPOSITE_FRAG = `
varying vec2 v_uv;
uniform sampler2D u_texture;
uniform sampler2D u_blurTexture;
uniform float u_amount;

void main() {
  vec4 cs = texture2D(u_texture, v_uv);
  vec4 cb = texture2D(u_blurTexture, v_uv);
  vec3 rgb = cs.rgb * cb.a + cb.rgb;
  gl_FragColor = mix(cs, vec4(rgb, cs.a), u_amount);
}
`;

class Bokeh extends PostEffect {
  constructor() {
    super();
    this.amount = 1;
    this.fNumber = 0.07;
    this.focusDistance = 5;
    this.useCameraFov = false;
    this.focalLength = 0.463;
    this.kFilmHeight = 36;
    this.quality = 1;
    this._prevQuality = -1;
    this.useFloatTexture = false;
    this._prevUseFloatTexture = null;
    this.useAdditionalBlur = !browser.isMobile;
    this.rt1 = null;
    this.rt2 = null;
    this.rt3 = null;
  }

  init(opts) {
    Object.assign(
      this,
      {
        sharedUniforms: {
          u_depthTexture: { value: null },
          u_texelSize: { value: new Vector2(1, 1) },
          u_focusDistance: { value: 0 },
          u_fNumber: { value: 0 },
          u_lensCoeff: { value: 0 },
          u_maxCoC: { value: 0 },
          u_rcpMaxCoC: { value: 0 },
          u_rcpAspect: { value: 0 },
          u_cameraNear: { value: 0 },
          u_cameraFar: { value: 0 },
          u_amount: { value: 0 },
          u_halfTexelSize: { value: new Vector2(1, 1) }
        }
      },
      opts
    );
    super.init();

    this.rt1 = fboHelper.createRenderTarget(
      1,
      1,
      false,
      this.useFloatTexture || postprocessing.useFloatTexture
    );
    this.rt2 = fboHelper.createRenderTarget(1, 1, false, postprocessing.useFloatTexture);
    this.rt3 = this.useAdditionalBlur
      ? fboHelper.createRenderTarget(1, 1, false, postprocessing.useFloatTexture)
      : null;

    const cocDefines = this.useFloatTexture ? { USE_FLOAT: 1 } : {};
    const simDefines = this.useFloatTexture
      ? { QUALITY: this.quality, USE_FLOAT: 1 }
      : { QUALITY: this.quality };
    this._prevUseFloatTexture = this.useFloatTexture;
    this._prevQuality = this.quality;

    this.cocMaterial = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_texture: { value: null },
        u_hashNoise: { value: 0 },
        u_depthTexture: this.sharedUniforms.u_depthTexture,
        u_texelSize: this.sharedUniforms.u_texelSize,
        u_focusDistance: this.sharedUniforms.u_focusDistance,
        u_lensCoeff: this.sharedUniforms.u_lensCoeff,
        u_maxCoC: this.sharedUniforms.u_maxCoC,
        u_rcpMaxCoC: this.sharedUniforms.u_rcpMaxCoC,
        u_cameraNear: this.sharedUniforms.u_cameraNear,
        u_cameraFar: this.sharedUniforms.u_cameraFar
      },
      fragmentShader: BOKEH_COC_FRAG,
      defines: cocDefines
    });

    this.simMaterial = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_cocTexture: { value: null },
        u_cocTexelSize: this.sharedUniforms.u_halfTexelSize,
        u_rcpAspect: this.sharedUniforms.u_rcpAspect,
        u_maxCoC: this.sharedUniforms.u_maxCoC
      },
      fragmentShader: BOKEH_SIM_FRAG,
      defines: simDefines
    });

    this.blurMaterial = this.useAdditionalBlur
      ? fboHelper.createRawShaderMaterial({
          uniforms: {
            u_bokehTexture: { value: null },
            u_bokehTexelSize: this.sharedUniforms.u_halfTexelSize
          },
          fragmentShader: BOKEH_BLUR_FRAG
        })
      : null;

    this.material = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_texture: { value: null },
        u_blurTexture: { value: null },
        u_amount: this.sharedUniforms.u_amount
      },
      fragmentShader: BOKEH_COMPOSITE_FRAG
    });
  }

  dispose() {
    if (this.rt1) this.rt1.dispose();
    if (this.rt2) this.rt2.dispose();
    if (this.rt3) this.rt3.dispose();
  }

  needsRender() {
    return this.amount > 0.002;
  }

  _calculateFocalLength(fovRad, filmHeight) {
    return (0.5 * filmHeight) / Math.tan(0.5 * fovRad);
  }

  _calculateMaxCoCRadius(screenHeight, quality) {
    const px = quality * 4 + 6;
    return Math.min(0.05, px / Math.max(1, screenHeight));
  }

  render(postproc, toScreen = false) {
    const w = postproc.width;
    const h = postproc.height;
    const halfW = Math.max(1, Math.ceil(w / 2));
    const halfH = Math.max(1, Math.ceil(h / 2));

    const floatChanged = this._prevUseFloatTexture !== this.useFloatTexture;
    if (floatChanged) {
      if (this.rt1) this.rt1.dispose();
      this.rt1 = fboHelper.createRenderTarget(
        halfW,
        halfH,
        false,
        this.useFloatTexture || postproc.useFloatTexture
      );
      if (this.useFloatTexture) {
        this.cocMaterial.defines.USE_FLOAT = 1;
        this.simMaterial.defines.USE_FLOAT = 1;
      } else {
        delete this.cocMaterial.defines.USE_FLOAT;
        delete this.simMaterial.defines.USE_FLOAT;
      }
      this.cocMaterial.needsUpdate = true;
      this.simMaterial.needsUpdate = true;
    }

    if (this.rt2.width !== halfW || this.rt2.height !== halfH) {
      if (this.rt1) this.rt1.setSize(halfW, halfH);
      this.rt2.setSize(halfW, halfH);
      if (this.rt3) this.rt3.setSize(halfW, halfH);
      this.sharedUniforms.u_halfTexelSize.value.set(1 / halfW, 1 / halfH);
    }

    if (this._prevQuality !== this.quality) {
      this.simMaterial.defines.QUALITY = this.quality;
      this.simMaterial.needsUpdate = true;
    }

    const focal = this.useCameraFov
      ? this._calculateFocalLength(
          postproc.sharedUniforms.u_cameraFovRad.value,
          postproc.camera.getFilmHeight()
        )
      : this.focalLength;

    const focusDist = Math.max(this.focusDistance, focal + 0.01);
    const fNum = Math.max(this.fNumber, 1e-4);
    const lensCoeff = (focal * focal) / (fNum * (focusDist - focal) * this.kFilmHeight * 2);
    const maxCoC = this._calculateMaxCoCRadius(h, this.quality);

    this.sharedUniforms.u_amount.value = this.amount;
    this.sharedUniforms.u_texelSize.value = postproc.sharedUniforms.u_texelSize.value;
    this.sharedUniforms.u_depthTexture.value = postproc.sharedUniforms.u_sceneDepthTexture.value;
    this.sharedUniforms.u_cameraNear.value = postproc.sharedUniforms.u_cameraNear.value;
    this.sharedUniforms.u_cameraFar.value = postproc.sharedUniforms.u_cameraFar.value;
    this.sharedUniforms.u_focusDistance.value = focusDist;
    this.sharedUniforms.u_fNumber.value = fNum;
    this.sharedUniforms.u_lensCoeff.value = lensCoeff;
    this.sharedUniforms.u_maxCoC.value = maxCoC;
    this.sharedUniforms.u_rcpMaxCoC.value = 1 / Math.max(maxCoC, 1e-5);
    this.sharedUniforms.u_rcpAspect.value = h / Math.max(1, w);

    this.cocMaterial.uniforms.u_hashNoise.value =
      (this.cocMaterial.uniforms.u_hashNoise.value + 1.2415) % 100;
    this.cocMaterial.uniforms.u_texture.value = postproc.fromTexture;
    fboHelper.render(this.cocMaterial, this.rt1, true);

    this.simMaterial.uniforms.u_cocTexture.value = this.rt1.texture;
    fboHelper.render(this.simMaterial, this.rt2, true);

    const runAdditionalBlur = Boolean(this.useAdditionalBlur && this.blurMaterial && this.rt3);
    if (runAdditionalBlur) {
      this.blurMaterial.uniforms.u_bokehTexture.value = this.rt2.texture;
      fboHelper.render(this.blurMaterial, this.rt3, true);
    }

    this.material.uniforms.u_blurTexture.value = runAdditionalBlur
      ? this.rt3.texture
      : this.rt2.texture;

    this._prevQuality = this.quality;
    this._prevUseFloatTexture = this.useFloatTexture;
    super.render(postproc, toScreen);
  }
}

// ============================================================================
// 2. Bloom — Selective Alpha + Luma 5-Mip Pyramid & Nocturnal Chromatic Halo
// ============================================================================
const BLOOM_HIGHPASS_FRAG = `
uniform sampler2D u_texture;
uniform float u_luminosityThreshold;
uniform float u_smoothWidth;
uniform float u_lumaStrength;
uniform float u_selectiveStrength;

#ifdef USE_HALO
uniform vec2 u_texelSize;
uniform vec2 u_aspect;
uniform float u_haloWidth;
uniform float u_haloRGBShift;
uniform vec3 u_haloLeftColor;
uniform vec3 u_haloMidColor;
uniform vec3 u_haloRightColor;
uniform float u_haloStrength;
uniform float u_haloMaskInner;
uniform float u_haloMaskOuter;
#endif

varying vec2 v_uv;

void main() {
  vec2 uv = v_uv;
  vec4 texel = texture2D(u_texture, uv);
  float luma = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
  float alpha = smoothstep(u_luminosityThreshold, u_luminosityThreshold + u_smoothWidth, luma);
  vec3 color = texel.rgb * (alpha * u_lumaStrength + texel.a * u_selectiveStrength);
  gl_FragColor = vec4(color, 1.0);

  #ifdef USE_HALO
  vec2 toCenter = (uv - 0.5) * u_aspect;
  float haloMask = u_haloStrength * smoothstep(u_haloMaskInner, u_haloMaskOuter, length(toCenter));
  if (haloMask > 0.0001) {
    vec2 ghostUv = 1.0 - (toCenter + 0.5);
    vec2 ghostVec = vec2(0.5) - ghostUv;
    float ghostLen = length(ghostVec);
    vec2 direction = ghostLen > 1e-5 ? (ghostVec / ghostLen) : vec2(0.0, 1.0);
    vec2 haloVec = direction * u_haloWidth;
    vec3 distortion = vec3(-u_texelSize.x, 0.0, u_texelSize.x) * u_haloRGBShift;
    float zoomBlurRatio = fract(atan(toCenter.y, toCenter.x + 1e-6) * 40.0) * 0.05 + 0.95;
    ghostUv *= zoomBlurRatio;
    vec2 haloUv = ghostUv + haloVec;
    vec3 halo = (
      texture2D(u_texture, haloUv + direction * distortion.r).rgb * u_haloLeftColor +
      texture2D(u_texture, haloUv + direction * distortion.g).rgb * u_haloMidColor +
      texture2D(u_texture, haloUv + direction * distortion.b).rgb * u_haloRightColor
    ) * haloMask;
    gl_FragColor.rgb += halo;
  }
  #endif
}
`;

const BLOOM_GAUSS_BLUR_FRAG = `
varying vec2 v_uv;
uniform sampler2D u_texture;
uniform vec2 u_invResolutionDir;
uniform float u_centerWeight;
uniform float u_offsets[PAIR_COUNT];
uniform float u_weights[PAIR_COUNT];

void main() {
  vec3 diffuseSum = texture2D(u_texture, v_uv).rgb * u_centerWeight;
  for (int i = 0; i < PAIR_COUNT; i++) {
    vec2 uvOffset = u_invResolutionDir * u_offsets[i];
    diffuseSum += (
      texture2D(u_texture, v_uv + uvOffset).rgb +
      texture2D(u_texture, v_uv - uvOffset).rgb
    ) * u_weights[i];
  }
  gl_FragColor = vec4(diffuseSum, 1.0);
}
`;

const BLOOM_COMPOSITE_FRAG = `
varying vec2 v_uv;
uniform sampler2D u_texture;
uniform sampler2D u_blurTexture0;
#if ITERATION > 1
uniform sampler2D u_blurTexture1;
#endif
#if ITERATION > 2
uniform sampler2D u_blurTexture2;
#endif
#if ITERATION > 3
uniform sampler2D u_blurTexture3;
#endif
#if ITERATION > 4
uniform sampler2D u_blurTexture4;
#endif
uniform float u_bloomWeights[ITERATION];
uniform float u_saturation;

float bloomRand(vec2 co) {
  return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
}

vec3 dithering(vec3 color) {
  float gridPosition = bloomRand(gl_FragCoord.xy);
  vec3 ditherShiftRGB = vec3(0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0);
  ditherShiftRGB = mix(2.0 * ditherShiftRGB, -2.0 * ditherShiftRGB, gridPosition);
  return color + ditherShiftRGB;
}

void main() {
  vec4 color = texture2D(u_texture, v_uv);
  vec3 bloomColor = (
    u_bloomWeights[0] * texture2D(u_blurTexture0, v_uv)
    #if ITERATION > 1
    + u_bloomWeights[1] * texture2D(u_blurTexture1, v_uv)
    #endif
    #if ITERATION > 2
    + u_bloomWeights[2] * texture2D(u_blurTexture2, v_uv)
    #endif
    #if ITERATION > 3
    + u_bloomWeights[3] * texture2D(u_blurTexture3, v_uv)
    #endif
    #if ITERATION > 4
    + u_bloomWeights[4] * texture2D(u_blurTexture4, v_uv)
    #endif
  ).rgb;

  float luma = dot(bloomColor, vec3(0.299, 0.587, 0.114));
  color.rgb += mix(vec3(luma), bloomColor, u_saturation);
  color.rgb = dithering(color.rgb);
  gl_FragColor = color;
}
`;

class Bloom extends PostEffect {
  constructor() {
    super();
    this.ITERATION = browser.isMobile ? 4 : 5;
    this.USE_HD = true;
    this.amount = 1;
    this.radius = 0;
    this.threshold = 0.58;
    this.smoothWidth = 0.42;
    this.lumaStrength = 0.22;
    this.selectiveStrength = 0.54;
    this.saturation = 1;

    this.haloWidth = 0.8;
    this.haloRGBShift = 0.03;
    this.haloStrength = 0.21;
    this.haloLeftColorHex = '#38bdf8';
    this.haloMidColorHex = '#818cf8';
    this.haloRightColorHex = '#c084fc';
    this.haloLeftColor = new Color();
    this.haloMidColor = new Color();
    this.haloRightColor = new Color();
    this.haloMaskInner = 0.3;
    this.haloMaskOuter = 0.5;

    this.highPassRenderTarget = null;
    this.highPassMaterial = null;
    this.renderTargetsHorizontal = [];
    this.renderTargetsVertical = [];
    this.blurMaterials = [];
    this._invResX = [];
    this._invResY = [];
    this._cachedHaloLeftHex = '';
    this._cachedHaloMidHex = '';
    this._cachedHaloRightHex = '';
    this._prevUseHalo = null;
  }

  init(opts) {
    Object.assign(this, opts);
    super.init();

    const rtType = this.USE_HD ? HalfFloatType : false;
    this.highPassRenderTarget = fboHelper.createRenderTarget(1, 1, !this.USE_HD, rtType);

    const initialUseHalo = this.haloStrength > 0.0005;
    this._prevUseHalo = initialUseHalo;
    this.highPassMaterial = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_texture: { value: null },
        u_luminosityThreshold: { value: 1 },
        u_smoothWidth: { value: 1 },
        u_lumaStrength: { value: 1 },
        u_selectiveStrength: { value: 1 },
        u_haloWidth: { value: 1 },
        u_haloRGBShift: { value: 1 },
        u_haloLeftColor: { value: this.haloLeftColor },
        u_haloMidColor: { value: this.haloMidColor },
        u_haloRightColor: { value: this.haloRightColor },
        u_haloStrength: { value: 1 },
        u_haloMaskInner: { value: 1 },
        u_haloMaskOuter: { value: 1 },
        u_texelSize: { value: new Vector2(1, 1) },
        u_aspect: { value: new Vector2(1, 1) }
      },
      fragmentShader: BLOOM_HIGHPASS_FRAG,
      defines: initialUseHalo ? { USE_HALO: 1 } : {}
    });

    const gaussianPdf = (x, sigma) =>
      (0.39894 * Math.exp((-0.5 * x * x) / (sigma * sigma))) / sigma;

    for (let i = 0; i < this.ITERATION; i++) {
      this.renderTargetsHorizontal.push(fboHelper.createRenderTarget(1, 1, false, rtType));
      this.renderTargetsVertical.push(fboHelper.createRenderTarget(1, 1, false, rtType));
      this._invResX.push(new Vector2(1, 0));
      this._invResY.push(new Vector2(0, 1));

      // Hardware bilinear tap-pairing: halves texture fetches & eliminates per-pixel exp()
      const kernel = 3 + i * 2;
      const sigma = kernel;
      const pairCount = (kernel - 1) >> 1;
      const rawCenter = gaussianPdf(0, sigma);
      const offsets = new Array(pairCount);
      const weights = new Array(pairCount);
      let weightSum = rawCenter;

      for (let k = 0; k < pairCount; k++) {
        const x1 = k * 2 + 1;
        const x2 = k * 2 + 2;
        const w1 = gaussianPdf(x1, sigma);
        const w2 = gaussianPdf(x2, sigma);
        const wPair = w1 + w2;
        offsets[k] = (x1 * w1 + x2 * w2) / wPair;
        weights[k] = wPair;
        weightSum += 2 * wPair;
      }

      const centerWeight = rawCenter / weightSum;
      for (let k = 0; k < pairCount; k++) {
        weights[k] /= weightSum;
      }

      this.blurMaterials[i] = fboHelper.createRawShaderMaterial({
        uniforms: {
          u_texture: { value: null },
          u_invResolutionDir: { value: this._invResX[i] },
          u_centerWeight: { value: centerWeight },
          u_offsets: { value: offsets },
          u_weights: { value: weights }
        },
        fragmentShader: BLOOM_GAUSS_BLUR_FRAG,
        defines: {
          PAIR_COUNT: pairCount
        }
      });
    }

    this.material = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_texture: { value: null },
        u_bloomWeights: { value: new Array(this.ITERATION).fill(0) },
        u_saturation: { value: 0 }
      },
      fragmentShader: BLOOM_COMPOSITE_FRAG,
      blending: NoBlending,
      defines: {
        ITERATION: this.ITERATION
      }
    });

    for (let i = 0; i < this.ITERATION; i++) {
      this.material.uniforms[`u_blurTexture${i}`] = {
        value: this.renderTargetsVertical[i].texture
      };
    }
  }

  dispose() {
    if (this.highPassRenderTarget) this.highPassRenderTarget.dispose();
    for (let i = 0; i < this.ITERATION; i++) {
      if (this.renderTargetsHorizontal[i]) this.renderTargetsHorizontal[i].dispose();
      if (this.renderTargetsVertical[i]) this.renderTargetsVertical[i].dispose();
    }
  }

  needsRender() {
    return this.amount > 0.001;
  }

  render(postproc, toScreen = false) {
    const w = postproc.width;
    const h = postproc.height;
    let mipW = Math.max(1, Math.ceil(w / 2));
    let mipH = Math.max(1, Math.ceil(h / 2));

    if (
      mipW !== this.highPassRenderTarget.width ||
      mipH !== this.highPassRenderTarget.height
    ) {
      this.highPassRenderTarget.setSize(mipW, mipH);
      let bw = mipW;
      let bh = mipH;
      for (let i = 0; i < this.ITERATION; i++) {
        this.renderTargetsHorizontal[i].setSize(bw, bh);
        this.renderTargetsVertical[i].setSize(bw, bh);
        this._invResX[i].set(1 / Math.max(1, bw), 0);
        this._invResY[i].set(0, 1 / Math.max(1, bh));
        bw = Math.max(1, Math.ceil(bw / 2));
        bh = Math.max(1, Math.ceil(bh / 2));
      }
    }

    const hpUniforms = this.highPassMaterial.uniforms;
    hpUniforms.u_texture.value = postproc.fromTexture;
    hpUniforms.u_luminosityThreshold.value = this.threshold;
    hpUniforms.u_smoothWidth.value = this.smoothWidth;
    hpUniforms.u_lumaStrength.value = this.lumaStrength;
    hpUniforms.u_selectiveStrength.value = this.selectiveStrength;
    hpUniforms.u_haloWidth.value = this.haloWidth;
    hpUniforms.u_haloRGBShift.value = this.haloRGBShift * w;

    if (
      this._cachedHaloLeftHex !== this.haloLeftColorHex ||
      this._cachedHaloMidHex !== this.haloMidColorHex ||
      this._cachedHaloRightHex !== this.haloRightColorHex
    ) {
      this._cachedHaloLeftHex = this.haloLeftColorHex;
      this._cachedHaloMidHex = this.haloMidColorHex;
      this._cachedHaloRightHex = this.haloRightColorHex;
      const cL = this.haloLeftColor.setStyle(this.haloLeftColorHex);
      const cM = this.haloMidColor.setStyle(this.haloMidColorHex);
      const cR = this.haloRightColor.setStyle(this.haloRightColorHex);
      const sumR = cL.r + cM.r + cR.r;
      const sumG = cL.g + cM.g + cR.g;
      const sumB = cL.b + cM.b + cR.b;
      cL.r = sumR ? cL.r / sumR : 1;
      cL.g = sumG ? cL.g / sumG : 0;
      cL.b = sumB ? cL.b / sumB : 0;
      cM.r = sumR ? cM.r / sumR : 0;
      cM.g = sumG ? cM.g / sumG : 1;
      cM.b = sumB ? cM.b / sumB : 0;
      cR.r = sumR ? cR.r / sumR : 0;
      cR.g = sumG ? cR.g / sumG : 0;
      cR.b = sumB ? cR.b / sumB : 1;
    }

    hpUniforms.u_haloStrength.value = this.haloStrength;
    hpUniforms.u_haloMaskInner.value = this.haloMaskInner;
    hpUniforms.u_haloMaskOuter.value = this.haloMaskOuter;
    hpUniforms.u_texelSize = postproc.sharedUniforms.u_texelSize;

    const diagScale = (h / Math.max(1, Math.hypot(w, h))) * 2;
    hpUniforms.u_aspect.value.set((w / Math.max(1, h)) * diagScale, diagScale);

    const useHalo = this.haloStrength > 0.0005;
    if (this._prevUseHalo !== useHalo) {
      if (useHalo) {
        this.highPassMaterial.defines.USE_HALO = 1;
      } else {
        delete this.highPassMaterial.defines.USE_HALO;
      }
      this.highPassMaterial.needsUpdate = true;
      this._prevUseHalo = useHalo;
    }

    this.material.uniforms.u_saturation.value = this.saturation;
    fboHelper.render(this.highPassMaterial, this.highPassRenderTarget, true);

    let inputRT = this.highPassRenderTarget;
    for (let i = 0; i < this.ITERATION; i++) {
      const blurMat = this.blurMaterials[i];
      blurMat.uniforms.u_texture.value = inputRT.texture;
      blurMat.uniforms.u_invResolutionDir.value = this._invResX[i];
      fboHelper.render(blurMat, this.renderTargetsHorizontal[i], true);

      blurMat.uniforms.u_texture.value = this.renderTargetsHorizontal[i].texture;
      blurMat.uniforms.u_invResolutionDir.value = this._invResY[i];
      fboHelper.render(blurMat, this.renderTargetsVertical[i], true);

      inputRT = this.renderTargetsVertical[i];
    }

    // Compensate 4-mip pyramid energy on mobile (0.90x) so perceived bioluminescent glow matches 5-mip desktop
    const energyScale = this.ITERATION === 4 ? 0.9 : 1.0;
    for (let i = 0; i < this.ITERATION; i++) {
      const levelRatio = (this.ITERATION - i) / this.ITERATION;
      this.material.uniforms.u_bloomWeights.value[i] =
        (this.amount * energyScale * (levelRatio + (1.2 - levelRatio * 2) * this.radius)) /
        (1 << (this.ITERATION - i - 1));
    }

    super.render(postproc, toScreen);
  }
}

// ============================================================================
// 3. RadialBlur — Separable 2-Pass Peripheral / Directional 9-Tap Blur
// ============================================================================
const RADIAL_BLUR_FRAG = `
uniform sampler2D u_texture;
uniform vec2 u_delta;
uniform float u_aspect;
uniform vec2 u_center;
uniform float u_fromRadius;
uniform float u_fromStrength;
uniform float u_toRadius;
uniform float u_toStrength;
uniform float u_amount;
varying vec2 v_uv;

void main() {
  vec2 xy = (v_uv * 2.0 - 1.0 - u_center) * vec2(u_aspect, 1.0);
  float t = smoothstep(u_fromRadius, u_toRadius, length(xy));
  float strength = mix(u_fromStrength, u_toStrength, t) * u_amount;
  if (abs(strength) < 0.001) {
    gl_FragColor = texture2D(u_texture, v_uv);
    return;
  }
  vec2 offset = u_delta * strength;

  vec4 color = texture2D(u_texture, v_uv) * 0.1633;
  vec2 delta = offset;
  color += texture2D(u_texture, v_uv - delta) * 0.1531;
  color += texture2D(u_texture, v_uv + delta) * 0.1531;
  delta += offset;
  color += texture2D(u_texture, v_uv - delta) * 0.12245;
  color += texture2D(u_texture, v_uv + delta) * 0.12245;
  delta += offset;
  color += texture2D(u_texture, v_uv - delta) * 0.0918;
  color += texture2D(u_texture, v_uv + delta) * 0.0918;
  delta += offset;
  color += texture2D(u_texture, v_uv - delta) * 0.051;
  color += texture2D(u_texture, v_uv + delta) * 0.051;

  gl_FragColor = color;
}
`;

class RadialBlur extends PostEffect {
  constructor() {
    super();
    this.center = new Vector2(0, 0);
    this.fromRadius = 0;
    this.fromStrength = 1;
    this.toRadius = 1;
    this.toStrength = 0;
    this.amount = 0;
    this.blurRadius = 8;
  }

  init(opts) {
    Object.assign(this, opts);
    super.init();
    this.material = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_texture: { value: null },
        u_delta: { value: new Vector2() },
        u_aspect: { value: 1 },
        u_center: { value: this.center },
        u_fromRadius: { value: this.fromRadius },
        u_fromStrength: { value: this.fromStrength },
        u_toRadius: { value: this.toRadius },
        u_toStrength: { value: this.toStrength },
        u_amount: { value: this.amount }
      },
      fragmentShader: RADIAL_BLUR_FRAG
    });
  }

  needsRender() {
    return this.amount > 0.001;
  }

  render(postproc, toScreen = false) {
    const w = Math.max(1, postproc.width);
    const h = Math.max(1, postproc.height);
    const step = this.blurRadius / 4;
    const u = this.material.uniforms;

    u.u_aspect.value = w / h;
    u.u_fromRadius.value = this.fromRadius;
    u.u_fromStrength.value = this.fromStrength;
    u.u_toRadius.value = this.toRadius;
    u.u_toStrength.value = this.toStrength;
    u.u_amount.value = this.amount;

    u.u_delta.value.set(step / w, 0);
    u.u_texture.value = postproc.fromTexture;
    fboHelper.render(this.material, postproc.toRenderTarget, true);
    postproc.swap();

    u.u_delta.value.set(0, step / h);
    super.render(postproc, toScreen);
  }
}

// ============================================================================
// 4. ScreenPaintDistortion — Fluid Cursor Ripple & Iridescent Dispersion
// ============================================================================
const SCREEN_PAINT_DISTORTION_FRAG = `
uniform sampler2D u_texture;
uniform sampler2D u_screenPaintTexture;
uniform vec2 u_screenPaintTexelSize;
uniform float u_amount;
uniform float u_rgbShift;
uniform float u_multiplier;
uniform float u_colorMultiplier;
uniform float u_shade;
varying vec2 v_uv;

#include <getBlueNoise>

void main() {
  vec4 data = texture2D(u_screenPaintTexture, v_uv);
  float weight = (data.z + data.w) * 0.5;
  if (weight < 0.0005) {
    gl_FragColor = texture2D(u_texture, v_uv);
    return;
  }

  vec3 bnoise = getBlueNoise(gl_FragCoord.xy + vec2(17.0, 29.0));
  vec2 vel = (0.5 - data.xy - 0.001) * 2.0 * weight;

  vec4 color = vec4(0.0);
  vec2 velocity = vel * (u_amount / 4.0) * u_screenPaintTexelSize * u_multiplier;
  vec2 uv = v_uv + bnoise.xy * velocity;

  for (int i = 0; i < 9; i++) {
    color += texture2D(u_texture, uv);
    uv += velocity;
  }
  color /= 9.0;

  color.rgb +=
    sin(vec3(vel.x + vel.y) * 40.0 + vec3(0.0, 2.0, 4.0) * u_rgbShift) *
    smoothstep(0.4, -0.9, weight) *
    u_shade *
    max(abs(vel.x), abs(vel.y)) *
    u_colorMultiplier;

  gl_FragColor = color;
}
`;

class ScreenPaintDistortion extends PostEffect {
  constructor() {
    super();
    this.amount = 0;
    this.rgbShift = 1;
    this.multiplier = 1.25;
    this.colorMultiplier = 1;
    this.shade = 1.25;
    this.renderOrder = 10;
  }

  init(opts) {
    Object.assign(this, opts);
    super.init();
    this.material = fboHelper.createRawShaderMaterial({
      uniforms: Object.assign(
        {
          u_texture: { value: null },
          u_screenPaintTexture: screenPaint.sharedUniforms.u_currPaintTexture,
          u_screenPaintTexelSize: screenPaint.sharedUniforms.u_paintTexelSize,
          u_amount: { value: 0 },
          u_rgbShift: { value: 0 },
          u_multiplier: { value: 0 },
          u_colorMultiplier: { value: 0 },
          u_shade: { value: 0 }
        },
        blueNoise.sharedUniforms
      ),
      fragmentShader: SCREEN_PAINT_DISTORTION_FRAG
    });
  }

  needsRender() {
    return this.amount > 0.001;
  }

  render(postproc, toScreen = false) {
    const u = this.material.uniforms;
    u.u_amount.value = this.amount;
    u.u_rgbShift.value = this.rgbShift;
    u.u_multiplier.value = this.multiplier;
    u.u_colorMultiplier.value = this.colorMultiplier;
    u.u_shade.value = this.shade;
    super.render(postproc, toScreen);
  }
}

// ============================================================================
// 5. CameraMotionBlur — DepthTexture World-Space Reprojection Velocity Blur
// ============================================================================
const CAMERA_MOTION_BLUR_FRAG = `
uniform sampler2D u_texture;
uniform sampler2D u_depthTexture;
uniform mat4 u_reprojectionMatrix;
uniform float u_amount;
varying vec2 v_uv;

#include <getBlueNoise>

void main() {
  float depth = texture2D(u_depthTexture, v_uv).r;
  vec4 ndc = vec4(v_uv.xy * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 prevPos = u_reprojectionMatrix * ndc;
  prevPos /= max(abs(prevPos.w), 1e-5) * (prevPos.w < 0.0 ? -1.0 : 1.0);
  prevPos.xy = prevPos.xy * 0.5 + 0.5;

  vec2 velocity = clamp((prevPos.xy - v_uv) * u_amount, vec2(-0.08), vec2(0.08)) / 9.0;
  if (dot(velocity, velocity) < 1e-10) {
    gl_FragColor = texture2D(u_texture, v_uv);
    return;
  }

  vec3 bnoise = getBlueNoise(gl_FragCoord.xy);
  vec2 uv = v_uv + bnoise.xy * velocity;

  vec4 color = vec4(0.0);
  for (int i = 0; i < 9; i++) {
    color += texture2D(u_texture, clamp(uv, vec2(0.001), vec2(0.999)));
    uv += velocity;
  }
  gl_FragColor = color / 9.0;
}
`;

// Pre-allocated NDC probe points (x, y, z) to detect sub-pixel camera motion without heap allocations
const MOTION_PROBE_COORDS = new Float32Array([
  0.0, 0.0, 0.995,
  -1.0, -1.0, 0.95,
  1.0, 1.0, 0.95,
  -1.0, 1.0, 0.8,
  1.0, -1.0, 0.8
]);

class CameraMotionBlur extends PostEffect {
  constructor() {
    super();
    this.enabled = !browser.isMobile;
    this.needsSync = true;
    this.amount = 0.35;
    this._position = new Vector3();
    this._quaternion = new Quaternion();
    this._scale = new Vector3(1, 1, 1);
    this.projectionViewMatrix = new Matrix4();
    this.prevProjectionViewMatrix = new Matrix4();
    this.projectionViewInverseMatrix = new Matrix4();
    this._nextProjectionViewMatrix = new Matrix4();
    this._reprojectionMatrix = new Matrix4();
    this._matricesPrepared = false;
  }

  init(opts) {
    Object.assign(this, opts);
    super.init();
    this.material = fboHelper.createRawShaderMaterial({
      uniforms: Object.assign(
        {
          u_texture: { value: null },
          u_depthTexture: { value: null },
          u_amount: { value: 1 },
          u_reprojectionMatrix: { value: this._reprojectionMatrix }
        },
        blueNoise.sharedUniforms
      ),
      fragmentShader: CAMERA_MOTION_BLUR_FRAG
    });
  }

  _hasVisibleCameraMotion(maxDim) {
    const m = this._reprojectionMatrix.elements;
    const uvThreshold = 0.75 / Math.max(1, maxDim);
    const amount = this.amount;

    for (let i = 0; i < MOTION_PROBE_COORDS.length; i += 3) {
      const x = MOTION_PROBE_COORDS[i];
      const y = MOTION_PROBE_COORDS[i + 1];
      const z = MOTION_PROBE_COORDS[i + 2];

      const px = m[0] * x + m[4] * y + m[8] * z + m[12];
      const py = m[1] * x + m[5] * y + m[9] * z + m[13];
      const pw = m[3] * x + m[7] * y + m[11] * z + m[15];
      const invW = 1 / (Math.max(Math.abs(pw), 1e-5) * (pw < 0 ? -1 : 1));

      const dx = Math.abs((px * invW - x) * 0.5) * amount;
      const dy = Math.abs((py * invW - y) * 0.5) * amount;
      if (dx >= uvThreshold || dy >= uvThreshold) {
        return true;
      }
    }
    return false;
  }

  needsRender(postproc = null) {
    this._matricesPrepared = false;
    if (this.amount <= 0.002) {
      this.needsSync = true;
      return false;
    }

    const cam = postproc && postproc.camera;
    if (!cam) return true;

    this._nextProjectionViewMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);

    if (this.needsSync || postproc.hasSizeChanged) {
      this.projectionViewMatrix.copy(this._nextProjectionViewMatrix);
      this.prevProjectionViewMatrix.copy(this._nextProjectionViewMatrix);
      this.projectionViewInverseMatrix.copy(this.projectionViewMatrix).invert();
      this._reprojectionMatrix.identity();
      this.needsSync = false;
      return false;
    }

    // Fast element-wise equality check before matrix inversion
    const curE = this._nextProjectionViewMatrix.elements;
    const prevE = this.projectionViewMatrix.elements;
    let isIdentical = true;
    for (let i = 0; i < 16; i++) {
      if (Math.abs(curE[i] - prevE[i]) > 1e-7) {
        isIdentical = false;
        break;
      }
    }

    this.prevProjectionViewMatrix.copy(this.projectionViewMatrix);
    this.projectionViewMatrix.copy(this._nextProjectionViewMatrix);

    if (isIdentical) {
      return false;
    }

    this.projectionViewInverseMatrix.copy(this.projectionViewMatrix).invert();
    this._reprojectionMatrix.multiplyMatrices(
      this.prevProjectionViewMatrix,
      this.projectionViewInverseMatrix
    );
    this._matricesPrepared = true;

    return this._hasVisibleCameraMotion(Math.max(postproc.width, postproc.height));
  }

  syncCamera(camera) {
    this.needsSync = true;
    if (camera) {
      camera.matrixWorldInverse.decompose(this._position, this._quaternion, this._scale);
      this.projectionViewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.projectionViewInverseMatrix.copy(this.projectionViewMatrix).invert();
    }
    this.prevProjectionViewMatrix.copy(this.projectionViewMatrix);
    this._reprojectionMatrix.identity();
  }

  render(postproc, toScreen = false) {
    const cam = postproc.camera;
    this.material.uniforms.u_depthTexture = postproc.sharedUniforms.u_sceneDepthTexture;
    this.material.uniforms.u_amount.value = this.amount;

    if (!this._matricesPrepared) {
      if (this.needsSync || postproc.hasSizeChanged) {
        this.syncCamera(cam);
        this.needsSync = false;
      } else {
        this.prevProjectionViewMatrix.copy(this.projectionViewMatrix);
        this.projectionViewMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        this.projectionViewInverseMatrix.copy(this.projectionViewMatrix).invert();
        this._reprojectionMatrix.multiplyMatrices(
          this.prevProjectionViewMatrix,
          this.projectionViewInverseMatrix
        );
      }
    }

    this._matricesPrepared = false;
    super.render(postproc, toScreen);
  }
}

// ============================================================================
// 6. WaterPass — Nocturnal Abyssal Swell & Liquid Bioluminescent Ribbon Shader
//    Midnight Abyss (#030b1a -> #092445), C-Infinity Analytical Wave Normals,
//    Phase-Warped Liquid Caustic Filaments (#38bdf8 -> #8be9ff) & ScreenPaint
// ============================================================================
const WATER_PASS_FRAG = `
uniform sampler2D u_texture;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec3 u_color0;
uniform vec3 u_color1;
uniform float u_opacity;
uniform sampler2D u_screenPaintTexture;
uniform vec2 u_screenPaintTexelSize;
varying vec2 v_uv;

vec2 random2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453123);
}

// Euclidean 3x3 Voronoi distances (F1, F2) only — squared-distance loop (2 sqrt instead of 9)
vec2 voronoiF1F2(vec2 x, float phase) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float f1 = 64.0;
  float f2 = 64.0;

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 neighbor = vec2(float(i), float(j));
      vec2 jitter = random2(n + neighbor);
      jitter = 0.5 + 0.42 * sin(phase + 6.2831853 * jitter);
      vec2 diff = neighbor + jitter - f;
      float d2 = dot(diff, diff);
      if (d2 < f1) {
        f2 = f1;
        f1 = d2;
      } else if (d2 < f2) {
        f2 = d2;
      }
    }
  }

  return vec2(sqrt(f1), sqrt(f2));
}

// Smooth two-octave rotational domain warp bending cellular bisectors into wide liquid arcs
vec2 fluidDomainWarp(vec2 p, float t) {
  vec2 q = vec2(
    sin(p.x * 1.45 + p.y * 1.85 + t * 0.56) + cos(p.y * 2.10 - p.x * 1.05 - t * 0.44),
    cos(p.x * 1.75 - p.y * 1.40 + t * 0.52) - sin(p.x * 1.15 + p.y * 2.00 - t * 0.38)
  ) * 0.21;

  vec2 rp = mat2(0.80, -0.60, 0.60, 0.80) * (p + q * 0.95);
  vec2 r = vec2(
    sin(rp.x * 2.65 - rp.y * 2.25 - t * 0.78),
    cos(rp.y * 2.50 + rp.x * 2.35 + t * 0.72)
  ) * 0.12;

  return q + r;
}

// C-infinity analytical 4-wave oblique swell field returning vec3(height, dHdx, dHdy)
vec3 evalLiquidSwell(vec2 p, float t) {
  vec2 d1 = vec2(0.83205, 0.55470);
  float ph1 = dot(p, d1) * 2.15 + t * 0.68;
  float h1 = sin(ph1) * 0.38;
  vec2 g1 = cos(ph1) * (0.38 * 2.15) * d1;

  vec2 d2 = vec2(-0.62470, 0.78087);
  float ph2 = dot(p, d2) * 2.85 - t * 0.56;
  float h2 = sin(ph2) * 0.28;
  vec2 g2 = cos(ph2) * (0.28 * 2.85) * d2;

  vec2 d3 = vec2(0.44721, -0.89443);
  float ph3 = dot(p, d3) * 4.25 + h1 * 0.65 + t * 0.90;
  float h3 = sin(ph3) * 0.18;
  vec2 g3 = cos(ph3) * 0.18 * (4.25 * d3 + 0.65 * g1);

  vec2 d4 = vec2(0.92848, -0.37139);
  float ph4 = dot(p, d4) * 5.85 - h2 * 0.55 - t * 1.12;
  float h4 = sin(ph4) * 0.10;
  vec2 g4 = cos(ph4) * 0.10 * (5.85 * d4 - 0.55 * g2);

  return vec3(h1 + h2 + h3 + h4, g1 + g2 + g3 + g4);
}

void main() {
  float amount = clamp(u_opacity, 0.0, 1.0);
  float aspectX = u_resolution.x / max(u_resolution.y, 1.0);

  // Interactive cursor ripple perturbation from ScreenPaint FBO
  vec4 spData = texture2D(u_screenPaintTexture, v_uv);
  float spWeight = clamp((spData.z + spData.w) * 0.5, 0.0, 1.0);
  vec2 spVel = (0.5 - spData.xy) * 1.35 * spWeight;

  // Balanced perspective projection (~1.0 : 1.40 natural foreshortening, zero 20:1 horizontal striping)
  float persp = 1.0 / mix(1.32, 0.44, v_uv.y);
  vec2 centered = vec2((v_uv.x - 0.5) * aspectX, (v_uv.y - 0.42) * 1.40);
  vec2 waterPlane = centered * persp;
  float forwardDrift = u_time * 0.16 - 0.75 * (1.0 - amount);
  waterPlane.y += forwardDrift;

  // 1) Pure C-infinity analytical wave normals (4 oblique multi-scale waves + cursor wake, zero Voronoi step tears)
  vec3 swell = evalLiquidSwell(waterPlane, u_time);
  vec2 waveNormal = swell.yz * 0.24 + spVel * 0.85;

  float distAtten = mix(1.0, 0.36, smoothstep(0.05, 0.96, v_uv.y));
  vec2 refractUv = clamp(v_uv + waveNormal * (0.022 * distAtten * amount), vec2(0.001), vec2(0.999));
  vec4 sceneTexel = texture2D(u_texture, refractUv);

  // 2) Single broad liquid caustic layer (~2.35x) modulated by 3 phase-warped oblique sine waves
  //    Eliminates 1px topographic contour lines and breaks closed loops into silky open ribbons
  vec2 pBroad = waterPlane * 2.35;
  vec2 warpBroad = fluidDomainWarp(pBroad, u_time);
  vec2 uvBroad = pBroad + warpBroad + spVel * 0.52;
  vec2 vBroad = voronoiF1F2(uvBroad, u_time * 0.58);

  float edgeBroad = max(0.0, vBroad.y - vBroad.x);
  float ridgeSoft = smoothstep(0.36, 0.05, edgeBroad);
  float causticRibbon = pow(ridgeSoft, 1.45);

  float w1 = sin(dot(waterPlane, vec2(1.85, 2.35)) + warpBroad.x * 1.65 + u_time * 0.80);
  float w2 = sin(dot(waterPlane, vec2(-2.45, 1.70)) + warpBroad.y * 1.65 - u_time * 0.66);
  float w3 = sin(dot(waterPlane, vec2(0.95, -2.85)) + (w1 - w2) * 0.48 + u_time * 0.94);
  float waveInterference = smoothstep(-0.24, 0.60, (w1 + w2 + w3) * 0.3333333);

  // 3) Deep nocturnal sanctuary palette (~74% velvety midnight/sapphire water, ~26% bioluminescent filaments)
  float swellShade = clamp(0.5 + 0.53 * swell.x, 0.0, 1.0);
  float cellDepth = smoothstep(0.10, 0.78, vBroad.x);
  float depthMix = clamp(swellShade * 0.58 + cellDepth * 0.24 + (1.0 - v_uv.y) * 0.18, 0.0, 1.0);
  vec3 abyssBase = mix(u_color0, u_color1, depthMix);

  // Subtle lunar specular sheen along tilted C-infinity wave slopes
  vec3 surfNormal = normalize(vec3(-waveNormal.x * 1.40, -waveNormal.y * 1.40, 1.0));
  vec3 moonDir = vec3(0.15984, 0.57942, 0.79920);
  vec3 viewDir = normalize(vec3((0.5 - v_uv.x) * 0.45, (0.55 - v_uv.y) * 0.45, 1.0));
  vec3 halfVec = normalize(moonDir + viewDir);
  float lunarSpec = pow(max(dot(surfNormal, halfVec), 0.0), 26.0) * 0.14;
  vec3 lunarSheen = vec3(0.15, 0.40, 0.66) * lunarSpec;

  float sceneLuma = dot(sceneTexel.rgb, vec3(0.299, 0.587, 0.114));
  vec3 deepWaterBody =
    abyssBase +
    sceneTexel.rgb * mix(0.22, 0.46, smoothstep(0.18, 0.65, sceneLuma)) +
    lunarSheen;

  vec3 biolumDeep = vec3(0.2196, 0.7412, 0.9725);  // #38bdf8
  vec3 biolumCrest = vec3(0.5451, 0.9137, 1.0000); // #8be9ff
  float crestFactor = clamp(causticRibbon * waveInterference * 1.15, 0.0, 1.0);
  vec3 causticColor = mix(biolumDeep, biolumCrest, crestFactor);

  float horizonFade = mix(1.0, 0.34, smoothstep(0.14, 0.98, v_uv.y));
  float causticIntensity =
    (causticRibbon * (0.12 + 0.88 * waveInterference) * 0.64 + spWeight * 0.18) *
    horizonFade;

  vec3 causticContrib = causticColor * causticIntensity;
  vec3 waterLit = deepWaterBody + causticContrib * (vec3(1.0) - deepWaterBody * 0.45);

  vec3 finalRgb = mix(sceneTexel.rgb, waterLit, amount);
  float causticBloom = clamp(causticIntensity * 0.34 * amount, 0.0, 0.24);
  float finalAlpha = clamp(sceneTexel.a * (1.0 - 0.35 * amount) + causticBloom, 0.0, 1.0);

  gl_FragColor = vec4(finalRgb, finalAlpha);
}
`;

class WaterPass extends PostEffect {
  constructor() {
    super();
    this.amount = 0;
  }

  init(opts) {
    Object.assign(this, opts);
    super.init();
    this.material = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_texture: { value: null },
        u_resolution: { value: new Vector2(1, 1) },
        u_time: properties.sharedUniforms.u_time,
        u_color0: { value: new Color('#030b1a') },
        u_color1: { value: new Color('#092445') },
        u_opacity: { value: 0 },
        u_screenPaintTexture: screenPaint.sharedUniforms.u_currPaintTexture,
        u_screenPaintTexelSize: screenPaint.sharedUniforms.u_paintTexelSize
      },
      fragmentShader: WATER_PASS_FRAG
    });
  }

  needsRender() {
    return this.amount > 0.001;
  }

  render(postproc, toScreen = false) {
    const u = this.material.uniforms;
    u.u_resolution.value.set(postproc.width, postproc.height);
    u.u_opacity.value = this.amount;
    super.render(postproc, toScreen);
  }
}

// ============================================================================
// 7. Final — sdRhombus Portals, Multi-Scale Blur (#261c52), 3x BlueNoise
//    Zoom-Out & Iridescent ScreenPaint Ripples over #060b16 Join Mask
// ============================================================================
const FINAL_FRAG = `
varying vec2 v_uv;
uniform sampler2D u_texture;
uniform vec3 u_bgColor;
uniform float u_opacity;
uniform float u_vignetteFrom;
uniform float u_vignetteTo;
uniform vec2 u_vignetteAspect;
uniform vec3 u_vignetteColor;
uniform float u_saturation;
uniform float u_contrast;
uniform float u_brightness;
uniform vec3 u_tintColor;
uniform float u_tintOpacity;
uniform float u_ditherSeed;
uniform float u_debugAlpha;
uniform float u_aspect;
uniform float u_relayersHide;
uniform float u_joinHide;
uniform vec3 u_joinMaskColor;
uniform float u_evernetTransition;
uniform vec3 u_evernetTransitionColor;
uniform sampler2D u_cacheTexture;
uniform sampler2D u_screenPaintTexture;
uniform vec2 u_screenPaintTexelSize;

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 screenBlend(vec3 cb, vec3 cs) {
  return cb + cs - (cb * cs);
}

vec3 colorDodge(vec3 cb, vec3 cs) {
  return mix(min(vec3(1.0), cb / max(vec3(1e-4), 1.0 - cs)), vec3(1.0), step(vec3(1.0), cs));
}

float ndot(vec2 a, vec2 b) {
  return a.x * b.x - a.y * b.y;
}

float sdRhombus(in vec2 p, in vec2 b) {
  vec2 sb = max(b, vec2(1e-5));
  p = abs(p);
  float h = clamp(ndot(sb - 2.0 * p, sb) / dot(sb, sb), -1.0, 1.0);
  float d = length(p - 0.5 * sb * vec2(1.0 - h, 1.0 + h));
  return d * sign(p.x * sb.y + p.y * sb.x - sb.x * sb.y);
}

float linearStep(float edge0, float edge1, float x) {
  return clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
}

#include <getBlueNoise>

void main() {
  vec2 uv = v_uv;
  vec3 bNoise = getBlueNoise(gl_FragCoord.xy);
  vec2 aspect = vec2(u_aspect, 1.0);
  vec2 planeAspect = vec2(2.0, 1.0);

  // 3x Zoom-out with BlueNoise dithered borders during joinHideRatio (0.75 -> 1.0)
  float easedJoinHide = linearStep(0.75, 1.0, u_joinHide);
  easedJoinHide = easedJoinHide * easedJoinHide;

  uv = uv - 0.5;
  float scaleTo = max(u_aspect, 1.0) * 3.0;
  uv *= mix(1.0, scaleTo, easedJoinHide);
  uv = uv + 0.5;

  float outDist = max(0.0, (abs(uv.x - 0.5) * aspect.x - 1.0) / planeAspect.x);
  float clampX = 1.0 / max(u_aspect, 1e-4);
  uv.x = clamp(uv.x, 0.5 - clampX, 0.5 + clampX);
  uv = uv + (bNoise.xy - 0.5) * planeAspect * min(outDist, 0.1) * 0.2;

  vec4 texel = texture2D(u_texture, clamp(uv, vec2(0.001), vec2(0.999)));
  vec3 color = texel.rgb;

  // Centered optical glass diamond portal wipe (C0/C1 closed across (0.0, 1.0), zero 1-frame flash)
  if (u_relayersHide > 0.0 && u_relayersHide < 1.0) {
    float maxPortalR = 0.56 * (u_aspect + 1.0) + 0.36;
    float portalRadius = u_relayersHide * maxPortalR;
    vec2 relP = (v_uv - 0.5) * aspect;
    float dRelayers = sdRhombus(relP, vec2(max(1e-5, portalRadius)));
    float openRamp = smoothstep(0.0, 0.012, u_relayersHide);
    float closeRamp = 1.0 - smoothstep(0.985, 1.0, u_relayersHide);
    float feather = mix(0.0015, 0.072, smoothstep(0.0, 0.28, u_relayersHide));
    float jitterD = dRelayers + (bNoise.x - 0.5) * 0.005 * openRamp;
    float outerMask = smoothstep(-feather, feather, jitterD);
    // Ensures outerMask === 1.0 (100% cachedScene) as u_relayersHide -> 0+ and outerMask === 0.0 (100% liveScene) as u_relayersHide -> 1-
    outerMask = mix(1.0, outerMask, openRamp) * closeRamp;
    float rimBand = exp(-abs(dRelayers) / max(0.008, feather * 0.55)) *
                    smoothstep(0.0, 0.06, u_relayersHide) *
                    smoothstep(1.0, 0.80, u_relayersHide);
    vec2 refractDir = normalize(v_uv - 0.5 + vec2(1e-5));
    vec3 liveScene = texture2D(u_texture, clamp(uv - refractDir * rimBand * 0.014, vec2(0.001), vec2(0.999))).rgb;
    vec3 cachedScene = texture2D(u_cacheTexture, clamp(v_uv + refractDir * rimBand * 0.008, vec2(0.001), vec2(0.999))).rgb;
    color = mix(liveScene, cachedScene, outerMask);
    color += vec3(0.68, 0.86, 1.0) * rimBand * 0.16;
  }

  // Nocturnal Color Grading, Vignette & Evernet Abyssal Nocturnal Blue Wash (#091124)
  float luma = dot(color, vec3(0.299, 0.587, 0.114));
  color = mix(vec3(luma), color, 1.0 + u_saturation);
  color = 0.5 + (1.0 + u_contrast) * (color - 0.5);
  color += u_brightness;
  color = mix(color, screenBlend(colorDodge(color, u_tintColor), u_tintColor), u_tintOpacity);

  float vigDist = length((v_uv - 0.5) * u_vignetteAspect) * 2.0;
  color = mix(color, u_vignetteColor, smoothstep(u_vignetteFrom, u_vignetteTo, vigDist));
  color = mix(color, u_evernetTransitionColor, u_evernetTransition);

  // Final Join Rhombus Mask (#060b16) centered at (0.5, 0.5) with soft optical feathering
  if (u_joinHide > 0.0) {
    float joinRadius = max(0.0001, (1.0 - u_joinHide) * (u_aspect + 1.45));
    float dJoin = sdRhombus((v_uv - 0.5) * aspect, vec2(joinRadius));
    float innerJoin = smoothstep(-0.028, 0.028, dJoin + (bNoise.y - 0.5) * 0.005);
    vec4 spData = texture2D(u_screenPaintTexture, v_uv);
    float weight = (spData.z + spData.w) * 0.5;
    vec2 vel = (0.5 - spData.xy - 0.001) * 2.0 * weight;
    color = mix(color, u_joinMaskColor, innerJoin);
    color.rgb +=
      u_joinHide *
      innerJoin *
      (0.025 * weight +
        sin(vec3(vel.x + vel.y) * 40.0 + vec3(0.0, 2.0, 4.0) * 10.0) *
          smoothstep(0.4, -0.9, weight) *
          max(abs(vel.x), abs(vel.y)));
  }

  gl_FragColor = vec4(
    mix(u_bgColor, color, u_opacity) + hash13(vec3(gl_FragCoord.xy, u_ditherSeed)) / 255.0,
    1.0
  );
  gl_FragColor.rgb = mix(gl_FragColor.rgb, texel.aaa, u_debugAlpha);
}
`;

class Final extends PostEffect {
  constructor() {
    super();
    this.vignetteFrom = 0.6;
    this.vignetteTo = 1.6;
    this.vignetteAspect = new Vector2();
    this.vignetteColor = new Color('#03060e');
    this.saturation = 1;
    this.contrast = 0;
    this.brightness = 1;
    this.tintColor = new Color('#1a2f5c');
    this.tintOpacity = 0.07;
    this.bgColor = new Color('#060b16');
    this.opacity = 1;
    this.debugAlpha = false;

    this.relayersHideRatio = 0;
    this.prevRelayersHideRatio = 0;
    this.hasPortalCache = false;
    this.capturePortalCacheNextRender = false;
    this.joinHideRatio = 0;
    this.evernetTransition = 0;
    this.blurRatio = 0;

    this.cacheRenderTarget = null;
    this.blurCacheRenderTarget = null;
    this.blurCacheRenderTarget2 = null;
  }

  init(opts) {
    Object.assign(this, opts);
    super.init();

    this.cacheRenderTarget = fboHelper.createRenderTarget(1, 1);
    this.blurCacheRenderTarget = fboHelper.createRenderTarget(1, 1);
    this.blurCacheRenderTarget2 = fboHelper.createRenderTarget(1, 1);

    this.material = fboHelper.createRawShaderMaterial({
      uniforms: Object.assign(
        {
          u_texture: { value: null },
          u_vignetteFrom: { value: 0 },
          u_vignetteTo: { value: 0 },
          u_vignetteAspect: { value: this.vignetteAspect },
          u_vignetteColor: { value: this.vignetteColor },
          u_saturation: { value: 0 },
          u_contrast: { value: 0 },
          u_brightness: { value: 0 },
          u_tintColor: { value: this.tintColor },
          u_tintOpacity: { value: 0 },
          u_bgColor: { value: this.bgColor },
          u_opacity: { value: 1 },
          u_ditherSeed: { value: 0 },
          u_debugAlpha: { value: 0 },
          u_aspect: { value: 1 },
          u_relayersHide: { value: 0 },
          u_joinHide: { value: 0 },
          u_joinMaskColor: { value: new Color('#060b16') },
          u_evernetTransition: { value: 0 },
          u_evernetTransitionColor: { value: new Color('#091124') },
          u_cacheTexture: { value: this.cacheRenderTarget.texture },
          u_screenPaintTexture: screenPaint.sharedUniforms.u_currPaintTexture,
          u_screenPaintTexelSize: screenPaint.sharedUniforms.u_paintTexelSize
        },
        blueNoise.sharedUniforms
      ),
      fragmentShader: FINAL_FRAG
    });
  }

  dispose() {
    if (this.cacheRenderTarget) this.cacheRenderTarget.dispose();
    if (this.blurCacheRenderTarget) this.blurCacheRenderTarget.dispose();
    if (this.blurCacheRenderTarget2) this.blurCacheRenderTarget2.dispose();
  }

  startTransition() {
    const w = postprocessing.width;
    const h = postprocessing.height;
    if (this.cacheRenderTarget.width !== w || this.cacheRenderTarget.height !== h) {
      this.cacheRenderTarget.setSize(w, h);
    }
    fboHelper.copy(postprocessing.fromRenderTarget.texture, this.cacheRenderTarget);
    postprocessing.swap();
    this.blurRatio = 0;
  }

  render(postproc, toScreen = false) {
    const w = Math.max(1, postproc.width);
    const h = Math.max(1, postproc.height);
    const u = this.material.uniforms;

    u.u_vignetteFrom.value = this.vignetteFrom;
    u.u_vignetteTo.value = this.vignetteTo;
    const diag = h / Math.hypot(w, h);
    this.vignetteAspect.set((w / h) * diag, diag);

    u.u_saturation.value = this.saturation - 1;
    u.u_contrast.value = this.contrast;
    u.u_brightness.value = this.brightness - 1;
    u.u_tintOpacity.value = this.tintOpacity;
    u.u_opacity.value = this.opacity;
    u.u_debugAlpha.value = this.debugAlpha ? 1 : 0;
    u.u_ditherSeed.value = Math.random() * 1000;
    u.u_aspect.value = w / h;
    u.u_evernetTransition.value = this.evernetTransition;

    const shouldFallbackCapture =
      !this.hasPortalCache &&
      !this.capturePortalCacheNextRender &&
      this.prevRelayersHideRatio === 0 &&
      this.relayersHideRatio > 0;

    if (this.capturePortalCacheNextRender || shouldFallbackCapture) {
      if (this.cacheRenderTarget.width !== w || this.cacheRenderTarget.height !== h) {
        this.cacheRenderTarget.setSize(w, h);
      }
      fboHelper.copy(postproc.fromTexture, this.cacheRenderTarget);
      this.hasPortalCache = true;
      this.capturePortalCacheNextRender = false;
    } else if (
      this.hasPortalCache &&
      (this.cacheRenderTarget.width !== w || this.cacheRenderTarget.height !== h)
    ) {
      // If viewport resized mid-portal, invalidate cache so next frame recaptures cleanly
      this.hasPortalCache = false;
    }

    const effectiveRelayersHide = this.hasPortalCache ? this.relayersHideRatio : 0;
    u.u_relayersHide.value = effectiveRelayersHide;
    u.u_cacheTexture.value = this.cacheRenderTarget.texture;
    this.prevRelayersHideRatio = effectiveRelayersHide;

    u.u_joinHide.value = math.fit(this.joinHideRatio, 0, 1, 0, 0.925);

    const blurAmount = Math.max(this.evernetTransition, this.blurRatio);
    u.u_texture.value = postproc.fromTexture;

    if (blurAmount > 0.001) {
      fboHelper.render(this.material, postproc.toRenderTarget, true);

      const quarterBlur = math.smoothstep(0.667, 1.0, blurAmount);
      if (quarterBlur > 0) {
        blur.blur(
          quarterBlur * 8,
          0.25,
          postproc.toRenderTarget,
          this.blurCacheRenderTarget,
          postproc.toRenderTarget
        );
      }

      const halfBlur = math.smoothstep(0.25, 0.667, blurAmount);
      if (halfBlur > 0) {
        blur.blur(
          halfBlur * 4,
          0.5,
          postproc.toRenderTarget,
          this.blurCacheRenderTarget2,
          postproc.toRenderTarget
        );
      }

      blur.blur(
        math.smoothstep(0.0, 0.333, blurAmount) * 4,
        1.0,
        postproc.toRenderTarget,
        postproc.fromRenderTarget,
        postproc.toRenderTarget
      );

      if (toScreen) {
        fboHelper.copy(postproc.toTexture, null);
      }
      postproc.swap();
    } else {
      fboHelper.render(this.material, toScreen ? null : postproc.toRenderTarget);
      postproc.swap();
    }
  }
}

// ============================================================================
// 8. Upscaler — AMD FidelityFX Super Resolution 1.0 (EASU + RCAS)
// ============================================================================
const FSR_EASU_FRAG = `
uniform sampler2D u_texture;
uniform vec2 u_inResolution;
uniform vec2 u_outResolution;

vec3 FsrEasuCF(vec2 p) {
  return texture2D(u_texture, p).rgb;
}

void FsrEasuCon(
  out vec4 con0,
  out vec4 con1,
  out vec4 con2,
  out vec4 con3,
  vec2 inputViewportInPixels,
  vec2 inputSizeInPixels,
  vec2 outputSizeInPixels
) {
  con0 = vec4(
    inputViewportInPixels.x / outputSizeInPixels.x,
    inputViewportInPixels.y / outputSizeInPixels.y,
    0.5 * inputViewportInPixels.x / outputSizeInPixels.x - 0.5,
    0.5 * inputViewportInPixels.y / outputSizeInPixels.y - 0.5
  );
  con1 = vec4(1.0, 1.0, 1.0, -1.0) / inputSizeInPixels.xyxy;
  con2 = vec4(-1.0, 2.0, 1.0, 2.0) / inputSizeInPixels.xyxy;
  con3 = vec4(0.0, 4.0, 0.0, 0.0) / inputSizeInPixels.xyxy;
}

void FsrEasuTapF(
  inout vec3 aC,
  inout float aW,
  vec2 off,
  vec2 dir,
  vec2 len,
  float lob,
  float clp,
  vec3 c
) {
  vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x)));
  v *= len;
  float d2 = min(dot(v, v), clp);
  float wB = 0.4 * d2 - 1.0;
  float wA = lob * d2 - 1.0;
  wB *= wB;
  wA *= wA;
  wB = 1.5625 * wB - 0.5625;
  float w = wB * wA;
  aC += c * w;
  aW += w;
}

void FsrEasuSetF(
  inout vec2 dir,
  inout float len,
  float w,
  float lA,
  float lB,
  float lC,
  float lD,
  float lE
) {
  float lenX = max(abs(lD - lC), abs(lC - lB));
  float dirX = lD - lB;
  dir.x += dirX * w;
  lenX = clamp(abs(dirX) / max(lenX, 1e-5), 0.0, 1.0);
  lenX *= lenX;
  len += lenX * w;

  float lenY = max(abs(lE - lC), abs(lC - lA));
  float dirY = lE - lA;
  dir.y += dirY * w;
  lenY = clamp(abs(dirY) / max(lenY, 1e-5), 0.0, 1.0);
  lenY *= lenY;
  len += lenY * w;
}

void FsrEasuF(out vec3 pix, vec2 ip, vec4 con0, vec4 con1, vec4 con2, vec4 con3) {
  vec2 pp = ip * con0.xy + con0.zw;
  vec2 fp = floor(pp);
  pp -= fp;
  vec2 p0 = fp * con1.xy + con1.zw;
  vec2 p1 = p0 + con2.xy;
  vec2 p2 = p0 + con2.zw;
  vec2 p3 = p0 + con3.xy;
  vec4 off = vec4(-0.5, 0.5, -0.5, 0.5) * con1.xxyy;

  vec3 bC = FsrEasuCF(p0 + off.xw); float bL = bC.g + 0.5 * (bC.r + bC.b);
  vec3 cC = FsrEasuCF(p0 + off.yw); float cL = cC.g + 0.5 * (cC.r + cC.b);
  vec3 iC = FsrEasuCF(p1 + off.xw); float iL = iC.g + 0.5 * (iC.r + iC.b);
  vec3 jC = FsrEasuCF(p1 + off.yw); float jL = jC.g + 0.5 * (jC.r + jC.b);
  vec3 fC = FsrEasuCF(p1 + off.yz); float fL = fC.g + 0.5 * (fC.r + fC.b);
  vec3 eC = FsrEasuCF(p1 + off.xz); float eL = eC.g + 0.5 * (eC.r + eC.b);
  vec3 kC = FsrEasuCF(p2 + off.xw); float kL = kC.g + 0.5 * (kC.r + kC.b);
  vec3 lC = FsrEasuCF(p2 + off.yw); float lL = lC.g + 0.5 * (lC.r + lC.b);
  vec3 hC = FsrEasuCF(p2 + off.yz); float hL = hC.g + 0.5 * (hC.r + hC.b);
  vec3 gC = FsrEasuCF(p2 + off.xz); float gL = gC.g + 0.5 * (gC.r + gC.b);
  vec3 oC = FsrEasuCF(p3 + off.yz); float oL = oC.g + 0.5 * (oC.r + oC.b);
  vec3 nC = FsrEasuCF(p3 + off.xz); float nL = nC.g + 0.5 * (nC.r + nC.b);

  vec2 dir = vec2(0.0);
  float len = 0.0;
  FsrEasuSetF(dir, len, (1.0 - pp.x) * (1.0 - pp.y), bL, eL, fL, gL, jL);
  FsrEasuSetF(dir, len, pp.x * (1.0 - pp.y), cL, fL, gL, hL, kL);
  FsrEasuSetF(dir, len, (1.0 - pp.x) * pp.y, fL, iL, jL, kL, nL);
  FsrEasuSetF(dir, len, pp.x * pp.y, gL, jL, kL, lL, oL);

  vec2 dir2 = dir * dir;
  float dirR = dir2.x + dir2.y;
  bool zro = dirR < (1.0 / 32768.0);
  dirR = inversesqrt(max(dirR, 1e-8));
  dirR = zro ? 1.0 : dirR;
  dir.x = zro ? 1.0 : dir.x;
  dir *= vec2(dirR);
  len = len * 0.5;
  len *= len;

  float stretch = dot(dir, dir) / max(abs(dir.x), abs(dir.y));
  vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
  float lob = 0.5 - 0.29 * len;
  float clp = 1.0 / lob;

  vec3 min4 = min(min(fC, gC), min(jC, kC));
  vec3 max4 = max(max(fC, gC), max(jC, kC));
  vec3 aC = vec3(0.0);
  float aW = 0.0;

  FsrEasuTapF(aC, aW, vec2(0.0, -1.0) - pp, dir, len2, lob, clp, bC);
  FsrEasuTapF(aC, aW, vec2(1.0, -1.0) - pp, dir, len2, lob, clp, cC);
  FsrEasuTapF(aC, aW, vec2(-1.0, 1.0) - pp, dir, len2, lob, clp, iC);
  FsrEasuTapF(aC, aW, vec2(0.0, 1.0) - pp, dir, len2, lob, clp, jC);
  FsrEasuTapF(aC, aW, vec2(0.0, 0.0) - pp, dir, len2, lob, clp, fC);
  FsrEasuTapF(aC, aW, vec2(-1.0, 0.0) - pp, dir, len2, lob, clp, eC);
  FsrEasuTapF(aC, aW, vec2(1.0, 1.0) - pp, dir, len2, lob, clp, kC);
  FsrEasuTapF(aC, aW, vec2(2.0, 1.0) - pp, dir, len2, lob, clp, lC);
  FsrEasuTapF(aC, aW, vec2(2.0, 0.0) - pp, dir, len2, lob, clp, hC);
  FsrEasuTapF(aC, aW, vec2(1.0, 0.0) - pp, dir, len2, lob, clp, gC);
  FsrEasuTapF(aC, aW, vec2(1.0, 2.0) - pp, dir, len2, lob, clp, oC);
  FsrEasuTapF(aC, aW, vec2(0.0, 2.0) - pp, dir, len2, lob, clp, nC);

  pix = min(max4, max(min4, aC / max(aW, 1e-5)));
}

void main() {
  vec3 c;
  vec4 con0, con1, con2, con3;
  FsrEasuCon(con0, con1, con2, con3, u_inResolution, u_inResolution, u_outResolution);
  FsrEasuF(c, floor(gl_FragCoord.xy), con0, con1, con2, con3);
  gl_FragColor = vec4(c, 1.0);
}
`;

const FSR_RCAS_FRAG = `
uniform sampler2D u_texture;
uniform vec2 u_outResolution;
uniform float u_sharpness;

#define FSR_RCAS_LIMIT (0.25 - (1.0 / 16.0))

vec4 FsrRcasLoadF(vec2 p) {
  return texture2D(u_texture, p / max(u_outResolution.xy, vec2(1.0)));
}

void FsrRcasCon(out float con, float sharpness) {
  con = exp2(-sharpness);
}

vec3 FsrRcasF(vec2 ip, float con) {
  vec2 sp = vec2(ip);
  vec3 b = FsrRcasLoadF(sp + vec2(0.0, -1.0)).rgb;
  vec3 d = FsrRcasLoadF(sp + vec2(-1.0, 0.0)).rgb;
  vec3 e = FsrRcasLoadF(sp).rgb;
  vec3 f = FsrRcasLoadF(sp + vec2(1.0, 0.0)).rgb;
  vec3 h = FsrRcasLoadF(sp + vec2(0.0, 1.0)).rgb;

  vec3 mn4 = min(b, min(d, min(f, h)));
  vec3 mx4 = max(b, max(d, max(f, h)));
  vec2 peakC = vec2(1.0, -4.0);
  vec3 hitMin = mn4 / max(4.0 * mx4, vec3(1e-5));
  vec3 hitMax = (peakC.x - mx4) / min(4.0 * mn4 + peakC.y, vec3(-1e-5));
  vec3 lobeRGB = max(-hitMin, hitMax);
  float lobe = max(-FSR_RCAS_LIMIT, min(max(lobeRGB.r, max(lobeRGB.g, lobeRGB.b)), 0.0)) * con;

  return (lobe * (b + d + h + f) + e) / max(4.0 * lobe + 1.0, 1e-5);
}

void main() {
  float con;
  FsrRcasCon(con, u_sharpness);
  vec3 col = FsrRcasF(gl_FragCoord.xy, con);
  gl_FragColor = vec4(col, 1.0);
}
`;

class Fsr {
  constructor() {
    this.sharpness = 1;
    this._inResolution = new Vector2(1, 1);
    this._outResolution = new Vector2(1, 1);
    this._cacheRenderTarget = fboHelper.createRenderTarget(
      1,
      1,
      false,
      postprocessing.useFloatTexture
    );
    this._easuMaterial = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_texture: { value: null },
        u_inResolution: { value: this._inResolution },
        u_outResolution: { value: this._outResolution }
      },
      fragmentShader: FSR_EASU_FRAG
    });
    this._rcasMaterial = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_texture: { value: this._cacheRenderTarget.texture },
        u_outResolution: this._easuMaterial.uniforms.u_outResolution,
        u_sharpness: { value: 1 }
      },
      fragmentShader: FSR_RCAS_FRAG
    });
  }

  dispose() {
    if (this._cacheRenderTarget) this._cacheRenderTarget.dispose();
  }

  render(inTexture, outTarget, inW, inH) {
    this._rcasMaterial.uniforms.u_sharpness.value = this.sharpness;
    if (this._inResolution.x !== inW || this._inResolution.y !== inH) {
      this._inResolution.set(inW, inH);
    }

    const outW = outTarget ? outTarget.width : fboHelper.renderer.domElement.width;
    const outH = outTarget ? outTarget.height : fboHelper.renderer.domElement.height;
    if (this._outResolution.x !== outW || this._outResolution.y !== outH) {
      this._outResolution.set(outW, outH);
      this._cacheRenderTarget.setSize(outW, outH);
    }

    this._easuMaterial.uniforms.u_texture.value = inTexture;
    fboHelper.render(this._easuMaterial, this._cacheRenderTarget, true);

    if (!outTarget && fboHelper.renderer) {
      fboHelper.renderer.setRenderTarget(null);
      fboHelper.renderer.setViewport(0, 0, outW, outH);
    }
    fboHelper.render(this._rcasMaterial, outTarget);
  }
}

class Upscaler extends PostEffect {
  constructor() {
    super();
    this.sharpness = 1;
    this.fsr = null;
    this.renderOrder = 100;
  }

  init(opts) {
    Object.assign(this, opts);
    super.init();
    this.fsr = new Fsr();
  }

  dispose() {
    if (this.fsr) this.fsr.dispose();
  }

  needsRender() {
    return settings.UP_SCALE > 1.001;
  }

  render(postproc, toScreen = false) {
    this.fsr.sharpness = this.sharpness;
    this.fsr.render(
      postproc.fromTexture,
      toScreen ? null : postproc.toRenderTarget,
      postproc.width,
      postproc.height
    );
    postproc.swap();
  }
}

// ============================================================================
// Postprocessing Pipeline Manager
// ============================================================================
class Postprocessing {
  constructor() {
    this.width = 1;
    this.height = 1;
    this.scene = null;
    this.camera = null;

    this.resolution = new Vector2(1, 1);
    this.texelSize = new Vector2(1, 1);
    this.aspect = new Vector2(1, 1);

    this.onBeforeSceneRendered = new Signal();
    this.onAfterSceneRendered = new Signal();
    this.onAfterRendered = new Signal();

    this.sceneCacheRenderTarget = null;
    this.sceneCacheBlurCacheRenderTarget = null;
    this.sceneCacheBlurredRenderTarget = null;
    this.sceneCacheBlurredTextureSize = new Vector2(0, 0);

    this.sceneRenderTarget = null;
    this.fromRenderTarget = null;
    this.toRenderTarget = null;

    this.useDepthTexture = true;
    this.depthTexture = null;
    this.fromTexture = null;
    this.toTexture = null;
    this.sceneTexture = null;

    this.queue = [];
    this._activeEffects = [];
    this.hasSizeChanged = true;
    this.useMSAA = false;
    this.useFloatTexture = false;
    this.postProfile = new PostProfile();
    this._cachedVignetteColorHex = '';
    this._cachedTintColorHex = '';
    this._cachedBgColorHex = '';
    this._cachedClearColorHex = '';
    this._clearColor = new Color();

    this.smaa = null;
    this.bokeh = null;
    this.bloom = null;
    this.radialBlur = null;
    this.screenPaintDistortion = null;
    this.cameraMotionBlur = null;
    this.waterPass = null;
    this.final = null;
    this.upscaler = null;

    this.sharedUniforms = {
      u_sceneTexture: { value: null },
      u_sceneCacheTexture: { value: null },
      u_sceneCacheBlurredTexture: { value: null },
      u_sceneCacheBlurredTextureSize: { value: this.sceneCacheBlurredTextureSize },
      u_fromTexture: { value: null },
      u_toTexture: { value: null },
      u_sceneDepthTexture: { value: null },
      u_cameraNear: { value: 1 },
      u_cameraFar: { value: 4000 },
      u_cameraFovRad: { value: 1 },
      u_resolution: { value: this.resolution },
      u_texelSize: { value: this.texelSize },
      u_aspect: { value: this.aspect }
    };
  }

  init(scene, camera) {
    this.scene = scene;
    this.camera = camera;

    this.sceneRenderTarget = this.useMSAA
      ? fboHelper.createMultisampleRenderTarget(1, 1, false, this.useFloatTexture)
      : fboHelper.createRenderTarget(1, 1, false, this.useFloatTexture);

    this.sceneRenderTarget.depthBuffer = true;
    this.useMSAA = this.sceneRenderTarget.samples > 0;
    this.sharedUniforms.u_sceneTexture.value = this.sceneRenderTarget.texture;

    this.fromRenderTarget = fboHelper.createRenderTarget(1, 1, false, this.useFloatTexture);
    this.toRenderTarget = this.fromRenderTarget.clone();

    this.useDepthTexture = Boolean(
      this.useDepthTexture &&
        fboHelper.renderer &&
        (fboHelper.renderer.capabilities.isWebGL2 ||
          fboHelper.renderer.extensions.get('WEBGL_depth_texture'))
    );

    this.fromTexture = this.fromRenderTarget.texture;
    this.toTexture = this.toRenderTarget.texture;
    this.sceneTexture = this.sceneRenderTarget.texture;

    this.sceneCacheRenderTarget = this.fromRenderTarget.clone();
    this.sceneCacheBlurCacheRenderTarget = this.fromRenderTarget.clone();
    this.sceneCacheBlurredRenderTarget = this.fromRenderTarget.clone();

    this.sharedUniforms.u_sceneCacheTexture.value = this.sceneCacheRenderTarget.texture;
    this.sharedUniforms.u_sceneCacheBlurredTexture.value =
      this.sceneCacheBlurredRenderTarget.texture;

    if (this.useDepthTexture && fboHelper.renderer) {
      const depthTex = new DepthTexture(1, 1);
      if (fboHelper.renderer.capabilities.isWebGL2) {
        depthTex.type = UnsignedIntType;
      } else {
        depthTex.format = DepthStencilFormat;
        depthTex.type = UnsignedInt248Type;
      }
      depthTex.minFilter = NearestFilter;
      depthTex.magFilter = NearestFilter;
      this.sceneRenderTarget.depthTexture = depthTex;
      this.depthTexture = depthTex;
      this.sharedUniforms.u_sceneDepthTexture.value = depthTex;
    }
  }

  addQueue() {
    if (this.useDepthTexture) {
      const bokeh = new Bokeh();
      bokeh.quality = browser.isMobile ? 0 : 1;
      bokeh.init();
      this.bokeh = bokeh;
      this.queue.push(bokeh);
    }

    const waterPass = new WaterPass();
    waterPass.init();
    this.waterPass = waterPass;
    this.queue.push(waterPass);

    const bloom = new Bloom();
    if (
      properties.renderer &&
      !properties.renderer.capabilities.isWebGL2 &&
      !properties.renderer.extensions.get('OES_texture_float_linear') &&
      !properties.renderer.extensions.get('OES_texture_half_float_linear')
    ) {
      bloom.USE_HD = false;
    }
    bloom.init();
    this.bloom = bloom;
    this.queue.push(bloom);

    const radialBlur = new RadialBlur();
    radialBlur.init();
    this.radialBlur = radialBlur;
    this.queue.push(radialBlur);

    const spDistortion = new ScreenPaintDistortion();
    spDistortion.init();
    this.screenPaintDistortion = spDistortion;
    this.queue.push(spDistortion);

    if (this.useDepthTexture && !browser.isMobile) {
      const motionBlur = new CameraMotionBlur();
      motionBlur.init();
      this.cameraMotionBlur = motionBlur;
      this.queue.push(motionBlur);
    }

    const finalPass = new Final();
    finalPass.init();
    this.final = finalPass;
    this.queue.push(finalPass);

    // Always queued with dynamic needsRender() (settings.UP_SCALE > 1) so PerfMonitor adaptive quality works seamlessly
    const upscaler = new Upscaler();
    upscaler.init();
    this.upscaler = upscaler;
    this.queue.push(upscaler);
  }

  updateSmaaTextures() {
    if (this.smaa && typeof this.smaa.updateTextures === 'function') {
      this.smaa.updateTextures();
    }
  }

  getCompileMaterials() {
    const mats = [];
    const seen = new Set();
    const addMat = (mat) => {
      if (mat && mat.isMaterial && !seen.has(mat)) {
        seen.add(mat);
        mats.push(mat);
      }
    };

    for (let i = 0; i < this.queue.length; i++) {
      const fx = this.queue[i];
      if (!fx) continue;
      addMat(fx.material);
      addMat(fx.cocMaterial);
      addMat(fx.simMaterial);
      addMat(fx.blurMaterial);
      addMat(fx.highPassMaterial);
      if (Array.isArray(fx.blurMaterials)) {
        for (let j = 0; j < fx.blurMaterials.length; j++) {
          addMat(fx.blurMaterials[j]);
        }
      }
      if (fx.fsr) {
        addMat(fx.fsr._easuMaterial);
        addMat(fx.fsr._rcasMaterial);
      }
    }

    return mats;
  }

  syncProfile() {
    const p = this.postProfile;
    const {
      smaa,
      bokeh,
      bloom,
      screenPaintDistortion,
      cameraMotionBlur,
      final: finalPass,
      radialBlur,
      upscaler
    } = this;

    if (bloom) {
      bloom.amount = p.bloomAmount;
      bloom.radius = p.bloomRadius;
      bloom.threshold = p.bloomThreshold;
      bloom.smoothWidth = p.bloomSmoothWidth;
      bloom.lumaStrength = p.bloomLumaStrength;
      bloom.selectiveStrength = p.bloomSelectiveStrength;
      bloom.saturation = p.bloomSaturation;
      bloom.haloWidth = p.haloWidth;
      bloom.haloRGBShift = p.haloRGBShift;
      bloom.haloLeftColorHex = p.haloLeftColorHex;
      bloom.haloMidColorHex = p.haloMidColorHex;
      bloom.haloRightColorHex = p.haloRightColorHex;
      bloom.haloStrength = p.haloStrength;
      bloom.haloMaskInner = p.haloMaskInner;
      bloom.haloMaskOuter = p.haloMaskOuter;
    }

    if (screenPaintDistortion) {
      screenPaintDistortion.amount = p.screenPaintDistortionAmount;
      screenPaintDistortion.rgbShift = p.screenPaintDistortionRGBShift;
      screenPaintDistortion.colorMultiplier = p.screenPaintDistortionColorMultiplier;
      screenPaintDistortion.multiplier = p.screenPaintDistortionMultiplier;
    }

    if (smaa) {
      smaa.threshold = p.smaaThreshold;
    }

    if (cameraMotionBlur) {
      cameraMotionBlur.amount = p.cameraMotionBlurAmount;
    }

    if (finalPass) {
      finalPass.vignetteFrom = p.vignetteFrom;
      finalPass.vignetteTo = p.vignetteTo;
      if (this._cachedVignetteColorHex !== p.vignetteColorHex) {
        this._cachedVignetteColorHex = p.vignetteColorHex;
        finalPass.vignetteColor.setStyle(p.vignetteColorHex);
      }
      finalPass.saturation = p.saturation;
      finalPass.contrast = p.contrast;
      finalPass.brightness = p.brightness;
      if (this._cachedTintColorHex !== p.tintColorHex) {
        this._cachedTintColorHex = p.tintColorHex;
        finalPass.tintColor.setStyle(p.tintColorHex);
      }
      finalPass.tintOpacity = p.tintOpacity;
      finalPass.blurRatio = p.blurRatio;
      finalPass.opacity = properties.opacity;
      if (this._cachedBgColorHex !== properties.bgColorHex) {
        this._cachedBgColorHex = properties.bgColorHex;
        finalPass.bgColor.setStyle(properties.bgColorHex);
      }
      finalPass.debugAlpha = properties.debugAlpha;
    }

    if (bokeh) {
      const waterAmt = this.waterPass ? this.waterPass.amount : 0;
      const waterBokehScale = 1 - 0.85 * math.smoothstep(0.0, 0.42, waterAmt);
      bokeh.amount = p.bokehAmount * waterBokehScale;
      bokeh.fNumber = p.bokehFNumber;
      bokeh.focusDistance = p.bokehFocusDistance;
      bokeh.focalLength = p.bokehFocalLength;
      bokeh.kFilmHeight = p.bokehKFilmHeight;
    }

    if (radialBlur) {
      radialBlur.amount = p.radialBlurAmount;
      radialBlur.fromRadius = p.radialBlurFromRadius;
      radialBlur.toRadius = p.radialBlurToRadius;
      radialBlur.fromStrength = p.radialBlurFromStrength;
      radialBlur.toStrength = p.radialBlurToStrength;
      radialBlur.center.set(p.radialBlurCenterX, p.radialBlurCenterY);
    }

    if (upscaler) {
      upscaler.sharpness = p.upscalerSharpness;
    }
  }

  swap() {
    const tmp = this.fromRenderTarget;
    this.fromRenderTarget = this.toRenderTarget;
    this.toRenderTarget = tmp;
    this.fromTexture = this.fromRenderTarget.texture;
    this.toTexture = this.toRenderTarget.texture;
    this.sharedUniforms.u_fromTexture.value = this.fromTexture;
    this.sharedUniforms.u_toTexture.value = this.toTexture;
  }

  setSize(width, height) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (this.width === w && this.height === h) return;

    this.hasSizeChanged = true;
    this.width = w;
    this.height = h;
    this.resolution.set(w, h);
    this.texelSize.set(1 / w, 1 / h);

    const diagScale = (h / Math.hypot(w, h)) * 2;
    this.aspect.set((w / h) * diagScale, diagScale);

    this.sceneRenderTarget.setSize(w, h);
    this.fromRenderTarget.setSize(w, h);
    this.toRenderTarget.setSize(w, h);

    const halfW = Math.max(1, w >> 1);
    const halfH = Math.max(1, h >> 1);
    this.sceneCacheRenderTarget.setSize(w, h);
    this.sceneCacheBlurCacheRenderTarget.setSize(halfW, halfH);
    this.sceneCacheBlurredRenderTarget.setSize(halfW, halfH);
  }

  dispose() {
    for (let i = 0; i < this.queue.length; i++) {
      if (this.queue[i] && typeof this.queue[i].dispose === 'function') {
        this.queue[i].dispose();
      }
    }
    if (this.fromRenderTarget) this.fromRenderTarget.dispose();
    if (this.toRenderTarget) this.toRenderTarget.dispose();
    if (this.sceneRenderTarget) this.sceneRenderTarget.dispose();
    if (this.sceneCacheRenderTarget) this.sceneCacheRenderTarget.dispose();
    if (this.sceneCacheBlurCacheRenderTarget) this.sceneCacheBlurCacheRenderTarget.dispose();
    if (this.sceneCacheBlurredRenderTarget) this.sceneCacheBlurredRenderTarget.dispose();
  }

  blendProfile(profile, ratio = 1) {
    if (!properties.skipProfileUpdate) {
      this.postProfile.blend(profile, ratio);
    }
  }

  cacheScene(copyRaw = true, blurRadius = 4) {
    if (!fboHelper.renderer) return;
    const renderer = fboHelper.renderer;
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.sceneRenderTarget);
    fboHelper.clearMultisampleRenderTargetState();

    if (copyRaw) {
      fboHelper.copy(this.sceneRenderTarget.texture, this.sceneCacheRenderTarget);
      this.hasSceneCache = true;
    }

    if (blurRadius) {
      blur.blur(
        blurRadius,
        0.5,
        this.sceneRenderTarget,
        this.sceneCacheBlurCacheRenderTarget,
        this.sceneCacheBlurredRenderTarget,
        true
      );
      this.sceneCacheBlurredTextureSize.set(
        this.sceneCacheBlurredRenderTarget.width,
        this.sceneCacheBlurredRenderTarget.height
      );
      this.hasSceneCacheBlurred = true;
    }

    renderer.setRenderTarget(prevTarget);
  }

  render(scene, camera, toScreen = true) {
    if (!fboHelper.renderer) return;
    this.scene = scene;
    this.camera = camera;

    // Ensure camera world & inverse matrices are fresh before CameraMotionBlur.needsRender()
    if (camera && camera.matrixAutoUpdate) {
      camera.updateMatrixWorld();
    }

    const queue = this.queue;
    const activeEffects = this._activeEffects;
    let activeCount = 0;
    let needsSort = false;
    let prevOrder = -Infinity;

    for (let i = 0, len = queue.length; i < len; i++) {
      const effect = queue[i];
      if (effect && effect.enabled && effect.needsRender(this)) {
        const order = effect.renderOrder;
        if (order < prevOrder) needsSort = true;
        prevOrder = order;
        activeEffects[activeCount++] = effect;
      }
    }
    activeEffects.length = activeCount;

    if (needsSort && activeCount > 1) {
      // Zero-allocation stable insertion sort
      for (let i = 1; i < activeCount; i++) {
        const cur = activeEffects[i];
        const curOrder = cur.renderOrder;
        let j = i - 1;
        while (j >= 0 && activeEffects[j].renderOrder > curOrder) {
          activeEffects[j + 1] = activeEffects[j];
          j--;
        }
        activeEffects[j + 1] = cur;
      }
    }

    const su = this.sharedUniforms;
    su.u_sceneTexture.value = this.sceneRenderTarget.texture;
    su.u_cameraNear.value = camera.near;
    su.u_cameraFar.value = camera.far;
    su.u_cameraFovRad.value = (camera.fov / 180) * Math.PI;

    this.onBeforeSceneRendered.dispatch();

    if (activeCount > 0) {
      if (this._cachedClearColorHex !== properties.bgColorHex) {
        this._cachedClearColorHex = properties.bgColorHex;
        this._clearColor.setStyle(properties.bgColorHex);
      }
      fboHelper.renderer.setClearColor(this._clearColor, 1);
      fboHelper.renderer.setRenderTarget(this.sceneRenderTarget);
      fboHelper.renderer.render(scene, camera);

      if (this.useMSAA) {
        fboHelper.copy(this.sceneRenderTarget.texture, this.fromRenderTarget, true);
      } else {
        // Zero-copy scene handoff: first effect reads sceneRenderTarget.texture and writes toRenderTarget
        this.fromTexture = this.sceneRenderTarget.texture;
        su.u_fromTexture.value = this.fromTexture;
      }
      this.onAfterSceneRendered.dispatch(this.sceneRenderTarget);

      const savedColorState = fboHelper.getColorState();
      fboHelper.renderer.autoClear = false;

      for (let i = 0; i < activeCount; i++) {
        const isLastToScreen = i === activeCount - 1 && toScreen;
        activeEffects[i].render(this, isLastToScreen);
      }

      if (!toScreen) {
        fboHelper.renderer.setRenderTarget(null);
      }
      fboHelper.setColorState(savedColorState);
    } else {
      fboHelper.renderer.setRenderTarget(null);
      fboHelper.renderer.render(scene, camera);
      this.onAfterSceneRendered.dispatch();
    }

    this.onAfterRendered.dispatch();
    this.hasSizeChanged = false;
  }
}

export const postprocessing = new Postprocessing();
properties.postprocessing = postprocessing;

// ============================================================================
// Visuals — 3-Scene Nocturnal Orchestrator & Dynamic PostProfile Choreographer
// ============================================================================
const DEFAULT_POST_PROFILE = new PostProfile();

class Visuals {
  constructor() {
    this.container = new Object3D();
    this.isStartAnimationFinished = false;
  }

  preInit() {
    scene1.preInit();
    scene2.preInit();
    scene3.preInit();
    heroMountain.preInit();

    this.container.add(scene1.container);
    this.container.add(scene2.container);
    this.container.add(scene3.container);
    this.container.add(heroMountain.container);
  }

  init() {
    scene1.init();
    scene2.init();
    scene3.init();
    heroMountain.init();
  }

  resize(width, height) {
    scene1.resize(width, height);
    scene2.resize(width, height);
    scene3.resize(width, height);
    heroMountain.resize(width, height);
  }

  preUpdate(dt) {
    this.isStartAnimationFinished = properties.startTime > 1.5;

    DEFAULT_POST_PROFILE.screenPaintDistortionAmount = math.fit(scene3.joinRatio, 0, 1, 0, 1);
    DEFAULT_POST_PROFILE.cameraMotionBlurAmount = 0.35;
    DEFAULT_POST_PROFILE.blurRatio = 0;
    DEFAULT_POST_PROFILE.radialBlurAmount = 0;
    DEFAULT_POST_PROFILE.bokehFocusDistance =
      cameraControls.bokehFocusDistance || properties.bokehFocusDistance || 800;
    DEFAULT_POST_PROFILE.haloStrength = 0.15;
    DEFAULT_POST_PROFILE.vignetteFrom = math.fit(
      properties.startTime,
      0.5,
      1.5,
      1.0,
      0.54278,
      ease.cubicOut
    );

    if (scene1.activeRatio < 1) {
      DEFAULT_POST_PROFILE.bloomAmount = 1.05;
      DEFAULT_POST_PROFILE.bloomThreshold = 0.58;
      DEFAULT_POST_PROFILE.bloomLumaStrength = 0.22;
      DEFAULT_POST_PROFILE.bloomSelectiveStrength = 0.54;
      DEFAULT_POST_PROFILE.haloStrength = math.fit(scene1.dimRatio, 0, 1, 0.10, 0.22);
      DEFAULT_POST_PROFILE.bloomSaturation = 0.80744;
      DEFAULT_POST_PROFILE.bloomRadius = 0.08969;
      DEFAULT_POST_PROFILE.bloomSmoothWidth = 0.42;

      const valleyFocusDist =
        cameraControls.bokehFocusDistance || properties.bokehFocusDistance || 740;
      const scrollOpticalEngage = ease.sineInOut(
        math.fit(scene1.activeRatio, 0.02, 0.11, 0, 1)
      );
      DEFAULT_POST_PROFILE.bokehAmount = scrollOpticalEngage;
      DEFAULT_POST_PROFILE.bokehFocusDistance = valleyFocusDist;
      DEFAULT_POST_PROFILE.bokehFNumber = 3.8;
      DEFAULT_POST_PROFILE.bokehFocalLength = 16.0;
      DEFAULT_POST_PROFILE.bokehKFilmHeight = 25;

      const radialFlight =
        scrollOpticalEngage *
        (1.0 - ease.cubicInOut(math.fit(scene1.activeRatio, 0.16, 0.34, 0, 1)));
      DEFAULT_POST_PROFILE.radialBlurAmount = radialFlight * 0.42;
      DEFAULT_POST_PROFILE.radialBlurCenterX = 0;
      DEFAULT_POST_PROFILE.radialBlurCenterY = 0;
      DEFAULT_POST_PROFILE.radialBlurFromRadius = 1.15;
      DEFAULT_POST_PROFILE.radialBlurFromStrength = 0;
      DEFAULT_POST_PROFILE.radialBlurToRadius = 2.05;
      DEFAULT_POST_PROFILE.radialBlurToStrength = 1.6;

      DEFAULT_POST_PROFILE.blurRatio = ease.sineInOut(
        math.fit(scene1.activeRatio, 0.84, 0.955, 0, 1)
      );

      DEFAULT_POST_PROFILE.cameraMotionBlurAmount = math.fit(
        scene1.activeRatio,
        scene1Title.ANIMATION_THRESHOLD,
        scene1Title.ANIMATION_THRESHOLD + 0.08,
        0,
        0.32
      );
    } else if (scene2.activeRatio < 1) {
      DEFAULT_POST_PROFILE.bokehAmount = 0;
      DEFAULT_POST_PROFILE.bloomAmount = 0.98;
      DEFAULT_POST_PROFILE.bloomThreshold = 0.62;
      DEFAULT_POST_PROFILE.bloomLumaStrength = 0.18;
      DEFAULT_POST_PROFILE.bloomSelectiveStrength = 0.38;
      DEFAULT_POST_PROFILE.bloomSaturation = 0.82;
      DEFAULT_POST_PROFILE.bloomRadius = 0.08969;
      DEFAULT_POST_PROFILE.bloomSmoothWidth = 0.42;
      DEFAULT_POST_PROFILE.haloStrength = 0;

      if (properties.hasInitialized) {
        const entryRadial = math.fit(scene2.activeRatio, 0.1, 0.15, 1, 0);
        const t0 = scene2.trails[0] ? scene2.trails[0].activeRatio : 0;
        const t1 = scene2.trails[1] ? scene2.trails[1].activeRatio : 0;
        const t2 = scene2.trails[2] ? scene2.trails[2].activeRatio : 0;

        DEFAULT_POST_PROFILE.radialBlurAmount = Math.max(entryRadial, t0, t1, t2);
        const aspectSpan = (properties.width / Math.max(1, properties.height)) * 2;

        if (entryRadial > 0) {
          DEFAULT_POST_PROFILE.radialBlurCenterX = 0;
          DEFAULT_POST_PROFILE.radialBlurCenterY = 0;
          DEFAULT_POST_PROFILE.radialBlurFromRadius = 0.5;
          DEFAULT_POST_PROFILE.radialBlurFromStrength = 1;
          DEFAULT_POST_PROFILE.radialBlurToRadius = 1.5;
          DEFAULT_POST_PROFILE.radialBlurToStrength = 0;
        } else if (t0 > 0) {
          DEFAULT_POST_PROFILE.radialBlurCenterX = 0;
          DEFAULT_POST_PROFILE.radialBlurCenterY = -2;
          DEFAULT_POST_PROFILE.radialBlurFromRadius = 1;
          DEFAULT_POST_PROFILE.radialBlurFromStrength = 1;
          DEFAULT_POST_PROFILE.radialBlurToRadius = 2;
          DEFAULT_POST_PROFILE.radialBlurToStrength = 0;
        } else if (t1 > 0) {
          DEFAULT_POST_PROFILE.radialBlurCenterX = 1;
          DEFAULT_POST_PROFILE.radialBlurCenterY = 1;
          DEFAULT_POST_PROFILE.radialBlurFromRadius = Math.hypot(aspectSpan * 0.5, 1.25);
          DEFAULT_POST_PROFILE.radialBlurFromStrength = 0;
          DEFAULT_POST_PROFILE.radialBlurToRadius = Math.hypot(aspectSpan, 2);
          DEFAULT_POST_PROFILE.radialBlurToStrength = 1;
        } else if (t2 > 0) {
          DEFAULT_POST_PROFILE.radialBlurCenterX = -1;
          DEFAULT_POST_PROFILE.radialBlurCenterY = 1;
          DEFAULT_POST_PROFILE.radialBlurFromRadius = Math.hypot(aspectSpan * 0.5, 1.25);
          DEFAULT_POST_PROFILE.radialBlurFromStrength = 0;
          DEFAULT_POST_PROFILE.radialBlurToRadius = Math.hypot(aspectSpan, 2);
          DEFAULT_POST_PROFILE.radialBlurToStrength = 1;
        }
      }
    } else {
      DEFAULT_POST_PROFILE.bloomAmount = 0.95;
      DEFAULT_POST_PROFILE.bloomThreshold = 0.62;
      DEFAULT_POST_PROFILE.bloomLumaStrength = 0.18;
      DEFAULT_POST_PROFILE.bloomSelectiveStrength = 0.38;
      DEFAULT_POST_PROFILE.bloomSaturation = 0.80;
      DEFAULT_POST_PROFILE.bloomRadius = 0;
      DEFAULT_POST_PROFILE.bloomSmoothWidth = 0.34;

      const s3DofRamp = math.smoothstep(0.20, 0.48, scene3.activeRatio);
      DEFAULT_POST_PROFILE.bokehAmount = math.mix(0.14, 1.0, s3DofRamp);
      DEFAULT_POST_PROFILE.bokehFNumber = math.mix(16, 10, s3DofRamp);
      DEFAULT_POST_PROFILE.bokehFocalLength = math.mix(32, 100, s3DofRamp);
      DEFAULT_POST_PROFILE.bokehKFilmHeight = 40;

      DEFAULT_POST_PROFILE.radialBlurAmount = math.fit(scene3.activeRatio, 0.5, 1, 0, 1);
      DEFAULT_POST_PROFILE.radialBlurCenterX = 0;
      DEFAULT_POST_PROFILE.radialBlurCenterY = 0;
      DEFAULT_POST_PROFILE.radialBlurFromRadius = 0.75;
      DEFAULT_POST_PROFILE.radialBlurFromStrength = 0;
      DEFAULT_POST_PROFILE.radialBlurToRadius = 2;
      DEFAULT_POST_PROFILE.radialBlurToStrength = 2;
    }

    postprocessing.blendProfile(DEFAULT_POST_PROFILE, 1);
    scene1.preUpdate(dt);
    scene2.preUpdate(dt);
    scene3.preUpdate(dt);
    postprocessing.syncProfile();

    if (browser.isMobile) {
      const joinActive =
        DEFAULT_POST_PROFILE.screenPaintDistortionAmount > 0.001 ||
        Boolean(postprocessing.final && postprocessing.final.joinHideRatio > 0.001);
      screenPaint.setMobileActive(joinActive);
    }
  }

  update(dt) {
    scene1.update(dt);
    scene2.update(dt);
    scene3.update(dt);
    heroMountain.update(dt);
  }
}

export const visuals = new Visuals();
export { PostEffect, PostProfile };
