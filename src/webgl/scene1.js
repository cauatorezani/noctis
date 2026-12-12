import {
  AddEquation,
  AdditiveBlending,
  BackSide,
  Box3,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  CustomBlending,
  DataTexture,
  DoubleSide,
  Euler,
  FloatType,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Mesh,
  NearestFilter,
  Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  ShaderMaterial,
  Sphere,
  SphereGeometry,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  Vector4,
  ZeroFactor
} from 'three';
import { browser } from '../core/settings.js';
import { properties } from '../core/properties.js';
import { math, ease } from '../core/math.js';
import { input } from '../core/input.js';
import { fboHelper } from '../core/fboHelper.js';
import { screenPaint } from '../core/screenPaint.js';
import { scrollManager } from '../scroll/scrollManager.js';
import { cameraControls } from '../scroll/cameraControls.js';
import { proceduralAssets, TREE_SPECIES_NAMES } from './proceduralAssets.js';

// ============================================================================
// Shared Nocturnal Shaders (SkyDome with Stars & Lunar Halo, Terrain, Clouds, Fireflies)
// ============================================================================
export const NIGHT_SKY_VERT = `
varying vec3 v_worldPosition;
varying vec3 v_modelPosition;

void main() {
  vec3 pos = position;
  vec4 viewPosition = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * viewPosition;
  v_worldPosition = (modelMatrix * vec4(pos, 1.0)).xyz;
  v_modelPosition = pos;
}
`;

export const NIGHT_SKY_FRAG = `
varying vec3 v_worldPosition;
varying vec3 v_modelPosition;

uniform float u_time;
uniform float u_dimRatio;

#include <skyAndFog>

const vec3 SKY_MOON_DIR = vec3(0.420505, 0.340409, -0.841010);

float hash31(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float starLayer(vec3 dir, float scale, float density, float time) {
  vec3 p = dir * scale;
  vec3 id = floor(p);
  vec3 f = fract(p) - 0.5;
  float rnd = hash31(id);
  if (rnd < density) return 0.0;
  vec3 jitter = vec3(
    hash31(id + vec3(11.3, 0.0, 0.0)),
    hash31(id + vec3(0.0, 23.7, 0.0)),
    hash31(id + vec3(0.0, 0.0, 37.1))
  ) - 0.5;
  vec3 df = f - jitter * 0.55;
  float d2 = dot(df, df);
  if (d2 >= 0.0256) return 0.0;
  float d = sqrt(d2);
  float twinkle = 0.62 + 0.38 * sin(time * (1.4 + rnd * 3.2) + rnd * 62.83);
  float core = smoothstep(0.16, 0.015, d);
  return core * core * twinkle * smoothstep(density, 1.0, rnd);
}

void main() {
  vec3 skyColor = getSkyColor(v_worldPosition);
  vec3 dir = normalize(v_modelPosition);

  // Crisp twinkling nocturnal starfield above horizon
  float horizonMask = smoothstep(-0.04, 0.32, dir.y);
  if (horizonMask > 0.001) {
    float s1 = starLayer(dir, 145.0, 0.968, u_time);
    float s2 = starLayer(dir + vec3(0.37, 0.19, -0.23), 260.0, 0.976, u_time * 0.85) * 0.65;
    float stars = (s1 + s2) * horizonMask * mix(1.0, 0.45, u_dimRatio);
    if (stars > 0.0005) {
      vec3 starTint = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.94, 0.84), fract(dir.x * 37.0 + dir.z * 19.0));
      skyColor += starTint * stars * 0.85;
    }
  }

  // Soft silver-blue lunar halo & crescent glow in upper-east sky behind HeroMountain
  float moonCos = max(0.0, dot(dir, SKY_MOON_DIR));
  float bloomAlpha = 0.0;
  if (moonCos > 0.35) {
    float mc2 = moonCos * moonCos;
    float mc4 = mc2 * mc2;
    float mc8 = mc4 * mc4;
    float mc10 = mc8 * mc2;
    float mc16 = mc8 * mc8;
    float mc32 = mc16 * mc16;
    float mc48 = mc32 * mc16;
    float mc64 = mc32 * mc32;

    float outerHalo = mc10 * 0.14 + mc48 * 0.24;
    float moonDisc = smoothstep(0.9991, 0.99965, moonCos) * 0.85;
    float eclipseFade = mix(1.0, 0.25, u_dimRatio);
    skyColor += vec3(0.56, 0.74, 1.0) * outerHalo * eclipseFade;
    skyColor += vec3(0.86, 0.94, 1.0) * moonDisc * eclipseFade;
    bloomAlpha = clamp((moonDisc * 0.65 + mc64 * 0.22) * eclipseFade, 0.0, 0.85);
  }

  gl_FragColor = vec4(skyColor, bloomAlpha);
}
`;

export const TERRAIN_VERT = `
varying vec2 v_uv;
varying vec3 v_worldPosition;
varying vec3 v_viewPosition;
varying vec3 v_viewNormal;

#ifdef IS_WATER
attribute float mask;
varying float v_mask;
#endif

#ifdef HAS_ALPHA
attribute float alpha;
varying float v_alpha;
#endif

#ifdef IS_SCENE_1
attribute float shadowmask;
attribute float trailRatio;
uniform float u_dimRatio;
uniform float u_trailRatio;
varying float v_dimRatio;
varying float v_trailGlow;
#endif

#ifdef IS_CRACKS
attribute vec3 OP;
attribute float side;
attribute float dist;
attribute float curveu;
attribute float Cd;
uniform float u_crackRatio;
varying float v_crackRatio;
varying float v_dist;
varying float v_side;
varying float v_shade;

float linearStep(float edge0, float edge1, float x) {
  return clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
}

float backOut(float e) {
  float t = 1.70158;
  float f = e - 1.0;
  return f * f * ((t + 1.0) * f + t) + 1.0;
}
#endif

void main() {
  vec3 pos = position;
  vec3 surfNormal = normal;

  #ifdef IS_CRACKS
  float crackRatio = linearStep(curveu - 0.08, curveu + 0.02, u_crackRatio);
  crackRatio = backOut(crackRatio);
  pos = mix(OP, pos, crackRatio);
  v_crackRatio = crackRatio;
  v_dist = dist;
  v_side = side;
  v_shade = Cd;
  #endif

  vec4 viewPosition = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * viewPosition;

  #ifdef IS_CRACKS
  float crackDepthOpen = clamp(v_crackRatio, 0.0, 1.0);
  vec4 biasedView = viewPosition;
  biasedView.z += crackDepthOpen * (8.5 + (1.0 - dist) * 14.5);
  vec4 depthClip = projectionMatrix * biasedView;
  if (gl_Position.w > 0.05 && depthClip.w > 0.05) {
    gl_Position.z = (depthClip.z / depthClip.w) * gl_Position.w;
  }
  #endif
  v_uv = uv;

  #ifdef IS_WATER
  v_mask = mask;
  #endif

  #ifdef HAS_ALPHA
  v_alpha = alpha;
  #endif

  #ifdef IS_SCENE_1
  float sweep = shadowmask * smoothstep(trailRatio - 0.12, trailRatio, u_trailRatio);
  v_dimRatio = min(u_dimRatio, 1.0 - sweep);
  v_trailGlow = sweep * smoothstep(trailRatio + 0.28, trailRatio, u_trailRatio);
  #endif

  v_worldPosition = (modelMatrix * vec4(pos, 1.0)).xyz;
  v_viewPosition = -viewPosition.xyz;
  v_viewNormal = normalize(normalMatrix * surfNormal);
}
`;

export const TERRAIN_FRAG = `
varying vec2 v_uv;
varying vec3 v_worldPosition;
varying vec3 v_viewPosition;
varying vec3 v_viewNormal;

#ifdef IS_WATER
varying float v_mask;
uniform sampler2D u_waterNormal;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

// Calibrated 3D Simplex Noise Analytical Gradient (matches 4D slice RMS/swell at <45% ALU)
vec3 simplex3DGrad(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - 0.5;

  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));

  vec4 j = p - 49.0 * floor(p * (1.0 / 49.0));
  vec4 x_ = floor(j * (1.0 / 7.0));
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 gx = x_ * (2.0 / 7.0) - (6.0 / 7.0);
  vec4 gy = y_ * (2.0 / 7.0) - (6.0 / 7.0);
  vec4 gz = 1.0 - abs(gx) - abs(gy);

  vec4 sz = step(gz, vec4(0.0));
  gx -= (step(vec4(0.0), gx) * 2.0 - 1.0) * sz;
  gy -= (step(vec4(0.0), gy) * 2.0 - 1.0) * sz;

  vec3 p0 = vec3(gx.x, gy.x, gz.x);
  vec3 p1 = vec3(gx.y, gy.y, gz.y);
  vec3 p2 = vec3(gx.z, gy.z, gz.z);
  vec3 p3 = vec3(gx.w, gy.w, gz.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  vec4 m2 = m * m;
  vec4 m3 = m2 * m;
  vec4 m4 = m2 * m2;

  vec4 px = vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3));
  vec4 temp = -8.0 * m3 * px;

  vec3 grad = temp.x * x0 + temp.y * x1 + temp.z * x2 + temp.w * x3
            + m4.x * p0 + m4.y * p1 + m4.z * p2 + m4.w * p3;
  return grad * 74.0;
}

const vec3 MOON_DIR = vec3(0.420505, 0.340409, -0.841010);
#endif

#ifdef HAS_ALPHA
varying float v_alpha;
#endif

uniform sampler2D u_texture;
uniform float u_time;

#ifdef IS_CRACKS
varying float v_crackRatio;
varying float v_dist;
varying float v_shade;
varying float v_side;
#endif

#ifdef IS_SCENE_1
varying float v_dimRatio;
varying float v_trailGlow;
#endif

#include <skyAndFog>

void main() {
  vec2 uv = v_uv;
  float bloom = 0.0;
  vec3 N = normalize(v_viewNormal);
  vec3 V = normalize(v_viewPosition);

  // Single shared camera->world ray used by water reflections, sky & atmospheric fog
  vec3 camToWorld = v_worldPosition - cameraPosition;
  float camDist = max(length(camToWorld), 1e-4);
  vec3 worldRayDir = camToWorld / camDist;

  #ifdef IS_WATER
  float mask2 = v_mask * v_mask;
  vec2 waveSlope = vec2(0.0);
  float silkSignal = 0.0;
  if (v_mask > 0.005) {
    float mask3 = mask2 * v_mask;
    vec3 noise1 = simplex3DGrad(vec3(0.020 * v_worldPosition.x, 0.050 * v_worldPosition.z, 0.36 * u_time));
    vec3 noise2 = simplex3DGrad(vec3(0.0085 * v_worldPosition.x + 17.3, 0.0187 * v_worldPosition.z - 11.8, 0.22 * u_time));
    vec2 smoothRipple = noise1.xz * 0.0115 + noise2.xz * 0.0075;
    uv = clamp(uv + smoothRipple * mask3, vec2(0.002), vec2(0.998));

    waveSlope = (noise1.xy * 0.042 + noise2.xy * 0.034) * mask2;
    silkSignal = noise1.y * 0.6 + noise2.y * 0.4;

    vec3 tangentHint = abs(N.z) < 0.92 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    vec3 viewT = normalize(cross(tangentHint, N));
    vec3 viewB = cross(N, viewT);
    N = normalize(N + (viewT * waveSlope.x + viewB * waveSlope.y) * 0.16);
  }
  #endif

  float NdV = clamp(abs(dot(N, V)), 0.001, 1.0);
  float f1 = 1.0 - NdV;
  float f2 = f1 * f1;
  float fresnel = f2 * f2 * f1;

  vec3 texSample = max(texture2D(u_texture, uv).rgb, vec3(1e-5));
  vec3 color = pow(texSample, vec3(2.2));
  bloom = fresnel * color.g;

  #ifdef IS_WATER
  vec3 worldV = -worldRayDir;
  vec3 worldN = normalize(vec3(waveSlope.x, 1.0, waveSlope.y));
  vec3 reflDir = reflect(worldRayDir, worldN);

  float ndvWater = clamp(dot(worldN, worldV), 0.001, 1.0);
  float waterFresnel = 0.04 + 0.56 * pow(1.0 - ndvWater, 4.4);
  vec3 skyReflLinear = pow(max(getSkyColorFromDirY(reflDir.y), vec3(1e-5)), vec3(2.2));
  color = mix(color, skyReflLinear * 1.18, waterFresnel * (0.32 + 0.68 * v_mask));

  if (mask2 > 2.5e-5) {
    float moonSpec = pow(max(0.0, dot(reflDir, MOON_DIR)), 22.0) * mask2;
    float silkRibbon = smoothstep(-0.85, 1.85, silkSignal) * mask2;
    color += vec3(0.022, 0.058, 0.115) * moonSpec * (0.45 + 0.55 * silkRibbon);
    color += vec3(0.004, 0.015, 0.032) * silkRibbon * waterFresnel;
    bloom = max(bloom, (waterFresnel * 0.16 + moonSpec * 0.18) * mask2);
  }
  #endif

  #ifdef IS_SCENE_1
  color *= mix(1.0, 0.24, v_dimRatio);
  if (v_trailGlow > 0.001) {
    float rockLuma = dot(color, vec3(0.299, 0.587, 0.114));
    float beamRim = 0.25 + 0.75 * pow(f1, 1.6);
    color += (color * vec3(0.6, 2.0, 2.9) + vec3(0.035, 0.135, 0.21) * beamRim) * v_trailGlow;
    bloom = max(bloom, v_trailGlow * (0.06 + 0.22 * rockLuma));
  }
  #endif

  vec3 skyColor = pow(max(getSkyColorFromDirY(worldRayDir.y), vec3(1e-5)), vec3(2.2));
  vec4 fogColor = getFogColorFast(color, skyColor, v_viewPosition.z, camDist, worldRayDir.y);
  color = fogColor.rgb;

  #ifdef HAS_ALPHA
  float alpha = sqrt(clamp(v_alpha, 0.0, 1.0));
  color = mix(skyColor, color, alpha);
  #endif

  #ifdef IS_CRACKS
  float crackOpen = clamp(v_crackRatio, 0.0, 1.0);
  if (crackOpen > 0.001) {
    float lipDarkMask = smoothstep(0.98, 0.80, v_shade) * smoothstep(0.40, 0.72, v_shade);
    color = mix(color, color * 0.14, lipDarkMask * crackOpen);

    float strataA = sin(v_worldPosition.x * 0.42 + sin(v_worldPosition.z * 0.36) * 2.6);
    float strataB = cos(v_worldPosition.z * 0.78 - v_worldPosition.x * 0.51);
    float rockGrain = 0.68 + 0.32 * (0.65 * strataA + 0.35 * strataB);
    float pulse = 0.88 + 0.18 * sin(u_time * 2.5 - v_worldPosition.z * 0.024);
    float chasmWallGlow = smoothstep(0.78, 0.18, v_shade);
    float fissureCoreGlow = smoothstep(0.42, 0.0, v_shade);
    float crackFogKeep = mix(0.38, 1.0, fogColor.a);
    color += vec3(0.08, 0.86, 1.0) * 3.4 * rockGrain * pulse * chasmWallGlow * crackOpen * crackFogKeep;
    color += vec3(2.25, 3.55, 4.35) * pulse * fissureCoreGlow * crackOpen * crackFogKeep;
    bloom = max(bloom, smoothstep(0.76, 0.0, v_shade) * 0.98 * crackOpen);
  }
  #endif

  gl_FragColor = vec4(pow(max(color, vec3(0.0)), vec3(1.0 / 2.2)), clamp(fogColor.a * bloom, 0.0, 1.0));
}
`;

