import { RawShaderMaterial, Vector2, Vector3, Vector4, NoBlending } from 'three';
import { browser } from './settings.js';
import { properties } from './properties.js';
import { math } from './math.js';
import { input } from './input.js';
import { fboHelper, blur } from './fboHelper.js';

const SCREEN_PAINT_FRAG = `
uniform sampler2D u_lowPaintTexture;
uniform sampler2D u_prevPaintTexture;
uniform vec2 u_paintTexelSize;
uniform vec4 u_drawFrom;
uniform vec4 u_drawTo;
uniform float u_pushStrength;
uniform vec3 u_dissipations;
uniform vec2 u_vel;
uniform float u_minDecay;
varying vec2 v_uv;

vec2 sdSegment(in vec2 p, in vec2 a, in vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float denom = max(dot(ba, ba), 1e-6);
  float h = clamp(dot(pa, ba) / denom, 0.0, 1.0);
  return vec2(length(pa - ba * h), h);
}

#ifdef USE_NOISE
uniform float u_curlScale;
uniform float u_curlStrength;

vec2 hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy) * 2.0 - 1.0;
}

vec3 noised(in vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

  vec2 ga = hash(i + vec2(0.0, 0.0));
  vec2 gb = hash(i + vec2(1.0, 0.0));
  vec2 gc = hash(i + vec2(0.0, 1.0));
  vec2 gd = hash(i + vec2(1.0, 1.0));

  float va = dot(ga, f - vec2(0.0, 0.0));
  float vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0));
  float vd = dot(gd, f - vec2(1.0, 1.0));

  return vec3(
    va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * (va - vb - vc + vd),
    ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) +
      du * (u.yx * (va - vb - vc + vd) + vec2(vb, vc) - va)
  );
}
#endif

void main() {
  float d = 0.0;
  vec2 radiusWeight = vec2(0.0);
  if (u_drawTo.w > 0.0) {
    vec2 res = sdSegment(gl_FragCoord.xy, u_drawFrom.xy, u_drawTo.xy);
    radiusWeight = mix(u_drawFrom.zw, u_drawTo.zw, res.y);
    d = 1.0 - smoothstep(-0.01, max(radiusWeight.x, 0.0001), res.x);
  }

  vec4 lowData = texture2D(u_lowPaintTexture, v_uv);
  vec2 velInv = (0.5 - lowData.xy) * u_pushStrength;

  #ifdef USE_NOISE
  vec3 noise3 = noised(gl_FragCoord.xy * u_curlScale * (1.0 - lowData.xy));
  vec2 noise = noised(gl_FragCoord.xy * u_curlScale * (2.0 - lowData.xy * (0.5 + noise3.x) + noise3.yz * 0.1)).yz;
  velInv += noise * (lowData.z + lowData.w) * u_curlStrength;
  #endif

  vec4 data = texture2D(u_prevPaintTexture, v_uv + velInv * u_paintTexelSize);
  data.xy -= 0.5;

  vec4 delta = (u_dissipations.xxyz - 1.0) * data;
  vec2 newVel = u_vel * d;
  delta += vec4(newVel, radiusWeight.yy * d);
  delta.zw = sign(delta.zw) * max(vec2(u_minDecay), abs(delta.zw));

  data += delta;
  data.xy += 0.5;
  gl_FragColor = clamp(data, vec4(0.0), vec4(1.0));
}
`;

const _velDelta = new Vector2();
const IDLE_SLEEP_SECONDS = 2.75;

class ScreenPaint {
  constructor() {
    this._lowRenderTarget = null;
    this._lowBlurRenderTarget = null;
    this._prevPaintRenderTarget = null;
    this._currPaintRenderTarget = null;
    this._material = null;
    this._useFloat = false;

    this._fromDrawData = new Vector4(0, 0, 0, 0);
    this._toDrawData = new Vector4(0, 0, 0, 0);
    this._lastStrokePoint = new Vector4(0, 0, 0, 0);

    this.drawEnabled = true;
    this.needsMouseDown = false;
    this.enabled = true;
    this.mobileActive = false;

    // Exact Everswap ScreenPaint physical constants (useNoise = false -> laminar silky trail)
    this.minRadius = 0;
    this.maxRadius = 100;
    this.radiusDistanceRange = 100;
    this.pushStrength = 25;
    this.accelerationDissipation = 0.8;
    this.velocityDissipation = 0.985;
    this.weight1Dissipation = 0.985;
    this.weight2Dissipation = 0.5;

    this.useNoise = false;
    this.curlScale = 0.1;
    this.curlStrength = 5;
    this._prevUseNoise = null;

    this._smoothedSpeed = 0;
    this._hasActiveStroke = false;
    this._gapTime = 0;
    this._idleTime = 0;
    this._isSleeping = true;
    this._needsClear = true;

    this.sharedUniforms = {
      u_paintTexelSize: { value: new Vector2(1, 1) },
      u_prevPaintTexture: { value: null },
      u_currPaintTexture: { value: null },
      u_lowPaintTexture: { value: null }
    };
  }

