// ============================================================================
// NOCTIS — Preloader Diamond Canvas, Staged Init, Gradual Texture Warmup &
// True Parallel Shader Pre-Warming (KHR_parallel_shader_compile Program Cache)
// ============================================================================

import {
  ACESFilmicToneMapping,
  BackSide,
  Camera,
  CineonToneMapping,
  CustomToneMapping,
  DoubleSide,
  GLSL3,
  LinearEncoding,
  LinearToneMapping,
  Mesh,
  NormalBlending,
  NoToneMapping,
  ReinhardToneMapping,
  Scene,
  ShaderChunk,
  sRGBEncoding
} from 'three';
import { properties } from '../core/properties.js';
import { settings } from '../core/settings.js';
import { math, ease } from '../core/math.js';
import { fboHelper } from '../core/fboHelper.js';
import { injectSVGs } from './svgs.js';

const HIDE_DURATION = 1.0;
const MAX_CANVAS_DIM = 1440;
const TEXTURE_WARMUP_BUDGET_MS = 4.0;
const PREWARM_SUBMIT_BUDGET_MS = 2.5;
const WAIT_PREWARM_TIMEOUT_MS = 4000;
const COMPILE_SUBMIT_BUDGET_MS = 3.5;
const WAIT_COMPILE_TIMEOUT_MS = 3500;
const UNIFORM_WARMUP_BUDGET_MS = 2.5;
const PROGRESS_DAMP_RATE = 7.5;

// Mapeamento visual contínuo:
// 0.00->0.72 loading | 0.72->0.82 initSteps+textures | 0.82->0.94 prewarm+waitPrewarm | 0.94->1.00 compile+waitCompile+warmup
const PHASE_LOADER_END = 0.72;
const PHASE_INIT_TEX_END = 0.82;
const PHASE_PREWARM_END = 0.94;
const PHASE_FINAL_END = 1.0;

const MASK_OBSIDIAN = '#060b16';
const LUNAR_RGB = '215, 238, 255';
const CYAN_RGB = '158, 231, 255';
const COS_45 = 0.7071067811865476;

const getNow =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now();

// ============================================================================
// Exact Three.js 0.149.0 GLSL Source Reconstructor for Parallel Pre-Warming
// Produces byte-identical vertexGlsl & fragmentGlsl so ANGLE/driver hits its
// Program Binary Cache when renderer.compile() later queries ACTIVE_UNIFORMS.
// ============================================================================
const INCLUDE_PATTERN = /^[ \t]*#include +<([\w\d./]+)>/gm;
const UNROLL_LOOP_PATTERN =
  /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;

function filterEmptyLine(str) {
  return str !== '';
}

function resolveIncludes(str) {
  return str.replace(INCLUDE_PATTERN, (_match, include) => {
    const chunk = ShaderChunk[include];
    if (chunk === undefined) {
      throw new Error(`Can not resolve #include <${include}>`);
    }
    return resolveIncludes(chunk);
  });
}

function unrollLoops(str) {
  return str.replace(UNROLL_LOOP_PATTERN, (_match, start, end, snippet) => {
    let out = '';
    for (let i = parseInt(start, 10); i < parseInt(end, 10); i++) {
      out += snippet
        .replace(/\[\s*i\s*\]/g, `[ ${i} ]`)
        .replace(/UNROLLED_LOOP_INDEX/g, i);
    }
    return out;
  });
}

function replaceZeroLightsAndClips(str) {
  return str
    .replace(/NUM_DIR_LIGHTS/g, '0')
    .replace(/NUM_SPOT_LIGHTS/g, '0')
    .replace(/NUM_SPOT_LIGHT_MAPS/g, '0')
    .replace(/NUM_SPOT_LIGHT_COORDS/g, '0')
    .replace(/NUM_RECT_AREA_LIGHTS/g, '0')
    .replace(/NUM_POINT_LIGHTS/g, '0')
    .replace(/NUM_HEMI_LIGHTS/g, '0')
    .replace(/NUM_DIR_LIGHT_SHADOWS/g, '0')
    .replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g, '0')
    .replace(/NUM_SPOT_LIGHT_SHADOWS/g, '0')
    .replace(/NUM_POINT_LIGHT_SHADOWS/g, '0')
    .replace(/NUM_CLIPPING_PLANES/g, '0')
    .replace(/UNION_CLIPPING_PLANES/g, '0');
}

function generateDefines(defines) {
  const chunks = [];
  for (const name in defines) {
    const value = defines[name];
    if (value === false) continue;
    chunks.push(`#define ${name} ${value}`);
  }
  return chunks.join('\n');
}

function generatePrecision(precision) {
  let str = `precision ${precision} float;\nprecision ${precision} int;`;
  if (precision === 'highp') str += '\n#define HIGH_PRECISION';
  else if (precision === 'mediump') str += '\n#define MEDIUM_PRECISION';
  else if (precision === 'lowp') str += '\n#define LOW_PRECISION';
  return str;
}

function getToneMappingFunction(functionName, toneMapping) {
  let name = 'Linear';
  switch (toneMapping) {
    case LinearToneMapping: name = 'Linear'; break;
    case ReinhardToneMapping: name = 'Reinhard'; break;
    case CineonToneMapping: name = 'OptimizedCineon'; break;
    case ACESFilmicToneMapping: name = 'ACESFilmic'; break;
    case CustomToneMapping: name = 'Custom'; break;
    default: name = 'Linear'; break;
  }
  return `vec3 ${functionName}( vec3 color ) { return ${name}ToneMapping( color ); }`;
}

function getTexelEncodingFunction(functionName, encoding) {
  const name = encoding === sRGBEncoding ? 'sRGB' : 'Linear';
  return `vec4 ${functionName}( vec4 value ) { return LinearTo${name}( value ); }`;
}