export const NIGHT_TREE_VERT = `
attribute vec3 color;
uniform float u_time;

#ifdef IS_SCENE_1
uniform float u_dimRatio;
varying float v_dimRatio;
#endif

varying vec3 v_color;
varying vec3 v_worldPosition;
varying vec3 v_viewPosition;
varying vec3 v_worldNormal;
varying vec3 v_viewNormal;

void main() {
  mat4 instMat = mat4(1.0);
  #ifdef USE_INSTANCING
  instMat = instanceMatrix;
  #endif

  vec3 localPos = position;
  float windPhase = instMat[3].x * 0.06 + instMat[3].z * 0.05 + u_time * 1.1;
  float windAmp = 0.12 * color.r * color.b * smoothstep(1.5, 12.0, localPos.y);
  localPos.x += sin(windPhase) * windAmp;
  localPos.z += cos(windPhase * 0.83) * windAmp * 0.7;

  vec4 worldPos4 = modelMatrix * (instMat * vec4(localPos, 1.0));
  vec4 viewPosition = viewMatrix * worldPos4;
  gl_Position = projectionMatrix * viewPosition;

  vec3 worldNormal = normalize(mat3(modelMatrix) * (mat3(instMat) * normal));
  v_worldNormal = worldNormal;
  v_viewNormal = normalize((viewMatrix * vec4(worldNormal, 0.0)).xyz);
  v_worldPosition = worldPos4.xyz;
  v_viewPosition = -viewPosition.xyz;
  v_color = color;

  #ifdef IS_SCENE_1
  v_dimRatio = u_dimRatio;
  #endif
}
`;

export const NIGHT_TREE_FRAG = `
varying vec3 v_color;
varying vec3 v_worldPosition;
varying vec3 v_viewPosition;
varying vec3 v_worldNormal;
varying vec3 v_viewNormal;

#ifdef IS_SCENE_1
varying float v_dimRatio;
#endif

#include <skyAndFog>

// Precomputed linear palette constants & normalized moonlight vector (eliminates 12 pow + normalize/px)
const vec3 BARK_OBSIDIAN = vec3(0.002879, 0.007782, 0.025898);
const vec3 PINE_DEEP = vec3(0.000638, 0.005519, 0.019911);
const vec3 PINE_CROWN = vec3(0.005519, 0.032888, 0.096267);
const vec3 LUNAR_SILVER = vec3(0.378628, 0.605520, 0.957386);
const vec3 TREE_MOON_DIR = vec3(0.579623, 0.679558, 0.449708);

void main() {
  float foliageMask = clamp(v_color.r, 0.0, 1.0);
  float verticalAO = clamp(v_color.g, 0.0, 1.0);
  float radialTip = clamp(v_color.b, 0.0, 1.0);

  vec3 Nw = normalize(v_worldNormal);
  vec3 Nv = normalize(v_viewNormal);
  vec3 V = normalize(v_viewPosition);
  float NdV = clamp(abs(dot(Nv, V)), 0.001, 1.0);

  float needleGrad = clamp(verticalAO * 0.58 + radialTip * 0.52, 0.0, 1.0);
  vec3 needleBase = mix(PINE_DEEP, PINE_CROWN, needleGrad);
  vec3 barkCol = BARK_OBSIDIAN * (0.65 + 0.55 * verticalAO);
  vec3 color = mix(barkCol, needleBase, foliageMask);

  // Upper-east moonlight key + Fresnel rim light (#a4cbfa) on exposed outer/upper branch tips
  float moonNdl = clamp(dot(Nw, TREE_MOON_DIR), 0.0, 1.0);
  float hemi = clamp(Nw.y * 0.5 + 0.5, 0.0, 1.0);
  float aoTerm = mix(0.42 + 0.58 * verticalAO, 0.34 + 0.66 * (verticalAO * 0.65 + radialTip * 0.35), foliageMask);

  color *= aoTerm * (0.58 + 0.52 * hemi + 0.65 * moonNdl);

  float tipMask = foliageMask * (0.22 + 0.78 * radialTip) * (0.28 + 0.72 * verticalAO);
  float fresnel = pow(1.0 - NdV, 2.8);
  float lunarKey = pow(moonNdl, 1.55) * tipMask * 0.22;
  float lunarRim = fresnel * (0.28 + 0.72 * moonNdl) * (0.14 + 0.86 * tipMask) * 0.28;
  color += LUNAR_SILVER * (lunarKey + lunarRim);

  // Subtle cyan-emerald bioluminescent bounce on lower needle skirts
  float lowerSkirt = foliageMask * (1.0 - smoothstep(0.06, 0.62, verticalAO)) * (0.30 + 0.70 * radialTip);
  float underFacing = clamp(0.62 - 0.38 * Nw.y, 0.18, 1.0);
  color += vec3(0.008, 0.048, 0.046) * lowerSkirt * underFacing;

  #ifdef IS_SCENE_1
  color *= mix(1.0, 0.24, v_dimRatio);
  #endif

  vec3 camToWorld = v_worldPosition - cameraPosition;
  float camDist = max(length(camToWorld), 1e-4);
  float rayDirY = camToWorld.y / camDist;
  vec3 skyColor = pow(max(getSkyColorFromDirY(rayDirY), vec3(1e-5)), vec3(2.2));
  vec4 fogColor = getFogColorFast(color, skyColor, v_viewPosition.z, camDist, rayDirY);
  color = fogColor.rgb;

  #ifdef IS_SCENE_2
  float edgeVignette = smoothstep(126.0, 88.0, abs(v_worldPosition.z));
  color *= mix(0.28, 1.0, edgeVignette);
  #endif

  // Alpha strictly 0.0 -> zero Selective Bloom blowout on trees
  gl_FragColor = vec4(pow(max(color, vec3(0.0)), vec3(1.0 / 2.2)), 0.0);
}
`;

function createSharedBoundsGeometry(baseGeom, boundingBox, boundingSphere) {
  const geom = new BufferGeometry();
  const attrs = baseGeom.attributes;
  for (const attrName in attrs) {
    geom.setAttribute(attrName, attrs[attrName]);
  }
  if (baseGeom.index) {
    geom.setIndex(baseGeom.index);
  }
  geom.boundingBox = boundingBox;
  geom.boundingSphere = boundingSphere;
  return geom;
}

function computeZoneBounds(matArray, indices, baseCenter, baseRadius) {
  const box = new Box3();
  const minPt = new Vector3();
  const maxPt = new Vector3();
  const count = indices.length;
  const cxArr = new Float32Array(count);
  const cyArr = new Float32Array(count);
  const czArr = new Float32Array(count);
  const radArr = new Float32Array(count);

  const bx = baseCenter.x;
  const by = baseCenter.y;
  const bz = baseCenter.z;

  for (let i = 0; i < count; i++) {
    const base = indices[i] * 16;
    const m0 = matArray[base];
    const m1 = matArray[base + 1];
    const m2 = matArray[base + 2];
    const m4 = matArray[base + 4];
    const m5 = matArray[base + 5];
    const m6 = matArray[base + 6];
    const m8 = matArray[base + 8];
    const m9 = matArray[base + 9];
    const m10 = matArray[base + 10];
    const tx = matArray[base + 12];
    const ty = matArray[base + 13];
    const tz = matArray[base + 14];

    const wx = m0 * bx + m4 * by + m8 * bz + tx;
    const wy = m1 * bx + m5 * by + m9 * bz + ty;
    const wz = m2 * bx + m6 * by + m10 * bz + tz;

    const sx = Math.hypot(m0, m1, m2);
    const sy = Math.hypot(m4, m5, m6);
    const sz = Math.hypot(m8, m9, m10);
    const r = baseRadius * Math.max(sx, sy, sz) + 1.5;

    cxArr[i] = wx;
    cyArr[i] = wy;
    czArr[i] = wz;
    radArr[i] = r;

    minPt.set(wx - r, wy - r, wz - r);
    maxPt.set(wx + r, wy + r, wz + r);
    box.expandByPoint(minPt);
    box.expandByPoint(maxPt);
  }

  const center = new Vector3();
  box.getCenter(center);
  let maxRadius = 0;
  for (let i = 0; i < count; i++) {
    const dist = Math.hypot(cxArr[i] - center.x, cyArr[i] - center.y, czArr[i] - center.z) + radArr[i];
    if (dist > maxRadius) maxRadius = dist;
  }

  return {
    box,
    sphere: new Sphere(center, maxRadius)
  };
}

export function createNightTreeInstancedMeshes(treeGeometries, matrixBuckets, options = {}) {
  const meshes = [];
  if (!treeGeometries || !matrixBuckets) return meshes;

  const material = new ShaderMaterial({
    vertexShader: NIGHT_TREE_VERT,
    fragmentShader: NIGHT_TREE_FRAG,
    uniforms: Object.assign(
      {
        u_time: properties.sharedUniforms.u_time,
        u_skyColor0: { value: new Color('#182b52') },
        u_skyColor1: { value: new Color('#040711') },
        u_fogNear: { value: 1800 },
        u_fogFar: { value: 2600 },
        u_dimRatio: { value: 0 }
      },
      options.uniforms || {}
    ),
    defines: Object.assign({}, options.defines || {})
  });

  const renderOrder = typeof options.renderOrder === 'number' ? options.renderOrder : 2;
  const isScene2 = Boolean(options.defines && options.defines.IS_SCENE_2);
  const zoneSize = typeof options.zoneSize === 'number' ? options.zoneSize : isScene2 ? 250 : 440;

  for (let s = 0; s < TREE_SPECIES_NAMES.length; s++) {
    const speciesName = TREE_SPECIES_NAMES[s];
    const geom = treeGeometries[speciesName];
    const matArray = matrixBuckets[speciesName];
    if (!geom || !matArray || matArray.length < 16) continue;

    const count = (matArray.length / 16) | 0;
    if (count <= 0) continue;

    if (!geom.boundingSphere) {
      geom.computeBoundingSphere();
    }
    const baseCenter = geom.boundingSphere ? geom.boundingSphere.center : new Vector3(0, 8, 0);
    const baseRadius = geom.boundingSphere ? geom.boundingSphere.radius : 12;

    // Partition instances into spatial XZ zones so Three.js r149 natively frustum-culls
    // off-screen forest tiles (zero VBO duplication via shared BufferAttributes).
    const zones = new Map();
    if (count <= 16) {
      const allIdx = new Array(count);
      for (let i = 0; i < count; i++) allIdx[i] = i;
      zones.set('0_0', allIdx);
    } else {
      for (let i = 0; i < count; i++) {
        const base = i * 16;
        const tx = matArray[base + 12];
        const tz = matArray[base + 14];
        const gx = Math.floor(tx / zoneSize);
        const gz = isScene2 ? 0 : Math.floor(tz / zoneSize);
        const key = `${gx}_${gz}`;
        let bucket = zones.get(key);
        if (!bucket) {
          bucket = [];
          zones.set(key, bucket);
        }
        bucket.push(i);
      }
    }

    let zoneIdx = 0;
    for (const indices of zones.values()) {
      const zoneCount = indices.length;
      const { box, sphere } = computeZoneBounds(matArray, indices, baseCenter, baseRadius);
      const zoneGeom = createSharedBoundsGeometry(geom, box, sphere);
      const instMesh = new InstancedMesh(zoneGeom, material, zoneCount);
      instMesh.name = `Instanced_${speciesName}_z${zoneIdx++}`;

      const dst = instMesh.instanceMatrix.array;
      for (let j = 0; j < zoneCount; j++) {
        const srcOff = indices[j] * 16;
        const dstOff = j * 16;
        for (let k = 0; k < 16; k++) {
          dst[dstOff + k] = matArray[srcOff + k];
        }
      }
      instMesh.instanceMatrix.needsUpdate = true;
      instMesh.boundingBox = box;
      instMesh.boundingSphere = sphere;
      instMesh.frustumCulled = true;
      instMesh.renderOrder = renderOrder;
      meshes.push(instMesh);
    }
  }

  return meshes;
}

