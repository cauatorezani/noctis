import {
  Vector3,
  Quaternion,
  Euler,
  Matrix4,
  CatmullRomCurve3
} from 'three';
import { properties } from '../core/properties.js';
import { math, ease, BrownianMotion } from '../core/math.js';
import { input } from '../core/input.js';

const APERTURE = 41.4214;
const VIEW_PIXEL_WIDTH = 2048;
const VIEW_PIXEL_HEIGHT = 1024;
const APY_DESKTOP = (VIEW_PIXEL_HEIGHT * APERTURE) / VIEW_PIXEL_WIDTH;

const VIEW_PIXEL_WIDTH_MOBILE = 1024;
const VIEW_PIXEL_HEIGHT_MOBILE = 2048;
const APY_MOBILE = (VIEW_PIXEL_HEIGHT_MOBILE * APERTURE) / VIEW_PIXEL_WIDTH_MOBILE;

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const WORLD_UP = new Vector3(0, 1, 0);
const LOCAL_Z = new Vector3(0, 0, 1);

const SCENE2_WIDTH = 250;
const SCENE2_HEIGHT = 1500;
const MOBILE_FOCAL_MULTIPLIER = 2.25;
const SCENE2_QUAT = new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, -Math.PI / 2));

const getFov = (focal) => 2 * Math.atan(APY_DESKTOP / 2 / focal) * RAD_TO_DEG;
const getFovMobile = (focal) => 2 * Math.atan(APY_MOBILE / 2 / focal) * RAD_TO_DEG;

const SCENE1_KEYFRAMES = [
  {
    t: 0.0,
    pos: [0, 56, 240],
    lookAt: [0, 96, -680],
    roll: 0,
    focal: 36,
    mobileFocal: 34,
    dist: 740
  },
  {
    t: 0.11,
    pos: [66, 98, 12],
    lookAt: [42, 106, -680],
    roll: -2.4,
    focal: 35,
    mobileFocal: 33,
    dist: 650
  },
  {
    t: 0.23,
    pos: [232, 144, -315],
    lookAt: [256, 52, -930],
    roll: -4.8,
    focal: 34,
    mobileFocal: 31.5,
    dist: 570
  },
  {
    t: 0.35,
    pos: [340, 136, -655],
    lookAt: [188, -28, -1190],
    roll: -3.5,
    focal: 33.5,
    mobileFocal: 31,
    dist: 520
  },
  {
    t: 0.49,
    pos: [176, 114, -1015],
    lookAt: [-138, -48, -1525],
    roll: 4.3,
    focal: 34,
    mobileFocal: 31.5,
    dist: 500
  },
  {
    t: 0.63,
    pos: [-170, 92, -1390],
    lookAt: [-212, -48, -1885],
    roll: 3.1,
    focal: 34.5,
    mobileFocal: 32,
    dist: 485
  },
  {
    t: 0.78,
    pos: [-140, 68, -1795],
    lookAt: [68, -36, -2295],
    roll: -3.3,
    focal: 35,
    mobileFocal: 32.5,
    dist: 485
  },
  {
    t: 0.9,
    pos: [64, 52, -2120],
    lookAt: [182, -22, -2645],
    roll: -1.4,
    focal: 36,
    mobileFocal: 33.5,
    dist: 505
  },
  {
    t: 1.0,
    pos: [168, 42, -2390],
    lookAt: [150, -12, -2950],
    roll: 0,
    focal: 37,
    mobileFocal: 34.5,
    dist: 540
  }
];

