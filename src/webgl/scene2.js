import {
  AddEquation,
  Color,
  CustomBlending,
  Mesh,
  Object3D,
  OneFactor,
  ReverseSubtractEquation,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector2,
  Vector3
} from 'three';
import { properties } from '../core/properties.js';
import { proceduralAssets } from './proceduralAssets.js';

const WIDTH = 250;
const HEIGHT = WIDTH * 6;

// ============================================================================
// Scene 2 — Cross-Tile Dual-Phase River Flowmap & Moonlit Night Pine Canyon
// ============================================================================
const SCENE2_TERRAIN_VERT = `
varying vec2 v_uv;
varying vec3 v_worldPosition;
varying vec3 v_worldNormal;

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  v_worldPosition = worldPosition.xyz;
  v_worldNormal = normalize(mat3(modelMatrix) * normal);
  v_uv = uv;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const SCENE2_TERRAIN_FRAG = `
uniform sampler2D u_texturePrev;
uniform sampler2D u_texture;
uniform sampler2D u_textureNext;
uniform sampler2D u_flowTexture;
uniform sampler2D u_trailMaskTexture;
uniform float u_flowStrength;
uniform float u_flowTime;
uniform vec2 u_size;
uniform float u_tileIndex;
uniform vec3 u_trailMaskMixer;

varying vec2 v_uv;
varying vec3 v_worldPosition;
varying vec3 v_worldNormal;

vec3 sampleCrossTile(vec2 shiftedFullUv) {
  float u = clamp(shiftedFullUv.x, 0.001, 0.999);
  float localV = shiftedFullUv.y * 6.0 - (5.0 - u_tileIndex);
  vec3 sampled = vec3(0.0);
  if (localV > 1.0) {
    sampled = texture2D(u_texturePrev, vec2(u, clamp(localV - 1.0, 0.001, 0.999))).rgb;
  } else if (localV < 0.0) {
    sampled = texture2D(u_textureNext, vec2(u, clamp(localV + 1.0, 0.001, 0.999))).rgb;
  } else {
    sampled = texture2D(u_texture, vec2(u, clamp(localV, 0.001, 0.999))).rgb;
  }
  return sampled;
}