  init() {
    this._useFloat = Boolean(fboHelper.isWebGL2);
    this._lowRenderTarget = fboHelper.createRenderTarget(1, 1, false, this._useFloat);
    this._lowBlurRenderTarget = fboHelper.createRenderTarget(1, 1, false, this._useFloat);
    this._prevPaintRenderTarget = fboHelper.createRenderTarget(1, 1, false, this._useFloat);
    this._currPaintRenderTarget = fboHelper.createRenderTarget(1, 1, false, this._useFloat);

    this.sharedUniforms.u_lowPaintTexture.value = this._lowRenderTarget.texture;
    this.sharedUniforms.u_prevPaintTexture.value = this._prevPaintRenderTarget.texture;
    this.sharedUniforms.u_currPaintTexture.value = this._currPaintRenderTarget.texture;

    const defines = {};
    if (this.useNoise) {
      defines.USE_NOISE = true;
    }
    this._prevUseNoise = this.useNoise;

    this._material = new RawShaderMaterial({
      uniforms: {
        u_lowPaintTexture: { value: this._lowRenderTarget.texture },
        u_prevPaintTexture: this.sharedUniforms.u_prevPaintTexture,
        u_paintTexelSize: this.sharedUniforms.u_paintTexelSize,
        u_drawFrom: { value: this._fromDrawData },
        u_drawTo: { value: this._toDrawData },
        u_pushStrength: { value: this.pushStrength },
        u_curlScale: { value: this.curlScale },
        u_curlStrength: { value: this.curlStrength },
        u_vel: { value: new Vector2(0, 0) },
        u_dissipations: {
          value: new Vector3(
            this.velocityDissipation,
            this.weight1Dissipation,
            this.weight2Dissipation
          )
        },
        u_minDecay: { value: 0.004 }
      },
      defines,
      vertexShader: fboHelper.vertexShader,
      fragmentShader: fboHelper.precisionPrefix + SCREEN_PAINT_FRAG,
      depthTest: false,
      depthWrite: false,
      blending: NoBlending
    });

    properties.initCallFuncList.push(this._material);
    // Defer initial WebGL clearColor draws until after Preloader shader compile phase
    this._needsClear = true;
  }

  resize(width, height) {
    if (!this._currPaintRenderTarget) return;
    const paintW = Math.max(2, width >> 2);
    const paintH = Math.max(2, height >> 2);
    const lowW = Math.max(2, width >> 4);
    const lowH = Math.max(2, height >> 4);

    if (
      paintW !== this._currPaintRenderTarget.width ||
      paintH !== this._currPaintRenderTarget.height
    ) {
      this._currPaintRenderTarget.setSize(paintW, paintH);
      this._prevPaintRenderTarget.setSize(paintW, paintH);
      this._lowRenderTarget.setSize(lowW, lowH);
      this._lowBlurRenderTarget.setSize(lowW, lowH);
      this.sharedUniforms.u_paintTexelSize.value.set(1 / paintW, 1 / paintH);
      if (properties.hasStarted) {
        this.clear();
      } else {
        this._needsClear = true;
      }
    }
  }

  getCompileMaterials() {
    return this._material ? [this._material] : [];
  }

  ensureCleared() {
    if (this._needsClear) {
      this.clear();
    }
  }

  clear() {
    if (!this._lowRenderTarget || !this._material) return;
    fboHelper.clearColor(0.5, 0.5, 0, 0, this._lowRenderTarget, true);
    fboHelper.clearColor(0.5, 0.5, 0, 0, this._lowBlurRenderTarget, true);
    fboHelper.clearColor(0.5, 0.5, 0, 0, this._prevPaintRenderTarget, true);
    fboHelper.clearColor(0.5, 0.5, 0, 0, this._currPaintRenderTarget, false);
    this.sharedUniforms.u_prevPaintTexture.value = this._prevPaintRenderTarget.texture;
    this.sharedUniforms.u_currPaintTexture.value = this._currPaintRenderTarget.texture;
    this._material.uniforms.u_vel.value.set(0, 0);
    this._fromDrawData.set(0, 0, 0, 0);
    this._toDrawData.set(0, 0, 0, 0);
    this._lastStrokePoint.set(0, 0, 0, 0);
    this._smoothedSpeed = 0;
    this._hasActiveStroke = false;
    this._gapTime = 0;
    this._idleTime = 0;
    this._isSleeping = true;
    this._needsClear = false;
  }

  setMobileActive(active) {
    this.mobileActive = Boolean(active);
  }