export const CLOUDS_VERT = `
varying vec2 v_uv;
varying float v_instanceTextureId;
varying float v_billboardAlpha;

attribute float a_instanceTextureId;
attribute vec3 a_instancePos;
attribute vec3 a_instanceRands;

uniform float u_time;
uniform float u_scale;
uniform float u_alpha;

vec2 rotate(vec2 v, float a) {
  float s = sin(a);
  float c = cos(a);
  return mat2(c, s, -s, c) * v;
}

vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
float mod289(float x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
float permute(float x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float taylorInvSqrt(float r) { return 1.79284291400159 - 0.85373472095314 * r; }

vec4 grad4(float j, vec4 ip) {
  const vec4 ones = vec4(1.0, 1.0, 1.0, -1.0);
  vec4 p;
  vec4 s;
  p.xyz = floor(fract(vec3(j) * ip.xyz) * 7.0) * ip.z - 1.0;
  p.w = 1.5 - dot(abs(p.xyz), ones.xyz);
  s = vec4(lessThan(p, vec4(0.0)));
  p.xyz = p.xyz + (s.xyz * 2.0 - 1.0) * s.www;
  return p;
}

#define F4 0.309016994374947451

vec3 simplexNoiseDerivXYZ(vec4 v_0) {
  const vec4 C = vec4(0.138196601125011, 0.276393202250021, 0.414589803375032, -0.447213595499958);
  vec4 i = floor(v_0 + dot(v_0, vec4(F4)));
  vec4 x0 = v_0 - i + dot(i, C.xxxx);
  vec4 i0;
  vec3 isX = step(x0.yzw, x0.xxx);
  vec3 isYZ = step(x0.zww, x0.yyz);
  i0.x = isX.x + isX.y + isX.z;
  i0.yzw = 1.0 - isX;
  i0.y += isYZ.x + isYZ.y;
  i0.zw += 1.0 - isYZ.xy;
  i0.z += isYZ.z;
  i0.w += 1.0 - isYZ.z;
  vec4 i3 = clamp(i0, 0.0, 1.0);
  vec4 i2 = clamp(i0 - 1.0, 0.0, 1.0);
  vec4 i1 = clamp(i0 - 2.0, 0.0, 1.0);
  vec4 x1 = x0 - i1 + C.xxxx;
  vec4 x2 = x0 - i2 + C.yyyy;
  vec4 x3 = x0 - i3 + C.zzzz;
  vec4 x4 = x0 + C.wwww;
  i = mod289(i);
  float j0 = permute(permute(permute(permute(i.w) + i.z) + i.y) + i.x);
  vec4 j1 = permute(permute(permute(permute(
    i.w + vec4(i1.w, i2.w, i3.w, 1.0))
    + i.z + vec4(i1.z, i2.z, i3.z, 1.0))
    + i.y + vec4(i1.y, i2.y, i3.y, 1.0))
    + i.x + vec4(i1.x, i2.x, i3.x, 1.0));
  vec4 ip = vec4(1.0 / 294.0, 1.0 / 49.0, 1.0 / 7.0, 0.0);
  vec4 p0 = grad4(j0, ip);
  vec4 p1 = grad4(j1.x, ip);
  vec4 p2 = grad4(j1.y, ip);
  vec4 p3 = grad4(j1.z, ip);
  vec4 p4 = grad4(j1.w, ip);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  p4 *= taylorInvSqrt(dot(p4, p4));
  vec3 values0 = vec3(dot(p0, x0), dot(p1, x1), dot(p2, x2));
  vec2 values1 = vec2(dot(p3, x3), dot(p4, x4));
  vec3 m0 = max(0.5 - vec3(dot(x0, x0), dot(x1, x1), dot(x2, x2)), 0.0);
  vec2 m1 = max(0.5 - vec2(dot(x3, x3), dot(x4, x4)), 0.0);
  vec3 temp0 = -6.0 * m0 * m0 * values0;
  vec2 temp1 = -6.0 * m1 * m1 * values1;
  vec3 mmm0 = m0 * m0 * m0;
  vec2 mmm1 = m1 * m1 * m1;
  vec3 grad = temp0[0] * x0.xyz + temp0[1] * x1.xyz + temp0[2] * x2.xyz + temp1[0] * x3.xyz + temp1[1] * x4.xyz +
              mmm0[0] * p0.xyz + mmm0[1] * p1.xyz + mmm0[2] * p2.xyz + mmm1[0] * p3.xyz + mmm1[1] * p4.xyz;
  return grad * 49.0;
}

void main() {
  vec3 noise = simplexNoiseDerivXYZ(vec4(a_instancePos * 0.004, 0.01 * u_time));
  vec3 instancePos = a_instancePos + a_instanceRands.z * noise * 45.0;

  vec4 mvPosition = modelViewMatrix * vec4(instancePos, 1.0);
  float billboardAlpha = u_alpha * (0.3 + 0.7 * abs(a_instanceRands.z)) * smoothstep(10.0, 180.0, -mvPosition.z);
  if (billboardAlpha <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    v_uv = uv;
    v_instanceTextureId = a_instanceTextureId;
    v_billboardAlpha = 0.0;
    return;
  }

  float scale = u_scale * (a_instanceRands.x * 0.25 + 0.75);
  mvPosition.xyz += position.xyz * scale;
  gl_Position = projectionMatrix * mvPosition;

  v_uv = 0.5 + rotate(uv - 0.5, a_instanceRands.y * 0.5 + sign(-a_instancePos.x + 0.001) * u_time * mix(0.015, 0.004, a_instanceRands.z * 0.5 + 0.5));
  v_instanceTextureId = a_instanceTextureId;
  v_billboardAlpha = billboardAlpha;
}
`;

export const CLOUDS_FRAG = `
varying vec2 v_uv;
varying float v_instanceTextureId;
varying float v_billboardAlpha;

uniform sampler2D u_texture0;
uniform sampler2D u_texture1;
uniform sampler2D u_texture2;
uniform vec3 u_color0;
uniform vec3 u_color1;

void main() {
  if (v_billboardAlpha <= 0.001) discard;
  vec2 uv = clamp(v_uv, 0.002, 0.998);
  float cloudAlpha = 0.0;
  if (v_instanceTextureId < 0.5) {
    cloudAlpha = texture2D(u_texture0, uv).r;
  } else if (v_instanceTextureId < 1.5) {
    cloudAlpha = texture2D(u_texture1, uv).r;
  } else {
    cloudAlpha = texture2D(u_texture2, uv).r;
  }
  if (cloudAlpha < 0.01) discard;

  float alpha = v_billboardAlpha * cloudAlpha;
  vec3 col = mix(u_color0, u_color1, 1.0 - cloudAlpha);
  gl_FragColor = vec4(col * alpha, alpha * 0.35);
}
`;

export const PARTICLES_VERT = `
varying vec2 v_uv;
varying vec4 v_particleColorAlpha;

attribute vec3 a_instancePos;
attribute vec3 a_instanceRands;

uniform float u_time;
uniform float u_scale;
uniform vec3 u_color;
uniform float u_alpha;

vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
float mod289(float x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
float permute(float x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float taylorInvSqrt(float r) { return 1.79284291400159 - 0.85373472095314 * r; }

vec4 grad4(float j, vec4 ip) {
  const vec4 ones = vec4(1.0, 1.0, 1.0, -1.0);
  vec4 p;
  vec4 s;
  p.xyz = floor(fract(vec3(j) * ip.xyz) * 7.0) * ip.z - 1.0;
  p.w = 1.5 - dot(abs(p.xyz), ones.xyz);
  s = vec4(lessThan(p, vec4(0.0)));
  p.xyz = p.xyz + (s.xyz * 2.0 - 1.0) * s.www;
  return p;
}

#define F4 0.309016994374947451

vec3 simplexNoiseDerivXYZ(vec4 v) {
  const vec4 C = vec4(0.138196601125011, 0.276393202250021, 0.414589803375032, -0.447213595499958);
  vec4 i = floor(v + dot(v, vec4(F4)));
  vec4 x0 = v - i + dot(i, C.xxxx);
  vec4 i0;
  vec3 isX = step(x0.yzw, x0.xxx);
  vec3 isYZ = step(x0.zww, x0.yyz);
  i0.x = isX.x + isX.y + isX.z;
  i0.yzw = 1.0 - isX;
  i0.y += isYZ.x + isYZ.y;
  i0.zw += 1.0 - isYZ.xy;
  i0.z += isYZ.z;
  i0.w += 1.0 - isYZ.z;
  vec4 i3 = clamp(i0, 0.0, 1.0);
  vec4 i2 = clamp(i0 - 1.0, 0.0, 1.0);
  vec4 i1 = clamp(i0 - 2.0, 0.0, 1.0);
  vec4 x1 = x0 - i1 + C.xxxx;
  vec4 x2 = x0 - i2 + C.yyyy;
  vec4 x3 = x0 - i3 + C.zzzz;
  vec4 x4 = x0 + C.wwww;
  i = mod289(i);
  float j0 = permute(permute(permute(permute(i.w) + i.z) + i.y) + i.x);
  vec4 j1 = permute(permute(permute(permute(
    i.w + vec4(i1.w, i2.w, i3.w, 1.0))
    + i.z + vec4(i1.z, i2.z, i3.z, 1.0))
    + i.y + vec4(i1.y, i2.y, i3.y, 1.0))
    + i.x + vec4(i1.x, i2.x, i3.x, 1.0));
  vec4 ip = vec4(1.0 / 294.0, 1.0 / 49.0, 1.0 / 7.0, 0.0);
  vec4 p0 = grad4(j0, ip);
  vec4 p1 = grad4(j1.x, ip);
  vec4 p2 = grad4(j1.y, ip);
  vec4 p3 = grad4(j1.z, ip);
  vec4 p4 = grad4(j1.w, ip);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  p4 *= taylorInvSqrt(dot(p4, p4));
  vec3 values0 = vec3(dot(p0, x0), dot(p1, x1), dot(p2, x2));
  vec2 values1 = vec2(dot(p3, x3), dot(p4, x4));
  vec3 m0 = max(0.5 - vec3(dot(x0, x0), dot(x1, x1), dot(x2, x2)), 0.0);
  vec2 m1 = max(0.5 - vec2(dot(x3, x3), dot(x4, x4)), 0.0);
  vec3 temp0 = -6.0 * m0 * m0 * values0;
  vec2 temp1 = -6.0 * m1 * m1 * values1;
  vec3 mmm0 = m0 * m0 * m0;
  vec2 mmm1 = m1 * m1 * m1;
  vec3 grad = temp0[0] * x0.xyz + temp0[1] * x1.xyz + temp0[2] * x2.xyz + temp1[0] * x3.xyz + temp1[1] * x4.xyz +
              mmm0[0] * p0.xyz + mmm0[1] * p1.xyz + mmm0[2] * p2.xyz + mmm1[0] * p3.xyz + mmm1[1] * p4.xyz;
  return grad * 49.0;
}

void main() {
  vec3 noise = simplexNoiseDerivXYZ(vec4(a_instancePos * 0.008, 0.015 * u_time));
  vec3 instancePos = a_instancePos + a_instanceRands.z * noise * 65.0;

  vec4 mvPosition = modelViewMatrix * vec4(instancePos, 1.0);
  float depthFade = smoothstep(8.0, 90.0, -mvPosition.z);
  float blink = 0.45 + 0.55 * sin(u_time * (2.2 + abs(a_instanceRands.x) * 2.6) + a_instanceRands.y * 19.0);
  float baseAlpha = u_alpha * blink * depthFade;

  if (baseAlpha <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    v_uv = uv;
    v_particleColorAlpha = vec4(0.0);
    return;
  }

  float pulse = 0.65 + 0.35 * sin(u_time * (1.8 + abs(a_instanceRands.y) * 2.2) + a_instanceRands.x * 12.0);
  float scale = u_scale * (a_instanceRands.x * 0.3 + 0.75) * pulse;
  mvPosition.xyz += position.xyz * scale;
  gl_Position = projectionMatrix * mvPosition;

  vec3 warmTint = mix(u_color, vec3(1.0, 0.88, 0.52), step(0.68, a_instanceRands.z));
  v_uv = uv;
  v_particleColorAlpha = vec4(warmTint * 3.2, baseAlpha);
}
`;

export const PARTICLES_FRAG = `
varying vec2 v_uv;
varying vec4 v_particleColorAlpha;

void main() {
  vec2 q = 2.0 * (v_uv - 0.5);
  float d2 = dot(q, q);
  if (d2 >= 1.0) discard;
  float d = sqrt(d2);
  float halo = pow(clamp((1.0 - d) * (1.0 / 0.95), 0.0, 1.0), 2.2);
  float alpha = v_particleColorAlpha.a * halo;
  if (alpha <= 0.001) discard;
  gl_FragColor = vec4(v_particleColorAlpha.rgb * alpha, alpha);
}
`;

// ============================================================================
// 1. Scene1Trails — 32 Laminar Volumetric Light Ribbons (256x32 Float FBO)
// ============================================================================
const TRAIL_COUNT = 32;
const TRAIL_NODE_COUNT = 256;
const TUBE_RADIAL_SEGMENTS = 16;

const TRAIL_POSITION_FRAG = `
uniform sampler2D u_splineTexture;
uniform vec2 u_simSize;
uniform float u_trailTime;
varying vec2 v_uv;

vec4 hash42(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}

float fit(float value, float min0, float max0, float min1, float max1) {
  return min1 + (max1 - min1) * (value - min0) / (max0 - min0);
}

vec3 qrotate(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

vec4 quaternion(vec3 axis, float halfAngle) {
  return vec4(axis * sin(halfAngle), cos(halfAngle));
}

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

void main() {
  float instanceId = floor(v_uv.y * u_simSize.y);
  vec4 rands = hash42(vec2(instanceId, 0.0));
  vec4 splinePositionCurveu = texture2D(u_splineTexture, vec2(v_uv.x, 0.25));
  vec4 splineOrient = texture2D(u_splineTexture, vec2(v_uv.x, 0.75));

  float curveu = splinePositionCurveu.w + u_trailTime * mix(0.06, 0.2, rands.z) - 1000.0;
  float curveu2 = splinePositionCurveu.w * 3.0 + u_trailTime * mix(0.2, 0.4, rands.y) - 1000.0;
  float spin = curveu * fit(rands.y, 0.0, 1.0, 5.0, 14.0) * (rands.z > 0.5 ? 1.0 : -1.0) + rands.x * 6.2831853;
  float noiseMod = 0.84 + 0.32 * clamp(fit(snoise(vec3(curveu2, instanceId * 2.0, 0.0)), -1.7, 1.7, 0.0, 1.0), 0.0, 1.0);
  float radius = 0.0;
  if (instanceId < 4.5) {
    radius = (0.8 + rands.w * 3.2) * noiseMod;
  } else if (instanceId < 20.5) {
    radius = (1.6 + rands.w * 7.2) * noiseMod;
  } else {
    radius = (0.45 + rands.w * 4.6) * noiseMod;
  }

  vec4 spinQ = quaternion(vec3(0.0, 0.0, 1.0), spin * 0.5);
  vec3 pos = splinePositionCurveu.xyz +
             qrotate(splineOrient, qrotate(spinQ, vec3(radius, 0.0, 0.0)));

  gl_FragColor = vec4(pos, splinePositionCurveu.w);
}
`;