const SCENE3_KEYFRAMES = [
  {
    t: 0.0,
    pos: new Vector3(0, 112, 760),
    lookAt: new Vector3(0, -35, 600),
    focal: 33,
    dist: 215
  },
  {
    t: 0.2,
    pos: new Vector3(-10, 82, 550),
    lookAt: new Vector3(-4, -35, 410),
    focal: 32,
    dist: 185
  },
  {
    t: 0.36,
    pos: new Vector3(-16, 36, 330),
    lookAt: new Vector3(2, -26, -180),
    focal: 31,
    dist: 480
  },
  {
    t: 0.54,
    pos: new Vector3(-18, 6, 125),
    lookAt: new Vector3(10, 26, -880),
    focal: 30,
    dist: 940
  },
  {
    t: 0.78,
    pos: new Vector3(16, -11, -195),
    lookAt: new Vector3(-8, 68, -900),
    focal: 29,
    dist: 730
  },
  {
    t: 1.0,
    pos: new Vector3(0, -14, -455),
    lookAt: new Vector3(0, 96, -920),
    focal: 26,
    dist: 485
  }
];

/**
 * Interpolador cubico monotonico C1 (Fritsch-Carlson PCHIP) para mapear `t` arbitrario
 * sem overshoot e garantindo passagem exata pelos nos (xs[k], ys[k]).
 */
function createMonotoneCubicEvaluator(xs, ys) {
  const n = xs.length;
  const dxs = new Array(n - 1);
  const slopes = new Array(n - 1);

  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    dxs[i] = dx;
    slopes[i] = (ys[i + 1] - ys[i]) / dx;
  }

  const tangents = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    const m0 = slopes[i - 1];
    const m1 = slopes[i];
    if (m0 * m1 <= 0) {
      tangents[i] = 0;
    } else {
      const dx0 = dxs[i - 1];
      const dx1 = dxs[i];
      const common = dx0 + dx1;
      tangents[i] =
        (3 * common) / ((common + dx1) / m0 + (common + dx0) / m1);
    }
  }

  for (let i = 0; i < n - 1; i++) {
    const m = slopes[i];
    if (m === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const alpha = tangents[i] / m;
      const beta = tangents[i + 1] / m;
      const hypot = Math.hypot(alpha, beta);
      if (hypot > 3) {
        const tau = 3 / hypot;
        tangents[i] = tau * alpha * m;
        tangents[i + 1] = tau * beta * m;
      }
    }
  }

  return (xRaw) => {
    if (xRaw <= xs[0]) return ys[0];
    if (xRaw >= xs[n - 1]) return ys[n - 1];

    let seg = 0;
    while (seg < n - 2 && xRaw > xs[seg + 1]) {
      seg++;
    }

    const h = dxs[seg];
    const s = (xRaw - xs[seg]) / h;
    const s2 = s * s;
    const s3 = s2 * s;

    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;

    return (
      h00 * ys[seg] +
      h10 * h * tangents[seg] +
      h01 * ys[seg + 1] +
      h11 * h * tangents[seg + 1]
    );
  };
}

function toVector3(v) {
  return Array.isArray(v) ? new Vector3(v[0], v[1], v[2]) : v.clone();
}

/**
 * Gera proceduralmente a trilha completa de camera (position, orient quaternion com roll/banking,
 * focal, mobileFocal, dist) suavizada por CatmullRomCurve3, Matrix4.lookAt e PCHIP C1.
 */
