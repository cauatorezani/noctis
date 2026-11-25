import {
  AddEquation,
  Color,
  CustomBlending,
  DoubleSide,
  Mesh,
  Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RepeatWrapping,
  ShaderMaterial,
  SrcAlphaFactor,
  ZeroFactor
} from 'three';
import { properties } from '../core/properties.js';
import { shaderHelper } from '../core/fboHelper.js';
import { proceduralAssets } from './proceduralAssets.js';
import { scene1 } from './scene1.js';
import { scene3 } from './scene3.js';

// ============================================================================
// Nocturnal Sky & Atmospheric Valley Fog Chunk (NaN-safe for deep night palette)
// ============================================================================
export const NIGHT_SKY_AND_FOG_CHUNK = `
uniform vec3 u_skyColor0;
uniform vec3 u_skyColor1;
uniform float u_fogNear;
uniform float u_fogFar;

vec3 getSkyColor(vec3 worldPosition) {
  vec3 eyeDirection = normalize(cameraPosition - worldPosition);
  float fade = -eyeDirection.y;
  vec3 color = mix(u_skyColor0, u_skyColor1, smoothstep(-0.2, 0.65, fade));
  color *= (1.0 - 0.42 * smoothstep(0.3, 0.88, fade));
  return max(color, vec3(0.0015));
}

vec4 getFogColor(vec3 color, vec3 skyColor, float viewPositionZ) {
  float fogFactor = smoothstep(u_fogNear, u_fogFar, viewPositionZ);
  float a = 0.009;
  float b = 0.018;
  vec3 v = v_worldPosition - cameraPosition;
  float t = max(length(v), 1e-4);
  vec3 rd = v / t;
  float rdy = abs(rd.y) < 1e-4 ? (rd.y < 0.0 ? -1e-4 : 1e-4) : rd.y;
  float camExp = exp(clamp(-(cameraPosition.y + 185.0) * b, -10.0, 2.2));
  float rayTerm = (1.0 - exp(clamp(-t * rdy * b, -12.0, 6.0))) / rdy;
  float heightFogFactor = clamp((a / b) * camExp * rayTerm * 0.018, 0.0, 0.88);
  fogFactor = clamp(max(fogFactor, heightFogFactor), 0.0, 1.0);
  return vec4(mix(color, skyColor, fogFactor), 1.0 - fogFactor);
}
`;

shaderHelper.addChunk('skyAndFog', NIGHT_SKY_AND_FOG_CHUNK);

// ============================================================================
// Shared Terrain / Water / Cracks Vertex & Fragment Shaders (vert$3 / frag$3)
// ============================================================================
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

