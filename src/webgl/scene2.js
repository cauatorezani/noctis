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
varying vec3 v_worldPosition;
varying vec3 v_worldNormal;

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  v_worldPosition = worldPosition.xyz;
  v_worldNormal = normalize(mat3(modelMatrix) * normal);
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

varying vec3 v_worldPosition;
varying vec3 v_worldNormal;

const vec3 MOON_DIR = vec3(0.519896, 0.719856, 0.459908);

vec3 sampleCrossTile(vec2 shiftedFullUv) {
  float u = clamp(shiftedFullUv.x, 0.001, 0.999);
  float localV = shiftedFullUv.y * 6.0 - (5.0 - u_tileIndex);
  if (localV > 1.0) {
    return texture2D(u_texturePrev, vec2(u, clamp(localV - 1.0, 0.001, 0.999))).rgb;
  } else if (localV < 0.0) {
    return texture2D(u_textureNext, vec2(u, clamp(localV + 1.0, 0.001, 0.999))).rgb;
  }
  return texture2D(u_texture, vec2(u, clamp(localV, 0.001, 0.999))).rgb;
}

void main() {
  // Full canyon UV: x maps to Z [-125..125], y maps to X [-750..750]
  vec2 fullUv = clamp(vec2(v_worldPosition.z, v_worldPosition.x) / u_size + 0.5, vec2(0.001), vec2(0.999));

  // Elevate mask: 3D Night Pine crowns sit above canyon terrace (y > -1.5) and stay un-warped
  float riverSurfaceMask = 1.0 - smoothstep(-6.0, 1.5, v_worldPosition.y);
  float riverChannel = 0.0;
  float flowLerp = 0.0;
  vec3 sampledTex;

  if (riverSurfaceMask > 0.002) {
    // Decode RG flow vector around neutral 128/255 so banks & 3D pines remain crisp and stationary
    vec2 rawFlow = texture2D(u_flowTexture, fullUv).rg;
    vec2 flowDir = (rawFlow - (128.0 / 255.0)) * 2.0;
    float flowMagSq = dot(flowDir, flowDir);
    vec2 flowOffset = flowDir * (u_flowStrength / u_size) * riverSurfaceMask;

    if (flowMagSq > 1e-5) {
      float flowMag = sqrt(flowMagSq);
      riverChannel = smoothstep(0.06, 0.55, flowMag) * riverSurfaceMask;

      // Dual-phase flowmap advection (zero pulsing reset)
      float phase0 = fract(u_flowTime * 0.14);
      float phase1 = fract(phase0 + 0.5);
      flowLerp = abs(phase0 * 2.0 - 1.0);

      vec3 tex0 = sampleCrossTile(fullUv - flowOffset * phase0);
      vec3 tex1 = sampleCrossTile(fullUv - flowOffset * phase1);
      sampledTex = mix(tex0, tex1, flowLerp);
    } else {
      float localV = clamp(fullUv.y * 6.0 - (5.0 - u_tileIndex), 0.001, 0.999);
      sampledTex = texture2D(u_texture, vec2(fullUv.x, localV)).rgb;
    }
  } else {
    // Fast single-tap path for rocky canyon walls & forested terraces (~75% of pixels)
    float localV = clamp(fullUv.y * 6.0 - (5.0 - u_tileIndex), 0.001, 0.999);
    sampledTex = texture2D(u_texture, vec2(fullUv.x, localV)).rgb;
  }

  vec3 baseLinear = pow(sampledTex, vec3(2.2));

  // Moonlit 3D relief shading for the merged Night Pine crowns & rocky canyon terraces
  vec3 N = normalize(v_worldNormal);
  float ndl = clamp(dot(N, MOON_DIR), 0.0, 1.0);
  float canopyHeight = smoothstep(-2.0, 14.0, v_worldPosition.y);
  if (canopyHeight > 0.001) {
    float slopeFacet = 1.0 - clamp(N.y, 0.0, 1.0);
    // Frosty silver-blue moonlight on 3D pine needles + deep obsidian shadow on leeward side
    vec3 pineMoonTint = vec3(0.30, 0.48, 0.78) * pow(ndl, 1.35) * (0.45 + 0.95 * slopeFacet);
    baseLinear = mix(baseLinear, baseLinear * (0.55 + 0.75 * ndl) + pineMoonTint * 0.36, canopyHeight * 0.85);
  }

  // Subterranean bioluminescent river shimmer & active RGB trail zones (Raízes / Correntes / Vagalumes)
  float zoneIntensity = 0.0;
  if (dot(u_trailMaskMixer, u_trailMaskMixer) > 1e-6) {
    vec3 maskRGB = texture2D(u_trailMaskTexture, fullUv).rgb;
    vec3 zoneWeights = maskRGB * u_trailMaskMixer;

    vec3 zoneColor =
      zoneWeights.x * vec3(0.18, 0.86, 1.00) +
      zoneWeights.y * vec3(0.24, 1.00, 0.74) +
      zoneWeights.z * vec3(0.60, 0.44, 1.00);

    zoneIntensity = clamp(zoneWeights.x + zoneWeights.y + zoneWeights.z, 0.0, 1.35);

    // Bioluminescent energy veins surge through the water & illuminate adjacent pine roots/banks
    float currentBoost = 0.55 + 1.15 * riverChannel;
    baseLinear += zoneColor * currentBoost * (0.42 + 0.58 * baseLinear.b * 2.5);
  }

  if (riverChannel > 0.001) {
    baseLinear += vec3(0.06, 0.26, 0.38) * riverChannel * (0.35 + 0.65 * (1.0 - flowLerp * (1.0 - flowLerp) * 2.0));
  }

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

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise2D(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

void main() {
  vec3 pos = position;
  float n = snoise2D(vec2(u_index * 3.0, dist * 0.01 - u_time * 2.0));
  pos += offset * u_width * (1.0 + n * 0.18);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  v_uv = vec2(side * 0.5 + 0.5, dist / u_width);
  v_dist = dist;
  v_side = side;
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

float linearStep(float edge0, float edge1, float x) {
  return clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
}

void main() {
  float sideS = clamp(1.0 - abs(v_side), 0.0, 1.0);
  float fadeOpacity =
    linearStep(0.0, u_fadeLength, v_dist) *
    linearStep(u_length, u_length - u_fadeLength, v_dist);

  float s2 = linearStep(0.5, 1.0, sideS);
  float s2_2 = s2 * s2;
  float coreProfile = (sideS * sideS) * 0.5 + (s2_2 * s2_2) * 0.5;
  float weight = fadeOpacity * coreProfile * u_opacity;
  if (weight < 0.002) discard;

  vec2 baseUv = v_uv * vec2(1.0, 0.015);
  float smokeColorR = texture2D(u_smokeTexture, baseUv + vec2(0.0, u_time * -0.10)).r;
  float smokeColorG = texture2D(u_smokeTexture, baseUv + vec2(0.0, u_time * -0.05)).g;
  float smokeColorB = texture2D(u_smokeTexture, baseUv + vec2(0.0, u_time * -0.075)).b;

  float alpha = (smokeColorR + smokeColorG + smokeColorB) * 0.5 * weight;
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

      if (!trailGeom.boundingSphere) {
        trailGeom.computeBoundingSphere();
      }
      if (trailGeom.boundingSphere) {
        trailGeom.boundingSphere.radius += 26;
      }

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
      ribbonMesh.frustumCulled = true;
      ribbonMesh.visible = false;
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
        const active = trail.activeRatio > 0.001;
        trail.mesh.visible = active;
        if (active) {
          trail.mesh.material.uniforms.u_opacity.value = trail.activeRatio;
        }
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