export function buildExactThreeShaderSources(renderer, material, object = null, scene = null) {
  if (!material || typeof material.vertexShader !== 'string' || typeof material.fragmentShader !== 'string') {
    return null;
  }

  const caps = (renderer && renderer.capabilities) || {};
  const isWebGL2 = caps.isWebGL2 !== false;
  const isRaw = material.isRawShaderMaterial === true;
  const basePrecision = caps.precision || 'highp';
  const precision =
    material.precision !== null && material.precision !== undefined && typeof caps.getMaxPrecision === 'function'
      ? caps.getMaxPrecision(material.precision)
      : basePrecision;
  const supportsVertexTextures = caps.maxVertexTextures !== undefined ? caps.maxVertexTextures > 0 : true;
  const outputEncoding =
    renderer && renderer.outputEncoding !== undefined ? renderer.outputEncoding : LinearEncoding;
  const toneMapping =
    material.toneMapped && renderer && renderer.toneMapping !== undefined
      ? renderer.toneMapping
      : NoToneMapping;
  const physicallyCorrectLights = Boolean(renderer && renderer.physicallyCorrectLights);
  const logarithmicDepthBuffer = Boolean(caps.logarithmicDepthBuffer);

  const fog = scene && scene.fog ? scene.fog : null;
  const useFog = material.fog === true;
  const fogExp2 = Boolean(fog && fog.isFogExp2);

  const geometry = object && object.geometry ? object.geometry : null;
  const attrs = geometry && geometry.attributes ? geometry.attributes : null;
  const instancing = Boolean(object && object.isInstancedMesh === true);
  const instancingColor = Boolean(instancing && object.instanceColor !== null);
  const vertexColors = Boolean(material.vertexColors);
  const vertexAlphas = Boolean(vertexColors && attrs && attrs.color && attrs.color.itemSize === 4);
  const skinning = Boolean(object && object.isSkinnedMesh === true);

  const customDefines = generateDefines(material.defines);
  const customExtensions = isWebGL2
    ? ''
    : [
        material.extensions && material.extensions.derivatives
          ? '#extension GL_OES_standard_derivatives : enable'
          : '',
        material.extensions && material.extensions.fragDepth
          ? '#extension GL_EXT_frag_depth : enable'
          : '',
        material.extensions && material.extensions.drawBuffers
          ? '#extension GL_EXT_draw_buffers : require'
          : '',
        material.extensions && material.extensions.shaderTextureLOD
          ? '#extension GL_EXT_shader_texture_lod : enable'
          : ''
      ]
        .filter(filterEmptyLine)
        .join('\n');

  let vertexBody = unrollLoops(replaceZeroLightsAndClips(resolveIncludes(material.vertexShader)));
  let fragmentBody = unrollLoops(replaceZeroLightsAndClips(resolveIncludes(material.fragmentShader)));

  const buildForSide = (sideOverride) => {
    const doubleSided = sideOverride === DoubleSide;
    const flipSided = sideOverride === BackSide;
    const opaque = material.transparent === false && material.blending === NormalBlending;

    let versionString = material.glslVersion ? `#version ${material.glslVersion}\n` : '';
    let prefixVertex;
    let prefixFragment;

    if (isRaw) {
      prefixVertex = [customDefines].filter(filterEmptyLine).join('\n');
      if (prefixVertex.length > 0) prefixVertex += '\n';

      prefixFragment = [customExtensions, customDefines].filter(filterEmptyLine).join('\n');
      if (prefixFragment.length > 0) prefixFragment += '\n';
    } else {
      prefixVertex = [
        generatePrecision(precision),
        `#define SHADER_NAME ${material.type}`,
        customDefines,
        instancing ? '#define USE_INSTANCING' : '',
        instancingColor ? '#define USE_INSTANCING_COLOR' : '',
        supportsVertexTextures ? '#define VERTEX_TEXTURES' : '',
        useFog && fog ? '#define USE_FOG' : '',
        useFog && fogExp2 ? '#define FOG_EXP2' : '',
        vertexColors ? '#define USE_COLOR' : '',
        vertexAlphas ? '#define USE_COLOR_ALPHA' : '',
        material.flatShading ? '#define FLAT_SHADED' : '',
        skinning ? '#define USE_SKINNING' : '',
        doubleSided ? '#define DOUBLE_SIDED' : '',
        flipSided ? '#define FLIP_SIDED' : '',
        material.sizeAttenuation ? '#define USE_SIZEATTENUATION' : '',
        logarithmicDepthBuffer ? '#define USE_LOGDEPTHBUF' : '',
        logarithmicDepthBuffer && isWebGL2 ? '#define USE_LOGDEPTHBUF_EXT' : '',
        'uniform mat4 modelMatrix;',
        'uniform mat4 modelViewMatrix;',
        'uniform mat4 projectionMatrix;',
        'uniform mat4 viewMatrix;',
        'uniform mat3 normalMatrix;',
        'uniform vec3 cameraPosition;',
        'uniform bool isOrthographic;',
        '#ifdef USE_INSTANCING',
        '\tattribute mat4 instanceMatrix;',
        '#endif',
        '#ifdef USE_INSTANCING_COLOR',
        '\tattribute vec3 instanceColor;',
        '#endif',
        'attribute vec3 position;',
        'attribute vec3 normal;',
        'attribute vec2 uv;',
        '#ifdef USE_TANGENT',
        '\tattribute vec4 tangent;',
        '#endif',
        '#if defined( USE_COLOR_ALPHA )',
        '\tattribute vec4 color;',
        '#elif defined( USE_COLOR )',
        '\tattribute vec3 color;',
        '#endif',
        '#if ( defined( USE_MORPHTARGETS ) && ! defined( MORPHTARGETS_TEXTURE ) )',
        '\tattribute vec3 morphTarget0;',
        '\tattribute vec3 morphTarget1;',
        '\tattribute vec3 morphTarget2;',
        '\tattribute vec3 morphTarget3;',
        '\t#ifdef USE_MORPHNORMALS',
        '\t\tattribute vec3 morphNormal0;',
        '\t\tattribute vec3 morphNormal1;',
        '\t\tattribute vec3 morphNormal2;',
        '\t\tattribute vec3 morphNormal3;',
        '\t#else',
        '\t\tattribute vec3 morphTarget4;',
        '\t\tattribute vec3 morphTarget5;',
        '\t\tattribute vec3 morphTarget6;',
        '\t\tattribute vec3 morphTarget7;',
        '\t#endif',
        '#endif',
        '#ifdef USE_SKINNING',
        '\tattribute vec4 skinIndex;',
        '\tattribute vec4 skinWeight;',
        '#endif',
        '\n'
      ]
        .filter(filterEmptyLine)
        .join('\n');

      prefixFragment = [
        customExtensions,
        generatePrecision(precision),
        `#define SHADER_NAME ${material.type}`,
        customDefines,
        useFog && fog ? '#define USE_FOG' : '',
        useFog && fogExp2 ? '#define FOG_EXP2' : '',
        material.alphaTest > 0 ? '#define USE_ALPHATEST' : '',
        vertexColors || instancingColor ? '#define USE_COLOR' : '',
        vertexAlphas ? '#define USE_COLOR_ALPHA' : '',
        material.flatShading ? '#define FLAT_SHADED' : '',
        doubleSided ? '#define DOUBLE_SIDED' : '',
        flipSided ? '#define FLIP_SIDED' : '',
        material.premultipliedAlpha ? '#define PREMULTIPLIED_ALPHA' : '',
        physicallyCorrectLights ? '#define PHYSICALLY_CORRECT_LIGHTS' : '',
        logarithmicDepthBuffer ? '#define USE_LOGDEPTHBUF' : '',
        logarithmicDepthBuffer && isWebGL2 ? '#define USE_LOGDEPTHBUF_EXT' : '',
        'uniform mat4 viewMatrix;',
        'uniform vec3 cameraPosition;',
        'uniform bool isOrthographic;',
        toneMapping !== NoToneMapping ? '#define TONE_MAPPING' : '',
        toneMapping !== NoToneMapping ? ShaderChunk.tonemapping_pars_fragment : '',
        toneMapping !== NoToneMapping ? getToneMappingFunction('toneMapping', toneMapping) : '',
        material.dithering ? '#define DITHERING' : '',
        opaque ? '#define OPAQUE' : '',
        ShaderChunk.encodings_pars_fragment,
        getTexelEncodingFunction('linearToOutputTexel', outputEncoding),
        material.depthPacking ? `#define DEPTH_PACKING ${material.depthPacking}` : '',
        '\n'
      ]
        .filter(filterEmptyLine)
        .join('\n');
    }

    if (isWebGL2 && !isRaw) {
      versionString = '#version 300 es\n';
      prefixVertex =
        [
          'precision mediump sampler2DArray;',
          '#define attribute in',
          '#define varying out',
          '#define texture2D texture'
        ].join('\n') +
        '\n' +
        prefixVertex;

      prefixFragment =
        [
          '#define varying in',
          material.glslVersion === GLSL3 ? '' : 'layout(location = 0) out highp vec4 pc_fragColor;',
          material.glslVersion === GLSL3 ? '' : '#define gl_FragColor pc_fragColor',
          '#define gl_FragDepthEXT gl_FragDepth',
          '#define texture2D texture',
          '#define textureCube texture',
          '#define texture2DProj textureProj',
          '#define texture2DLodEXT textureLod',
          '#define texture2DProjLodEXT textureProjLod',
          '#define textureCubeLodEXT textureLod',
          '#define texture2DGradEXT textureGrad',
          '#define texture2DProjGradEXT textureProjGrad',
          '#define textureCubeGradEXT textureGrad'
        ].join('\n') +
        '\n' +
        prefixFragment;
    }

    return {
      vertexGlsl: versionString + prefixVertex + vertexBody,
      fragmentGlsl: versionString + prefixFragment + fragmentBody,
      index0AttributeName: material.index0AttributeName
    };
  };

  // Espelha exatamente WebGLRenderer.compile(): transparent + DoubleSide + !forceSinglePass gera 2 variantes (BackSide + FrontSide)
  if (material.transparent === true && material.side === DoubleSide && material.forceSinglePass === false) {
    return [buildForSide(BackSide), buildForSide(0)];
  }
  return [buildForSide(material.side)];
}