void main() {
  // Full canyon UV: x maps to Z [-125..125], y maps to X [-750..750]
  vec2 fullUv = vec2(v_worldPosition.z, v_worldPosition.x) / u_size + 0.5;
  fullUv = clamp(fullUv, vec2(0.001), vec2(0.999));

  // Decode RG flow vector around neutral 128/255 so banks & 3D pines remain crisp and stationary
  vec2 rawFlow = texture2D(u_flowTexture, fullUv).rg;
  vec2 flowDir = (rawFlow - (128.0 / 255.0)) * 2.0;
  float flowMag = length(flowDir);

  // Elevate mask: 3D Night Pine crowns sit above canyon terrace (y > -1.5) and stay un-warped
  float riverSurfaceMask = 1.0 - smoothstep(-6.0, 1.5, v_worldPosition.y);
  vec2 flowOffset = flowDir * (u_flowStrength / u_size) * riverSurfaceMask;

  // Dual-phase flowmap advection (zero pulsing reset)
  float phase0 = fract(u_flowTime * 0.14);
  float phase1 = fract(u_flowTime * 0.14 + 0.5);
  float flowLerp = abs(phase0 * 2.0 - 1.0);

  vec3 tex0 = sampleCrossTile(fullUv - flowOffset * phase0);
  vec3 tex1 = sampleCrossTile(fullUv - flowOffset * phase1);
  vec3 baseLinear = pow(mix(tex0, tex1, flowLerp), vec3(2.2));

  // Moonlit 3D relief shading for the merged Night Pine crowns & rocky canyon terraces
  vec3 N = normalize(v_worldNormal);
  vec3 moonDir = normalize(vec3(0.52, 0.72, 0.46));
  float ndl = clamp(dot(N, moonDir), 0.0, 1.0);
  float canopyHeight = smoothstep(-2.0, 14.0, v_worldPosition.y);
  float slopeFacet = 1.0 - clamp(N.y, 0.0, 1.0);

  // Frosty silver-blue moonlight on 3D pine needles + deep obsidian shadow on leeward side
  vec3 pineMoonTint = vec3(0.30, 0.48, 0.78) * pow(ndl, 1.35) * (0.45 + 0.95 * slopeFacet);
  baseLinear = mix(baseLinear, baseLinear * (0.55 + 0.75 * ndl) + pineMoonTint * 0.36, canopyHeight * 0.85);

  // Subterranean bioluminescent river shimmer & active RGB trail zones (Raízes / Correntes / Vagalumes)
  vec3 maskRGB = texture2D(u_trailMaskTexture, fullUv).rgb;
  vec3 zoneWeights = maskRGB * u_trailMaskMixer;

  vec3 zoneColor =
    zoneWeights.x * vec3(0.18, 0.86, 1.00) +
    zoneWeights.y * vec3(0.24, 1.00, 0.74) +
    zoneWeights.z * vec3(0.60, 0.44, 1.00);

  float zoneIntensity = clamp(zoneWeights.x + zoneWeights.y + zoneWeights.z, 0.0, 1.35);
  float riverChannel = smoothstep(0.06, 0.55, flowMag) * riverSurfaceMask;

  // Bioluminescent energy veins surge through the water & illuminate adjacent pine roots/banks
  float currentBoost = 0.55 + 1.15 * riverChannel;
  baseLinear += zoneColor * currentBoost * (0.42 + 0.58 * baseLinear.b * 2.5);
  baseLinear += vec3(0.06, 0.26, 0.38) * riverChannel * (0.35 + 0.65 * (1.0 - flowLerp * (1.0 - flowLerp) * 2.0));

  // Vignette darkening along outer canyon Z edges so top-down scroll blends into midnight void
  float edgeVignette = smoothstep(126.0, 88.0, abs(v_worldPosition.z));
  baseLinear *= mix(0.28, 1.0, edgeVignette);

  // Selective Bloom written into alpha channel for river veins & active trail zones
  float selectiveBloom = clamp(riverChannel * 0.24 + zoneIntensity * (0.32 + 0.45 * riverChannel), 0.0, 1.0);

  vec3 outSrgb = pow(max(baseLinear, vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(outSrgb, selectiveBloom);
}
`;

// ============================================================================
// Scene 2 — 3 Wispy Bioluminescent Aurora / Mist Ribbons (trailVert / trailFrag)
// ============================================================================
const SCENE2_TRAIL_VERT = `
attribute vec3 offset;
attribute float side;
attribute float dist;

uniform float u_time;
uniform float u_index;
uniform float u_width;

varying vec2 v_uv;
varying float v_dist;
varying float v_side;
varying vec4 v_noises;

vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
float mod289(float x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
float permute(float x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float taylorInvSqrt(float r) { return 1.79284291400159 - 0.85373472095314 * r; }

vec4 grad4(float j, vec4 ip) {
  const vec4 ones = vec4(1.0, 1.0, 1.0, -1.0);
  vec4 p, s;
  p.xyz = floor(fract(vec3(j) * ip.xyz) * 7.0) * ip.z - 1.0;
  p.w = 1.5 - dot(abs(p.xyz), ones.xyz);
  s = vec4(lessThan(p, vec4(0.0)));
  p.xyz = p.xyz + (s.xyz * 2.0 - 1.0) * s.www;
  return p;
}

#define F4 0.309016994374947451

vec4 simplexNoiseDerivatives(vec4 v) {
  const vec4 C = vec4(
    0.138196601125011,
    0.276393202250021,
    0.414589803375032,
   -0.447213595499958
  );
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
  float dx = temp0[0] * x0.x + temp0[1] * x1.x + temp0[2] * x2.x + temp1[0] * x3.x + temp1[1] * x4.x + mmm0[0] * p0.x + mmm0[1] * p1.x + mmm0[2] * p2.x + mmm1[0] * p3.x + mmm1[1] * p4.x;
  float dy = temp0[0] * x0.y + temp0[1] * x1.y + temp0[2] * x2.y + temp1[0] * x3.y + temp1[1] * x4.y + mmm0[0] * p0.y + mmm0[1] * p1.y + mmm0[2] * p2.y + mmm1[0] * p3.y + mmm1[1] * p4.y;
  float dz = temp0[0] * x0.z + temp0[1] * x1.z + temp0[2] * x2.z + temp1[0] * x3.z + temp1[1] * x4.z + mmm0[0] * p0.z + mmm0[1] * p1.z + mmm0[2] * p2.z + mmm1[0] * p3.z + mmm1[1] * p4.z;
  float dw = temp0[0] * x0.w + temp0[1] * x1.w + temp0[2] * x2.w + temp1[0] * x3.w + temp1[1] * x4.w + mmm0[0] * p0.w + mmm0[1] * p1.w + mmm0[2] * p2.w + mmm1[0] * p3.w + mmm1[1] * p4.w;
  return vec4(dx, dy, dz, dw) * 49.0;
}

void main() {
  vec3 pos = position;
  vec4 noises = simplexNoiseDerivatives(vec4(u_index * 3.0, dist * 0.01 - u_time * 2.0, 0.0, 0.0));
  pos += offset * u_width * (1.0 + noises.x * 0.15);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  v_uv = vec2(side * 0.5 + 0.5, dist / u_width);
  v_dist = dist;
  v_side = side;
  v_noises = noises;
}
`;

const SCENE2_TRAIL_FRAG = `
uniform sampler2D u_smokeTexture;
uniform float u_fadeLength;
uniform float u_length;
uniform float u_opacity;
uniform float u_time;
uniform vec3 u_color;

varying vec2 v_uv;
varying float v_dist;
varying float v_side;
varying vec4 v_noises;

float linearStep(float edge0, float edge1, float x) {
  return clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
}

void main() {
  vec2 smokeUv = v_uv;
  float sideS = 1.0 - abs(v_side);
  float fadeOpacity =
    linearStep(0.0, u_fadeLength, v_dist) *
    linearStep(u_length, u_length - u_fadeLength, v_dist);

  float smokeColorR = texture2D(u_smokeTexture, smokeUv * vec2(1.0, 0.015) + vec2(0.0, u_time * -0.10)).r;
  float smokeColorG = texture2D(u_smokeTexture, smokeUv * vec2(1.0, 0.015) + vec2(0.0, u_time * -0.05)).g;
  float smokeColorB = texture2D(u_smokeTexture, smokeUv * vec2(1.0, 0.015) + vec2(0.0, u_time * -0.075)).b;

  float coreProfile =
    pow(linearStep(0.0, 1.0, sideS), 2.0) * 0.5 +
    pow(linearStep(0.5, 1.0, sideS), 4.0) * 0.5;

  float smoke = (smokeColorR + smokeColorG + smokeColorB) * 0.5 * coreProfile;
  float alpha = smoke * fadeOpacity * u_opacity;
  gl_FragColor = vec4(u_color, alpha);
}
`;

const TRAIL_RIBBON_COLORS = ['#64f0ff', '#72ffd0', '#b294ff'];

class Scene2 {
  constructor() {
    this.WIDTH = WIDTH;
    this.HEIGHT = HEIGHT;
    this.container = new Object3D();
    this.container.visible = false;
    this.mesh = null;
    this.meshes = [];
    this.activeRatio = 0;
    this.flowSpeed = 1;

    // Pre-populated so sections.js (HomeEveryone) can safely write trails[0..2].activeRatio at all times
    this.trails = [
      { index: 0, activeRatio: 0, mesh: null },
      { index: 1, activeRatio: 0, mesh: null },
      { index: 2, activeRatio: 0, mesh: null }
    ];

    this.sharedUniforms = {
      u_textures: Array.from({ length: 6 }, () => ({ value: null })),
      u_flowTexture: { value: null },
      u_flowStrength: { value: 50 },
      u_flowTime: { value: 0 },
      u_size: { value: new Vector2(WIDTH, HEIGHT) },
      u_smokeTexture: { value: null },
      u_trailMaskTexture: { value: null },
      u_trailMaskMixer: { value: new Vector3(0, 0, 0) }
    };

    this._assets = null;
    this.treeMeshes = [];
  }

  preInit() {
    proceduralAssets.preloadGlb(properties.loader);
    proceduralAssets.enqueue(
      properties.loader,
      'scene2Assets',
      () => proceduralAssets.getScene2Assets(),
      (assets) => {
        this._assets = assets;
      }
    );
  }

  init() {
    const assets = this._assets || proceduralAssets.getScene2Assets();

    for (let i = 0; i < 6; i++) {
      this.sharedUniforms.u_textures[i].value = assets.textures[i];
    }
    this.sharedUniforms.u_flowTexture.value = assets.flowTexture;
    this.sharedUniforms.u_trailMaskTexture.value = assets.trailsMaskTexture;
    this.sharedUniforms.u_smokeTexture.value = assets.smokeTexture;

    // Build 6 seamless top-down canyon tiles
    for (let i = 0; i < 6; i++) {
      const prevIdx = Math.max(0, i - 1);
      const nextIdx = Math.min(5, i + 1);
      const tileMesh = new Mesh(
        assets.geometries[i],
        new ShaderMaterial({
          vertexShader: SCENE2_TERRAIN_VERT,
          fragmentShader: SCENE2_TERRAIN_FRAG,
          uniforms: {
            u_texturePrev: this.sharedUniforms.u_textures[prevIdx],
            u_texture: this.sharedUniforms.u_textures[i],
            u_textureNext: this.sharedUniforms.u_textures[nextIdx],
            u_flowTexture: this.sharedUniforms.u_flowTexture,
            u_flowStrength: this.sharedUniforms.u_flowStrength,
            u_flowTime: this.sharedUniforms.u_flowTime,
            u_size: this.sharedUniforms.u_size,
            u_tileIndex: { value: i },
            u_trailMaskTexture: this.sharedUniforms.u_trailMaskTexture,
            u_trailMaskMixer: this.sharedUniforms.u_trailMaskMixer
          }
        })
      );
      this.meshes.push(tileMesh);
      this.container.add(tileMesh);
      properties.initCallFuncList.push(tileMesh);
    }
    this.mesh = this.meshes[0] || null;
    this.treeMeshes = [];

    // Build 3 bioluminescent aurora/mist ribbons above the river channel
    for (let i = 0; i < 3; i++) {
      const trailGeom = assets.trailGeometries[i];
      const distArray = trailGeom.attributes.dist.array;
      const totalLength = distArray[distArray.length - 1] || 340;

      const ribbonMesh = new Mesh(
        trailGeom,
        new ShaderMaterial({
          vertexShader: SCENE2_TRAIL_VERT,
          fragmentShader: SCENE2_TRAIL_FRAG,
          uniforms: {
            u_smokeTexture: this.sharedUniforms.u_smokeTexture,
            u_time: properties.sharedUniforms.u_time,
            u_index: { value: i },
            u_width: { value: 16 },
            u_length: { value: totalLength },
            u_fadeLength: { value: 32 },
            u_opacity: { value: 0 },
            u_color: { value: new Color(TRAIL_RIBBON_COLORS[i]) }
          },
          transparent: true,
          depthWrite: false,
          blending: CustomBlending,
          blendEquation: AddEquation,
          blendSrc: SrcAlphaFactor,
          blendDst: OneFactor,
          blendEquationAlpha: ReverseSubtractEquation,
          blendSrcAlpha: OneFactor,
          blendDstAlpha: OneFactor
        })
      );
      ribbonMesh.frustumCulled = false;
      ribbonMesh.renderOrder = 2;
      this.trails[i].mesh = ribbonMesh;
      this.container.add(ribbonMesh);
      properties.initCallFuncList.push(ribbonMesh);
    }
  }

  resize(_width, _height) {}

  preUpdate(_dt) {}

  update(dt) {
    const isVisible = this.activeRatio > 0 && this.activeRatio < 1;
    this.container.visible = isVisible;
    if (!isVisible) return;

    for (let i = 0; i < this.trails.length; i++) {
      const trail = this.trails[i];
      if (trail.mesh) {
        trail.mesh.material.uniforms.u_opacity.value = trail.activeRatio;
      }
    }

    this.sharedUniforms.u_trailMaskMixer.value.set(
      this.trails[0].activeRatio,
      this.trails[1].activeRatio,
      this.trails[2].activeRatio
    );
    this.sharedUniforms.u_flowTime.value += dt * this.flowSpeed;
  }
}

export const scene2 = new Scene2();