function buildProceduralCameraTrack(keyframes, frameCount) {
  const knotCount = keyframes.length;
  const times = keyframes.map((kf) => kf.t);
  const curveParams = keyframes.map((_, idx) => idx / (knotCount - 1));
  const focals = keyframes.map((kf) => kf.focal);
  const mobileFocals = keyframes.map(
    (kf) => (kf.mobileFocal ?? kf.focal) * MOBILE_FOCAL_MULTIPLIER
  );
  const dists = keyframes.map((kf) => kf.dist);
  const rolls = keyframes.map((kf) => kf.roll ?? 0);

  const evalCurveParam = createMonotoneCubicEvaluator(times, curveParams);
  const evalFocal = createMonotoneCubicEvaluator(times, focals);
  const evalMobileFocal = createMonotoneCubicEvaluator(times, mobileFocals);
  const evalDist = createMonotoneCubicEvaluator(times, dists);
  const evalRoll = createMonotoneCubicEvaluator(times, rolls);

  const posCurve = new CatmullRomCurve3(
    keyframes.map((kf) => toVector3(kf.pos)),
    false,
    'catmullrom',
    0.5
  );
  const targetCurve = new CatmullRomCurve3(
    keyframes.map((kf) => toVector3(kf.lookAt)),
    false,
    'catmullrom',
    0.5
  );

  const positionArray = new Float32Array(frameCount * 3);
  const orientationArray = new Float32Array(frameCount * 4);
  const focalArray = new Float32Array(frameCount);
  const mobileFocalArray = new Float32Array(frameCount);
  const distArray = new Float32Array(frameCount);

  const eye = new Vector3();
  const target = new Vector3();
  const lookMat = new Matrix4();
  const quat = new Quaternion();
  const qRoll = new Quaternion();
  const prevQuat = new Quaternion();

  for (let i = 0; i < frameCount; i++) {
    const ratio = frameCount > 1 ? i / (frameCount - 1) : 0;
    const u = math.clamp(evalCurveParam(ratio), 0, 1);

    posCurve.getPoint(u, eye);
    targetCurve.getPoint(u, target);

    lookMat.lookAt(eye, target, WORLD_UP);
    quat.setFromRotationMatrix(lookMat);

    const rollDeg = evalRoll(ratio);
    if (rollDeg !== 0) {
      qRoll.setFromAxisAngle(LOCAL_Z, rollDeg * DEG_TO_RAD);
      quat.multiply(qRoll);
    }
    quat.normalize();

    if (i > 0 && prevQuat.dot(quat) < 0) {
      quat.set(-quat.x, -quat.y, -quat.z, -quat.w);
    }
    prevQuat.copy(quat);

    const pIdx = i * 3;
    positionArray[pIdx] = eye.x;
    positionArray[pIdx + 1] = eye.y;
    positionArray[pIdx + 2] = eye.z;

    const qIdx = i * 4;
    orientationArray[qIdx] = quat.x;
    orientationArray[qIdx + 1] = quat.y;
    orientationArray[qIdx + 2] = quat.z;
    orientationArray[qIdx + 3] = quat.w;

    focalArray[i] = evalFocal(ratio);
    mobileFocalArray[i] = evalMobileFocal(ratio);
    distArray[i] = evalDist(ratio);
  }

  return {
    cameraAnimationPositionArray: positionArray,
    cameraAnimationOrientationArray: orientationArray,
    cameraAnimationFocalArray: focalArray,
    cameraAnimationMobileFocalArray: mobileFocalArray,
    cameraAnimationDistArray: distArray,
    cameraAnimationCount: frameCount
  };
}

class CameraControls {
  constructor() {
    this.useOrbitControls = false;
    this.scene1AnimationRatio = 0;
    this.scene2AnimationRatio = 0;
    this.scene3AnimationRatio = 0;
    this.bokehFocusDistance = 740;
    this.cameraDistance = 370;

    this.DEFAULT_CAMERA_POSITION = new Vector3(0, 56, 240);
    this.DEFAULT_LOOKAT_POSITION = new Vector3(0, 96, -680);

    this._q1 = new Quaternion();
    this._q2 = new Quaternion();
    this._e = new Euler();
    this._v1 = new Vector3();
    this._v2 = new Vector3();

    // Base-pose cache so stationary scroll skips spline/slerp/atan/projection rebuilds
    this._cachedPos = new Vector3();
    this._cachedQuat = new Quaternion();
    this._cachedFov = 45;
    this._cachedFocusDist = 740;
    this._cachedCamDist = 370;
    this._cachedMode = -1;
    this._cachedRatio = -1;
    this._cachedMobile = null;
    this._cachedStartTime = -1;
    this._cachedVw = -1;
    this._cachedVh = -1;

    this._lastProjFov = -1;
    this._lastProjAspect = -1;
    this._lastProjNear = -1;
    this._lastProjFar = -1;

    this._camera = null;
    this._orbitControls = null;
    this._orbitCamera = null;
    this._brownianMotion = new BrownianMotion();

    this.scene1 = buildProceduralCameraTrack(SCENE1_KEYFRAMES, 720);
    this.scene2 = {};
    this.scene3 = buildProceduralCameraTrack(SCENE3_KEYFRAMES, 480);

    properties.bokehFocusDistance = this.bokehFocusDistance;
  }