vec4 simplexNoiseDerivatives(vec4 v) {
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
  float dx = temp0[0] * x0.x + temp0[1] * x1.x + temp0[2] * x2.x + temp1[0] * x3.x + temp1[1] * x4.x +
             mmm0[0] * p0.x + mmm0[1] * p1.x + mmm0[2] * p2.x + mmm1[0] * p3.x + mmm1[1] * p4.x;
  float dy = temp0[0] * x0.y + temp0[1] * x1.y + temp0[2] * x2.y + temp1[0] * x3.y + temp1[1] * x4.y +
             mmm0[0] * p0.y + mmm0[1] * p1.y + mmm0[2] * p2.y + mmm1[0] * p3.y + mmm1[1] * p4.y;
  float dz = temp0[0] * x0.z + temp0[1] * x1.z + temp0[2] * x2.z + temp1[0] * x3.z + temp1[1] * x4.z +
             mmm0[0] * p0.z + mmm0[1] * p1.z + mmm0[2] * p2.z + mmm1[0] * p3.z + mmm1[1] * p4.z;
  float dw = temp0[0] * x0.w + temp0[1] * x1.w + temp0[2] * x2.w + temp1[0] * x3.w + temp1[1] * x4.w +
             mmm0[0] * p0.w + mmm0[1] * p1.w + mmm0[2] * p2.w + mmm1[0] * p3.w + mmm1[1] * p4.w;
  return vec4(dx, dy, dz, dw) * 49.0;
}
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

  #ifdef IS_WATER
  float mask2 = v_mask * v_mask;
  float mask3 = mask2 * v_mask;
  vec4 noise1 = simplexNoiseDerivatives(vec4(0.020 * v_worldPosition * vec3(1.0, 0.0, 2.5), 0.36 * u_time));
  vec4 noise2 = simplexNoiseDerivatives(vec4(0.0085 * v_worldPosition * vec3(1.0, 0.0, 2.2) + vec3(17.3, 0.0, -11.8), 0.22 * u_time));
  vec2 smoothRipple = noise1.xy * 0.0115 + noise2.xy * 0.0075;
  uv = clamp(uv + smoothRipple * mask3, vec2(0.002), vec2(0.998));

  vec2 waveSlope = (noise1.xz * 0.042 + noise2.xz * 0.034) * mask2;
  vec3 tangentHint = abs(N.z) < 0.92 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 viewT = normalize(cross(tangentHint, N));
  vec3 viewB = cross(N, viewT);
  N = normalize(N + (viewT * waveSlope.x + viewB * waveSlope.y) * 0.16);
  #endif

  float NdV = clamp(abs(dot(N, V)), 0.001, 1.0);
  float fresnel = pow(1.0 - NdV, 5.0);

  vec3 texSample = max(texture2D(u_texture, uv).rgb, vec3(1e-5));
  vec3 color = pow(texSample, vec3(2.2));
  bloom = fresnel * color.g;

  #ifdef IS_WATER
  vec3 toCam = cameraPosition - v_worldPosition;
  float waterDist = max(length(toCam), 1e-3);
  vec3 worldV = toCam / waterDist;
  vec3 worldN = normalize(vec3(waveSlope.x, 1.0, waveSlope.y));
  vec3 reflDir = reflect(-worldV, worldN);

  float ndvWater = clamp(dot(worldN, worldV), 0.001, 1.0);
  float waterFresnel = 0.04 + 0.56 * pow(1.0 - ndvWater, 4.4);
  vec3 skyReflLinear = pow(max(getSkyColor(cameraPosition + reflDir * 1000.0), vec3(1e-5)), vec3(2.2));
  color = mix(color, skyReflLinear * 1.18, waterFresnel * (0.32 + 0.68 * v_mask));

  vec3 moonDir = normalize(vec3(0.42, 0.34, -0.84));
  float moonSpec = pow(max(0.0, dot(reflDir, moonDir)), 22.0) * mask2;
  float silkRibbon = smoothstep(-0.85, 1.85, noise1.z * 0.6 + noise2.z * 0.4) * mask2;
  color += vec3(0.022, 0.058, 0.115) * moonSpec * (0.45 + 0.55 * silkRibbon);
  color += vec3(0.004, 0.015, 0.032) * silkRibbon * waterFresnel;

  bloom = max(bloom, (waterFresnel * 0.16 + moonSpec * 0.18) * mask2);
  #endif

  #ifdef IS_SCENE_1
  color *= mix(1.0, 0.24, v_dimRatio);
  float rockLuma = dot(color, vec3(0.299, 0.587, 0.114));
  float beamRim = 0.25 + 0.75 * pow(1.0 - NdV, 1.6);
  color += (color * vec3(0.6, 2.0, 2.9) + vec3(0.035, 0.135, 0.21) * beamRim) * v_trailGlow;
  bloom = max(bloom, v_trailGlow * (0.06 + 0.22 * rockLuma));
  #endif

  vec3 skyColor = pow(max(getSkyColor(v_worldPosition), vec3(1e-5)), vec3(2.2));
  vec4 fogColor = getFogColor(color, skyColor, v_viewPosition.z);
  color = fogColor.rgb;

  #ifdef HAS_ALPHA
  float alpha = pow(clamp(v_alpha, 0.0, 1.0), 0.5);
  color = mix(skyColor, color, alpha);
  #endif

  #ifdef IS_CRACKS
  float crackOpen = clamp(v_crackRatio, 0.0, 1.0);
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
  #endif

  gl_FragColor = vec4(pow(max(color, vec3(0.0)), vec3(1.0 / 2.2)), clamp(fogColor.a * bloom, 0.0, 1.0));
}
`;

// ============================================================================
// HeroMountain Volumetric-Style 4D Simplex + Dual-Phase Flowmap Mist Shaders
// ============================================================================
const FOG_VERT = `
attribute vec3 toPos;
attribute float curveu;
attribute float edgeRatio;

varying vec2 v_uv;
varying vec3 v_worldPosition;
varying vec3 v_viewPosition;
varying vec3 v_viewNormal;
varying float v_curveu;
varying float v_edgeRatio;

uniform float u_flowTime;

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

