import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  FloatType,
  HalfFloatType,
  LinearEncoding,
  LinearFilter,
  Mesh,
  NearestFilter,
  NoBlending,
  PlaneGeometry,
  RawShaderMaterial,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderChunk,
  UnsignedByteType,
  UVMapping,
  Vector2,
  Vector4,
  WebGLRenderTarget
} from 'three';
import { browser, settings } from './settings.js';
import { properties } from './properties.js';

// ============================================================================
// ShaderHelper — Registro & Resolução de Chunks GLSL
// ============================================================================
class ShaderHelper {
  constructor() {
    this.chunks = Object.create(null);
  }

  glslifyStrip(code) {
    if (typeof code !== 'string') return '';
    return code.replace(/#define\s+GLSLIFY\s+1\s*/g, '');
  }

  addChunk(name, code) {
    const clean = this.glslifyStrip(code);
    this.chunks[name] = clean;
    ShaderChunk[name] = clean;
    return clean;
  }

  resolve(glsl, maxDepth = 6) {
    if (typeof glsl !== 'string') return '';
    let result = this.glslifyStrip(glsl);
    for (let depth = 0; depth < maxDepth; depth++) {
      let replaced = false;
      result = result.replace(/^[ \t]*#include\s*<([\w\d_]+)>/gm, (match, chunkName) => {
        const chunk = this.chunks[chunkName] ?? ShaderChunk[chunkName];
        if (chunk !== undefined) {
          replaced = true;
          return chunk;
        }
        return match;
      });
      if (!replaced) break;
    }
    return result;
  }

  _wrapInclude(name) {
    return `#include <${name}>`;
  }

  insertBefore(source, target, code, isInclude = false) {
    const token = isInclude ? this._wrapInclude(target) : target;
    return source.replace(token, `${this.glslifyStrip(code)}\n${token}`);
  }

  insertAfter(source, target, code, isInclude = false) {
    const token = isInclude ? this._wrapInclude(target) : target;
    return source.replace(token, `${token}\n${this.glslifyStrip(code)}\n`);
  }

  replace(source, target, code, isInclude = false) {
    const token = isInclude ? this._wrapInclude(target) : target;
    return source.replace(token, `\n${this.glslifyStrip(code)}\n`);
  }
}

export const shaderHelper = new ShaderHelper();

// Chunks Globais Obrigatórios: getBlueNoise, skyAndFog, glPositionOffset
const GET_BLUE_NOISE_CHUNK = `
uniform sampler2D u_blueNoiseTexture;
uniform vec2 u_blueNoiseTexelSize;
uniform vec2 u_blueNoiseCoordOffset;

vec3 getBlueNoise(vec2 coord) {
  return texture2D(u_blueNoiseTexture, coord * u_blueNoiseTexelSize + u_blueNoiseCoordOffset).rgb;
}

vec3 getStaticBlueNoise(vec2 coord) {
  return texture2D(u_blueNoiseTexture, coord * u_blueNoiseTexelSize).rgb;
}
`;

const SKY_AND_FOG_CHUNK = `
uniform vec3 u_skyColor0;
uniform vec3 u_skyColor1;
uniform float u_fogNear;
uniform float u_fogFar;

vec3 getSkyColor(vec3 worldPosition) {
  vec3 eyeDirection = normalize(cameraPosition - worldPosition);
  float fade = -eyeDirection.y;
  vec3 color = mix(u_skyColor0, u_skyColor1, smoothstep(-0.2, 0.6, fade));
  color -= 0.5 * smoothstep(0.3, 0.8, fade);
  return max(color, vec3(0.0));
}

vec4 getFogColor(vec3 color, vec3 skyColor, float viewPositionZ) {
  float fogFactor = smoothstep(u_fogNear, u_fogFar, viewPositionZ);
  float a = 0.015;
  float b = 0.03;
  vec3 v = v_worldPosition - cameraPosition;
  float t = max(length(v), 1e-4);
  vec3 rd = v / t;
  float rdy = abs(rd.y) < 1e-4 ? (rd.y < 0.0 ? -1e-4 : 1e-4) : rd.y;
  float heightFogFactor = (a / b) * exp(-(cameraPosition.y + 100.0) * b) * (1.0 - exp(-t * rdy * b)) / rdy;
  fogFactor = clamp(max(fogFactor, heightFogFactor), 0.0, 1.0);
  return vec4(mix(color, skyColor, fogFactor), 1.0 - fogFactor);
}
`;

