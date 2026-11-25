import {
  AddEquation,
  Box3,
  Color,
  CustomBlending,
  DoubleSide,
  Mesh,
  Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RepeatWrapping,
  ShaderMaterial,
  Sphere,
  SrcAlphaFactor,
  Vector3,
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

vec3 getSkyColorFromDirY(float dirY) {
  vec3 color = mix(u_skyColor0, u_skyColor1, smoothstep(-0.2, 0.65, dirY));
  color *= (1.0 - 0.42 * smoothstep(0.3, 0.88, dirY));
  return max(color, vec3(0.0015));
}

vec3 getSkyColor(vec3 worldPosition) {
  vec3 eyeDirection = normalize(cameraPosition - worldPosition);
  return getSkyColorFromDirY(-eyeDirection.y);
}

vec4 getFogColorFast(vec3 color, vec3 skyColor, float viewPositionZ, float t, float rdyRaw) {
  float fogFactor = smoothstep(u_fogNear, u_fogFar, viewPositionZ);
  float rdy = abs(rdyRaw) < 1e-4 ? (rdyRaw < 0.0 ? -1e-4 : 1e-4) : rdyRaw;
  float camExp = exp(clamp(-(cameraPosition.y + 185.0) * 0.018, -10.0, 2.2));
  float rayTerm = (1.0 - exp(clamp(-t * rdy * 0.018, -12.0, 6.0))) / rdy;
  float heightFogFactor = clamp(0.009 * camExp * rayTerm, 0.0, 0.88);
  fogFactor = clamp(max(fogFactor, heightFogFactor), 0.0, 1.0);
  return vec4(mix(color, skyColor, fogFactor), 1.0 - fogFactor);
}

vec4 getFogColor(vec3 color, vec3 skyColor, float viewPositionZ) {
  vec3 v = v_worldPosition - cameraPosition;
  float t = max(length(v), 1e-4);
  return getFogColorFast(color, skyColor, viewPositionZ, t, v.y / t);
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

// ============================================================================
// HeroMountain Volumetric-Style 4D Simplex + Dual-Phase Flowmap Mist Shaders
// ============================================================================
const FOG_VERT = `
attribute vec3 toPos;
attribute float curveu;
attribute float edgeRatio;

varying vec2 v_uv;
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

float simplexNoiseDerivX(vec4 v) {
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
  return dx * 49.0;
}

void main() {
  float noiseX = simplexNoiseDerivX(vec4(position * 0.003, u_flowTime * 0.3));
  float flowRatio = clamp(noiseX * 0.2 + 0.5, 0.0, 1.0);
  vec3 pos = mix(position, toPos, flowRatio);

  vec4 viewPosition = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * viewPosition;
  v_uv = uv;
  v_viewPosition = -viewPosition.xyz;
  v_viewNormal = normalize(normalMatrix * normal);
  v_curveu = curveu;
  v_edgeRatio = edgeRatio;
}
`;

const FOG_FRAG = `
varying vec2 v_uv;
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

vec3 flowUvwInfo(vec2 scaledFlow, float time, float phaseOffset) {
  float progress = fract(time + phaseOffset);
  return vec3(scaledFlow * progress, 1.0 - abs(1.0 - 2.0 * progress));
}

void main() {
  // Early-out on invisible ribbon borders or near-camera (<25m) BEFORE 3 texture fetches
  float edgeInv = clamp(1.0 - v_edgeRatio, 0.0, 1.0);
  float endFade = smoothstep(0.0, 0.18, v_curveu) * smoothstep(1.0, 0.82, v_curveu);
  float geomWeight = edgeInv * edgeInv * endFade;
  float viewDistSq = dot(v_viewPosition, v_viewPosition);
  if (geomWeight < 0.004 || viewDistSq < 625.0) discard;

  float invViewDist = inversesqrt(viewDistSq);
  float viewDist = viewDistSq * invViewDist;
  vec3 viewDir = v_viewPosition * invViewDist;
  vec3 viewNormal = normalize(v_viewNormal);

  vec2 flowVector = clamp((texture2D(u_flowTexture, v_uv * 0.5).rg * 255.0 - 128.0) / 127.0, -1.0, 1.0);
  vec2 scaledFlow = flowVector / u_flowStrength;

  vec3 uvwA = flowUvwInfo(scaledFlow, u_flowTime, 0.0);
  vec3 uvwB = flowUvwInfo(scaledFlow, u_flowTime, 0.5);

  float texR = texture2D(u_texture, v_uv - uvwA.xy).r * uvwA.z
             + texture2D(u_texture, v_uv - uvwB.xy).r * uvwB.z;

  float density = texR * geomWeight * 0.25;
  float facing = clamp(abs(dot(viewDir, viewNormal)), 0.25, 1.0);
  float distFade = smoothstep(25.0, 155.0, viewDist);
  float dimScale = mix(1.0, 0.42, u_dimRatio);

  float alpha = clamp(facing * density * distFade * dimScale, 0.0, 0.20);
  if (alpha < 0.002) discard;

  vec3 mistColor = u_fogTint * mix(1.0, 0.62, u_dimRatio);
  gl_FragColor = vec4(mistColor, alpha);
}
`;

function computeFogAnimatedBoundingSphere(geom) {
  const posAttr = geom.attributes.position;
  const toPosAttr = geom.attributes.toPos;
  if (!posAttr) return;
  const box = new Box3();
  const pt = new Vector3();
  for (let i = 0; i < posAttr.count; i++) {
    pt.fromBufferAttribute(posAttr, i);
    box.expandByPoint(pt);
    if (toPosAttr) {
      pt.fromBufferAttribute(toPosAttr, i);
      box.expandByPoint(pt);
    }
  }
  const sphere = new Sphere();
  box.getBoundingSphere(sphere);
  geom.boundingBox = box;
  geom.boundingSphere = sphere;
}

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

    if (!this.geometry.boundingSphere) {
      this.geometry.computeBoundingSphere();
    }
    computeFogAnimatedBoundingSphere(this.fogGeometry);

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
    this.mesh.frustumCulled = true;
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
    this.fogMesh.frustumCulled = true;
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

    // In Scene 1, once camera has flown completely past HeroMountain (z < -1220 looking -Z),
    // cull both HeroMountain and HeroFog to eliminate draw calls and heavy mist fillrate in Valleys 2 & 3.
    const cam = properties.camera;
    const passedHeroInScene1 =
      inScene1 &&
      cam !== null &&
      cam.position.z < -1220 &&
      properties.cameraDirection.z < 0;

    const showHero = (inScene1 && !passedHeroInScene1) || inScene3;
    const showFog = inScene1 && !passedHeroInScene1;

    this.isVisible = showHero;
    this.mesh.visible = showHero;
    this.fogMesh.visible = showFog;

    if (!showHero) return;

    if (showFog) {
      this.sharedUniforms.u_flowTime.value += dt * 0.5;
    }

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