  preInit() {
    if (!this.scene1.cameraAnimationCount) {
      this.scene1 = buildProceduralCameraTrack(SCENE1_KEYFRAMES, 720);
    }
    if (!this.scene3.cameraAnimationCount) {
      this.scene3 = buildProceduralCameraTrack(SCENE3_KEYFRAMES, 480);
    }
    if (!this._brownianMotion) {
      this._brownianMotion = new BrownianMotion();
    }

    this._camera = properties.camera;
    if (this._camera) {
      this._camera.position.copy(this.DEFAULT_CAMERA_POSITION);
      this._applyCameraAnimation(this._camera, this.scene1, 0);
      this._camera.updateProjectionMatrix();
      this._lastProjFov = this._camera.fov;
      this._lastProjAspect = this._camera.aspect;
      this._lastProjNear = this._camera.near;
      this._lastProjFar = this._camera.far;
    }

    properties.bokehFocusDistance = this.bokehFocusDistance;
  }

  init() {
    if (!this._camera && properties.camera) {
      this._camera = properties.camera;
    }
  }

  resize() {
    this._cachedMode = -1;
    this._lastProjAspect = -1;
  }

  getScene1PositionZ(ratio = this.scene1AnimationRatio) {
    const track = this.scene1;
    if (
      !track ||
      !track.cameraAnimationCount ||
      !track.cameraAnimationPositionArray
    ) {
      return this.DEFAULT_CAMERA_POSITION.z;
    }

    const maxIndex = track.cameraAnimationCount - 1;
    const clampedRatio = math.clamp(ratio, 0, 1);
    const exactFrame = clampedRatio * maxIndex;
    const idx0 = Math.min(Math.floor(exactFrame), maxIndex);
    const frac = exactFrame - idx0;
    const idx1 = Math.min(idx0 + 1, maxIndex);

    const z0 = track.cameraAnimationPositionArray[idx0 * 3 + 2];
    const z1 = track.cameraAnimationPositionArray[idx1 * 3 + 2];
    return math.mix(z0, z1, frac);
  }

  _applyCameraAnimation(cam, track, ratio) {
    if (!cam || !track || !track.cameraAnimationCount) return;

    const isMobile = properties.isMobileLayout;
    const maxIndex = track.cameraAnimationCount - 1;
    const clampedRatio = math.clamp(ratio, 0, 1);
    const exactFrame = clampedRatio * maxIndex;
    const idx0 = Math.min(Math.floor(exactFrame), maxIndex);
    const frac = exactFrame - idx0;
    const idx1 = Math.min(idx0 + 1, maxIndex);

    this._v1.fromArray(track.cameraAnimationPositionArray, idx0 * 3);
    this._v2.fromArray(track.cameraAnimationPositionArray, idx1 * 3);
    this._v1.lerp(this._v2, frac);
    cam.position.copy(this._v1);

    this._q1.fromArray(track.cameraAnimationOrientationArray, idx0 * 4);
    this._q2.fromArray(track.cameraAnimationOrientationArray, idx1 * 4);
    this._q1.slerp(this._q2, frac);
    cam.quaternion.copy(this._q1);

    const focal0 = isMobile
      ? track.cameraAnimationMobileFocalArray[idx0]
      : track.cameraAnimationFocalArray[idx0];
    const focal1 = isMobile
      ? track.cameraAnimationMobileFocalArray[idx1]
      : track.cameraAnimationFocalArray[idx1];
    const focal = math.mix(focal0, focal1, frac);
    cam.fov = isMobile ? getFovMobile(focal) : getFov(focal);

    const dist0 = track.cameraAnimationDistArray[idx0];
    const dist1 = track.cameraAnimationDistArray[idx1];
    const focusDist = math.mix(dist0, dist1, frac);

    this.bokehFocusDistance = focusDist;
    this.cameraDistance = focusDist * 0.5;
  }