  update(dt) {
    if (!this.enabled || !this._material || !this._currPaintRenderTarget) return;

    if (this._needsClear) {
      this.clear();
    }

    // On mobile, keep ScreenPaint in clean neutral idle-sleep outside HomeJoin
    // so touch-scrolling in Hero/Scene1/Scene2 never wakes the 3 FBO passes
    if (browser.isMobile && !this.mobileActive) {
      if (!this._isSleeping) {
        this.clear();
      }
      return;
    }

    const canDraw =
      this.drawEnabled &&
      input.hadMoved &&
      (!(this.needsMouseDown || browser.isMobile) || (input.isDown && input.wasDown));

    const pixelDist = canDraw ? input.mousePixelXY.distanceTo(input.prevMousePixelXY) : 0;
    const maxJump = Math.max(properties.viewportWidth, properties.viewportHeight) * 0.65;
    const hasStrokeStep = pixelDist > 0.05 && pixelDist <= maxJump;

    // Idle-sleep fast path: zero FBO passes when pointer is idle and paint has fully dissipated
    if (!hasStrokeStep && this._isSleeping) {
      return;
    }

    if (this.useNoise !== this._prevUseNoise) {
      if (this.useNoise) {
        this._material.defines.USE_NOISE = true;
      } else {
        delete this._material.defines.USE_NOISE;
      }
      this._material.needsUpdate = true;
      this._prevUseNoise = this.useNoise;
    }

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
    const frameScale = math.clamp(safeDt * 60, 0.1, 4.0);

    const w = this._currPaintRenderTarget.width;
    const h = this._currPaintRenderTarget.height;
    const vh = Math.max(1, properties.viewportHeight);

    const currTexX = (input.mouseXY.x + 1) * w * 0.5;
    const currTexY = (input.mouseXY.y + 1) * h * 0.5;

    if (hasStrokeStep) {
      this._isSleeping = false;
      this._idleTime = 0;
      this._gapTime = 0;

      // Normalize pointer speed to 60Hz-equivalent px/frame so 60Hz, 120Hz, 144Hz & 240Hz draw identical brush widths
      const instSpeed60 = pixelDist / Math.max(frameScale, 0.35);
      const smoothAlpha = 1 - Math.pow(0.28, frameScale);
      this._smoothedSpeed = this._hasActiveStroke
        ? this._smoothedSpeed + (instSpeed60 - this._smoothedSpeed) * smoothAlpha
        : instSpeed60;

      const cssRadius = math.fit(
        this._smoothedSpeed,
        0,
        this.radiusDistanceRange,
        this.minRadius,
        this.maxRadius
      );
      const texRadius = (cssRadius / vh) * h;

      if (!this._hasActiveStroke) {
        const prevTexX = (input.prevMouseXY.x + 1) * w * 0.5;
        const prevTexY = (input.prevMouseXY.y + 1) * h * 0.5;
        this._fromDrawData.set(prevTexX, prevTexY, texRadius * 0.65, 1);
        this._hasActiveStroke = true;
      } else {
        this._fromDrawData.copy(this._lastStrokePoint);
      }

      this._toDrawData.set(currTexX, currTexY, texRadius, 1);
      this._lastStrokePoint.copy(this._toDrawData);

      _velDelta
        .set(
          this._toDrawData.x - this._fromDrawData.x,
          this._toDrawData.y - this._fromDrawData.y
        )
        .multiplyScalar(0.8 / 60);
    } else {
      this._gapTime += safeDt;
      if (this._gapTime > 0.045) {
        this._hasActiveStroke = false;
        this._smoothedSpeed *= Math.pow(0.35, frameScale);
      }
      this._fromDrawData.set(currTexX, currTexY, 0, 0);
      this._toDrawData.set(currTexX, currTexY, 0, 0);
      _velDelta.set(0, 0);

      this._idleTime += safeDt;
      if (this._idleTime >= IDLE_SLEEP_SECONDS) {
        this.clear();
        return;
      }
    }

    const swap = this._prevPaintRenderTarget;
    this._prevPaintRenderTarget = this._currPaintRenderTarget;
    this._currPaintRenderTarget = swap;

    this.sharedUniforms.u_prevPaintTexture.value = this._prevPaintRenderTarget.texture;
    this.sharedUniforms.u_currPaintTexture.value = this._currPaintRenderTarget.texture;

    const u = this._material.uniforms;
    u.u_pushStrength.value = this.pushStrength * frameScale;
    u.u_curlScale.value = this.curlScale;
    u.u_curlStrength.value = this.curlStrength * frameScale;
    u.u_minDecay.value = Math.max(0.004 * frameScale, this._useFloat ? 0.0002 : 0.004);
    u.u_dissipations.value.set(
      Math.pow(this.velocityDissipation, frameScale),
      Math.pow(this.weight1Dissipation, frameScale),
      Math.pow(this.weight2Dissipation, frameScale)
    );
    u.u_vel.value
      .multiplyScalar(Math.pow(this.accelerationDissipation, frameScale))
      .add(_velDelta);

    fboHelper.render(this._material, this._currPaintRenderTarget, true);
    fboHelper.copy(this._currPaintRenderTarget.texture, this._lowRenderTarget, true);
    blur.blur(4, 1, this._lowRenderTarget, this._lowBlurRenderTarget);
  }
}

export const screenPaint = new ScreenPaint();