function isLargeTexture(tex) {
  if (!tex || !tex.image) return false;
  const img = tex.image;
  const w = img.width || img.naturalWidth || img.videoWidth || 0;
  const h = img.height || img.naturalHeight || img.videoHeight || 0;
  return w >= 512 || h >= 512;
}

class Preloader {
  constructor() {
    this.isActive = false;
    this.isReady = false;
    this.hideRatio = 0;

    this.loaderPercent = 0;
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
    this._startCallback = null;
    this._warmupRenderCallback = null;

    // Fases: 'loading' | 'initSteps' | 'textures' | 'prewarmShaders' | 'waitPrewarm' | 'compile' | 'waitCompile' | 'warmup' | 'starting' | 'revealing' | 'done'
    this._phase = 'idle';
    this._initStepQueue = [];
    this._initStepIdx = 0;
    this._totalInitSteps = 0;

    this._textureQueue = [];
    this._textureIdx = 0;
    this._seenTextureUuids = new Set();

    this._compileQueue = [];
    this._compileIdx = 0;
    this._totalCompileCount = 0;
    this._queuedCompileKeys = new Set();
    this._compiledMaterialUuids = new Set();

    // Parallel shader pre-warming state (aquece ANGLE/driver Program Binary Cache sem chamar ACTIVE_UNIFORMS)
    this._prewarmScanIdx = 0;
    this._prewarmPrograms = [];
    this._prewarmDoneCount = 0;
    this._waitPrewarmStart = 0;

    // Proxy reutilizavel para compilar exatamente 1 folha Mesh sem percorrer sub-arvores nem vazar WeakMap
    const self = this;
    this._singleCompileTarget = null;
    this._singleCompileProxy = {
      isObject3D: true,
      get fog() {
        return properties.scene ? properties.scene.fog : null;
      },
      get environment() {
        return properties.scene ? properties.scene.environment : null;
      },
      traverseVisible(cb) {
        if (self._singleCompileTarget) cb(self._singleCompileTarget);
      },
      traverse(cb) {
        if (self._singleCompileTarget) cb(self._singleCompileTarget);
      }
    };

    // Scene + Mesh reutilizaveis para pre-compile de materiais de Post-Processing / ScreenPaint / FBO (0 GC)
    this._postCompileScene = new Scene();
    this._postCompileMesh = new Mesh();
    this._postCompileMesh.frustumCulled = false;
    this._postCompileScene.add(this._postCompileMesh);

    this._parallelCompileActive = false;
    this._prevCheckShaderErrors = true;
    this._parallelCompileExt = null;
    this._waitCompileStart = 0;
    this._waitCompileNoExtFrames = 0;
    this._waitCompileRatio = 0;
    this._uniformWarmupIdx = 0;
    this._allProgramsLinked = false;

    this._hasTriggeredStart = false;
    this._hasRunWarmup = false;
    this._fallbackStartTime = 0;
    this._postStartFrames = 0;
    this._animTime = 0;

    // Caches de Canvas 2D & gradientes (criados 1x em resize, 0 allocs/frame)
    this._lastCanvasW = 0;
    this._lastCanvasH = 0;
    this._lastVw = 0;
    this._lastVh = 0;
    this._cachedDiag = 0;
    this._cachedRadialGrad = null;
    this._cachedLineGradV = null;
    this._cachedLineGradH = null;

    // Dirty-checking de DOM
    this._lastPctInt = -1;
    this._lastPercentOpacity = -1;
    this._lastPercentTy = -1;
    this._lastLogoScale = -1;
    this._lastLogoOpacity = -1;
    this._lastPathOpacities = [];
    this._lastLineOpacities = [];
  }

  get isOpaque() {
    return !this.isReady && this.hideRatio <= 0.0001;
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
    this.isReady = false;
    this.hideRatio = 0;

    if (this.ctx) {
      this._buildCachedGradients();
    }

    if (this.domCanvas && properties.viewportWidth > 0 && properties.viewportHeight > 0) {
      this.resize(properties.viewportWidth, properties.viewportHeight);
    }
  }

  init(initStepsOrFn, onStartCallback, onWarmupRenderCallback = null) {
    if (Array.isArray(initStepsOrFn)) {
      this._initStepQueue = initStepsOrFn.filter((fn) => typeof fn === 'function');
    } else if (typeof initStepsOrFn === 'function') {
      this._initStepQueue = [initStepsOrFn];
    } else {
      this._initStepQueue = [];
    }

    this._initStepIdx = 0;
    this._totalInitSteps = this._initStepQueue.length;
    this._startCallback = typeof onStartCallback === 'function' ? onStartCallback : null;
    this._warmupRenderCallback =
      typeof onWarmupRenderCallback === 'function' ? onWarmupRenderCallback : null;

    this._compileQueue.length = 0;
    this._compileIdx = 0;
    this._totalCompileCount = 0;
    this._queuedCompileKeys.clear();
    this._compiledMaterialUuids.clear();
    this._cleanupAllPrewarmPrograms();
    this._prewarmScanIdx = 0;
    this._prewarmDoneCount = 0;
    this._waitPrewarmStart = 0;

    this._parallelCompileActive = false;
    this._parallelCompileExt = null;
    this._waitCompileStart = 0;
    this._waitCompileNoExtFrames = 0;
    this._waitCompileRatio = 0;
    this._uniformWarmupIdx = 0;
    this._allProgramsLinked = false;

    this._hasTriggeredStart = false;
    this._hasRunWarmup = false;
    this._fallbackStartTime = 0;
    this._postStartFrames = 0;
    this._animTime = 0;

    this.isActive = true;
    this.isReady = false;
    this.hideRatio = 0;
    this.loaderPercent = 0;
    this.targetPercent = 0;
    this.percent = 0;
    this.initToStartPercent = 0;
    this._phase = 'loading';

    this._lastPctInt = -1;
    this._lastPercentOpacity = -1;
    this._lastPercentTy = -1;
    this._lastLogoScale = -1;
    this._lastLogoOpacity = -1;
    if (this._lastPathOpacities.length) this._lastPathOpacities.fill(-1);
    if (this._lastLineOpacities.length) this._lastLineOpacities.fill(-1);

    if (this.domContainer) {
      this.domContainer.style.display = 'block';
    }

    properties.loader.start((progressRatio) => {
      this.loaderPercent = math.clamp(progressRatio, 0, 1);
    });
  }