const GL_POSITION_OFFSET_CHUNK = `
uniform vec2 u_glPositionOffset;
vec4 glPositionOffset(vec4 glPosition) {
  return glPosition + vec4(u_glPositionOffset * glPosition.w, 0.0, 0.0);
}
`;

shaderHelper.addChunk('getBlueNoise', GET_BLUE_NOISE_CHUNK);
shaderHelper.addChunk('skyAndFog', SKY_AND_FOG_CHUNK);
shaderHelper.addChunk('glPositionOffset', GL_POSITION_OFFSET_CHUNK);

// ============================================================================
// BlueNoise — Geração Procedural 64x64 RGBA Low-Discrepancy (Zero PNG Externo)
// ============================================================================
function generateProceduralBlueNoiseData(size) {
  const count = size * size;
  const data = new Uint8Array(count * 4);

  // Constantes plásticas generalizadas (Roberts R2 + Golden Ratio spatial decorrelation)
  const g = 1.324717957244746;
  const a1 = 1.0 / g;
  const a2 = 1.0 / (g * g);
  const phi = 0.6180339887498949;

  // Matriz Interleaved Gradient Noise (Jimenez) combinada com deslocamento toroidal de Halton/R2
  // e filtro high-pass 3x3 toroidal + equalização O(N) por bucket-counting sort em TypedArrays (0 Array JS)
  const ch = new Float32Array(count);
  const filtered = new Float32Array(count);
  const BINS = 4096;
  const binCounts = new Uint16Array(BINS);
  const binIndices = new Uint16Array(count);
  const rankToByte = 256 / count;

  const seeds = [
    [0.06711056, 0.00583715, 52.9829189, 0.0],
    [0.08391271, 0.01371923, 71.3197123, phi],
    [0.05192837, 0.01928371, 39.7182931, (phi * 2) % 1],
    [0.07481923, 0.00918273, 63.1928371, (phi * 3) % 1]
  ];

  for (let c = 0; c < 4; c++) {
    const sx = seeds[c][0];
    const sy = seeds[c][1];
    const sm = seeds[c][2];
    const phase = seeds[c][3];
    const cOffX = c * 17;
    const cOffY = c * 29;

    for (let y = 0; y < size; y++) {
      const yRow = y * size;
      const syTerm = sy * (y + cOffY);
      const y3 = y * 3;
      for (let x = 0; x < size; x++) {
        const ignRaw = sx * (x + cOffX) + syTerm;
        const ignFrac = ignRaw - Math.floor(ignRaw);
        const ignProd = sm * ignFrac;
        const ign = ignProd - Math.floor(ignProd);
        const r2Raw = 0.5 + a1 * (x + y3) + a2 * (y + x * 5) + phase;
        const r2 = r2Raw - Math.floor(r2Raw);
        const mixed = ign * 0.65 + r2 * 0.35 + phase;
        ch[yRow + x] = mixed - Math.floor(mixed);
      }
    }

    // Realce espectral Blue Noise (subtração da média local toroidal) + min/max para bucket sort O(N)
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let y = 0; y < size; y++) {
      const ym1 = ((y - 1 + size) % size) * size;
      const y0 = y * size;
      const yp1 = ((y + 1) % size) * size;
      for (let x = 0; x < size; x++) {
        const xm1 = (x - 1 + size) % size;
        const xp1 = (x + 1) % size;
        const neighbors =
          (ch[ym1 + xm1] + ch[ym1 + x] * 2 + ch[ym1 + xp1] +
           ch[y0 + xm1] * 2 + ch[y0 + xp1] * 2 +
           ch[yp1 + xm1] + ch[yp1 + x] * 2 + ch[yp1 + xp1]) * 0.08333333333333333;
        const val = ch[y0 + x] - neighbors * 0.45;
        filtered[y0 + x] = val;
        if (val < minVal) minVal = val;
        if (val > maxVal) maxVal = val;
      }
    }

    // Equalização de histograma exata [0..255] via bucket-counting sort determinístico (zero GC)
    binCounts.fill(0);
    const invSpan = maxVal > minVal ? (BINS - 1) / (maxVal - minVal) : 0;
    for (let i = 0; i < count; i++) {
      let b = ((filtered[i] - minVal) * invSpan) | 0;
      if (b < 0) b = 0;
      else if (b >= BINS) b = BINS - 1;
      binIndices[i] = b;
      binCounts[b]++;
    }

    let acc = 0;
    for (let b = 0; b < BINS; b++) {
      const cnt = binCounts[b];
      binCounts[b] = acc;
      acc += cnt;
    }

    for (let i = 0; i < count; i++) {
      const rank = binCounts[binIndices[i]]++;
      const byteVal = (rank * rankToByte) | 0;
      data[i * 4 + c] = byteVal > 255 ? 255 : byteVal;
    }
  }

  return data;
}