const TRAIL_TUBE_VERT = `
attribute float instanceId;
uniform sampler2D u_splinePositionTexture;
uniform vec2 u_simSize;
uniform vec2 u_nodeDeltaUv;
uniform float u_ratio;
uniform float u_activeRatio;
uniform float u_scale;

varying vec3 v_viewNormal;
varying vec3 v_viewPos;
varying vec3 v_viewTangent;
varying float v_opacity;
varying float v_colorMix;
varying float v_isCore;
varying float v_alongZ;

vec4 hash42(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}

void main() {
  float uCoord = clamp(position.z - 1.0 + u_ratio, 0.002, 0.998);
  vec2 simUv = vec2(uCoord, (instanceId + 0.5) / u_simSize.y);
  vec4 rands = hash42(vec2(instanceId, 1.5));

  vec4 prevPositionCurveu = texture2D(u_splinePositionTexture, max(vec2(0.001, 0.0), simUv - u_nodeDeltaUv));
  vec4 positionCurveu = texture2D(u_splinePositionTexture, simUv);
  vec4 nextPositionCurveu = texture2D(u_splinePositionTexture, min(vec2(0.999, 1.0), simUv + u_nodeDeltaUv));

  vec3 diff = nextPositionCurveu.xyz - prevPositionCurveu.xyz;
  vec3 T = length(diff) > 1e-5 ? normalize(diff) : vec3(0.0, 0.0, 1.0);
  vec3 B = abs(T.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 N = normalize(cross(T, B));
  B = normalize(cross(N, T));

  float headTaper = smoothstep(1.0, 0.90, position.z);
  float tailTaper = smoothstep(0.0, 0.45, position.z);
  float lengthProfile = headTaper * tailTaper;

  float radius = 0.0;
  float baseOpacity = 0.0;
  if (instanceId < 4.5) {
    radius = (5.4 + rands.x * 3.6) * (0.45 + 0.55 * lengthProfile);
    baseOpacity = 0.46;
    v_isCore = 0.0;
  } else if (instanceId < 20.5) {
    radius = (1.25 + rands.x * 1.45) * (0.35 + 0.65 * lengthProfile);
    baseOpacity = 0.64 + rands.y * 0.24;
    v_isCore = 0.5;
  } else {
    radius = (0.34 + rands.x * 0.42) * (0.30 + 0.70 * lengthProfile);
    baseOpacity = 0.85 + rands.y * 0.15;
    v_isCore = 1.0;
  }

  mat3 TBN = mat3(T, B, N);
  vec3 radialDir = TBN * vec3(0.0, position.xy);
  vec3 pos = positionCurveu.xyz + radialDir * radius * u_scale;
  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);

  gl_Position = projectionMatrix * mvPos;
  v_viewNormal = normalMatrix * radialDir;
  v_viewTangent = normalMatrix * T;
  v_viewPos = -mvPos.xyz;
  v_alongZ = position.z;
  v_opacity = baseOpacity *
              u_activeRatio *
              headTaper *
              smoothstep(min(0.975, 1.0 - u_activeRatio * 0.88), 0.98, position.z) *
              smoothstep(-0.015, 0.025, position.z - 1.0 + u_ratio);
  v_colorMix = rands.z;
}
`;

const TRAIL_TUBE_FRAG = `
uniform float u_time;

varying vec3 v_viewNormal;
varying vec3 v_viewPos;
varying vec3 v_viewTangent;
varying float v_opacity;
varying float v_colorMix;
varying float v_isCore;
varying float v_alongZ;

void main() {
  if (v_opacity <= 0.001) discard;
  vec3 V = normalize(v_viewPos);
  vec3 Tv = normalize(v_viewTangent);
  vec3 viewNormal = normalize(v_viewNormal);
  float maxFacing = max(length(cross(Tv, V)), 0.08);
  float rim = clamp(abs(dot(viewNormal, V)) / maxFacing, 0.0, 1.0);
  float wave = 0.82 + 0.24 * sin(v_alongZ * 26.0 - u_time * 3.2 + v_colorMix * 12.0);

  if (v_isCore > 0.75) {
    float radial = pow(rim, 1.75);
    vec3 warmCore = vec3(1.0, 0.99, 0.96);
    vec3 iceAqua = vec3(0.45, 0.96, 1.0);
    vec3 col = mix(iceAqua, warmCore, pow(rim, 1.3)) * 1.85 * radial * wave;
    gl_FragColor = vec4(col * v_opacity, clamp(v_opacity * radial * 0.95, 0.0, 1.0));
  } else if (v_isCore > 0.25) {
    float radial = rim * rim;
    vec3 softAqua = vec3(0.16, 0.90, 1.0);
    vec3 pearlWhite = vec3(0.94, 0.99, 1.0);
    vec3 col = mix(softAqua, pearlWhite, pow(rim, 1.7) * 0.82) * 1.45 * radial * wave;
    gl_FragColor = vec4(col * v_opacity, clamp(v_opacity * radial * 0.88, 0.0, 1.0));
  } else {
    float radial = pow(rim, 2.25);
    vec3 deepAqua = vec3(0.06, 0.76, 1.0);
    vec3 bioTeal = vec3(0.20, 0.98, 0.90);
    vec3 col = mix(deepAqua, bioTeal, v_colorMix * 0.75) * 1.42 * radial * wave;
    gl_FragColor = vec4(col * v_opacity, clamp(v_opacity * radial * 0.82, 0.0, 1.0));
  }
}
`;

class Scene1Trails {
  constructor() {
    this.container = new Object3D();
    this.splinePositionRenderTarget = null;
    this.positionMaterial = null;
    this.splineGeometry = null;
    this.mesh = null;
    this.ratio = 0;
    this.trailTime = 0;
    this.activeRatio = 0;
    this.isVisible = false;

    this.sharedUniforms = {
      u_splineTexture: { value: null },
      u_splinePositionTexture: { value: null },
      u_simSize: { value: new Vector2(TRAIL_NODE_COUNT, TRAIL_COUNT) },
      u_trailTime: { value: 0 },
      u_ratio: { value: 0 },
      u_activeRatio: { value: 0 },
      u_scale: { value: 1 }
    };
  }

  preInit() {
    proceduralAssets.enqueue(
      properties.loader,
      'trailSplineGeom',
      () => proceduralAssets.getTrailSplineGeometry(),
      (g) => {
        this.splineGeometry = g;
      }
    );
  }

  init() {
    this.splineGeometry = this.splineGeometry || proceduralAssets.getTrailSplineGeometry();

    // Verify WebGL2 Float color-buffer + linear filtering support, gracefully falling back to HalfFloatType
    let rtType = HalfFloatType;
    let isNearest = false;
    if (properties.renderer) {
      const ext = properties.renderer.extensions;
      const canRenderFloat = Boolean(ext.get('EXT_color_buffer_float'));
      const canLinearFloat = Boolean(ext.get('OES_texture_float_linear'));
      const canLinearHalf = Boolean(properties.renderer.capabilities.isWebGL2 || ext.get('OES_texture_half_float_linear'));
      if (canRenderFloat && canLinearFloat) {
        rtType = FloatType;
      } else {
        rtType = HalfFloatType;
        isNearest = !canLinearHalf;
      }
    }

    this.splinePositionRenderTarget = fboHelper.createRenderTarget(
      TRAIL_NODE_COUNT,
      TRAIL_COUNT,
      isNearest,
      rtType
    );
    this.sharedUniforms.u_splinePositionTexture.value = this.splinePositionRenderTarget.texture;

    this.positionMaterial = fboHelper.createRawShaderMaterial({
      uniforms: {
        u_splineTexture: this.sharedUniforms.u_splineTexture,
        u_simSize: this.sharedUniforms.u_simSize,
        u_trailTime: this.sharedUniforms.u_trailTime
      },
      fragmentShader: TRAIL_POSITION_FRAG
    });

    this._buildTubeMesh(this.splineGeometry);
  }

  _buildTubeMesh(splineGeom) {
    const splineTexData = new Float32Array(TRAIL_NODE_COUNT * 4 * 2);
    const posArr = splineGeom.attributes.position.array;
    const cuArr = splineGeom.attributes.curveu.array;
    const oriArr = splineGeom.attributes.orient.array;
    const rowOffset = TRAIL_NODE_COUNT * 4;

    for (let i = 0, p3 = 0, p4 = 0; i < TRAIL_NODE_COUNT; i++, p3 += 3, p4 += 4) {
      splineTexData[p4] = posArr[p3];
      splineTexData[p4 + 1] = posArr[p3 + 1];
      splineTexData[p4 + 2] = posArr[p3 + 2];
      splineTexData[p4 + 3] = cuArr[i];

      splineTexData[rowOffset + p4] = oriArr[p4];
      splineTexData[rowOffset + p4 + 1] = oriArr[p4 + 1];
      splineTexData[rowOffset + p4 + 2] = oriArr[p4 + 2];
      splineTexData[rowOffset + p4 + 3] = oriArr[p4 + 3];
    }

    this.sharedUniforms.u_splineTexture.value = fboHelper.createDataTexture(
      splineTexData,
      TRAIL_NODE_COUNT,
      2,
      true,
      true
    );

    const instGeom = new InstancedBufferGeometry();
    const tubeVerts = new Float32Array(TRAIL_NODE_COUNT * TUBE_RADIAL_SEGMENTS * 3);
    const tubeIndices = new Uint16Array((TRAIL_NODE_COUNT - 1) * TUBE_RADIAL_SEGMENTS * 6);

    for (let i = 0, ptr = 0; i < TRAIL_NODE_COUNT; i++) {
      const zNorm = (i + 0.5) / TRAIL_NODE_COUNT;
      for (let r = 0; r < TUBE_RADIAL_SEGMENTS; r++) {
        const ang = (r / TUBE_RADIAL_SEGMENTS) * Math.PI * 2;
        tubeVerts[ptr] = Math.cos(ang);
        tubeVerts[ptr + 1] = Math.sin(ang);
        tubeVerts[ptr + 2] = zNorm;
        ptr += 3;
      }
    }

    for (let i = 0, ptr = 0; i < TRAIL_NODE_COUNT - 1; i++) {
      for (let r = 0; r < TUBE_RADIAL_SEGMENTS; r++) {
        const nr = (r + 1) % TUBE_RADIAL_SEGMENTS;
        const a = i * TUBE_RADIAL_SEGMENTS + r;
        const b = i * TUBE_RADIAL_SEGMENTS + nr;
        const c = (i + 1) * TUBE_RADIAL_SEGMENTS + r;
        const d = (i + 1) * TUBE_RADIAL_SEGMENTS + nr;
        tubeIndices[ptr] = a;
        tubeIndices[ptr + 1] = b;
        tubeIndices[ptr + 2] = c;
        tubeIndices[ptr + 3] = c;
        tubeIndices[ptr + 4] = b;
        tubeIndices[ptr + 5] = d;
        ptr += 6;
      }
    }

    instGeom.setAttribute('position', new BufferAttribute(tubeVerts, 3));
    instGeom.setAttribute('normal', new BufferAttribute(tubeVerts, 3));

    const instanceIds = new Float32Array(TRAIL_COUNT);
    for (let i = 0; i < TRAIL_COUNT; i++) instanceIds[i] = i;
    instGeom.setAttribute('instanceId', new InstancedBufferAttribute(instanceIds, 1));
    instGeom.setIndex(new BufferAttribute(tubeIndices, 1));
    instGeom.instanceCount = TRAIL_COUNT;

    // Bounding sphere encompassing full 3D ravine spline + max orbital ribbon radius
    const trailBox = new Box3();
    const trailPt = new Vector3();
    for (let i = 0, p3 = 0; i < TRAIL_NODE_COUNT; i++, p3 += 3) {
      trailPt.set(posArr[p3], posArr[p3 + 1], posArr[p3 + 2]);
      trailBox.expandByPoint(trailPt);
    }
    const trailSphere = new Sphere();
    trailBox.getBoundingSphere(trailSphere);
    trailSphere.radius += 35;
    instGeom.boundingBox = trailBox;
    instGeom.boundingSphere = trailSphere;

    this.mesh = new Mesh(
      instGeom,
      new ShaderMaterial({
        vertexShader: TRAIL_TUBE_VERT,
        fragmentShader: TRAIL_TUBE_FRAG,
        uniforms: {
          u_splinePositionTexture: this.sharedUniforms.u_splinePositionTexture,
          u_simSize: this.sharedUniforms.u_simSize,
          u_nodeDeltaUv: { value: new Vector2(1 / TRAIL_NODE_COUNT, 0) },
          u_ratio: this.sharedUniforms.u_ratio,
          u_activeRatio: this.sharedUniforms.u_activeRatio,
          u_scale: this.sharedUniforms.u_scale,
          u_time: properties.sharedUniforms.u_time
        },
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false
      })
    );
    this.mesh.frustumCulled = true;
    this.mesh.renderOrder = 5;
    this.container.add(this.mesh);
  }

  resize() {}

  update(dt) {
    const active = this.isVisible && this.activeRatio > 0.001;
    if (active && this.positionMaterial && this.splinePositionRenderTarget) {
      this.trailTime += dt * 0.1;
      this.sharedUniforms.u_ratio.value = this.ratio;
      this.sharedUniforms.u_trailTime.value = this.ratio * 2 + this.trailTime;
      this.sharedUniforms.u_activeRatio.value = this.activeRatio;
      this.sharedUniforms.u_scale.value = properties.isMobileLayout ? 2 : 1;
      fboHelper.render(this.positionMaterial, this.splinePositionRenderTarget);
    } else if (!this.isVisible) {
      this.trailTime = 0;
    }
    this.container.visible = active;
  }
}

export const scene1Trails = new Scene1Trails();