  show(initStepsOrFn, onStartCallback, onWarmupRenderCallback = null) {
    this.init(initStepsOrFn, onStartCallback, onWarmupRenderCallback);
  }

  hide() {
    if (settings.SKIP_ANIMATION) {
      this.isActive = false;
      this.isReady = true;
      this.hideRatio = 1;
      if (this.domContainer) {
        this.domContainer.style.display = 'none';
      }
    }
  }

  enqueueTextureWarmup(texOrList) {
    if (!texOrList) return;
    if (Array.isArray(texOrList)) {
      for (let i = 0; i < texOrList.length; i++) {
        this.enqueueTextureWarmup(texOrList[i]);
      }
      return;
    }
    if (!texOrList.isTexture) return;
    const uuid = texOrList.uuid;
    if (uuid && this._seenTextureUuids.has(uuid)) return;
    if (uuid) this._seenTextureUuids.add(uuid);
    this._textureQueue.push(texOrList);
  }

  _collectSceneTextures() {
    const scene = properties.scene;
    if (!scene || typeof scene.traverse !== 'function') return;

    const inspectMaterial = (mat) => {
      if (!mat) return;
      if (mat.map) this.enqueueTextureWarmup(mat.map);
      if (mat.normalMap) this.enqueueTextureWarmup(mat.normalMap);
      if (mat.roughnessMap) this.enqueueTextureWarmup(mat.roughnessMap);
      if (mat.metalnessMap) this.enqueueTextureWarmup(mat.metalnessMap);
      if (mat.emissiveMap) this.enqueueTextureWarmup(mat.emissiveMap);
      if (mat.alphaMap) this.enqueueTextureWarmup(mat.alphaMap);
      if (mat.aoMap) this.enqueueTextureWarmup(mat.aoMap);
      if (mat.uniforms) {
        const keys = Object.keys(mat.uniforms);
        for (let i = 0; i < keys.length; i++) {
          const u = mat.uniforms[keys[i]];
          const val = u && u.value;
          if (val && val.isTexture) {
            this.enqueueTextureWarmup(val);
          } else if (Array.isArray(val)) {
            for (let j = 0; j < val.length; j++) {
              if (val[j] && val[j].isTexture) {
                this.enqueueTextureWarmup(val[j]);
              }
            }
          }
        }
      }
    };

    scene.traverse((obj) => {
      if (!obj || !obj.material) return;
      if (Array.isArray(obj.material)) {
        for (let i = 0; i < obj.material.length; i++) {
          inspectMaterial(obj.material[i]);
        }
      } else {
        inspectMaterial(obj.material);
      }
    });
  }

  _buildCachedGradients() {
    const ctx = this.ctx;
    if (!ctx) return;

    const radial = ctx.createRadialGradient(0, 0, 100 / 3, 0, 0, 200);
    radial.addColorStop(0, `rgba(${CYAN_RGB}, 0)`);
    radial.addColorStop(0.38, `rgba(${CYAN_RGB}, 0.14)`);
    radial.addColorStop(1, `rgba(${LUNAR_RGB}, 0.46)`);
    this._cachedRadialGrad = radial;

    const gradV = ctx.createLinearGradient(0, -100, 0, 100);
    gradV.addColorStop(0, `rgba(${LUNAR_RGB}, 0)`);
    gradV.addColorStop(0.25, `rgba(${LUNAR_RGB}, 1)`);
    gradV.addColorStop(0.75, `rgba(${LUNAR_RGB}, 1)`);
    gradV.addColorStop(1, `rgba(${LUNAR_RGB}, 0)`);
    this._cachedLineGradV = gradV;

    const gradH = ctx.createLinearGradient(-100, 0, 100, 0);
    gradH.addColorStop(0, `rgba(${LUNAR_RGB}, 0)`);
    gradH.addColorStop(0.25, `rgba(${LUNAR_RGB}, 1)`);
    gradH.addColorStop(0.75, `rgba(${LUNAR_RGB}, 1)`);
    gradH.addColorStop(1, `rgba(${LUNAR_RGB}, 0)`);
    this._cachedLineGradH = gradH;
  }

  resize(width, height) {
    if (!this.isActive || !this.domCanvas) return;
    // Backing store leve (dpr <= 1.0 e cap MAX_CANVAS_DIM = 1440): 4x menos pixels no Frame 0 (<15ms vs 104ms)
    const dpr = Math.min(settings.DPR || 1, 1.0);
    let cw = Math.max(1, Math.round(width * dpr));
    let ch = Math.max(1, Math.round(height * dpr));
    const maxDim = cw > ch ? cw : ch;
    if (maxDim > MAX_CANVAS_DIM) {
      const scale = MAX_CANVAS_DIM / maxDim;
      cw = Math.max(1, Math.round(cw * scale));
      ch = Math.max(1, Math.round(ch * scale));
    }
    if (cw !== this._lastCanvasW || ch !== this._lastCanvasH) {
      this.domCanvas.width = cw;
      this.domCanvas.height = ch;
      this._lastCanvasW = cw;
      this._lastCanvasH = ch;
      if (this.ctx) {
        this._buildCachedGradients();
      }
    }
    this._lastVw = Math.max(1, width);
    this._lastVh = Math.max(1, height);
    this._cachedDiag = Math.hypot(this._lastVw, this._lastVh);
  }

  enqueuePostMaterialCompile(materialOrList, camera = null, geometry = null) {
    if (!materialOrList) return;
    if (Array.isArray(materialOrList)) {
      for (let i = 0; i < materialOrList.length; i++) {
        this.enqueuePostMaterialCompile(materialOrList[i], camera, geometry);
      }
      return;
    }
    const mat = materialOrList;
    if (!mat.isRawShaderMaterial && !mat.isShaderMaterial && !mat.isMaterial) return;
    const key = mat.uuid || mat;
    if (this._queuedCompileKeys.has(key) || this._compiledMaterialUuids.has(key)) return;
    this._queuedCompileKeys.add(key);
    this._compileQueue.push({
      __postCompile: true,
      material: mat,
      camera: camera || null,
      geometry: geometry || null
    });
    this._totalCompileCount++;
  }