class BlueNoise {
  constructor() {
    this.TEXTURE_SIZE = 64;
    this._frame = 0;

    const bytes = generateProceduralBlueNoiseData(this.TEXTURE_SIZE);

    const nearestTex = new DataTexture(
      bytes,
      this.TEXTURE_SIZE,
      this.TEXTURE_SIZE,
      RGBAFormat,
      UnsignedByteType
    );
    nearestTex.wrapS = RepeatWrapping;
    nearestTex.wrapT = RepeatWrapping;
    nearestTex.minFilter = NearestFilter;
    nearestTex.magFilter = NearestFilter;
    nearestTex.generateMipmaps = false;
    nearestTex.needsUpdate = true;

    const linearTex = new DataTexture(
      bytes,
      this.TEXTURE_SIZE,
      this.TEXTURE_SIZE,
      RGBAFormat,
      UnsignedByteType
    );
    linearTex.wrapS = RepeatWrapping;
    linearTex.wrapT = RepeatWrapping;
    linearTex.minFilter = LinearFilter;
    linearTex.magFilter = LinearFilter;
    linearTex.generateMipmaps = false;
    linearTex.needsUpdate = true;

    this.texture = nearestTex;
    this.linearTexture = linearTex;

    this.sharedUniforms = {
      u_blueNoiseTexture: { value: nearestTex },
      u_blueNoiseLinearTexture: { value: linearTex },
      u_blueNoiseTexelSize: { value: new Vector2(1 / this.TEXTURE_SIZE, 1 / this.TEXTURE_SIZE) },
      u_blueNoiseCoordOffset: { value: new Vector2(0, 0) }
    };
  }

  preInit() {
    shaderHelper.addChunk('getBlueNoise', GET_BLUE_NOISE_CHUNK);
  }

  init() {}

  update() {
    this._frame = (this._frame + 1) & 4095;
    // Sequência R2 animada por frame para dithering temporal estável sem banding
    const ox = (this._frame * 0.7548776662466927) % 1;
    const oy = (this._frame * 0.5698402909980532) % 1;
    this.sharedUniforms.u_blueNoiseCoordOffset.value.set(ox, oy);
  }
}

export const blueNoise = new BlueNoise();