// ============================================================================
// 2. Scene1Bird — Anatomical Feathered Astral Spirit Guardian
//    (21-Bone GPU Skinning + Bioluminescent Spirit Shader + Selective Bloom + Astral Wake)
// ============================================================================
const BIRD_VERT = `
attribute vec2 boneIndices;
attribute vec2 boneWeights;
attribute float Cd;
attribute vec3 a_spiritMeta;

uniform sampler2D u_positionTexture;
uniform sampler2D u_orientTexture;
uniform float u_boneCount;
uniform float u_animationFrameCount;
uniform float u_animationFrame;
uniform float u_time;

varying vec3 v_viewPosition;
varying vec3 v_viewNormal;
varying vec3 v_localPos;
varying float v_ao;
varying vec2 v_uv;
varying vec3 v_spiritMeta;

vec3 qrotate(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

void applyAnimation(inout vec3 pos, inout vec3 nor, in float frame) {
  vec2 uv0 = vec2(boneIndices[0] + 0.5, frame + 0.5) / vec2(u_boneCount, u_animationFrameCount);
  vec4 ori0 = texture2D(u_orientTexture, uv0);
  pos += (qrotate(ori0, position) + texture2D(u_positionTexture, uv0).xyz) * boneWeights[0];
  nor += qrotate(ori0, normal) * boneWeights[0];

  vec2 uv1 = vec2(boneIndices[1] + 0.5, frame + 0.5) / vec2(u_boneCount, u_animationFrameCount);
  vec4 ori1 = texture2D(u_orientTexture, uv1);
  pos += (qrotate(ori1, position) + texture2D(u_positionTexture, uv1).xyz) * boneWeights[1];
  nor += qrotate(ori1, normal) * boneWeights[1];
  nor = normalize(nor);
}

void main() {
  vec3 pos0 = vec3(0.0);
  vec3 nor0 = vec3(0.0);
  vec3 pos1 = vec3(0.0);
  vec3 nor1 = vec3(0.0);

  float frame0 = floor(mod(u_animationFrame, u_animationFrameCount));
  float frame1 = floor(mod(u_animationFrame + 1.0, u_animationFrameCount));
  float frameRatio = fract(u_animationFrame);

  applyAnimation(pos0, nor0, frame0);
  applyAnimation(pos1, nor1, frame1);

  vec3 pos = mix(pos0, pos1, frameRatio);
  vec3 nor = normalize(mix(nor0, nor1, frameRatio));

  float tAlong = clamp(a_spiritMeta.y, 0.0, 1.0);
  float sidePhase = position.x >= 0.0 ? 0.0 : 2.094395;

  // Ethereal GPU micro-motion on feather tips, swept crown horns, and undulating tail streamers
  if (a_spiritMeta.x > 2.5) {
    float flex = tAlong * tAlong;
    pos.y += sin(tAlong * 8.4 - u_time * 4.8 + sidePhase) * 0.24 * flex;
    pos.x += cos(tAlong * 6.6 - u_time * 3.9 + sidePhase) * 0.16 * flex;
  } else if (a_spiritMeta.x > 1.5 && position.z > -2.0) {
    float crownFlex = tAlong * tAlong;
    pos.y += sin(tAlong * 5.2 - u_time * 4.2 + sidePhase) * 0.048 * crownFlex;
    pos.x += cos(tAlong * 4.5 - u_time * 3.6 + sidePhase) * 0.032 * crownFlex;
  } else if (a_spiritMeta.x > 0.5) {
    float tipFlutter = pow(tAlong, 2.4);
    float featherSeed = position.x * 1.9 + position.z * 2.7;
    pos += nor * (sin(u_time * 6.2 + featherSeed) * 0.022 * tipFlutter);
  }

  vec4 viewPosition = modelViewMatrix * vec4(pos, 1.0);
  v_viewPosition = -viewPosition.xyz;
  gl_Position = projectionMatrix * viewPosition;
  v_viewNormal = normalMatrix * nor;
  v_localPos = position;
  v_ao = Cd;
  v_uv = uv;
  v_spiritMeta = a_spiritMeta;
}
`;

const BIRD_FRAG = `
uniform sampler2D u_texture;
uniform float u_opacity;
uniform float u_time;

varying vec3 v_viewPosition;
varying vec3 v_viewNormal;
varying vec3 v_localPos;
varying float v_ao;
varying vec2 v_uv;
varying vec3 v_spiritMeta;

float hash31Bird(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float constellationSpark(vec3 p, float time) {
  vec3 cell = floor(p);
  vec3 f = fract(p) - 0.5;
  float rnd = hash31Bird(cell);
  if (rnd < 0.87) return 0.0;
  vec3 jit = vec3(
    hash31Bird(cell + vec3(13.1, 0.0, 0.0)),
    hash31Bird(cell + vec3(0.0, 27.3, 0.0)),
    hash31Bird(cell + vec3(0.0, 0.0, 41.7))
  ) - 0.5;
  float d = length(f - jit * 0.46);
  float twinkle = 0.5 + 0.5 * sin(time * (2.6 + rnd * 4.2) + rnd * 62.83);
  float core = smoothstep(0.20, 0.02, d);
  return core * core * twinkle;
}

void main() {
  if (u_opacity < 0.02) discard;

  float partType = v_spiritMeta.x;
  float tAlong = clamp(v_spiritMeta.y, 0.0, 1.0);
  float edgeMask = clamp(v_spiritMeta.z, 0.0, 1.0);

  float isStreamer = step(2.5, partType);
  float isCrownOrEye = step(1.5, partType) * (1.0 - isStreamer);
  float isEye = isCrownOrEye * step(v_localPos.z, -2.0);
  float isCrown = isCrownOrEye * (1.0 - isEye);
  float isFeather = step(0.5, partType) * (1.0 - step(1.5, partType));
  float isBody = 1.0 - step(0.5, partType);
  float isBeak = isBody * step(v_localPos.z, -2.38);

  vec4 tex = texture2D(u_texture, v_uv);
  float streamerAlpha = (1.0 - smoothstep(0.45, 1.0, tAlong)) * (0.45 + 0.55 * edgeMask) * 0.88;
  float baseAlpha = mix(mix(0.98, clamp(tex.a * 1.03, 0.90, 0.99), isFeather), streamerAlpha, isStreamer);
  float outAlpha = clamp(baseAlpha * u_opacity, 0.0, 1.0);
  if (outAlpha < 0.02) discard;

  vec3 N = normalize(v_viewNormal);
  vec3 V = normalize(v_viewPosition);
  float NdV = clamp(abs(dot(N, V)), 0.001, 1.0);

  // Key moonlight from above-right + cyan chasm bounce from below
  float moonKey = max(0.0, dot(N, vec3(0.501683, 0.682290, 0.531784)));
  float chasmBounce = max(0.0, dot(N, vec3(-0.279944, -0.779844, 0.559888)));

  // Fine feather barb micro-modulation from procedural texture (zero flat opaque stripes!)
  vec3 texLin = pow(max(tex.rgb, vec3(1e-5)), vec3(2.2));
  float barbDetail = clamp(dot(texLin, vec3(0.22, 0.52, 0.26)) * 4.5, 0.42, 1.48);

  // Astral Bioluminescent Palette (linear space):
  // Deep sapphire-obsidian core anchors crisp feather separation even in front of white NOCTIS letters
  vec3 obsidianCore = vec3(0.0032, 0.0125, 0.042);
  vec3 sapphireDeep = vec3(0.012, 0.052, 0.162);
  vec3 astralViolet = vec3(0.18, 0.15, 0.88);
  vec3 spiritCyan = vec3(0.045, 0.68, 1.0);
  vec3 spiritTurquoise = vec3(0.14, 0.92, 0.96);
  vec3 lunarPearl = vec3(0.84, 0.97, 1.0);

  // Root-to-tip ambient occlusion step so overlapping 3D feathers read as distinct shingled tiers
  float featherLayerAO = mix(1.0, mix(0.36, 1.0, smoothstep(0.0, 0.48, tAlong)), isFeather);
  float shadeAO = clamp(v_ao * featherLayerAO, 0.07, 1.0);

  vec3 linearCol = mix(obsidianCore, sapphireDeep, clamp(shadeAO * (0.34 + 0.66 * moonKey), 0.0, 1.0));
  linearCol += astralViolet * (1.0 - moonKey) * shadeAO * 0.16;
  linearCol += spiritCyan * chasmBounce * shadeAO * 0.18;

  // Living spiritual energy waves radiating from the sternum heart along feather shafts (rachis) & shingled edges
  float heartDist = length(v_localPos - vec3(0.0, 0.18, -0.78));
  float heartPulse = pow(0.5 + 0.5 * sin(heartDist * 2.25 - u_time * 3.5), 2.8);
  float heartCore = exp(-heartDist * heartDist * 0.72) * isBody * (0.45 + 0.55 * heartPulse);
  linearCol += mix(spiritCyan, astralViolet, 0.35) * heartCore * 0.46;

  float rachisMask = smoothstep(0.84, 0.99, edgeMask) * isFeather;
  float vaneShingleEdge = smoothstep(0.42, 0.72, edgeMask) * (1.0 - smoothstep(0.80, 0.95, edgeMask)) * isFeather;
  float keelVeinMask = smoothstep(0.48, 0.95, edgeMask) * isBody * (1.0 - isBeak);
  float veinWave = 0.38 + 0.62 * pow(0.5 + 0.5 * sin(tAlong * 7.2 - u_time * 4.3 + heartDist * 1.35), 2.2);
  vec3 rachisCol = mix(spiritCyan, lunarPearl, tAlong * 0.55);
  linearCol += rachisCol * (rachisMask * (0.34 + 0.66 * veinWave) * (0.42 + 0.58 * tAlong) + keelVeinMask * (0.24 + 0.40 * heartPulse));

  // Crisp moonlit contour along every individual overlapping feather edge (keeps broad dorsal wings 3D-sculpted at all angles!)
  vec3 shingleRimCol = mix(spiritCyan, lunarPearl, 0.48 + 0.32 * tAlong);
  linearCol += shingleRimCol * vaneShingleEdge * (0.22 + 0.52 * moonKey) * (0.35 + 0.65 * smoothstep(0.12, 0.85, tAlong)) * (0.65 + 0.35 * barbDetail);

  // Internal 3D celestial constellations twinkling inside the sapphire-obsidian spirit body & wings
  float stars = constellationSpark(v_localPos * 4.8 + vec3(0.0, 0.0, u_time * 0.14), u_time) * shadeAO;
  linearCol += mix(spiritTurquoise, lunarPearl, 0.6) * stars * 0.95;

  // Incandescent cyan-turquoise / lunar-pearl primary flight feather tips, rectrices & hooked crystal beak
  float outerSpan = smoothstep(0.9, 5.8, abs(v_localPos.x) + max(0.0, v_localPos.z) * 1.15);
  float tipPower = mix(3.4, 2.05, outerSpan);
  float tipGlow = isFeather * pow(tAlong, tipPower) * (0.58 + 0.42 * barbDetail);
  vec3 tipCol = mix(spiritCyan, mix(spiritTurquoise, lunarPearl, pow(tAlong, 3.2)), 0.62);
  linearCol += tipCol * tipGlow * (1.05 + 0.35 * veinWave);

  // Hooked raptor crystal beak highlight
  linearCol += mix(spiritCyan, lunarPearl, smoothstep(-2.45, -3.0, v_localPos.z)) * isBeak * (0.32 + 0.58 * edgeMask);

  // Dual ultra-crisp celestial Fresnel: cyan-violet spirit halo + razor lunar-pearl contour on every 3D feather
  float f1 = 1.0 - NdV;
  float fresnelHalo = f1 * f1;
  float fresnelRazor = pow(f1, 4.6);
  vec3 haloTint = mix(astralViolet, spiritCyan, 0.42 + 0.58 * moonKey);
  linearCol += haloTint * fresnelHalo * (0.42 + 0.58 * shadeAO) * 0.78;
  linearCol += lunarPearl * fresnelRazor * (0.52 + 0.48 * barbDetail) * (0.55 + 0.45 * shadeAO) * 1.48;

  // Mythical Astral Crown Plumes / Horns
  if (isCrown > 0.5) {
    float crownGlow = pow(tAlong, 1.35);
    vec3 crownCol = mix(astralViolet * 0.65, mix(spiritTurquoise, lunarPearl, pow(tAlong, 2.2)), crownGlow);
    linearCol = mix(linearCol, crownCol * (1.25 + 0.35 * heartPulse), 0.72 + 0.28 * crownGlow);
  }

  // Blazing Celestial Spirit Eyes
  if (isEye > 0.5) {
    vec3 eyeCol = mix(spiritTurquoise * 1.55, lunarPearl * 2.45, smoothstep(0.80, 1.0, edgeMask));
    linearCol = eyeCol;
  }

  // Long Undulating Astral Spirit Streamers
  if (isStreamer > 0.5) {
    float streamFlow = 0.5 + 0.5 * sin(tAlong * 13.0 - u_time * 5.6);
    vec3 streamCol = mix(astralViolet, spiritTurquoise, 0.35 + 0.65 * streamFlow);
    streamCol += lunarPearl * (pow(edgeMask, 2.4) * 0.55 + fresnelHalo * 0.45);
    linearCol = streamCol * (1.15 - 0.35 * tAlong);
  }

  // Controlled Selective Bloom energy (strictly 0..0.68 on eyes, tips, crown, streamers, veins & razor rim;
  // near-zero across dark sapphire feather interiors so individual 3D feathers never blow out!)
  float bloomMask =
    isEye * 0.68 +
    isCrown * (0.14 + 0.48 * pow(tAlong, 1.5)) +
    isStreamer * (0.24 + 0.36 * (1.0 - tAlong * 0.55)) +
    tipGlow * 0.46 +
    rachisMask * (0.10 + 0.22 * veinWave) * tAlong +
    isBeak * edgeMask * 0.24 +
    fresnelRazor * 0.50 +
    fresnelHalo * 0.11 +
    stars * 0.30;
  bloomMask = clamp(bloomMask, 0.0, 0.68);

  #ifdef IS_BLOOM_MASK
  gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(bloomMask * outAlpha, 0.0, 0.68));
  #else
  gl_FragColor = vec4(pow(max(linearCol, vec3(0.0)), vec3(1.0 / 2.2)), outAlpha);
  #endif
}
`;

