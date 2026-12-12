import {
  AdditiveBlending,
  BackSide,
  Box3,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
  Sphere,
  SphereGeometry,
  Vector3
} from 'three';
import { browser } from '../core/settings.js';
import { properties } from '../core/properties.js';
import { blueNoise } from '../core/fboHelper.js';
import { proceduralAssets } from './proceduralAssets.js';
import {
  CLOUDS_FRAG,
  CLOUDS_VERT,
  NIGHT_SKY_FRAG,
  NIGHT_SKY_VERT,
  PARTICLES_FRAG,
  PARTICLES_VERT,
  TERRAIN_FRAG,
  TERRAIN_VERT
} from './scene1.js';

function computeInstancedBoundingSphere(positions, count, padding) {
  const box = new Box3();
  const pt = new Vector3();
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    pt.set(positions[o], positions[o + 1], positions[o + 2]);
    box.expandByPoint(pt);
  }
  const sphere = new Sphere();
  box.getBoundingSphere(sphere);
  sphere.radius += padding;
  return sphere;
}

function createSeededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// Scene 3 — Nocturnal Lakeside Mist & Moonlit Clouds
// ============================================================================
const SCENE3_CLOUD_POSITIONS = [
  { x: -760, y: 240, z: -310 },
  { x: -540, y: 175, z: -240 },
  { x: -320, y: 295, z: -290 },
  { x: -110, y: 215, z: -210 },
  { x: 130, y: 265, z: -250 },
  { x: 350, y: 185, z: -280 },
  { x: 580, y: 310, z: -320 },
  { x: 780, y: 205, z: -220 },
  { x: -640, y: 330, z: -150 },
  { x: -210, y: 150, z: -130 },
  { x: 240, y: 160, z: -140 },
  { x: 660, y: 280, z: -160 }
];

class Scene3Clouds {
  constructor() {
    this.container = new Object3D();
    this.isVisible = false;
    this.INSTANCES_COUNT = browser.isMobile ? 8 : SCENE3_CLOUD_POSITIONS.length;
    this.opacity = 0.2;
    this.mesh = null;
    this._textures = null;

    this.sharedUniforms = {
      u_color0: { value: new Color('#4f6b9e') },
      u_color1: { value: new Color('#9ec0f5') },
      u_alpha: { value: 0.2 }
    };
  }

  preInit() {
    proceduralAssets.enqueue(
      properties.loader,
      'cloudTextures',
      () => proceduralAssets.getCloudTextures(),
      (textures) => {
        this._textures = textures;
      }
    );
  }

  init() {
    const textures = this._textures || proceduralAssets.getCloudTextures();
    const basePlane = new PlaneGeometry(1, 1);
    const geom = new InstancedBufferGeometry();
    for (const attrName in basePlane.attributes) {
      geom.setAttribute(attrName, basePlane.attributes[attrName]);
    }
    geom.setIndex(basePlane.index);

    const rand = createSeededRand(30307);
    const count = this.INSTANCES_COUNT;
    const texIds = new Float32Array(count);
    const positions = new Float32Array(count * 3);
    const rands = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const p = SCENE3_CLOUD_POSITIONS[i];
      const o = i * 3;
      texIds[i] = i % 3;
      positions[o] = p.x;
      positions[o + 1] = p.y;
      positions[o + 2] = p.z;
      rands[o] = rand() * 2 - 1;
      rands[o + 1] = rand() * 2 - 1;
      rands[o + 2] = rand() * 2 - 1;
    }

    geom.setAttribute('a_instanceTextureId', new InstancedBufferAttribute(texIds, 1));
    geom.setAttribute('a_instancePos', new InstancedBufferAttribute(positions, 3));
    geom.setAttribute('a_instanceRands', new InstancedBufferAttribute(rands, 3));
    geom.instanceCount = count;

    const cloudScale = browser.isMobile ? 300 : 500;
    geom.boundingSphere = computeInstancedBoundingSphere(positions, count, cloudScale * 0.8 + 80);