  update(dt) {
    const cam = this._camera || properties.camera;
    if (!cam) return;
    this._camera = cam;

    cam.scale.set(1, 1, 1);

    const isMobile = properties.isMobileLayout;
    let mode = 0;
    let activeRatio = 0;

    if (this.scene3.cameraAnimationCount && this.scene3AnimationRatio > 0) {
      mode = 3;
      activeRatio = this.scene3AnimationRatio;
    } else if (this.scene2AnimationRatio > 0) {
      mode = 2;
      activeRatio = this.scene2AnimationRatio;
    } else if (this.scene1.cameraAnimationCount) {
      mode = 1;
      activeRatio = this.scene1AnimationRatio;
    }

    if (mode === 3) {
      if (
        this._cachedMode !== 3 ||
        this._cachedRatio !== activeRatio ||
        this._cachedMobile !== isMobile
      ) {
        this._applyCameraAnimation(cam, this.scene3, activeRatio);
        this._cachedPos.copy(cam.position);
        this._cachedQuat.copy(cam.quaternion);
        this._cachedFov = cam.fov;
        this._cachedFocusDist = this.bokehFocusDistance;
        this._cachedCamDist = this.cameraDistance;
        this._cachedMode = 3;
        this._cachedRatio = activeRatio;
        this._cachedMobile = isMobile;
      } else {
        cam.position.copy(this._cachedPos);
        cam.quaternion.copy(this._cachedQuat);
        cam.fov = this._cachedFov;
        this.bokehFocusDistance = this._cachedFocusDist;
        this.cameraDistance = this._cachedCamDist;
      }
    } else if (mode === 2) {
      const vw = Math.max(1, properties.viewportWidth);
      const vh = Math.max(1, properties.viewportHeight);
      if (
        this._cachedMode !== 2 ||
        this._cachedRatio !== activeRatio ||
        this._cachedVw !== vw ||
        this._cachedVh !== vh
      ) {
        this.cameraDistance = 300;
        const r = 150;
        const span = (SCENE2_WIDTH * vh) / vw;
        const travelLength = SCENE2_HEIGHT - span * 2;

        cam.fov = Math.atan(span / 2 / r) * RAD_TO_DEG * 2;
        cam.position.set(
          math.fit(activeRatio, 0, 1, travelLength / 2, -travelLength / 2),
          r,
          0
        );
        cam.quaternion.copy(SCENE2_QUAT);
        this.bokehFocusDistance = r;

        this._cachedPos.copy(cam.position);
        this._cachedQuat.copy(cam.quaternion);
        this._cachedFov = cam.fov;
        this._cachedFocusDist = this.bokehFocusDistance;
        this._cachedCamDist = this.cameraDistance;
        this._cachedMode = 2;
        this._cachedRatio = activeRatio;
        this._cachedVw = vw;
        this._cachedVh = vh;
      } else {
        cam.position.copy(this._cachedPos);
        cam.quaternion.copy(this._cachedQuat);
        cam.fov = this._cachedFov;
        this.bokehFocusDistance = this._cachedFocusDist;
        this.cameraDistance = this._cachedCamDist;
      }
    } else if (mode === 1) {
      // Once properties.startTime >= 2.0, intro zoom/FOV ease is identically 0
      const startKey = properties.startTime >= 2.0 ? 2.0 : properties.startTime;
      if (
        this._cachedMode !== 1 ||
        this._cachedRatio !== activeRatio ||
        this._cachedMobile !== isMobile ||
        this._cachedStartTime !== startKey
      ) {
        this._applyCameraAnimation(cam, this.scene1, activeRatio);
        if (startKey < 2.0) {
          cam.fov += math.fit(startKey, 0.2, 2.0, 5, 0, ease.cubicOut);
          cam.translateZ(
            math.fit(startKey, 0.2, 2.0, -200, 0, ease.cubicOut)
          );
        }
        this._cachedPos.copy(cam.position);
        this._cachedQuat.copy(cam.quaternion);
        this._cachedFov = cam.fov;
        this._cachedFocusDist = this.bokehFocusDistance;
        this._cachedCamDist = this.cameraDistance;
        this._cachedMode = 1;
        this._cachedRatio = activeRatio;
        this._cachedMobile = isMobile;
        this._cachedStartTime = startKey;
      } else {
        cam.position.copy(this._cachedPos);
        cam.quaternion.copy(this._cachedQuat);
        cam.fov = this._cachedFov;
        this.bokehFocusDistance = this._cachedFocusDist;
        this.cameraDistance = this._cachedCamDist;
      }
    } else {
      cam.position.set(0, 0, 0);
      cam.quaternion.identity();
      this.cameraDistance = 1;
    }

    if (
      cam.fov !== this._lastProjFov ||
      cam.aspect !== this._lastProjAspect ||
      cam.near !== this._lastProjNear ||
      cam.far !== this._lastProjFar
    ) {
      cam.updateProjectionMatrix();
      this._lastProjFov = cam.fov;
      this._lastProjAspect = cam.aspect;
      this._lastProjNear = cam.near;
      this._lastProjFar = cam.far;
    }

    cam.translateZ(-this.cameraDistance);

    const targetLookX =
      math.clamp(input.mouseXY.y, -1, 1) * properties.cameraLookStrength;
    const targetLookY =
      math.clamp(-input.mouseXY.x, -1, 1) * properties.cameraLookStrength;

    properties.cameraLookX +=
      (targetLookX - properties.cameraLookX) * properties.cameraLookEaseDamp;
    properties.cameraLookY +=
      (targetLookY - properties.cameraLookY) * properties.cameraLookEaseDamp;

    this._e.set(properties.cameraLookX, properties.cameraLookY, 0);
    this._q1.setFromEuler(this._e);
    cam.quaternion.multiply(this._q1);
    cam.translateZ(this.cameraDistance);

    const hasShake =
      properties.cameraShakePositionStrength !== 0 ||
      properties.cameraShakeRotationStrength !== 0;

    if (hasShake) {
      cam.matrix.compose(cam.position, cam.quaternion, cam.scale);

      this._brownianMotion.positionAmplitude = properties.cameraShakePositionStrength;
      this._brownianMotion.positionFrequency = properties.cameraShakePositionSpeed;
      this._brownianMotion.rotationAmplitude = properties.cameraShakeRotationStrength;
      this._brownianMotion.rotationFrequency = properties.cameraShakeRotationSpeed;
      this._brownianMotion.update(dt);

      const shakeMatrix =
        this._brownianMotion.matrix || this._brownianMotion._matrix;
      if (shakeMatrix) {
        cam.matrix.multiply(shakeMatrix);
      }

      cam.matrix.decompose(cam.position, cam.quaternion, cam.scale);
    }

    if (properties.cameraDirection) {
      cam.getWorldDirection(properties.cameraDirection);
    }

    properties.cameraDistance = this.cameraDistance;
    properties.bokehFocusDistance = this.bokehFocusDistance;
    properties.scene1AnimationRatio = this.scene1AnimationRatio;
    properties.scene2AnimationRatio = this.scene2AnimationRatio;
    properties.scene3AnimationRatio = this.scene3AnimationRatio;
  }
}

const cameraControls = new CameraControls();

export { cameraControls, getFov, getFovMobile };