vec4 simplexNoiseDerivatives(vec4 v) {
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
  float dx = temp0[0] * x0.x + temp0[1] * x1.x + temp0[2] * x2.x + temp1[0] * x3.x + temp1[1] * x4.x +
             mmm0[0] * p0.x + mmm0[1] * p1.x + mmm0[2] * p2.x + mmm1[0] * p3.x + mmm1[1] * p4.x;
  float dy = temp0[0] * x0.y + temp0[1] * x1.y + temp0[2] * x2.y + temp1[0] * x3.y + temp1[1] * x4.y +
             mmm0[0] * p0.y + mmm0[1] * p1.y + mmm0[2] * p2.y + mmm1[0] * p3.y + mmm1[1] * p4.y;
  float dz = temp0[0] * x0.z + temp0[1] * x1.z + temp0[2] * x2.z + temp1[0] * x3.z + temp1[1] * x4.z +
             mmm0[0] * p0.z + mmm0[1] * p1.z + mmm0[2] * p2.z + mmm1[0] * p3.z + mmm1[1] * p4.z;
  float dw = temp0[0] * x0.w + temp0[1] * x1.w + temp0[2] * x2.w + temp1[0] * x3.w + temp1[1] * x4.w +
             mmm0[0] * p0.w + mmm0[1] * p1.w + mmm0[2] * p2.w + mmm1[0] * p3.w + mmm1[1] * p4.w;
  return vec4(dx, dy, dz, dw) * 49.0;
}

void main() {
  vec4 noise = simplexNoiseDerivatives(vec4(position * 0.003, u_flowTime * 0.3));
  float flowRatio = clamp(noise.x * 0.2 + 0.5, 0.0, 1.0);
  vec3 pos = mix(position, toPos, flowRatio);

  vec4 viewPosition = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * viewPosition;
  v_uv = uv;
  v_worldPosition = (modelMatrix * vec4(pos, 1.0)).xyz;
  v_viewPosition = -viewPosition.xyz;
  v_viewNormal = normalize(normalMatrix * normal);
  v_curveu = curveu;
  v_edgeRatio = edgeRatio;
}
`;

const FOG_FRAG = `
varying vec2 v_uv;
varying vec3 v_worldPosition;
varying vec3 v_viewPosition;
varying vec3 v_viewNormal;
varying float v_curveu;
varying float v_edgeRatio;

uniform sampler2D u_texture;
uniform sampler2D u_flowTexture;
uniform float u_flowStrength;
uniform float u_flowTime;
uniform float u_dimRatio;
uniform vec3 u_fogTint;

vec3 flowUvwInfo(vec2 flowVector, float time, float phaseOffset) {
  float progress = fract(time + phaseOffset);
  vec3 uvw;
  uvw.xy = flowVector * progress;
  uvw.z = 1.0 - abs(1.0 - 2.0 * progress);
  return uvw;
}