    this.mesh = new Mesh(
      geom,
      new ShaderMaterial({
        vertexShader: CLOUDS_VERT,
        fragmentShader: CLOUDS_FRAG,
        uniforms: {
          u_texture0: { value: textures[0] },
          u_texture1: { value: textures[1] },
          u_texture2: { value: textures[2] },
          u_time: properties.sharedUniforms.u_time,
          u_scale: { value: cloudScale },
          ...this.sharedUniforms
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending
      })
    );
    this.mesh.frustumCulled = true;
    this.mesh.renderOrder = 2;
    this.container.add(this.mesh);
    properties.initCallFuncList.push(this.mesh);
  }

  resize(_width, _height) {}

  update(_dt) {
    this.sharedUniforms.u_alpha.value = this.opacity;
    this.container.visible = this.isVisible && this.opacity > 0.001;
  }
}

// ============================================================================
// Scene 3 — Bioluminescent Lake Fireflies (#7affd4) across Foreground & Mirror Lake
// ============================================================================
class Scene3Particles {
  constructor() {
    this.container = new Object3D();
    this.isVisible = false;
    this.INSTANCES_COUNT = browser.isMobile ? 160 : 384;
    this.mesh = null;

    this.sharedUniforms = {
      u_color: { value: new Color('#7affd4') },
      u_alpha: { value: browser.isMobile ? 0.374 : 0.34 }
    };
  }

  preInit() {}

  init() {
    const basePlane = new PlaneGeometry(1, 1);
    const geom = new InstancedBufferGeometry();
    for (const attrName in basePlane.attributes) {
      geom.setAttribute(attrName, basePlane.attributes[attrName]);
    }
    geom.setIndex(basePlane.index);

    const rand = createSeededRand(30719);
    const count = this.INSTANCES_COUNT;
    const foreCount = Math.floor(count * 0.46);
    const positions = new Float32Array(count * 3);
    const rands = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const o = i * 3;
      if (i < foreCount) {
        // Foreground pure-water opening basin (camera starts at (0, 88, 740) -> lookAt (0, -35, 565))
        positions[o] = -480 + rand() * 960;
        positions[o + 1] = -33.2 + Math.pow(rand(), 1.65) * 92;
        positions[o + 2] = 320 + rand() * 720;
      } else {
        // Mid & far mirror lake reflection corridor
        positions[o] = -920 + rand() * 1840;
        positions[o + 1] = -32 + Math.pow(rand(), 1.3) * 245;
        positions[o + 2] = -540 + rand() * 880;
      }
      rands[o] = rand() * 2 - 1;
      rands[o + 1] = rand() * 2 - 1;
      rands[o + 2] = rand() * 2 - 1;
    }

    geom.setAttribute('a_instancePos', new InstancedBufferAttribute(positions, 3));
    geom.setAttribute('a_instanceRands', new InstancedBufferAttribute(rands, 3));
    geom.instanceCount = count;
    geom.boundingSphere = computeInstancedBoundingSphere(positions, count, 48);

    this.mesh = new Mesh(
      geom,
      new ShaderMaterial({
        vertexShader: PARTICLES_VERT,
        fragmentShader: PARTICLES_FRAG,
        uniforms: {
          u_time: properties.sharedUniforms.u_time,
          u_resolution: properties.sharedUniforms.u_resolution,
          u_scale: { value: browser.isMobile ? 9.0 : 8.2 },
          ...this.sharedUniforms
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: AdditiveBlending
      })
    );
    this.mesh.frustumCulled = true;
    this.mesh.renderOrder = 4;
    this.container.add(this.mesh);
    properties.initCallFuncList.push(this.mesh);
  }

  resize(_width, _height) {}

  update(_dt) {
    if (this.mesh) {
      this.container.visible = this.isVisible && this.sharedUniforms.u_alpha.value > 0.001;
    }
  }
}

const scene3Clouds = new Scene3Clouds();
const scene3Particles = new Scene3Particles();