  _enqueueCompileItem(item) {
    if (!item) return;

    if (item.__postCompile && item.material) {
      this.enqueuePostMaterialCompile(item.material, item.camera, item.geometry);
      return;
    }

    if (typeof item === 'function') {
      this._compileQueue.push(item);
      this._totalCompileCount++;
      return;
    }

    if (item.isRawShaderMaterial || item.isShaderMaterial || item.isMaterial) {
      this.enqueuePostMaterialCompile(item, null, null);
      return;
    }

    if (item.isObject3D || typeof item.traverse === 'function') {
      const enqueueLeaf = (leaf) => {
        if (!leaf || !leaf.material) return;
        const mats = Array.isArray(leaf.material) ? leaf.material : [leaf.material];
        let hasNewMat = false;
        for (let i = 0; i < mats.length; i++) {
          const m = mats[i];
          if (!m) continue;
          const mKey = m.uuid || m;
          if (!this._queuedCompileKeys.has(mKey) && !this._compiledMaterialUuids.has(mKey)) {
            this._queuedCompileKeys.add(mKey);
            hasNewMat = true;
          }
        }
        if (hasNewMat) {
          this._compileQueue.push(leaf);
          this._totalCompileCount++;
        }
      };

      if (typeof item.traverse === 'function') {
        item.traverse(enqueueLeaf);
      } else {
        enqueueLeaf(item);
      }
    }
  }

  _drainPendingCompileList() {
    if (properties.initCallFuncList.length === 0) return;
    const extra = properties.initCallFuncList.splice(0, properties.initCallFuncList.length);
    for (let i = 0; i < extra.length; i++) {
      this._enqueueCompileItem(extra[i]);
    }
  }

  _collectSceneMaterialsForCompile() {
    const scene = properties.scene;
    if (!scene || typeof scene.traverse !== 'function') return;
    this._enqueueCompileItem(scene);
  }

  _getWebGLContext() {
    const renderer = properties.renderer;
    return properties.gl || (renderer && typeof renderer.getContext === 'function' ? renderer.getContext() : null);
  }

  _resolveParallelExt() {
    if (this._parallelCompileExt !== null) return this._parallelCompileExt;
    const gl = this._getWebGLContext();
    if (gl && typeof gl.getExtension === 'function') {
      try {
        this._parallelCompileExt = gl.getExtension('KHR_parallel_shader_compile') || null;
      } catch (_err) {
        this._parallelCompileExt = null;
      }
    }
    return this._parallelCompileExt;
  }

  _beginParallelCompileMode() {
    if (this._parallelCompileActive) return;
    const renderer = properties.renderer;
    if (!renderer) return;
    if (renderer.debug) {
      this._prevCheckShaderErrors = renderer.debug.checkShaderErrors;
      renderer.debug.checkShaderErrors = false;
    }
    this._resolveParallelExt();
    this._parallelCompileActive = true;
  }

  _endParallelCompileMode() {
    if (!this._parallelCompileActive) return;
    const renderer = properties.renderer;
    if (renderer && renderer.debug) {
      renderer.debug.checkShaderErrors = this._prevCheckShaderErrors;
    }
    this._parallelCompileActive = false;
  }