// GPU Astral Spark & Ember Wake trailing behind the Spirit Guardian's wingtips and tail streamers
const BIRD_SPARKS_VERT = `
attribute vec4 a_sparkSeed;
attribute vec3 a_sparkDrift;

uniform sampler2D u_pathTexture;
uniform float u_pathFrameCount;
uniform float u_pathT;
uniform float u_opacity;
uniform float u_time;
uniform vec4 u_lookQuat;

varying vec2 v_uv;
varying float v_life;
varying float v_hue;
varying float v_alpha;

vec3 qrotateSpark(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

void sampleFlightPath(in float t, out vec3 outPos, out vec4 outQuat) {
  float fIdx = clamp(t, 0.0, 1.0) * (u_pathFrameCount - 1.0);
  float i0 = floor(fIdx);
  float i1 = min(u_pathFrameCount - 1.0, i0 + 1.0);
  float fr = fIdx - i0;
  float u0 = (i0 + 0.5) / u_pathFrameCount;
  float u1 = (i1 + 0.5) / u_pathFrameCount;
  vec3 p0 = texture2D(u_pathTexture, vec2(u0, 0.25)).xyz;
  vec3 p1 = texture2D(u_pathTexture, vec2(u1, 0.25)).xyz;
  vec4 q0 = texture2D(u_pathTexture, vec2(u0, 0.75));
  vec4 q1 = texture2D(u_pathTexture, vec2(u1, 0.75));
  if (dot(q0, q1) < 0.0) q1 = -q1;
  outPos = mix(p0, p1, fr);
  outQuat = normalize(mix(q0, q1, fr));
}

void main() {
  float life = fract(u_time * (0.48 + a_sparkSeed.z * 0.34) + a_sparkSeed.x);
  float emitT = u_pathT - life * 0.165;

  if (u_opacity < 0.02 || emitT < 0.002 || emitT > 0.998) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    v_alpha = 0.0;
    v_uv = uv;
    v_life = 1.0;
    v_hue = 0.0;
    return;
  }

  vec3 pathPos;
  vec4 pathQuat;
  sampleFlightPath(emitT, pathPos, pathQuat);

  // Emitter origins in local guardian space: left/right primary wingtips + left/right tail streamers
  float emitterSlot = a_sparkSeed.y;
  vec3 localEmit;
  float flapWave = sin(emitT * 26.0 + a_sparkSeed.x * 6.283185);
  if (emitterSlot < 0.34) {
    float spanT = 0.45 + (emitterSlot / 0.34) * 0.55;
    localEmit = vec3(-6.8 * spanT, 0.35 + flapWave * 1.45 * spanT, 0.55 * spanT);
  } else if (emitterSlot < 0.68) {
    float spanT = 0.45 + ((emitterSlot - 0.34) / 0.34) * 0.55;
    localEmit = vec3(6.8 * spanT, 0.35 + flapWave * 1.45 * spanT, 0.55 * spanT);
  } else if (emitterSlot < 0.84) {
    localEmit = vec3(-0.78, -0.10, 2.4 + ((emitterSlot - 0.68) / 0.16) * 2.8);
  } else {
    localEmit = vec3(0.78, -0.10, 2.4 + ((emitterSlot - 0.84) / 0.16) * 2.8);
  }

  vec3 orientedOffset = qrotateSpark(u_lookQuat, qrotateSpark(pathQuat, localEmit));
  float swirlAngle = life * 4.8 + a_sparkSeed.x * 6.283185;
  vec3 swirl = vec3(
    cos(swirlAngle) * a_sparkDrift.x,
    sin(swirlAngle) * a_sparkDrift.y + life * 0.65,
    a_sparkDrift.z * life
  ) * (0.35 + life * 1.55);

  vec3 centerPos = pathPos + orientedOffset + swirl;
  vec4 mvCenter = modelViewMatrix * vec4(centerPos, 1.0);

  float env = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.32, 1.0, life));
  float sparkSize = (0.16 + a_sparkSeed.z * 0.32) * (0.45 + 0.75 * env);
  mvCenter.xy += position.xy * sparkSize;

  gl_Position = projectionMatrix * mvCenter;
  v_uv = uv;
  v_life = life;
  v_hue = a_sparkSeed.w;
  v_alpha = env * u_opacity;
}
`;

const BIRD_SPARKS_FRAG = `
varying vec2 v_uv;
varying float v_life;
varying float v_hue;
varying float v_alpha;

void main() {
  if (v_alpha < 0.01) discard;
  vec2 p = v_uv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  // Soft 4-point astral star flare + glowing core
  float radial = smoothstep(1.0, 0.0, r);
  float starCross = exp(-abs(p.x) * 7.5) * exp(-abs(p.y) * 2.2) + exp(-abs(p.y) * 7.5) * exp(-abs(p.x) * 2.2);
  float intensity = pow(radial, 2.2) * 0.85 + starCross * radial * 0.55;

  vec3 cyanCol = vec3(0.22, 0.88, 1.0);
  vec3 violetCol = vec3(0.55, 0.48, 1.0);
  vec3 pearlCol = vec3(0.92, 0.99, 1.0);
  vec3 sparkCol = mix(mix(cyanCol, violetCol, v_hue * 0.65), pearlCol, smoothstep(0.45, 0.0, r) * (1.0 - v_life * 0.5));

  float a = clamp(intensity * v_alpha, 0.0, 1.0);
  gl_FragColor = vec4(sparkCol * a * 1.35, clamp(a * 0.52, 0.0, 0.52));
}
`;

const _birdV1 = new Vector3();
const _birdV2 = new Vector3();
const _birdQ1 = new Quaternion();
const _birdQ2 = new Quaternion();
const _birdLookEuler = new Euler();
const _birdLookQuat = new Quaternion();

class Scene1Bird {
  constructor() {
    this.container = new Object3D();
    this.assets = null;
    this.mesh = null;
    this.bloomMaskMesh = null;
    this.sparksMesh = null;
    this.uniforms = null;
    this.sparkUniforms = null;
    this.focusDepth = 34;
  }

  preInit() {
    proceduralAssets.enqueue(
      properties.loader,
      'birdAssets',
      () => proceduralAssets.getBirdAssets(),
      (assets) => {
        this.assets = assets;
      }
    );
  }

  init() {
    const assets = this.assets || proceduralAssets.getBirdAssets();
    this.assets = assets;

    this.uniforms = {
      u_positionTexture: { value: assets.positionTexture },
      u_orientTexture: { value: assets.orientTexture },
      u_boneCount: { value: assets.boneCount },
      u_animationFrameCount: { value: assets.frameCount },
      u_animationFrame: { value: 0 },
      u_texture: { value: assets.texture },
      u_opacity: { value: 1 },
      u_time: properties.sharedUniforms.u_time
    };

    // Pass 1: High-contrast solid RGB silhouette & bioluminescence (clears background NOCTIS bloom behind dark sapphire core)
    this.mesh = new Mesh(
      assets.geometry,
      new ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: BIRD_VERT,
        fragmentShader: BIRD_FRAG,
        transparent: true,
        depthTest: true,
        depthWrite: true,
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: SrcAlphaFactor,
        blendDst: OneMinusSrcAlphaFactor,
        blendEquationAlpha: AddEquation,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneMinusSrcAlphaFactor
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.container.add(this.mesh);

    // Pass 2: Surgical Selective Bloom mask (touches ONLY framebuffer.a 0..0.68 on eyes, feather tips, veins, streamers & razor Fresnel)
    this.bloomMaskMesh = new Mesh(
      assets.geometry,
      new ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: BIRD_VERT,
        fragmentShader: BIRD_FRAG,
        defines: {
          IS_BLOOM_MASK: 1
        },
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: ZeroFactor,
        blendDst: OneFactor,
        blendEquationAlpha: AddEquation,
        blendSrcAlpha: OneFactor,
        blendDstAlpha: OneFactor
      })
    );
    this.bloomMaskMesh.frustumCulled = false;
    this.bloomMaskMesh.renderOrder = 10.1;
    this.container.add(this.bloomMaskMesh);

    // Pass 3: GPU Astral Spark & Ember Wake trailing along the flight path (zero CPU per-frame loop)
    const pathFrames = assets.pathFrameCount;
    const pathTexData = new Float32Array(pathFrames * 2 * 4);
    for (let i = 0; i < pathFrames; i++) {
      const pIdx = i * 4;
      pathTexData[pIdx] = assets.pathPositionArray[i * 3];
      pathTexData[pIdx + 1] = assets.pathPositionArray[i * 3 + 1];
      pathTexData[pIdx + 2] = assets.pathPositionArray[i * 3 + 2];
      pathTexData[pIdx + 3] = 1.0;

      const qIdx = (pathFrames + i) * 4;
      pathTexData[qIdx] = assets.pathOrientArray[i * 4];
      pathTexData[qIdx + 1] = assets.pathOrientArray[i * 4 + 1];
      pathTexData[qIdx + 2] = assets.pathOrientArray[i * 4 + 2];
      pathTexData[qIdx + 3] = assets.pathOrientArray[i * 4 + 3];
    }
    const pathTexture = new DataTexture(pathTexData, pathFrames, 2, RGBAFormat, FloatType);
    pathTexture.minFilter = NearestFilter;
    pathTexture.magFilter = NearestFilter;
    pathTexture.wrapS = ClampToEdgeWrapping;
    pathTexture.wrapT = ClampToEdgeWrapping;
    pathTexture.generateMipmaps = false;
    pathTexture.needsUpdate = true;

    const sparkCount = browser.isMobile ? 68 : 112;
    const baseQuad = new PlaneGeometry(1, 1);
    const sparkGeom = new InstancedBufferGeometry();
    for (const key in baseQuad.attributes) {
      sparkGeom.setAttribute(key, baseQuad.attributes[key]);
    }
    sparkGeom.setIndex(baseQuad.index);

    const sparkSeeds = new Float32Array(sparkCount * 4);
    const sparkDrifts = new Float32Array(sparkCount * 3);
    let sState = 918273 >>> 0;
    const nextRand = () => {
      sState = (sState + 0x6d2b79f5) | 0;
      let t = Math.imul(sState ^ (sState >>> 15), 1 | sState);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < sparkCount; i++) {
      sparkSeeds[i * 4] = i / sparkCount + (nextRand() - 0.5) * 0.015;
      sparkSeeds[i * 4 + 1] = nextRand();
      sparkSeeds[i * 4 + 2] = 0.55 + nextRand() * 0.85;
      sparkSeeds[i * 4 + 3] = nextRand();

      sparkDrifts[i * 3] = (nextRand() - 0.5) * 1.5;
      sparkDrifts[i * 3 + 1] = (nextRand() - 0.35) * 1.3;
      sparkDrifts[i * 3 + 2] = 0.35 + nextRand() * 1.15;
    }
    sparkGeom.setAttribute('a_sparkSeed', new InstancedBufferAttribute(sparkSeeds, 4));
    sparkGeom.setAttribute('a_sparkDrift', new InstancedBufferAttribute(sparkDrifts, 3));

    this.sparkUniforms = {
      u_pathTexture: { value: pathTexture },
      u_pathFrameCount: { value: pathFrames },
      u_pathT: { value: 0 },
      u_opacity: { value: 1 },
      u_time: properties.sharedUniforms.u_time,
      u_lookQuat: { value: new Vector4(0, 0, 0, 1) }
    };

    this.sparksMesh = new Mesh(
      sparkGeom,
      new ShaderMaterial({
        uniforms: this.sparkUniforms,
        vertexShader: BIRD_SPARKS_VERT,
        fragmentShader: BIRD_SPARKS_FRAG,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: AdditiveBlending
      })
    );
    this.sparksMesh.frustumCulled = false;
    this.sparksMesh.renderOrder = 10.2;
    this.container.add(this.sparksMesh);

    this.container.visible = false;
  }

  resize() {}

  update() {
    if (!properties.hasInitialized || !this.mesh || !this.assets || !properties.camera) return;

    const rawPathT = math.unClampedFit(scene1.activeRatio, 0.036, 0.48, 0.0, 1.0);
    const visible = rawPathT >= 0.0 && rawPathT <= 1.02;
    this.container.visible = visible;
    if (!visible) return;

    // Zero fade de opacidade: entra fisicamente de fora do canto superior-direito (t=0: (38, 19.5, -22))
    // e sai fisicamente cortado pela borda inferior-direita do frustum (t=1: (39, -22.5, +20)) a 100% de opacidade!
    this.uniforms.u_opacity.value = 1.0;

    const sampleT = Math.min(1.0, Math.max(0.0, rawPathT));
    const { pathPositionArray, pathOrientArray, pathFrameCount } = this.assets;
    const fIdx = sampleT * (pathFrameCount - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(pathFrameCount - 1, Math.ceil(fIdx));
    const frac = fIdx - i0;

    _birdV1.fromArray(pathPositionArray, i0 * 3);
    _birdV2.fromArray(pathPositionArray, i1 * 3);
    this.mesh.position.copy(_birdV1).lerp(_birdV2, frac);

    const cam = properties.camera;
    if (cam.aspect < 1.35) {
      const narrowBlend =
        math.smoothstep(0.08, 0.15, sampleT) * (1.0 - math.smoothstep(0.70, 0.88, sampleT));
      this.mesh.position.x *= math.mix(
        1.0,
        math.clamp(cam.aspect / 1.45, 0.48, 1.0),
        narrowBlend
      );
    }

    _birdQ1.fromArray(pathOrientArray, i0 * 4);
    _birdQ2.fromArray(pathOrientArray, i1 * 4);
    this.mesh.quaternion.copy(_birdQ1).slerp(_birdQ2, frac);

    this.container.position.copy(cam.position);
    this.container.quaternion.copy(cam.quaternion);

    const pivotStep = 1;
    this.container.translateZ(-pivotStep);
    _birdLookEuler.set(properties.cameraLookX, properties.cameraLookY, 0);
    _birdLookQuat.setFromEuler(_birdLookEuler);
    this.container.quaternion.multiply(_birdLookQuat);
    this.mesh.quaternion.multiply(_birdLookQuat);
    this.container.translateZ(pivotStep);

    this.bloomMaskMesh.position.copy(this.mesh.position);
    this.bloomMaskMesh.quaternion.copy(this.mesh.quaternion);

    this.focusDepth = Math.max(22, -this.mesh.position.z);

    const animSeconds = scrollManager.scrollView * 2 + properties.time * 0.48 + 2;
    this.uniforms.u_animationFrame.value = animSeconds * 30;

    if (this.sparkUniforms) {
      this.sparkUniforms.u_pathT.value = rawPathT;
      this.sparkUniforms.u_opacity.value = 1.0;
      this.sparkUniforms.u_lookQuat.value.set(
        _birdLookQuat.x,
        _birdLookQuat.y,
        _birdLookQuat.z,
        _birdLookQuat.w
      );
    }
  }
}