// ============================================================================
// FboHelper — Gerenciamento de FBOs, Blit Fullscreen Triangle & RawShaderMaterial
// ============================================================================
const BLIT_VERT = `
attribute vec2 position;
varying vec2 v_uv;
void main() {
  v_uv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const BLIT_FRAG = `
uniform sampler2D u_texture;
varying vec2 v_uv;
void main() {
  gl_FragColor = texture2D(u_texture, v_uv);
}
`;

const UV_BLIT_VERT = `
attribute vec2 position;
attribute vec2 uv;
varying vec2 v_uv;
void main() {
  v_uv = uv;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const CLEAR_FRAG = `
uniform vec4 u_color;
varying vec2 v_uv;
void main() {
  gl_FragColor = u_color;
}
`;

const DEBUG_VERT = `
attribute vec3 position;
attribute vec2 uv;
uniform vec4 u_transform;
varying vec2 v_uv;
void main() {
  v_uv = uv;
  gl_Position = vec4(position.xy * u_transform.zw + u_transform.xy, 0.0, 1.0);
}
`;

class FboHelper {
  constructor() {
    this.isWebGL2 = true;
    this.renderer = null;
    this.floatType = HalfFloatType;
    this.MAX_VARYING_VECTORS = 16;

    this.precisionPrefix = 'precision highp float;\n';
    this.precisionPrefix2 = '#version 300 es\nprecision highp float;\nprecision highp int;\n#define IS_WEBGL2 true\n';
    this.vertexPrefix = this.precisionPrefix;
    this.fragmentPrefix = this.precisionPrefix;
    this.vertexShader = this.precisionPrefix + BLIT_VERT;

    this.triGeom = null;
    this.quadGeom = null;
    this._scene = null;
    this._camera = null;
    this._tri = null;

    this.copyMaterial = null;
    this.uvCopyMaterial = null;
    this.clearMaterial = null;

    this._debugScene = null;
    this._debugMesh = null;
    this._debugMaterial = null;
    this._sizeCache = new Vector2();
    this._clearColorCache = new Color();
    this._colorStatePool = [
      { autoClear: true, autoClearColor: true, autoClearStencil: true, autoClearDepth: true, clearColor: 0, clearAlpha: 1 },
      { autoClear: true, autoClearColor: true, autoClearStencil: true, autoClearDepth: true, clearColor: 0, clearAlpha: 1 },
      { autoClear: true, autoClearColor: true, autoClearStencil: true, autoClearDepth: true, clearColor: 0, clearAlpha: 1 },
      { autoClear: true, autoClearColor: true, autoClearStencil: true, autoClearDepth: true, clearColor: 0, clearAlpha: 1 }
    ];
    this._colorStatePoolIndex = 0;
  }

  init(renderer, floatType = settings.RENDER_TARGET_FLOAT_TYPE) {
    this.renderer = renderer;
    this.floatType = floatType || HalfFloatType;
    this.isWebGL2 = Boolean(renderer.capabilities.isWebGL2);

    const gl = renderer.getContext();
    this.MAX_VARYING_VECTORS = (gl && gl.getParameter(gl.MAX_VARYING_VECTORS)) || 16;

    this._scene = new Scene();
    this._camera = new Camera();
    this._camera.position.z = 1;

    this.triGeom = new BufferGeometry();
    this.triGeom.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 4, -1, 0, -1, 4, 0]), 3)
    );
    this.quadGeom = new PlaneGeometry(2, 2);

    this._tri = new Mesh(this.triGeom);
    this._tri.frustumCulled = false;
    this._scene.add(this._tri);

    const precision = renderer.capabilities.precision || 'highp';
    this.precisionPrefix = `precision ${precision} float;\n`;
    this.precisionPrefix2 = `#version 300 es\nprecision ${precision} float;\nprecision ${precision} int;\n#define IS_WEBGL2 true\n`;

    if (this.isWebGL2) {
      this.vertexPrefix = `${this.precisionPrefix2}
precision mediump sampler2DArray;
#define attribute in
#define varying out
#define texture2D texture
`;
      this.fragmentPrefix = `${this.precisionPrefix2}
#define varying in
out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
#define gl_FragDepthEXT gl_FragDepth
#define texture2D texture
#define textureCube texture
#define texture2DProj textureProj
#define texture2DLodEXT textureLod
#define texture2DProjLodEXT textureProjLod
#define textureCubeLodEXT textureLod
#define texture2DGradEXT textureGrad
#define texture2DProjGradEXT textureProjGrad
#define textureCubeGradEXT textureGrad
`;
    } else {
      if (gl) gl.getExtension('OES_standard_derivatives');
      this.vertexPrefix = this.precisionPrefix;
      this.fragmentPrefix = this.precisionPrefix;
    }

    this.vertexShader = this.precisionPrefix + BLIT_VERT;

    this.copyMaterial = this.createRawShaderMaterial({
      uniforms: { u_texture: { value: null } },
      fragmentShader: BLIT_FRAG
    });

    this.uvCopyMaterial = this.createRawShaderMaterial({
      uniforms: { u_texture: { value: null } },
      vertexShader: UV_BLIT_VERT,
      fragmentShader: BLIT_FRAG
    });

    this.clearMaterial = this.createRawShaderMaterial({
      uniforms: { u_color: { value: new Vector4(1, 1, 1, 1) } },
      fragmentShader: CLEAR_FRAG
    });

    const debugGeom = new PlaneGeometry(1, 1);
    debugGeom.translate(0.5, -0.5, 0);
    this._debugMaterial = this.createRawShaderMaterial({
      uniforms: {
        u_texture: { value: null },
        u_transform: { value: new Vector4(0, 0, 1, 1) }
      },
      vertexShader: DEBUG_VERT,
      fragmentShader: BLIT_FRAG
    });
    this._debugMesh = new Mesh(debugGeom, this._debugMaterial);
    this._debugScene = new Scene();
    this._debugScene.frustumCulled = false;
    this._debugScene.add(this._debugMesh);
  }

  copy(texture, target = null, keepTarget = false) {
    if (!this.copyMaterial) return;
    this.copyMaterial.uniforms.u_texture.value = texture && texture.isWebGLRenderTarget ? texture.texture : texture;
    this.render(this.copyMaterial, target, keepTarget);
  }

  uvCopy(texture, target = null, keepTarget = false) {
    if (!this.uvCopyMaterial) return;
    this.uvCopyMaterial.uniforms.u_texture.value = texture && texture.isWebGLRenderTarget ? texture.texture : texture;
    this.render(this.uvCopyMaterial, target, keepTarget);
  }

  render(material, target = null, keepTarget = false) {
    if (!this._tri || !this.renderer || !this._scene || !this._camera) return;
    this._tri.material = material;
    this.renderer.setRenderTarget(target || null);
    this.renderer.render(this._scene, this._camera);
    if (target && !keepTarget) {
      this.renderer.setRenderTarget(null);
    }
  }

  renderGeometry(geometry, material, target = null) {
    if (!this._tri || !this.triGeom) return;
    this._tri.geometry = geometry;
    this.render(material, target);
    this._tri.geometry = this.triGeom;
  }

  renderMesh(mesh, target = null, camera = this._camera) {
    if (!this._tri || !this.renderer || !this._scene || !camera) return;
    this._tri.visible = false;
    this._scene.add(mesh);
    this.renderer.setRenderTarget(target || null);
    this.renderer.render(this._scene, camera);
    if (target) {
      this.renderer.setRenderTarget(null);
    }
    this._scene.remove(mesh);
    this._tri.visible = true;
  }

  debugTo(item, width, height, x = 0, y = 0) {
    if (!this.renderer || !this._debugMaterial || !this._debugScene || !this._camera) return;
    const tex = item && item.isWebGLRenderTarget ? item.texture : item;
    const w = width || item.width || (tex.image && tex.image.width) || 256;
    const h = height || item.height || (tex.image && tex.image.height) || 256;
    const size = this.renderer.getSize(this._sizeCache);

    const nx = (x / size.width) * 2 - 1;
    const ny = 1 - (y / size.height) * 2;
    const nw = (w / size.width) * 2;
    const nh = (h / size.height) * 2;

    this._debugMaterial.uniforms.u_texture.value = tex;
    this._debugMaterial.uniforms.u_transform.value.set(nx, ny, nw, nh);

    const state = this.getColorState();
    this.renderer.autoClearColor = false;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this._debugScene, this._camera);
    this.setColorState(state);
  }

  parseDefines(defines = {}) {
    let out = '';
    for (const key in defines) {
      const val = defines[key];
      if (val === false || val === undefined || val === null) continue;
      out += val === true ? `#define ${key}\n` : `#define ${key} ${val}\n`;
    }
    return out;
  }

  clearColor(r, g, b, a, target = null, keepTarget = false) {
    if (!this.clearMaterial) return;
    this.clearMaterial.uniforms.u_color.value.set(r, g, b, a);
    this.render(this.clearMaterial, target, keepTarget);
  }

  getColorState(out = null) {
    const state = out || this._colorStatePool[this._colorStatePoolIndex++ & 3];
    if (!this.renderer) {
      state.autoClear = true;
      state.autoClearColor = true;
      state.autoClearStencil = true;
      state.autoClearDepth = true;
      state.clearColor = 0;
      state.clearAlpha = 1;
      return state;
    }
    this.renderer.getClearColor(this._clearColorCache);
    state.autoClear = this.renderer.autoClear;
    state.autoClearColor = this.renderer.autoClearColor;
    state.autoClearStencil = this.renderer.autoClearStencil;
    state.autoClearDepth = this.renderer.autoClearDepth;
    state.clearColor = this._clearColorCache.getHex();
    state.clearAlpha = this.renderer.getClearAlpha();
    return state;
  }

  setColorState(state) {
    if (!this.renderer || !state) return;
    this.renderer.setClearColor(state.clearColor, state.clearAlpha);
    this.renderer.autoClear = state.autoClear;
    this.renderer.autoClearColor = state.autoClearColor;
    this.renderer.autoClearStencil = state.autoClearStencil;
    this.renderer.autoClearDepth = state.autoClearDepth;
  }

  createRawShaderMaterial(options = {}) {
    const opts = Object.assign(
      {
        depthTest: false,
        depthWrite: false,
        blending: NoBlending,
        vertexShader: BLIT_VERT,
        fragmentShader: BLIT_FRAG,
        derivatives: false
      },
      options
    );

    const resolvedVert = shaderHelper.resolve(opts.vertexShader);
    const resolvedFrag = shaderHelper.resolve(opts.fragmentShader);

    const hasVertVersion = resolvedVert.trimStart().startsWith('#version');
    const hasFragVersion = resolvedFrag.trimStart().startsWith('#version');
    const hasVertPrecision = /precision\s+(lowp|mediump|highp)\s+float/.test(resolvedVert);
    const hasFragPrecision = /precision\s+(lowp|mediump|highp)\s+float/.test(resolvedFrag);

    const vertPrefix = opts.vertexShaderPrefix !== undefined
      ? opts.vertexShaderPrefix
      : opts.derivatives
        ? this.vertexPrefix
        : hasVertPrecision
          ? ''
          : this.precisionPrefix;

    const fragPrefix = opts.fragmentShaderPrefix !== undefined
      ? opts.fragmentShaderPrefix
      : opts.derivatives
        ? this.fragmentPrefix
        : hasFragPrecision
          ? ''
          : this.precisionPrefix;

    opts.vertexShader = hasVertVersion ? resolvedVert : vertPrefix + resolvedVert;
    opts.fragmentShader = hasFragVersion ? resolvedFrag : fragPrefix + resolvedFrag;

    delete opts.vertexShaderPrefix;
    delete opts.fragmentShaderPrefix;
    delete opts.derivatives;

    const material = new RawShaderMaterial(opts);
    properties.initCallFuncList.push(material);
    return material;
  }

  createDataTexture(data, width, height, isFloat = false, isNearest = true) {
    const tex = new DataTexture(
      data,
      width,
      height,
      RGBAFormat,
      isFloat ? FloatType : UnsignedByteType,
      UVMapping,
      ClampToEdgeWrapping,
      ClampToEdgeWrapping,
      isNearest ? NearestFilter : LinearFilter,
      isNearest ? NearestFilter : LinearFilter,
      0
    );
    tex.needsUpdate = true;
    return tex;
  }

  createRenderTarget(width = 1, height = 1, isNearest = false, useFloat = false, samples = 0) {
    let type = UnsignedByteType;
    if (useFloat === true) {
      type = this.floatType || HalfFloatType;
    } else if (typeof useFloat === 'number' && useFloat > 0) {
      type = useFloat;
    }

    return new WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
      wrapS: ClampToEdgeWrapping,
      wrapT: ClampToEdgeWrapping,
      magFilter: isNearest ? NearestFilter : LinearFilter,
      minFilter: isNearest ? NearestFilter : LinearFilter,
      type,
      anisotropy: 0,
      encoding: LinearEncoding,
      depthBuffer: false,
      stencilBuffer: false,
      samples: browser.isSupportMSAA ? samples : 0
    });
  }

  createMultisampleRenderTarget(width = 1, height = 1, isNearest = false, useFloat = false, samples = 4) {
    if (!this.renderer || !this.isWebGL2 || !browser.isSupportMSAA) {
      return this.createRenderTarget(width, height, isNearest, useFloat, 0);
    }
    return this.createRenderTarget(width, height, isNearest, useFloat, samples);
  }

  clearMultisampleRenderTargetState(target) {
    if (!this.renderer) return;
    const rt = target || this.renderer.getRenderTarget();
    if (!rt || !(rt.samples > 0)) return;

    const rtProps = this.renderer.properties.get(rt);
    const gl = this.renderer.getContext();
    if (!gl || !rtProps.__webglMultisampledFramebuffer || !rtProps.__webglFramebuffer) return;

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rtProps.__webglMultisampledFramebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, rtProps.__webglFramebuffer);

    let mask = gl.COLOR_BUFFER_BIT;
    if (rt.depthBuffer) mask |= gl.DEPTH_BUFFER_BIT;
    if (rt.stencilBuffer) mask |= gl.STENCIL_BUFFER_BIT;

    gl.blitFramebuffer(0, 0, rt.width, rt.height, 0, 0, rt.width, rt.height, mask, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rtProps.__webglMultisampledFramebuffer);
  }
}