void main() {
  vec3 viewDir = normalize(v_viewPosition);
  vec3 viewNormal = normalize(v_viewNormal);
  vec2 flowVector = clamp((texture2D(u_flowTexture, v_uv * 0.5).rg * 255.0 - 128.0) / 127.0, -1.0, 1.0);

  vec3 uvwA = flowUvwInfo(flowVector / u_flowStrength, u_flowTime, 0.0);
  vec3 uvwB = flowUvwInfo(flowVector / u_flowStrength, u_flowTime, 0.5);

  vec4 texA = texture2D(u_texture, v_uv - uvwA.xy);
  vec4 texB = texture2D(u_texture, v_uv - uvwB.xy);
  vec3 tex = texA.rgb * uvwA.z + texB.rgb * uvwB.z;

  float endFade = smoothstep(0.0, 0.18, v_curveu) * smoothstep(1.0, 0.82, v_curveu);
  float density = tex.r * pow(clamp(1.0 - v_edgeRatio, 0.0, 1.0), 2.0) * endFade * 0.25;
  float facing = clamp(abs(dot(viewDir, viewNormal)), 0.25, 1.0);
  float distFade = smoothstep(25.0, 155.0, length(v_viewPosition));
  float dimScale = mix(1.0, 0.42, u_dimRatio);

  vec3 mistColor = u_fogTint * mix(1.0, 0.62, u_dimRatio);
  gl_FragColor = vec4(mistColor, clamp(facing * density * distFade * dimScale, 0.0, 0.20));
}
`;

class HeroMountain {
  constructor() {
    this.container = new Object3D();
    this.isVisible = false;
    this.geometry = null;
    this.texture = null;
    this.fogGeometry = null;
    this.fogTexture = null;
    this.fogFlowTexture = null;
    this.mesh = null;
    this.fogMesh = null;

    this.sharedUniforms = {
      u_flowStrength: { value: 20 },
      u_flowTime: { value: 0 }
    };
  }

  preInit() {
    const loader = properties.loader;
    proceduralAssets.enqueue(loader, 'heroMountainGeom', () => proceduralAssets.getHeroMountainGeometry(), (g) => {
      this.geometry = g;
    });
    proceduralAssets.enqueue(loader, 'heroMountainTex', () => proceduralAssets.getHeroMountainTexture(), (t) => {
      this.texture = t;
    });
    proceduralAssets.enqueue(loader, 'heroFogGeom', () => proceduralAssets.getHeroFogGeometry(), (g) => {
      this.fogGeometry = g;
    });
    proceduralAssets.enqueue(loader, 'heroFogTex', () => proceduralAssets.getHeroFogTexture(), (t) => {
      t.wrapS = RepeatWrapping;
      t.wrapT = RepeatWrapping;
      this.fogTexture = t;
    });
    proceduralAssets.enqueue(loader, 'heroFogFlowTex', () => proceduralAssets.getHeroFogFlowTexture(), (t) => {
      t.wrapS = RepeatWrapping;
      t.wrapT = RepeatWrapping;
      this.fogFlowTexture = t;
    });
  }

  init() {
    this.geometry = this.geometry || proceduralAssets.getHeroMountainGeometry();
    this.texture = this.texture || proceduralAssets.getHeroMountainTexture();
    this.fogGeometry = this.fogGeometry || proceduralAssets.getHeroFogGeometry();
    this.fogTexture = this.fogTexture || proceduralAssets.getHeroFogTexture();
    this.fogFlowTexture = this.fogFlowTexture || proceduralAssets.getHeroFogFlowTexture();

    this.fogTexture.wrapS = RepeatWrapping;
    this.fogTexture.wrapT = RepeatWrapping;

    this.mesh = new Mesh(
      this.geometry,
      new ShaderMaterial({
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
        uniforms: {
          u_texture: { value: this.texture },
          u_time: properties.sharedUniforms.u_time,
          u_skyColor0: { value: new Color('#182b52') },
          u_skyColor1: { value: new Color('#040711') },
          u_fogNear: { value: 1800 },
          u_fogFar: { value: 2500 },
          u_dimRatio: { value: 0 },
          u_trailRatio: { value: 0 }
        },
        defines: {
          IS_SCENE_1: 1
        }
      })
    );
    this.container.add(this.mesh);

    this.fogMesh = new Mesh(
      this.fogGeometry,
      new ShaderMaterial({
        vertexShader: FOG_VERT,
        fragmentShader: FOG_FRAG,
        uniforms: {
          u_texture: { value: this.fogTexture },
          u_flowTexture: { value: this.fogFlowTexture },
          u_flowStrength: this.sharedUniforms.u_flowStrength,
          u_flowTime: this.sharedUniforms.u_flowTime,
          u_dimRatio: { value: 0 },
          u_fogTint: { value: new Color('#466296') }
        },
        side: DoubleSide,
        transparent: true,
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: SrcAlphaFactor,
        blendDst: OneMinusSrcAlphaFactor,
        blendEquationAlpha: AddEquation,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
        depthWrite: false
      })
    );
    this.fogMesh.renderOrder = 6;
    this.container.add(this.fogMesh);

    properties.initCallFuncList.push(this.mesh);
    properties.initCallFuncList.push(this.fogMesh);
  }

  resize() {}

  preUpdate() {}

  update(dt) {
    if (!this.mesh || !this.fogMesh) return;

    const inScene1 = scene1.activeRatio < 1;
    const inScene3 = scene3.activeRatio > 0;
    const visible = inScene1 || inScene3;

    this.sharedUniforms.u_flowTime.value += dt * 0.5;
    this.isVisible = visible;
    this.mesh.visible = visible;
    this.fogMesh.visible = inScene1;
    this.container.position.z = inScene1 ? 0 : -260;

    const u = this.mesh.material.uniforms;
    if (inScene1) {
      u.u_skyColor0.value.copy(scene1.sharedUniforms.u_skyColor0.value);
      u.u_skyColor1.value.copy(scene1.sharedUniforms.u_skyColor1.value);
      u.u_fogNear.value = scene1.sharedUniforms.u_fogNear.value;
      u.u_fogFar.value = scene1.sharedUniforms.u_fogFar.value;
      u.u_dimRatio.value = scene1.dimRatio;
      u.u_trailRatio.value = scene1.trailRatio;
      this.fogMesh.material.uniforms.u_dimRatio.value = scene1.dimRatio;
      this.mesh.renderOrder = 4;
    } else if (inScene3) {
      u.u_skyColor0.value.copy(scene3.sharedUniforms.u_skyColor0.value);
      u.u_skyColor1.value.copy(scene3.sharedUniforms.u_skyColor1.value);
      u.u_fogNear.value = scene3.sharedUniforms.u_fogNear.value;
      u.u_fogFar.value = scene3.sharedUniforms.u_fogFar.value;
      u.u_dimRatio.value = 0;
      u.u_trailRatio.value = 0;
      this.fogMesh.material.uniforms.u_dimRatio.value = 0;
      this.mesh.renderOrder = 0;
    }
  }
}

export const heroMountain = new HeroMountain();