export const scene1Bird = new Scene1Bird();

// ============================================================================
// 3. Scene1Title — 3D Beveled "NOCTIS" Display Typography + ScreenPaint Outline
// ============================================================================
const TITLE_VERT = `
uniform float u_endRatio;
varying vec2 v_pos2;
varying float v_shade;

void main() {
  if (u_endRatio < 0.001 && normal.z < 0.98) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    v_pos2 = vec2(0.0);
    v_shade = 1.0;
    return;
  }
  vec3 pos = position;
  float bevelExpand = smoothstep(0.0, 0.14, u_endRatio);
  pos.xy -= normal.xy * 0.00377 * (1.0 - bevelExpand);
  pos.z *= u_endRatio;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  v_pos2 = pos.xy;
  float d = dot(normal, vec3(-0.5773, 0.5773, 0.5773));
  float bevelShade = d * 0.3 + 0.7;
  v_shade = normal.z > 0.5 ? 1.0 : mix(1.0, bevelShade, bevelExpand);
}
`;

const TITLE_FRAG = `
uniform float u_showRatio;
uniform float u_endRatio2;
uniform sampler2D u_screenPaintTexture;
uniform vec2 u_resolution;

varying vec2 v_pos2;
varying float v_shade;

void main() {
  vec2 screenUv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  vec4 screenPaint = texture2D(u_screenPaintTexture, screenUv);
  float d = v_pos2.y + v_pos2.x;
  float alpha = smoothstep(d - 2.0, d, mix(-2.56, 0.55, u_showRatio));
  float paintWeight = (screenPaint.z + screenPaint.w) * 0.5;
  alpha *= max(u_endRatio2, 1.0 - smoothstep(0.22, 0.31, paintWeight));
  if (alpha < 0.004) discard;

  vec3 color = mix(vec3(0.76, 0.86, 1.0), vec3(1.0), clamp(v_shade, 0.0, 1.0));
  gl_FragColor = vec4(color, alpha);
}
`;

const TITLE_OUTLINE_VERT = `
attribute vec3 OP;
attribute float curveu;
attribute float perimeter;
attribute float radius;
attribute float id;

uniform float u_thickness;
uniform float u_showRatio;
uniform float u_endRatio;

varying float v_curveu;
varying float v_perimeter;
varying float v_radius;
varying vec2 v_pos2;
varying float v_showRatio;

vec4 hash42(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}

float linearStep(float edge0, float edge1, float x) {
  return clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
}

void main() {
  vec3 pos = mix(OP, position, u_thickness);
  pos.z *= u_endRatio;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  v_curveu = curveu;
  v_perimeter = perimeter;
  v_radius = radius;
  v_pos2 = pos.xy;
  vec4 rands = hash42(vec2(id * 10.0, 20.0));
  v_showRatio = linearStep(0.0, 0.7, u_showRatio - rands.x * 0.3);
}
`;

const TITLE_OUTLINE_FRAG = `
uniform float u_time;
uniform float u_showRatio;
uniform float u_hideRatio;
uniform float u_endRatio2;
uniform sampler2D u_screenPaintTexture;
uniform vec2 u_resolution;

varying float v_curveu;
varying float v_perimeter;
varying float v_radius;
varying vec2 v_pos2;
varying float v_showRatio;

float exponentialOut(float t) {
  return t == 1.0 ? t : 1.0 - pow(2.0, -3.0 * t);
}

void main() {
  vec2 screenUv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  vec4 screenPaint = texture2D(u_screenPaintTexture, screenUv);
  float radiusAlpha = smoothstep(1.0, 0.16, v_radius);
  float easedShowRatio = exponentialOut(v_showRatio);
  float t = -fract(v_curveu - v_showRatio * 0.2 + 0.15) + easedShowRatio;
  float alpha = max(v_showRatio, step(0.0, t)) * (1.0 - u_hideRatio);

  t = (u_time / max(v_perimeter, 0.1)) * 0.84 - v_curveu;
  t = mod(t, 1.0);
  float mouseAlpha = smoothstep(0.0, 0.05, t) * smoothstep(0.82, 0.48, t);
  float paintWeight = (screenPaint.z + screenPaint.w) * 0.5;
  alpha += smoothstep(0.14, 0.30, paintWeight) * mouseAlpha * u_hideRatio * (1.0 - u_endRatio2);
  alpha *= radiusAlpha;

  float outAlpha = clamp(alpha * u_showRatio * (1.0 - u_endRatio2), 0.0, 1.0);
  if (outAlpha < 0.004) discard;
  gl_FragColor = vec4(vec3(1.0), outAlpha);
}
`;

class Scene1Title {
  constructor() {
    this.container = new Object3D();
    this.x = 0;
    this.y = 0;
    this.width = 1.5;
    this.height = 0.2;
    this.isVisible = false;
    this.ANIMATION_THRESHOLD = 0.011;
    this.aspect = 5.71096;
    this.titleAssets = null;
    this.mesh = null;
    this.outlineMesh = null;
    this._camera = new PerspectiveCamera(45, 1, 1, 6500);

    this.sharedUniforms = {
      u_expandRatio: { value: 0 },
      u_thickness: { value: 1 },
      u_endRatio: { value: 0 },
      u_endRatio2: { value: 0 }
    };
  }

  preInit() {
    if (properties.camera) {
      this._camera = properties.camera.clone();
    }
    proceduralAssets.preloadGlb(properties.loader);
  }