export const fboHelper = new FboHelper();

// ============================================================================
// Blur — Separable 9-Tap Gaussian Blur (0.25x..1.0x Multi-Scale)
// ============================================================================
const BLUR9_VARYING_VERT = `
attribute vec3 position;
uniform vec2 u_delta;
varying vec2 v_uv[9];
void main() {
  vec2 uv = position.xy * 0.5 + 0.5;
  v_uv[0] = uv;
  vec2 delta = u_delta;
  v_uv[1] = uv - delta;
  v_uv[2] = uv + delta;
  delta += u_delta;
  v_uv[3] = uv - delta;
  v_uv[4] = uv + delta;
  delta += u_delta;
  v_uv[5] = uv - delta;
  v_uv[6] = uv + delta;
  delta += u_delta;
  v_uv[7] = uv - delta;
  v_uv[8] = uv + delta;
  gl_Position = vec4(position, 1.0);
}
`;

const BLUR9_VARYING_FRAG = `
uniform sampler2D u_texture;
varying vec2 v_uv[9];
void main() {
  vec4 color = texture2D(u_texture, v_uv[0]) * 0.1633;
  color += texture2D(u_texture, v_uv[1]) * 0.1531;
  color += texture2D(u_texture, v_uv[2]) * 0.1531;
  color += texture2D(u_texture, v_uv[3]) * 0.12245;
  color += texture2D(u_texture, v_uv[4]) * 0.12245;
  color += texture2D(u_texture, v_uv[5]) * 0.0918;
  color += texture2D(u_texture, v_uv[6]) * 0.0918;
  color += texture2D(u_texture, v_uv[7]) * 0.051;
  color += texture2D(u_texture, v_uv[8]) * 0.051;
  gl_FragColor = color;
}
`;