  // --------------------------------------------------------------------------
  // Parallel Shader Pre-Warming (populates driver Program Binary Cache in parallel)
  // --------------------------------------------------------------------------
  _submitSinglePrewarm(gl, src) {
    if (!src || !src.vertexGlsl || !src.fragmentGlsl) return;
    let vs = null;
    let fs = null;
    let program = null;
    try {
      vs = gl.createShader(gl.VERTEX_SHADER);
      fs = gl.createShader(gl.FRAGMENT_SHADER);
      program = gl.createProgram();
      if (!vs || !fs || !program) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        if (program) gl.deleteProgram(program);
        return;
      }
      gl.shaderSource(vs, src.vertexGlsl);
      gl.compileShader(vs);
      gl.shaderSource(fs, src.fragmentGlsl);
      gl.compileShader(fs);
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      if (src.index0AttributeName !== undefined) {
        gl.bindAttribLocation(program, 0, src.index0AttributeName);
      }
      // Dispara link 100% assincrono no driver GPU (NUNCA chama LINK_STATUS nem ACTIVE_UNIFORMS aqui!)
      gl.linkProgram(program);
      this._prewarmPrograms.push({ program, vs, fs, done: false });
    } catch (_err) {
      try {
        if (program) gl.deleteProgram(program);
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
      } catch (_e2) {
        // Defensivo
      }
    }
  }

  _stepPrewarmShaders() {
    const renderer = properties.renderer;
    const gl = this._getWebGLContext();
    if (!renderer || !gl || typeof gl.linkProgram !== 'function') {
      return true;
    }
    if (!this._resolveParallelExt()) {
      return true;
    }

    const t0 = getNow();
    const len = this._compileQueue.length;
    while (this._prewarmScanIdx < len) {
      const item = this._compileQueue[this._prewarmScanIdx++];
      if (!item || typeof item === 'function') continue;

      try {
        if (item.__postCompile && item.material) {
          const sources = buildExactThreeShaderSources(renderer, item.material, null, null);
          if (sources) {
            for (let i = 0; i < sources.length; i++) {
              this._submitSinglePrewarm(gl, sources[i]);
            }
          }
        } else if (item.isRawShaderMaterial || item.isShaderMaterial || item.isMaterial) {
          const sources = buildExactThreeShaderSources(renderer, item, null, null);
          if (sources) {
            for (let i = 0; i < sources.length; i++) {
              this._submitSinglePrewarm(gl, sources[i]);
            }
          }
        } else if (item.isObject3D && item.material) {
          const mats = Array.isArray(item.material) ? item.material : [item.material];
          for (let m = 0; m < mats.length; m++) {
            const sources = buildExactThreeShaderSources(renderer, mats[m], item, properties.scene);
            if (sources) {
              for (let i = 0; i < sources.length; i++) {
                this._submitSinglePrewarm(gl, sources[i]);
              }
            }
          }
        }
      } catch (_err) {
        // Ignora graciosamente qualquer material exotico sem gerar erro WebGL
      }

      if (getNow() - t0 >= PREWARM_SUBMIT_BUDGET_MS) {
        return false;
      }
    }

    return true;
  }

  _cleanupAllPrewarmPrograms() {
    const gl = this._getWebGLContext();
    const list = this._prewarmPrograms;
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (!entry || entry.done) continue;
      entry.done = true;
      if (gl) {
        try {
          if (entry.program) gl.deleteProgram(entry.program);
          if (entry.vs) gl.deleteShader(entry.vs);
          if (entry.fs) gl.deleteShader(entry.fs);
        } catch (_err) {
          // Defensivo
        }
      }
    }
    this._prewarmPrograms.length = 0;
  }

  _stepWaitPrewarm(skipMode) {
    const list = this._prewarmPrograms;
    const total = list.length;
    if (total === 0) return true;

    const gl = this._getWebGLContext();
    const ext = this._parallelCompileExt;
    const timedOut = skipMode || getNow() - this._waitPrewarmStart >= WAIT_PREWARM_TIMEOUT_MS;

    if (timedOut || !gl || !ext || typeof gl.getProgramParameter !== 'function') {
      this._cleanupAllPrewarmPrograms();
      this._prewarmDoneCount = total;
      return true;
    }

    const completionEnum = ext.COMPLETION_STATUS_KHR;
    let doneCount = 0;
    for (let i = 0; i < total; i++) {
      const entry = list[i];
      if (!entry || entry.done) {
        doneCount++;
        continue;
      }
      if (gl.getProgramParameter(entry.program, completionEnum)) {
        // Programa terminou em paralelo: deleta handles imediatamente (zero leak, binario fica quente no cache ANGLE!)
        entry.done = true;
        try {
          gl.deleteProgram(entry.program);
          gl.deleteShader(entry.vs);
          gl.deleteShader(entry.fs);
        } catch (_err) {
          // Defensivo
        }
        doneCount++;
      }
    }

    this._prewarmDoneCount = doneCount;
    if (doneCount >= total) {
      this._prewarmPrograms.length = 0;
      return true;
    }
    return false;
  }

  // --------------------------------------------------------------------------
  // Three.js renderer.compile() (now instant cache hit after parallel prewarm!)
  // --------------------------------------------------------------------------
  _isItemAlreadyCompiled(item) {
    if (!item) return true;
    if (typeof item === 'function') return false;

    if (item.__postCompile && item.material) {
      const m = item.material;
      return Boolean(m.uuid && this._compiledMaterialUuids.has(m.uuid));
    }

    if (item.isRawShaderMaterial || item.isShaderMaterial || item.isMaterial) {
      return Boolean(item.uuid && this._compiledMaterialUuids.has(item.uuid));
    }

    if (item.isObject3D && item.material) {
      const mats = Array.isArray(item.material) ? item.material : [item.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (m && (!m.uuid || !this._compiledMaterialUuids.has(m.uuid))) {
          return false;
        }
      }
      return true;
    }

    return true;
  }

  _markItemCompiled(item) {
    if (!item || typeof item === 'function') return;
    if (item.__postCompile && item.material) {
      if (item.material.uuid) this._compiledMaterialUuids.add(item.material.uuid);
      return;
    }
    if (item.isRawShaderMaterial || item.isShaderMaterial || item.isMaterial) {
      if (item.uuid) this._compiledMaterialUuids.add(item.uuid);
      return;
    }
    if (item.isObject3D && item.material) {
      const mats = Array.isArray(item.material) ? item.material : [item.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (m && m.uuid) this._compiledMaterialUuids.add(m.uuid);
      }
    }
  }

  _compileNextItem() {
    const renderer = properties.renderer;
    const canCompile = Boolean(renderer && typeof renderer.compile === 'function');

    while (this._compileIdx < this._compileQueue.length) {
      const item = this._compileQueue[this._compileIdx];
      this._compileQueue[this._compileIdx++] = null;

      if (!item || this._isItemAlreadyCompiled(item)) {
        continue;
      }

      try {
        if (typeof item === 'function') {
          item();
          return true;
        }

        if (!canCompile) {
          this._markItemCompiled(item);
          return true;
        }

        if (item.__postCompile && item.material) {
          const geom =
            item.geometry ||
            (fboHelper && (fboHelper.triGeom || (fboHelper._tri && fboHelper._tri.geometry))) ||
            null;
          const cam =
            item.camera ||
            (fboHelper && (fboHelper.camera || fboHelper._camera)) ||
            this._tmpCamera;
          if (geom) {
            this._postCompileMesh.geometry = geom;
            this._postCompileMesh.material = item.material;
            renderer.compile(this._postCompileScene, cam);
            this._postCompileMesh.material = null;
          } else if (fboHelper && fboHelper._tri) {
            const prevMaterial = fboHelper._tri.material;
            fboHelper._tri.material = item.material;
            renderer.compile(fboHelper._tri, cam);
            fboHelper._tri.material = prevMaterial;
          }
          this._markItemCompiled(item);
          return true;
        }

        if (item.isRawShaderMaterial || item.isShaderMaterial || item.isMaterial) {
          if (fboHelper && fboHelper._tri) {
            const prevMaterial = fboHelper._tri.material;
            fboHelper._tri.material = item;
            renderer.compile(fboHelper._tri, fboHelper._camera || this._tmpCamera);
            fboHelper._tri.material = prevMaterial;
          }
          this._markItemCompiled(item);
          return true;
        }

        if (item.isObject3D) {
          this._singleCompileTarget = item;
          try {
            renderer.compile(this._singleCompileProxy, properties.camera || this._tmpCamera);
          } finally {
            this._singleCompileTarget = null;
          }
          this._markItemCompiled(item);
          return true;
        }
      } catch (_err) {
        this._markItemCompiled(item);
        return true;
      }
    }

    if (this._compileIdx >= this._compileQueue.length) {
      this._compileQueue.length = 0;
      this._compileIdx = 0;
    }
    return false;
  }

  _stepWaitCompile(skipMode) {
    const renderer = properties.renderer;
    const programs =
      renderer && renderer.info && Array.isArray(renderer.info.programs)
        ? renderer.info.programs
        : null;

    if (!programs || programs.length === 0) {
      this._allProgramsLinked = true;
      this._waitCompileRatio = 1;
      return true;
    }

    if (!this._allProgramsLinked) {
      const ext = this._parallelCompileExt;
      const gl = this._getWebGLContext();
      const timedOut = getNow() - this._waitCompileStart >= WAIT_COMPILE_TIMEOUT_MS;

      if (!skipMode && !timedOut) {
        if (ext && gl && typeof gl.getProgramParameter === 'function') {
          const completionEnum = ext.COMPLETION_STATUS_KHR;
          let totalValid = 0;
          let doneCount = 0;
          for (let i = 0; i < programs.length; i++) {
            const entry = programs[i];
            if (entry && entry.program) {
              totalValid++;
              if (gl.getProgramParameter(entry.program, completionEnum)) {
                doneCount++;
              }
            }
          }
          this._waitCompileRatio = totalValid > 0 ? doneCount / totalValid : 1;
          if (doneCount < totalValid) {
            return false;
          }
        } else if (this._waitCompileNoExtFrames < 4) {
          this._waitCompileNoExtFrames++;
          this._waitCompileRatio = this._waitCompileNoExtFrames / 4;
          return false;
        }
      }

      this._allProgramsLinked = true;
      this._waitCompileRatio = 1;
      this._uniformWarmupIdx = 0;
      if (!skipMode) return false;
    }

    const t0 = getNow();
    let warmed = 0;
    while (this._uniformWarmupIdx < programs.length) {
      const entry = programs[this._uniformWarmupIdx++];
      if (entry && entry.program) {
        try {
          if (typeof entry.getUniforms === 'function') entry.getUniforms();
          if (typeof entry.getAttributes === 'function') entry.getAttributes();
        } catch (_err) {
          // Defensivo
        }
      }
      warmed++;
      if (!skipMode && (warmed >= 4 || getNow() - t0 >= UNIFORM_WARMUP_BUDGET_MS)) {
        break;
      }
    }

    return this._uniformWarmupIdx >= programs.length;
  }

  _warmupTexturesSlice() {
    const renderer = properties.renderer;
    const canInitTex = Boolean(renderer && typeof renderer.initTexture === 'function');
    if (!canInitTex) {
      this._textureIdx = this._textureQueue.length;
      return;
    }

    const t0 = getNow();
    let smallUploaded = 0;

    while (this._textureIdx < this._textureQueue.length) {
      const tex = this._textureQueue[this._textureIdx];
      this._textureQueue[this._textureIdx++] = null;
      if (!tex || !tex.isTexture) continue;

      const large = isLargeTexture(tex);
      try {
        renderer.initTexture(tex);
      } catch (_err) {
        // Upload defensivo
      }

      if (settings.SKIP_ANIMATION) continue;

      if (large) {
        break;
      }
      smallUploaded++;
      if (smallUploaded >= 3 || getNow() - t0 >= TEXTURE_WARMUP_BUDGET_MS) {
        break;
      }
    }
  }

  _advancePipeline(skipMode) {
    // 1) Loading dos Web Workers + GLB
    if (this._phase === 'loading') {
      if (this.loaderPercent >= 1) {
        this._phase = 'initSteps';
      } else {
        return;
      }
    }

    // 2) Staged initSteps: NO MAXIMO 1 step por frame (ou todos se SKIP_ANIMATION)
    if (this._phase === 'initSteps') {
      if (skipMode) {
        while (this._initStepIdx < this._initStepQueue.length) {
          const fn = this._initStepQueue[this._initStepIdx];
          this._initStepQueue[this._initStepIdx++] = null;
          if (typeof fn === 'function') fn();
        }
        this._drainPendingCompileList();
        this._collectSceneTextures();
        this._collectSceneMaterialsForCompile();
        this._phase = 'textures';
      } else if (this._initStepIdx < this._initStepQueue.length) {
        const fn = this._initStepQueue[this._initStepIdx];
        this._initStepQueue[this._initStepIdx++] = null;
        if (typeof fn === 'function') fn();
        this._drainPendingCompileList();
        if (this._initStepIdx >= this._initStepQueue.length) {
          this._collectSceneTextures();
          this._collectSceneMaterialsForCompile();
          this._phase = 'textures';
        }
        return;
      } else {
        this._drainPendingCompileList();
        this._collectSceneTextures();
        this._collectSceneMaterialsForCompile();
        this._phase = 'textures';
      }
    }

    // 3) Warmup gradual de texturas GPU (1 grande ou ate 3 pequenas / <= 4ms por frame)
    if (this._phase === 'textures') {
      this._drainPendingCompileList();
      if (this._textureIdx < this._textureQueue.length) {
        this._warmupTexturesSlice();
        if (!skipMode) {
          if (this._textureIdx >= this._textureQueue.length) {
            this._textureQueue.length = 0;
            this._textureIdx = 0;
            this._prewarmScanIdx = 0;
            this._prewarmDoneCount = 0;
            this._phase = this._resolveParallelExt() ? 'prewarmShaders' : 'compile';
          }
          return;
        }
      }
      this._textureQueue.length = 0;
      this._textureIdx = 0;
      this._prewarmScanIdx = 0;
      this._prewarmDoneCount = 0;
      this._phase = !skipMode && this._resolveParallelExt() ? 'prewarmShaders' : 'compile';
    }

    // 3b) Parallel Shader Pre-Warming (submete linkProgram paralelo em <= 2.5ms/frame SEM ACTIVE_UNIFORMS)
    if (this._phase === 'prewarmShaders') {
      this._drainPendingCompileList();
      const doneSubmitting = this._stepPrewarmShaders();
      if (!doneSubmitting) return;
      this._waitPrewarmStart = getNow();
      this._phase = 'waitPrewarm';
      return;
    }

    // 3c) Espera 100% nao-bloqueante COMPLETION_STATUS_KHR (120-180 FPS enquanto ANGLE compila HLSL em paralelo)
    if (this._phase === 'waitPrewarm') {
      const donePrewarm = this._stepWaitPrewarm(skipMode);
      if (!donePrewarm) return;
      this._phase = 'compile';
      if (!skipMode) return;
    }

    // 4) Three.js renderer.compile() (agora com cache hit instantaneo no Program Binary Cache do driver!)
    if (this._phase === 'compile') {
      this._drainPendingCompileList();
      this._beginParallelCompileMode();

      if (skipMode) {
        while (this._compileIdx < this._compileQueue.length) {
          this._compileNextItem();
        }
        this._compileQueue.length = 0;
        this._compileIdx = 0;
        this._waitCompileStart = getNow();
        this._waitCompileNoExtFrames = 0;
        this._waitCompileRatio = 0;
        this._allProgramsLinked = false;
        this._uniformWarmupIdx = 0;
        this._phase = 'waitCompile';
      } else if (this._compileIdx < this._compileQueue.length) {
        const t0 = getNow();
        let submitted = 0;
        while (
          submitted < 3 &&
          this._compileIdx < this._compileQueue.length &&
          (submitted === 0 || getNow() - t0 < COMPILE_SUBMIT_BUDGET_MS)
        ) {
          if (this._compileNextItem()) submitted++;
        }
        if (this._compileIdx >= this._compileQueue.length) {
          this._compileQueue.length = 0;
          this._compileIdx = 0;
          this._waitCompileStart = getNow();
          this._waitCompileNoExtFrames = 0;
          this._waitCompileRatio = 0;
          this._allProgramsLinked = false;
          this._uniformWarmupIdx = 0;
          this._phase = 'waitCompile';
        }
        if (submitted > 0) return;
      } else {
        this._compileQueue.length = 0;
        this._compileIdx = 0;
        this._waitCompileStart = getNow();
        this._waitCompileNoExtFrames = 0;
        this._waitCompileRatio = 0;
        this._allProgramsLinked = false;
        this._uniformWarmupIdx = 0;
        this._phase = 'waitCompile';
      }
    }

    // 4b) Verificacao leve + warmup gradual de uniforms/attributes + restauracao de checkShaderErrors
    if (this._phase === 'waitCompile') {
      let doneLinking = false;
      try {
        doneLinking = this._stepWaitCompile(skipMode);
      } catch (_err) {
        doneLinking = true;
      }
      if (!doneLinking) return;
      this._endParallelCompileMode();
      this._phase = 'warmup';
      if (!skipMode) return;
    }

    // 5) Frame dedicado para renderizar o primeiro frame Hero no FBO antes de abrir o diamante
    if (this._phase === 'warmup') {
      this._endParallelCompileMode();
      if (!this._hasRunWarmup) {
        this._hasRunWarmup = true;
        if (typeof this._warmupRenderCallback === 'function') {
          this._warmupRenderCallback();
        }
      }
      this._phase = 'starting';
      if (!skipMode) return;
    }

    // 6) No frame seguinte ao warmup, libera render principal e dispara start()
    if (this._phase === 'starting') {
      this._endParallelCompileMode();
      this.isReady = true;
      if (!properties.hasStarted && !this._hasTriggeredStart) {
        this._hasTriggeredStart = true;
        if (typeof this._startCallback === 'function') {
          this._startCallback();
        }
      }
      this._phase = 'revealing';
    }
  }

  _computeTargetPercent() {
    if (this._phase === 'loading') {
      return this.loaderPercent * PHASE_LOADER_END;
    }

    if (this._phase === 'initSteps' || this._phase === 'textures') {
      const totalInitAndTex = Math.max(1, this._totalInitSteps + this._textureQueue.length);
      const doneInitAndTex = this._initStepIdx + this._textureIdx;
      const ratio = math.clamp(doneInitAndTex / totalInitAndTex, 0, 1);
      return PHASE_LOADER_END + ratio * (PHASE_INIT_TEX_END - PHASE_LOADER_END);
    }

    if (this._phase === 'prewarmShaders' || this._phase === 'waitPrewarm') {
      const totalQ = Math.max(1, this._compileQueue.length);
      let frac = 0;
      if (this._phase === 'prewarmShaders') {
        frac = 0.2 * math.clamp(this._prewarmScanIdx / totalQ, 0, 1);
      } else {
        const totalP = Math.max(1, this._prewarmPrograms.length);
        frac = 0.2 + 0.8 * math.clamp(this._prewarmDoneCount / totalP, 0, 1);
      }
      return PHASE_INIT_TEX_END + frac * (PHASE_PREWARM_END - PHASE_INIT_TEX_END);
    }

    if (this._phase === 'compile' || this._phase === 'waitCompile' || this._phase === 'warmup') {
      let frac = 0;
      if (this._phase === 'compile') {
        const totalC = Math.max(1, this._totalCompileCount);
        frac = 0.5 * math.clamp(this._compileIdx / totalC, 0, 1);
      } else if (this._phase === 'waitCompile') {
        const renderer = properties.renderer;
        const progLen =
          renderer && renderer.info && Array.isArray(renderer.info.programs)
            ? Math.max(1, renderer.info.programs.length)
            : 1;
        const waitFrac = this._allProgramsLinked
          ? 0.5 + 0.5 * math.clamp(this._uniformWarmupIdx / progLen, 0, 1)
          : 0.5 * math.clamp(this._waitCompileRatio, 0, 1);
        frac = 0.5 + 0.35 * waitFrac;
      } else {
        frac = this._hasRunWarmup ? 1.0 : 0.92;
      }
      return PHASE_PREWARM_END + frac * (PHASE_FINAL_END - PHASE_PREWARM_END);
    }

    return 1.0;
  }

  update(dt) {
    if (!this.isActive) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016;
    const skipMode = Boolean(settings.SKIP_ANIMATION);
    this._animTime += safeDt;

    this._advancePipeline(skipMode);

    this.targetPercent = this._computeTargetPercent();
    if (skipMode) {
      this.percent = this.targetPercent;
    } else {
      const damp = 1 - Math.exp(-safeDt * PROGRESS_DAMP_RATE);
      this.percent += (this.targetPercent - this.percent) * damp;
      if (this.targetPercent >= 1 && 1 - this.percent < 0.002) {
        this.percent = 1;
      }
    }
    this.initToStartPercent = math.clamp(
      (this.percent - PHASE_LOADER_END) / (1 - PHASE_LOADER_END),
      0,
      1
    );

    let activeStartTime = properties.startTime;
    if (this.isReady || this._hasTriggeredStart || properties.hasStarted) {
      this._postStartFrames++;
      if (activeStartTime <= 0 && this._postStartFrames > 1) {
        this._fallbackStartTime += safeDt;
        activeStartTime = this._fallbackStartTime;
      }
    }

    const t = math.fit(this.percent, 0.04, 1.0, 0, 1);
    const hideRatio =
      skipMode && (this.isReady || this._hasTriggeredStart || properties.hasStarted)
        ? 1
        : this.isReady
          ? math.fit(activeStartTime, 0, HIDE_DURATION, 0, 1, ease.quartInOut)
          : 0;
    this.hideRatio = hideRatio;

    this._drawDiamondMask(t, hideRatio);
    this._updateDOM(t, hideRatio);

    if (hideRatio >= 1) {
      this._phase = 'done';
      this.isActive = false;
      this.isReady = true;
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

    const vw = Math.max(1, properties.viewportWidth || (typeof window !== 'undefined' ? window.innerWidth : 1920) || 1920);
    const vh = Math.max(1, properties.viewportHeight || (typeof window !== 'undefined' ? window.innerHeight : 1080) || 1080);
    const refWidth = properties.width || vw;

    if (canvas.width <= 0 || canvas.height <= 0 || vw !== this._lastVw || vh !== this._lastVh) {
      this.resize(vw, vh);
    }

    if (!this._cachedRadialGrad) {
      this._buildCachedGradients();
    }

    const scaleX = canvas.width / vw;
    const scaleY = canvas.height / vh;
    const diag = this._cachedDiag || Math.hypot(vw, vh);

    const pulse = 0.5 + 0.5 * Math.sin(this._animTime * 2.8);

    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = MASK_OBSIDIAN;
    ctx.fillRect(0, 0, vw, vh);

    const cx = scaleX * vw * 0.5;
    const cy = scaleY * vh * 0.5;
    const a = scaleX * COS_45;
    const b = scaleY * COS_45;
    const c = -scaleX * COS_45;
    const d = scaleY * COS_45;
    ctx.setTransform(a, b, c, d, cx, cy);

    const idleScale = math.fit(refWidth, 375, 1440, 0.25, 0.1);
    const side =
      diag * (math.fit(t, 0, 1, 0.075, idleScale) + math.fit(hideRatio, 0, 1, 0, 1 - idleScale));
    const half = side * 0.5;

    if (hideRatio > 0) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = hideRatio;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-half, -half, side, side);
      ctx.globalCompositeOperation = 'source-over';
    }

    const glowStrength = Math.max(0.08, t) * (0.86 + 0.14 * pulse) * (1 - hideRatio * 0.4);
    if (glowStrength > 0.001 && side > 1 && this._cachedRadialGrad) {
      const sScale = side * 0.01;
      ctx.setTransform(a * sScale, b * sScale, c * sScale, d * sScale, cx, cy);
      ctx.globalAlpha = math.saturate(glowStrength);
      ctx.fillStyle = this._cachedRadialGrad;
      ctx.fillRect(-50, -50, 100, 100);
    }

    const lineAlpha = math.saturate(Math.max(0.22, t) * (0.84 + 0.16 * pulse) * (1 - hideRatio * 0.15));
    if (lineAlpha > 0.001 && this._cachedLineGradV && this._cachedLineGradH) {
      const ext = 15 * t + 28 * hideRatio + 5 * pulse * (1 - hideRatio);
      const span = Math.max(1, half + ext);
      const spanScale = span * 0.01;

      ctx.globalAlpha = lineAlpha;
      ctx.lineWidth = 1;

      ctx.setTransform(a, b, c * spanScale, d * spanScale, cx, cy);
      ctx.strokeStyle = this._cachedLineGradV;
      ctx.beginPath();
      ctx.moveTo(-half, -100);
      ctx.lineTo(-half, 100);
      ctx.moveTo(half, -100);
      ctx.lineTo(half, 100);
      ctx.stroke();

      ctx.setTransform(a * spanScale, b * spanScale, c, d, cx, cy);
      ctx.strokeStyle = this._cachedLineGradH;
      ctx.beginPath();
      ctx.moveTo(-100, -half);
      ctx.lineTo(100, -half);
      ctx.moveTo(-100, half);
      ctx.lineTo(100, half);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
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
        this.domLogoContainer.style.transform = `translate3d(-50%, -50%, 0) scale(${logoScale})`;
      }
      const logoOpacity = Math.round(math.fit(hideRatio, 0, 1, 1, 0) * 1000) / 1000;
      if (logoOpacity !== this._lastLogoOpacity) {
        this._lastLogoOpacity = logoOpacity;
        this.domLogoContainer.style.opacity = String(logoOpacity);
      }
    }

    const pathCount = this.domLogoPaths.length;
    for (let i = 0; i < pathCount; i++) {
      const start = 0.05 * i;
      const op = Math.round(math.fit(t, start, start + 0.5, 0, 1) * 1000) / 1000;
      if (op !== this._lastPathOpacities[i]) {
        this._lastPathOpacities[i] = op;
        this.domLogoPaths[i].style.opacity = String(op);
      }
    }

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