  init() {
    const assets = proceduralAssets.getTitleAssets();
    if (assets && assets.titleGeometry && !assets.titleGeometry.boundingBox) {
      assets.titleGeometry.computeBoundingBox();
    }
    this.titleAssets = assets;
    this.aspect = assets.aspect || 5.71096;

    this.mesh = new Mesh(
      assets.titleGeometry,
      new ShaderMaterial({
        uniforms: Object.assign(
          {
            u_time: properties.sharedUniforms.u_time,
            u_showRatio: { value: 0 },
            u_screenPaintTexture: screenPaint.sharedUniforms.u_currPaintTexture,
            u_resolution: properties.sharedUniforms.u_resolution
          },
          this.sharedUniforms
        ),
        vertexShader: TITLE_VERT,
        fragmentShader: TITLE_FRAG,
        transparent: true,
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: SrcAlphaFactor,
        blendDst: OneMinusSrcAlphaFactor,
        blendEquationAlpha: AddEquation,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.container.add(this.mesh);

    // NormalBlending (default with transparent: true) matches Everswap 1:1 so outAlpha writes to
    // sceneRenderTarget.a and activates Selective Bloom exclusively on the orbiting wireframe outline
    this.outlineMesh = new Mesh(
      assets.outlineGeometry,
      new ShaderMaterial({
        uniforms: Object.assign(
          {
            u_time: properties.sharedUniforms.u_time,
            u_showRatio: { value: 0 },
            u_hideRatio: { value: 0 },
            u_screenPaintTexture: screenPaint.sharedUniforms.u_currPaintTexture,
            u_resolution: properties.sharedUniforms.u_resolution
          },
          this.sharedUniforms
        ),
        extensions: { derivatives: true },
        vertexShader: TITLE_OUTLINE_VERT,
        fragmentShader: TITLE_OUTLINE_FRAG,
        side: DoubleSide,
        depthTest: false,
        depthWrite: false,
        transparent: true
      })
    );
    this.outlineMesh.frustumCulled = false;
    this.outlineMesh.renderOrder = 10;
    this.container.add(this.outlineMesh);
  }

  resize() {}

  update() {
    if (!properties.hasInitialized || !this.mesh || !this.outlineMesh || !properties.camera) return;

    const t = cameraControls.scene1AnimationRatio;
    const visible = t < 0.175;
    this.isVisible = visible;
    this.container.visible = visible;
    if (!visible) return;

    const mainCam = properties.camera;
    const r = this.ANIMATION_THRESHOLD;
    const cam = this._camera;
    cam.near = mainCam.near;
    cam.far = mainCam.far;
    cam.aspect = mainCam.aspect;

    if (t <= r) {
      cam.position.copy(mainCam.position);
      cam.quaternion.copy(mainCam.quaternion);
      cam.fov = mainCam.fov;
    } else {
      const savedBokehDist = cameraControls.bokehFocusDistance;
      const savedCamDist = cameraControls.cameraDistance;
      cameraControls._applyCameraAnimation(cam, cameraControls.scene1, r);
      const frozenCamDist = cameraControls.cameraDistance;
      cameraControls.bokehFocusDistance = savedBokehDist;
      cameraControls.cameraDistance = savedCamDist;

      cam.fov += math.fit(properties.startTime, 0.2, 2.0, 5, 0, ease.cubicOut);
      cam.translateZ(math.fit(properties.startTime, 0.2, 2.0, -200, 0, ease.cubicOut));

      cam.translateZ(-frozenCamDist);
      cameraControls._e.set(properties.cameraLookX, properties.cameraLookY, 0);
      cameraControls._q1.setFromEuler(cameraControls._e);
      cam.quaternion.multiply(cameraControls._q1);
      cam.translateZ(frozenCamDist);

      cam.matrix.compose(cam.position, cam.quaternion, cam.scale);
      if (cameraControls._brownianMotion) {
        cam.matrix.multiply(cameraControls._brownianMotion.matrix);
      }
      cam.matrix.decompose(cam.position, cam.quaternion, cam.scale);
    }

    const vw = Math.max(1, properties.viewportWidth);
    const vh = Math.max(1, properties.viewportHeight);
    const focalPx = (vh * 0.5) / Math.tan((cam.fov * Math.PI) / 360);
    const dist = 310;
    const bbox =
      this.titleAssets && this.titleAssets.titleGeometry
        ? this.titleAssets.titleGeometry.boundingBox
        : null;
    const localWidth = bbox ? Math.max(0.1, bbox.max.x - bbox.min.x) : 0.87247;
    const localCenterX = bbox ? (bbox.min.x + bbox.max.x) * 0.5 : 0;
    const localCenterY = bbox ? (bbox.min.y + bbox.max.y) * 0.5 : 0;
    const widthNorm = this.width > 0 ? this.width : 1.5;
    const targetPixelWidth = widthNorm * 0.5 * vw;
    const scale = (targetPixelWidth / localWidth) * (dist / focalPx);
    const anchorNdcX = Math.abs(this.x) < 0.03 ? 0 : this.x;

    this.container.position.copy(cam.position);
    this.container.quaternion.copy(cam.quaternion);
    this.container.translateZ(-dist);
    this.container.translateX((anchorNdcX * dist * (vw * 0.5)) / focalPx - localCenterX * scale);
    this.container.translateY((this.y * dist * (vh * 0.5)) / focalPx - localCenterY * scale);
    this.container.scale.setScalar(scale);

    this.sharedUniforms.u_thickness.value = math.fit(targetPixelWidth, 1400, 320, 1.15, 1.85);
    this.outlineMesh.material.uniforms.u_showRatio.value = math.fit(properties.startTime, 0.6, 1.9, 0, 1);
    this.outlineMesh.material.uniforms.u_hideRatio.value = math.fit(properties.startTime, 1.75, 2.45, 0, 1);
    this.mesh.material.uniforms.u_showRatio.value = math.fit(properties.startTime, 1.55, 2.75, 0, 1);
    this.sharedUniforms.u_endRatio.value = math.fit(t, r, r + 0.1, 0, 1);
    this.sharedUniforms.u_endRatio2.value = math.fit(t, r, r + 0.025, 0, 1);
  }
}

export const scene1Title = new Scene1Title();

// ============================================================================
// 4. Scene1 Nocturnal Clouds (#4a6491 / #8fb3e8) & Bioluminescent Fireflies (#64ffd6)
// ============================================================================
const SCENE1_CLOUD_POSITIONS = [
  { x: -310, y: -25, z: -320 },
  { x: 340, y: -35, z: -360 },
  { x: -460, y: 120, z: -540 },
  { x: 640, y: 115, z: -580 },
  { x: -620, y: 265, z: -720 },
  { x: -160, y: 280, z: -760 },
  { x: 760, y: 240, z: -740 },
  { x: 480, y: 135, z: -920 },
  { x: -420, y: 175, z: -1080 },
  { x: 520, y: 230, z: -1180 },
  { x: 260, y: 295, z: -1380 },
  { x: -720, y: 245, z: -1360 },
  { x: 440, y: 165, z: -1540 },
  { x: -640, y: 185, z: -1660 },
  { x: 180, y: 220, z: -1850 },
  { x: -540, y: 310, z: -1980 },
  { x: -320, y: 250, z: -2160 },
  { x: 590, y: 285, z: -2220 },
  { x: -480, y: 195, z: -2420 },
  { x: 660, y: 240, z: -2520 },
  { x: -240, y: 320, z: -2710 },
  { x: 380, y: 290, z: -2850 }
];

const SCENE1_MOBILE_CLOUD_INDICES = [0, 1, 2, 3, 5, 7, 8, 10, 11, 13, 14, 16, 17, 20];

class Scene1Clouds {
  constructor() {
    this.container = new Object3D();
    this.isVisible = false;
    this.INSTANCES_COUNT = browser.isMobile
      ? SCENE1_MOBILE_CLOUD_INDICES.length
      : SCENE1_CLOUD_POSITIONS.length;
    this.opacity = 0.25;
    this.textures = null;
    this.mesh = null;
    this.sharedUniforms = {
      u_color0: { value: new Color('#4a6491') },
      u_color1: { value: new Color('#8fb3e8') },
      u_alpha: { value: 0.22 }
    };
  }

  preInit() {
    proceduralAssets.enqueue(
      properties.loader,
      'cloudTextures',
      () => proceduralAssets.getCloudTextures(),
      (texList) => {
        this.textures = texList;
      }
    );
  }

  init() {
    const texList = this.textures || proceduralAssets.getCloudTextures();
    const basePlane = new PlaneGeometry(1, 1);
    const geom = new InstancedBufferGeometry();
    for (const key in basePlane.attributes) {
      geom.setAttribute(key, basePlane.attributes[key]);
    }
    geom.setIndex(basePlane.index);

    const texIds = new Float32Array(this.INSTANCES_COUNT);
    const posArr = new Float32Array(this.INSTANCES_COUNT * 3);
    const rndArr = new Float32Array(this.INSTANCES_COUNT * 3);
    const useMobileSubset = browser.isMobile;

    for (let i = 0; i < this.INSTANCES_COUNT; i++) {
      const srcIdx = useMobileSubset ? SCENE1_MOBILE_CLOUD_INDICES[i] : i;
      texIds[i] = srcIdx % 3;
      const p = SCENE1_CLOUD_POSITIONS[srcIdx];
      posArr[i * 3] = p.x;
      posArr[i * 3 + 1] = p.y;
      posArr[i * 3 + 2] = p.z;
      rndArr[i * 3] = Math.sin(srcIdx * 12.9898) * 0.85;
      rndArr[i * 3 + 1] = Math.cos(srcIdx * 78.233) * 0.85;
      rndArr[i * 3 + 2] = Math.sin(srcIdx * 43.123 + 1.1) * 0.85 + 0.15;
    }

    geom.setAttribute('a_instanceTextureId', new InstancedBufferAttribute(texIds, 1));
    geom.setAttribute('a_instancePos', new InstancedBufferAttribute(posArr, 3));
    geom.setAttribute('a_instanceRands', new InstancedBufferAttribute(rndArr, 3));
    geom.instanceCount = this.INSTANCES_COUNT;

    const cloudScale = browser.isMobile ? 420 : 780;
    const cloudBox = new Box3();
    const cloudPt = new Vector3();
    for (let i = 0; i < this.INSTANCES_COUNT; i++) {
      const o = i * 3;
      cloudPt.set(posArr[o], posArr[o + 1], posArr[o + 2]);
      cloudBox.expandByPoint(cloudPt);
    }
    const cloudSphere = new Sphere();
    cloudBox.getBoundingSphere(cloudSphere);
    cloudSphere.radius += cloudScale * 0.8 + 140;
    geom.boundingBox = cloudBox;
    geom.boundingSphere = cloudSphere;

    this.mesh = new Mesh(
      geom,
      new ShaderMaterial({
        vertexShader: CLOUDS_VERT,
        fragmentShader: CLOUDS_FRAG,
        uniforms: Object.assign(
          {
            u_texture0: { value: texList[0] },
            u_texture1: { value: texList[1] },
            u_texture2: { value: texList[2] },
            u_time: properties.sharedUniforms.u_time,
            u_scale: { value: cloudScale }
          },
          this.sharedUniforms
        ),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending
      })
    );
    this.mesh.frustumCulled = true;
    this.mesh.renderOrder = 1;
    this.container.add(this.mesh);
  }

  resize() {}

  update() {
    this.sharedUniforms.u_alpha.value = this.opacity;
    this.container.visible = this.isVisible && this.opacity > 0.001;
  }
}

class Scene1Particles {
  constructor() {
    this.container = new Object3D();
    this.isVisible = false;
    this.INSTANCES_COUNT = browser.isMobile ? 160 : 320;
    this.mesh = null;
    this.sharedUniforms = {
      u_color: { value: new Color('#64ffd6') },
      u_alpha: { value: browser.isMobile ? 0.242 : 0.22 }
    };
  }

  preInit() {}

  init() {
    const basePlane = new PlaneGeometry(1, 1);
    const geom = new InstancedBufferGeometry();
    for (const key in basePlane.attributes) {
      geom.setAttribute(key, basePlane.attributes[key]);
    }
    geom.setIndex(basePlane.index);

    const posArr = new Float32Array(this.INSTANCES_COUNT * 3);
    const rndArr = new Float32Array(this.INSTANCES_COUNT * 3);

    for (let i = 0; i < this.INSTANCES_COUNT; i++) {
      const s1 = fractHash(i * 1.13 + 0.17);
      const s2 = fractHash(i * 2.71 + 0.53);
      const s3 = fractHash(i * 3.97 + 0.89);
      posArr[i * 3] = (s1 * 2 - 1) * 760;
      posArr[i * 3 + 1] = -185 + s2 * 430;
      posArr[i * 3 + 2] = -2650 + s3 * 2790;

      rndArr[i * 3] = fractHash(i * 5.11) * 2 - 1;
      rndArr[i * 3 + 1] = fractHash(i * 7.31) * 2 - 1;
      rndArr[i * 3 + 2] = fractHash(i * 9.73) * 2 - 1;
    }

    geom.setAttribute('a_instancePos', new InstancedBufferAttribute(posArr, 3));
    geom.setAttribute('a_instanceRands', new InstancedBufferAttribute(rndArr, 3));
    geom.instanceCount = this.INSTANCES_COUNT;

    const partBox = new Box3();
    const partPt = new Vector3();
    for (let i = 0; i < this.INSTANCES_COUNT; i++) {
      const o = i * 3;
      partPt.set(posArr[o], posArr[o + 1], posArr[o + 2]);
      partBox.expandByPoint(partPt);
    }
    const partSphere = new Sphere();
    partBox.getBoundingSphere(partSphere);
    partSphere.radius += 180;
    geom.boundingBox = partBox;
    geom.boundingSphere = partSphere;

    this.mesh = new Mesh(
      geom,
      new ShaderMaterial({
        vertexShader: PARTICLES_VERT,
        fragmentShader: PARTICLES_FRAG,
        uniforms: Object.assign(
          {
            u_time: properties.sharedUniforms.u_time,
            u_resolution: properties.sharedUniforms.u_resolution,
            u_scale: { value: browser.isMobile ? 8.25 : 7.5 }
          },
          this.sharedUniforms
        ),
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: AdditiveBlending
      })
    );
    this.mesh.frustumCulled = true;
    this.mesh.renderOrder = 5;
    this.container.add(this.mesh);
  }

  resize() {}

  update() {
    if (this.mesh) {
      this.container.visible = this.isVisible && this.sharedUniforms.u_alpha.value > 0.001;
    }
  }
}

function fractHash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

const scene1Clouds = new Scene1Clouds();
const scene1Particles = new Scene1Particles();

// ============================================================================
// 5. Scene1 Orchestrator — Night SkyDome, Ridges + Pines, Background & Cracks
// ============================================================================
const SKY_COLOR_0 = new Color('#182b52');
const SKY_COLOR_1 = new Color('#040711');
const DIMMED_SKY_COLOR_0 = new Color('#070d1c');
const DIMMED_SKY_COLOR_1 = new Color('#020308');

class Scene1 {
  constructor() {
    this.container = new Object3D();
    this.crackRatio = 0;
    this.trailRatio = 0;
    this.dimRatio = 0;
    this.trailActiveRatio = 0;
    this.activeRatio = 0;
    this._wasVisible = true;

    this.skyDome = null;
    this.bgMountainsGeom = null;
    this.textureBackgroundMountains = null;
    this.ridgeGeom = null;
    this.textureRidge = null;
    this.cracksGeom = null;
    this.treeMeshes = [];

    this.sharedUniforms = {
      u_skyColor0: { value: new Color('#182b52') },
      u_skyColor1: { value: new Color('#040711') },
      u_crackRatio: { value: 0 },
      u_fogNear: { value: 2100 },
      u_fogFar: { value: 4400 },
      u_dimRatio: { value: 0 },
      u_trailRatio: { value: 0 }
    };
  }

  preInit() {
    const loader = properties.loader;
    proceduralAssets.preloadGlb(loader);
    proceduralAssets.enqueue(loader, 'bgMountainsTex', () => proceduralAssets.getBackgroundMountainsTexture(), (t) => {
      this.textureBackgroundMountains = t;
    });
    proceduralAssets.enqueue(loader, 'bgMountainsGeom', () => proceduralAssets.getBackgroundMountainsGeometry(), (g) => {
      this.bgMountainsGeom = g;
    });
    proceduralAssets.enqueue(loader, 'mountainRidgeTex', () => proceduralAssets.getMountainRidgeTexture(), (t) => {
      this.textureRidge = t;
    });
    proceduralAssets.enqueue(loader, 'mountainRidgeGeom', () => proceduralAssets.getMountainRidgeGeometry(), (g) => {
      this.ridgeGeom = g;
    });
    proceduralAssets.enqueue(loader, 'cracksGeom', () => proceduralAssets.getCracksGeometry(), (g) => {
      this.cracksGeom = g;
    });

    scene1Clouds.preInit();
    scene1Particles.preInit();
    scene1Trails.preInit();
    scene1Bird.preInit();
    scene1Title.preInit();
  }

  init() {
    this.textureBackgroundMountains = this.textureBackgroundMountains || proceduralAssets.getBackgroundMountainsTexture();
    this.bgMountainsGeom = this.bgMountainsGeom || proceduralAssets.getBackgroundMountainsGeometry();
    this.textureRidge = this.textureRidge || proceduralAssets.getMountainRidgeTexture();
    this.ridgeGeom = this.ridgeGeom || proceduralAssets.getMountainRidgeGeometry();
    this.cracksGeom = this.cracksGeom || proceduralAssets.getCracksGeometry();
    this.treeMeshes = [];

    this.skyDome = new Mesh(
      new SphereGeometry(5200, 24, 16),
      new ShaderMaterial({
        vertexShader: NIGHT_SKY_VERT,
        fragmentShader: NIGHT_SKY_FRAG,
        uniforms: Object.assign(
          {
            u_time: properties.sharedUniforms.u_time
          },
          this.sharedUniforms
        ),
        depthWrite: false,
        depthTest: false,
        side: BackSide
      })
    );
    this.skyDome.renderOrder = -1;
    this.skyDome.frustumCulled = false;
    this.container.add(this.skyDome);

    this._addTerrainMesh(this.bgMountainsGeom, 'SC_01_BACKGROUND_MOUNTAINS');
    this._addTerrainMesh(this.ridgeGeom, 'SC_01_MOUNTAIN_RIDGE');
    this._addTerrainMesh(this.cracksGeom, 'CRACKS');

    scene1Clouds.init();
    this.container.add(scene1Clouds.container);

    scene1Particles.init();
    this.container.add(scene1Particles.container);

    scene1Trails.init();
    this.container.add(scene1Trails.container);

    scene1Bird.init();
    this.container.add(scene1Bird.container);

    scene1Title.init();
    this.container.add(scene1Title.container);

    properties.initCallFuncList.push(this.skyDome);
    properties.initCallFuncList.push(scene1Clouds.container);
    properties.initCallFuncList.push(scene1Particles.container);
    properties.initCallFuncList.push(scene1Trails.container);
    properties.initCallFuncList.push(scene1Bird.container);
    properties.initCallFuncList.push(scene1Title.container);
  }

  _addTerrainMesh(geometry, type) {
    let material = null;
    let renderOrder = 0;

    if (type === 'SC_01_BACKGROUND_MOUNTAINS') {
      renderOrder = 0;
      material = new ShaderMaterial({
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
        uniforms: Object.assign(
          {
            u_texture: { value: this.textureBackgroundMountains },
            u_time: properties.sharedUniforms.u_time
          },
          this.sharedUniforms
        ),
        defines: {
          HAS_ALPHA: 1,
          IS_SCENE_1: 1
        }
      });
    } else if (type === 'SC_01_MOUNTAIN_RIDGE') {
      renderOrder = 2;
      material = new ShaderMaterial({
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
        uniforms: Object.assign(
          {
            u_texture: { value: this.textureRidge },
            u_time: properties.sharedUniforms.u_time
          },
          this.sharedUniforms
        ),
        defines: {
          IS_SCENE_1: 1
        }
      });
    } else if (type === 'CRACKS') {
      renderOrder = 3;
      material = new ShaderMaterial({
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
        uniforms: Object.assign(
          {
            u_texture: { value: this.textureRidge },
            u_time: properties.sharedUniforms.u_time
          },
          this.sharedUniforms
        ),
        defines: {
          IS_CRACKS: 1,
          IS_SCENE_1: 1
        },
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      });
    }

    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = renderOrder;
    this.container.add(mesh);
    properties.initCallFuncList.push(mesh);
  }

  resize(width, height) {
    scene1Clouds.resize(width, height);
    scene1Particles.resize(width, height);
    scene1Trails.resize(width, height);
    scene1Bird.resize(width, height);
    scene1Title.resize(width, height);
  }

  preUpdate() {}

  update(dt) {
    const visible = this.activeRatio < 1;
    this.container.visible = visible;

    if (!visible) {
      if (this._wasVisible) {
        this._wasVisible = false;
        scene1Clouds.isVisible = false;
        scene1Clouds.update(dt);
        scene1Particles.isVisible = false;
        scene1Particles.update(dt);
        scene1Trails.isVisible = false;
        scene1Trails.update(dt);
        scene1Bird.update(dt);
        scene1Title.update(dt);
      }
      return;
    }
    this._wasVisible = true;

    if (properties.camera && this.skyDome) {
      this.skyDome.position.copy(properties.camera.position);
    }

    this.sharedUniforms.u_skyColor0.value.copy(SKY_COLOR_0).lerp(DIMMED_SKY_COLOR_0, this.dimRatio);
    this.sharedUniforms.u_skyColor1.value.copy(SKY_COLOR_1).lerp(DIMMED_SKY_COLOR_1, this.dimRatio);
    this.sharedUniforms.u_crackRatio.value = this.crackRatio;
    this.sharedUniforms.u_trailRatio.value = this.trailRatio;
    this.sharedUniforms.u_dimRatio.value = this.dimRatio;

    scene1Clouds.isVisible = true;
    scene1Clouds.opacity = math.fit(this.dimRatio, 0, 1, 0.22, 0.08);
    scene1Clouds.update(dt);

    scene1Particles.isVisible = true;
    scene1Particles.update(dt);

    scene1Trails.isVisible = this.trailRatio > 0 && this.trailActiveRatio > 0;
    scene1Trails.ratio = this.trailRatio;
    scene1Trails.activeRatio = this.trailActiveRatio;
    scene1Trails.update(dt);

    scene1Bird.update(dt);
    scene1Title.update(dt);
  }
}

export const scene1 = new Scene1();