// ============================================================================
// Scene 3 — Starry Mirror Lake (SC_03_WATER IS_WATER + SC_03_LAND Night Pines)
// ============================================================================
class Scene3 {
  constructor() {
    this.container = new Object3D();
    this.container.visible = false;
    this.activeRatio = 0;
    this.joinRatio = 0;
    this._wasVisible = false;
    this.meshes = [];
    this.skyDome = null;
    this.waterMesh = null;
    this.landMesh = null;
    this.treeMeshes = [];
    this._assets = null;

    this.sharedUniforms = {
      u_skyColor0: { value: new Color('#162a52') },
      u_skyColor1: { value: new Color('#030610') },
      u_fogNear: { value: 1950 },
      u_fogFar: { value: 2950 },
      u_dimRatio: { value: 0 }
    };
  }

  preInit() {
    proceduralAssets.preloadGlb(properties.loader);
    proceduralAssets.enqueue(
      properties.loader,
      'scene3Assets',
      () => proceduralAssets.getScene3Assets(),
      (assets) => {
        this._assets = assets;
      }
    );
    scene3Clouds.preInit();
    scene3Particles.preInit();
  }

  init() {
    const assets = this._assets || proceduralAssets.getScene3Assets();

    // 1. Nocturnal Starry SkyDome (3800m radius covering extended foreground pure-water basin z = +1180)
    this.skyDome = new Mesh(
      new SphereGeometry(3800, browser.isMobile ? 20 : 28, browser.isMobile ? 14 : 18),
      new ShaderMaterial({
        vertexShader: NIGHT_SKY_VERT,
        fragmentShader: NIGHT_SKY_FRAG,
        uniforms: {
          u_time: properties.sharedUniforms.u_time,
          ...this.sharedUniforms
        },
        side: BackSide,
        depthWrite: false,
        depthTest: false
      })
    );
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -1;
    this.container.add(this.skyDome);
    properties.initCallFuncList.push(this.skyDome);

    // 2. SC_03_WATER — Mirror Lake at y = -35 with 3D Simplex UV ripple * v_mask^3 & Fresnel Selective Bloom
    this.waterMesh = new Mesh(
      assets.waterGeometry,
      new ShaderMaterial({
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
        uniforms: {
          u_texture: { value: assets.lakeTexture },
          u_waterNormal: { value: assets.waterNormalTexture },
          u_time: properties.sharedUniforms.u_time,
          ...this.sharedUniforms,
          ...blueNoise.sharedUniforms
        },
        defines: {
          IS_WATER: 1
        }
      })
    );
    this.waterMesh.renderOrder = 1;
    this.meshes.push(this.waterMesh);
    this.container.add(this.waterMesh);
    properties.initCallFuncList.push(this.waterMesh);

    // 3. SC_03_LAND — Moonlit Rocky Shores & Islands
    this.landMesh = new Mesh(
      assets.landGeometry,
      new ShaderMaterial({
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
        uniforms: {
          u_texture: { value: assets.lakeTexture },
          u_time: properties.sharedUniforms.u_time,
          ...this.sharedUniforms
        }
      })
    );
    this.landMesh.renderOrder = 3;
    this.meshes.push(this.landMesh);
    this.container.add(this.landMesh);
    properties.initCallFuncList.push(this.landMesh);
    this.treeMeshes = [];

    // 4. Nocturnal Lakeside Clouds & Bioluminescent Fireflies
    scene3Clouds.init();
    this.container.add(scene3Clouds.container);

    scene3Particles.init();
    this.container.add(scene3Particles.container);
  }

  resize(width, height) {
    scene3Clouds.resize(width, height);
    scene3Particles.resize(width, height);
  }

  preUpdate(_dt) {}

  update(dt) {
    const isVisible = this.activeRatio > 0;
    if (!isVisible) {
      if (this._wasVisible) {
        this._wasVisible = false;
        this.container.visible = false;
        scene3Clouds.isVisible = false;
        scene3Clouds.update(dt);
        scene3Particles.isVisible = false;
        scene3Particles.update(dt);
      }
      return;
    }

    this._wasVisible = true;
    this.container.visible = true;

    scene3Clouds.isVisible = true;
    scene3Clouds.update(dt);

    scene3Particles.isVisible = true;
    scene3Particles.update(dt);
  }
}

export const scene3 = new Scene3();