const BLUR9_FRAG = `
uniform sampler2D u_texture;
uniform vec2 u_delta;
varying vec2 v_uv;
void main() {
  vec4 color = texture2D(u_texture, v_uv) * 0.1633;
  vec2 delta = u_delta;
  color += texture2D(u_texture, v_uv - delta) * 0.1531;
  color += texture2D(u_texture, v_uv + delta) * 0.1531;
  delta += u_delta;
  color += texture2D(u_texture, v_uv - delta) * 0.12245;
  color += texture2D(u_texture, v_uv + delta) * 0.12245;
  delta += u_delta;
  color += texture2D(u_texture, v_uv - delta) * 0.0918;
  color += texture2D(u_texture, v_uv + delta) * 0.0918;
  delta += u_delta;
  color += texture2D(u_texture, v_uv - delta) * 0.051;
  color += texture2D(u_texture, v_uv + delta) * 0.051;
  gl_FragColor = color;
}
`;

class Blur {
  constructor() {
    this.material = null;
    this.blur9Material = null;
  }

  getBlur9Material() {
    if (!this.blur9Material) {
      const useVarying = fboHelper.MAX_VARYING_VECTORS > 8;
      this.blur9Material = new RawShaderMaterial({
        uniforms: {
          u_texture: { value: null },
          u_delta: { value: new Vector2() }
        },
        vertexShader: useVarying
          ? fboHelper.precisionPrefix + BLUR9_VARYING_VERT
          : fboHelper.vertexShader,
        fragmentShader:
          fboHelper.precisionPrefix + (useVarying ? BLUR9_VARYING_FRAG : BLUR9_FRAG),
        depthWrite: false,
        depthTest: false,
        blending: NoBlending
      });
    }
    return this.blur9Material;
  }

  blur(radius, scale, fromRT, cacheRT, toRT = null, skipTargetResize = false) {
    if (!fromRT || !cacheRT) return;
    const stepScale = 0.25;
    const w = Math.max(1, Math.ceil(fromRT.width * scale));
    const h = Math.max(1, Math.ceil(fromRT.height * scale));

    if (!this.material) {
      this.material = this.getBlur9Material();
    }

    if (cacheRT.width !== w || cacheRT.height !== h) {
      cacheRT.setSize(w, h);
    }

    let outRT = toRT;
    if (outRT) {
      if (!skipTargetResize && (outRT.width !== fromRT.width || outRT.height !== fromRT.height)) {
        outRT.setSize(fromRT.width, fromRT.height);
      }
    } else {
      outRT = fromRT;
    }

    this.material.uniforms.u_texture.value = fromRT.texture || fromRT;
    this.material.uniforms.u_delta.value.set((radius / w) * stepScale, 0);
    fboHelper.render(this.material, cacheRT, true);

    this.material.uniforms.u_texture.value = cacheRT.texture || cacheRT;
    this.material.uniforms.u_delta.value.set(0, (radius / h) * stepScale);
    fboHelper.render(this.material, outRT);
  }
}

export const blur = new Blur();
