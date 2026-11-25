import { Vector2, Object3D } from 'three';
import { settings } from '../core/settings.js';
import { properties } from '../core/properties.js';
import { math, ease } from '../core/math.js';
import { scrollManager } from '../scroll/scrollManager.js';
import { cameraControls } from '../scroll/cameraControls.js';
import { SplitType, TextBlurAnimation } from '../scroll/textAnimations.js';
import {
  drawEverbladeLogo,
  drawEvernetLogo,
  drawRelayersLogo,
  drawTransitionDiamond
} from '../ui/canvasDrawers.js';
import { scene1, scene1Title } from '../webgl/scene1.js';
import { scene2 } from '../webgl/scene2.js';
import { scene3 } from '../webgl/scene3.js';
import { postprocessing } from '../webgl/postprocessing.js';
import { proceduralAssets } from '../webgl/proceduralAssets.js';

const MAX_CANVAS_2D_DPR = 1.5;

function getCanvas2DDpr() {
  return Math.min(MAX_CANVAS_2D_DPR, settings.DPR || 1);
}

function bindInternalAnchorScroll(anchorEl) {
  if (!anchorEl || anchorEl.__hasVirtualScrollBound) return;
  const href = anchorEl.getAttribute('href') || '';
  if (href.startsWith('#') && href.length > 1) {
    anchorEl.__hasVirtualScrollBound = true;
    const targetId = href.slice(1);
    anchorEl.addEventListener('click', (event) => {
      const targetEl = document.getElementById(targetId);
      if (targetEl) {
        event.preventDefault();
        scrollManager.scrollTo(targetEl, 0);
      }
    });
  }
}

class Section {
  constructor() {
    this.domParent = null;
    this.domContainer = null;
    this.domContent = null;
    this._isContentVisible = null;
    this._lastPinScreenY = NaN;
  }

  preInit(id, domParent) {
    this.domParent = domParent || document;
    this.domContainer =
      (this.domParent &&
        typeof this.domParent.querySelector === 'function' &&
        this.domParent.querySelector(`#${id}`)) ||
      document.getElementById(id);
    this.domContent = this.domContainer
      ? this.domContainer.querySelector('.section__content')
      : null;
    this._isContentVisible = null;
    this._lastPinScreenY = NaN;
  }

  _syncContentPin(isVisible, screenY) {
    if (!this.domContent) return;
    if (isVisible !== this._isContentVisible) {
      this._isContentVisible = isVisible;
      this.domContent.style.visibility = isVisible ? 'visible' : 'hidden';
      this.domContent.classList.toggle('is-section-visible', isVisible);
    }
    if (isVisible && screenY !== this._lastPinScreenY) {
      this._lastPinScreenY = screenY;
      this.domContent.style.transform = `translateY(${-screenY}px)`;
    }
  }

  init() {}

  resize() {}

  update() {}
}

class Page {
  constructor() {
    this.domContainer = null;
    this.route = null;
    this.preUfxContainer = new Object3D();
    this.postUfxContainer = new Object3D();
    this.isActive = true;
    this.hasInitialized = false;
    this.pageOpacity = 1;
  }

  preInit() {}

  preInitContent() {}

  init() {
    this.hasInitialized = true;
  }

  initContent() {}

  preShow() {}

  show(_prevRoute, _currRoute, onComplete) {
    this.isActive = true;
    this.pageOpacity = 1;
    if (this.domContainer && this.domContainer.style) {
      this.domContainer.style.opacity = '1';
    }
    if (typeof onComplete === 'function') {
      onComplete();
    }
  }

  hide(_prevRoute, _currRoute, onComplete) {
    this.isActive = false;
    this.pageOpacity = 0;
    if (this.domContainer && this.domContainer.style) {
      this.domContainer.style.opacity = '0';
    }
    if (typeof onComplete === 'function') {
      onComplete();
    }
  }

  onHideComplete() {}

  resize() {}

  update() {}
}

class HomeEverblade extends Section {
  static id = 'home-everblade';

  constructor() {
    super();
    this.id = HomeEverblade.id;
    this._needsUpdate = false;
    this.animationsRatio = -1;
    this.canvasAnimationsRatio = -1;
    this.canvasSize = new Vector2();
    this.canvasSizeDpr = new Vector2();
    this._titleHeight = 72;
    this._wrapperHeight = 120;
    this._leftWidth = 140;
    this._rightWidth = 150;
    this._staticTransformsApplied = false;
    this._lastWordOpacity = -1;
    this._lastLeftX = NaN;
    this._lastRightX = NaN;
    this._lastSubtitleReveal = -1;
    this._lastBgOpacity = -1;
    this._lastGlassOff = null;
    this._canvasCleared = false;
  }

  preInit(domParent) {
    super.preInit(HomeEverblade.id, domParent);
    if (!this.domContainer) return;

    this.domTitleWrapper = this.domContainer.querySelector('.title-wrapper');
    this.domTitle = this.domContainer.querySelector('.title');
    this.domTitleLeft = this.domTitle.querySelector('.title > span:nth-child(1)');
    this.domTitleLeftChild = this.domTitleLeft.querySelector('span');
    this.domTitleRight = this.domTitle.querySelector('.title > span:nth-child(2)');
    this.domTitleRightChild = this.domTitleRight.querySelector('span');
    this.domDescription = this.domContainer.querySelector('.description');
    this.domSubtitle = this.domContainer.querySelector('.subtitle');
    this.domLogoBg = this.domContainer.querySelector('#home-everblade__logo');
    if (this.domLogoBg) {
      this.domLogoBg.classList.add('is-glass-off');
      this._lastGlassOff = true;
    }

    this.domSubtitleSpans = Array.from(this.domSubtitle.querySelectorAll('span'));
    this.domSubtitleSpans.forEach((span) => {
      span._animation = new TextBlurAnimation(span);
    });

    this.canvas = document.getElementById('home-everblade__logo-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.animationsRatio = -1;
    this.canvasAnimationsRatio = -1;
  }

  init() {}

  resize() {
    if (!this.domContainer) return;

    this.domDescription.style.removeProperty('opacity');
    this.domDescription.style.removeProperty('transform');
    this.domTitle.style.removeProperty('transform');
    this.domSubtitle.style.removeProperty('transform');
    this.domTitleLeft.style.removeProperty('transform');
    this.domTitleRight.style.removeProperty('transform');
    this.domTitleLeftChild.style.removeProperty('transform');
    this.domTitleLeftChild.style.removeProperty('opacity');
    this.domTitleRightChild.style.removeProperty('transform');
    this.domTitleRightChild.style.removeProperty('opacity');

    this._leftWidth = this.domTitleLeftChild
      ? this.domTitleLeftChild.offsetWidth || 140
      : 140;
    this._rightWidth = this.domTitleRightChild
      ? this.domTitleRightChild.offsetWidth || 150
      : 150;

    const unscaledW = Math.max(
      this.domSubtitle.offsetWidth || 0,
      this.domSubtitle.scrollWidth || 0,
      140
    );
    const unscaledH = Math.max(
      this.domSubtitle.offsetHeight || 0,
      this.domSubtitle.scrollHeight || 0,
      32
    );
    this.domSubtitle._width = unscaledW;
    this.domSubtitle._height = unscaledH;

    if (this.canvas) {
      const dpr = getCanvas2DDpr();
      const canvasRect = this.canvas.getBoundingClientRect();
      this.canvasSize.set(canvasRect.width, canvasRect.height);
      this.canvasSizeDpr.copy(this.canvasSize).multiplyScalar(dpr);
      this.canvas.width = Math.max(1, Math.round(this.canvasSizeDpr.x));
      this.canvas.height = Math.max(1, Math.round(this.canvasSizeDpr.y));
    }

    this._titleHeight = Math.max(this.domTitle.offsetHeight || 0, 64);
    this._wrapperHeight = this.domTitleWrapper
      ? Math.max(this.domTitleWrapper.offsetHeight || 0, this._titleHeight)
      : this._titleHeight;

    this.domDescription._splitted = new SplitType(this.domDescription, {
      types: 'lines'
    });

    const lines = this.domDescription._splitted.lines;
    const lineCount = Math.max(1, lines.length);

    const showStart = 0.2;
    const showEnd = 0.26;
    const showStep = (showEnd - showStart) / lineCount;

    const hideStart = 0.74;
    const hideEnd = 0.8;
    const hideStep = (hideEnd - hideStart) / lineCount;

    lines.forEach((line, idx) => {
      line._animation = new TextBlurAnimation(line);
      line._updateAnimation = (ratio) => {
        const showVal = math.fit(
          ratio,
          showStart + idx * showStep,
          showEnd + idx * showStep,
          0,
          1
        );
        const hideVal = math.fit(
          ratio,
          hideStart + idx * hideStep,
          hideEnd + idx * hideStep,
          0,
          1
        );
        line._animation.update(showVal * (1 - hideVal));
      };
    });

    this._staticTransformsApplied = false;
    this._lastWordOpacity = -1;
    this._lastLeftX = NaN;
    this._lastRightX = NaN;
    this._lastSubtitleReveal = -1;
    this._lastBgOpacity = -1;
    this._canvasCleared = false;
    this._lastPinScreenY = NaN;
    this._needsUpdate = true;
  }

  update() {
    if (!this.domContainer || !this.domContent) return;

    const range = scrollManager.getDomRange(this.domContainer);
    const { screenY, showScreenOffset, viewSize } = range;

    const ratio = math.fit(showScreenOffset, 0, viewSize, 0, 1);
    const isVisible = ratio > 0 && ratio < 1;

    this._syncContentPin(isVisible, screenY);

    // Ratios 3D da Cena 1 sincronizados 1:1 com a posicao Z da camera
    const camZ = cameraControls.getScene1PositionZ(
      cameraControls.scene1AnimationRatio
    );
    const wakeIn = ease.cubicOut(math.fit(showScreenOffset, -0.05, 0.85, 0, 1));
    const leadDist =
      math.mix(45, 345, wakeIn) + math.fit(ratio, 0.55, 1.0, 0, 95);
    const camLeadU = proceduralAssets.sampleRavineProgressByZ(camZ - leadDist);

    scene1.crackRatio = camLeadU * wakeIn;
    scene1.trailRatio = camLeadU * wakeIn;

    const valleyLift = math.mix(0.84, 0.24, math.fit(ratio, 0.78, 0.92, 0, 1));
    scene1.dimRatio =
      math.fit(showScreenOffset, 0.15, 0.65, 0, 1) *
      valleyLift *
      math.fit(showScreenOffset, viewSize - 0.85, viewSize - 0.08, 1, 0);
    scene1.trailActiveRatio =
      wakeIn *
      math.fit(
        showScreenOffset,
        viewSize - 0.85,
        viewSize - 0.08,
        1,
        0,
        ease.quadIn
      );

    if (this.animationsRatio === ratio && !this._needsUpdate) return;
    this.animationsRatio = ratio;

    const subtitleReveal =
      math.fit(ratio, 0.21, 0.27, 0, 1) * math.fit(ratio, 0.74, 0.79, 1, 0);

    if (subtitleReveal !== this._lastSubtitleReveal || this._needsUpdate) {
      this._lastSubtitleReveal = subtitleReveal;
      for (let i = 0; i < this.domSubtitleSpans.length; i++) {
        this.domSubtitleSpans[i]._animation.update(subtitleReveal);
      }
      this.domSubtitle.style.transform = `translate(-50%, -50%) scale(${0.9 + 0.1 * subtitleReveal})`;
    }

    if (this.domDescription._splitted && this.domDescription._splitted.lines) {
      const lines = this.domDescription._splitted.lines;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line._updateAnimation) line._updateAnimation(ratio);
      }
    }

    const isMob = properties.isMobileLayout;
    const mirrorGap = Math.round(
      math.clamp(properties.viewportWidth * 0.016, 12, 26)
    );
    const diamondOffset = Math.max(
      isMob ? 94 : 132,
      this.canvasSize.x * 0.5 + (isMob ? 12 : 22)
    );
    const swallowLeft = this._leftWidth + 24;
    const swallowRight = this._rightWidth + 24;

    let leftX = swallowLeft;
    let rightX = -swallowRight;
    let wordOpacity = 0;

    if (ratio <= 0.11) {
      leftX = swallowLeft;
      rightX = -swallowRight;
      wordOpacity = 0;
    } else if (ratio < 0.16) {
      const t = ease.cubicOut(math.fit(ratio, 0.11, 0.16, 0, 1));
      leftX = math.mix(swallowLeft, -mirrorGap, t);
      rightX = math.mix(-swallowRight, mirrorGap, t);
      wordOpacity = 1;
    } else if (ratio < 0.23) {
      const t = ease.cubicInOut(math.fit(ratio, 0.16, 0.23, 0, 1));
      leftX = math.mix(-mirrorGap, -diamondOffset, t);
      rightX = math.mix(mirrorGap, diamondOffset, t);
      wordOpacity = 1;
    } else if (ratio < 0.78) {
      leftX = -diamondOffset;
      rightX = diamondOffset;
      wordOpacity = 1;
    } else if (ratio < 0.855) {
      const t = ease.cubicInOut(math.fit(ratio, 0.78, 0.855, 0, 1));
      leftX = math.mix(-diamondOffset, -mirrorGap, t);
      rightX = math.mix(diamondOffset, mirrorGap, t);
      wordOpacity = 1;
    } else if (ratio <= 0.935) {
      const t = ease.cubicInOut(math.fit(ratio, 0.855, 0.935, 0, 1));
      leftX = math.mix(-mirrorGap, swallowLeft, t);
      rightX = math.mix(mirrorGap, -swallowRight, t);
      wordOpacity = 1;
    } else {
      leftX = swallowLeft;
      rightX = -swallowRight;
      wordOpacity = 0;
    }

    if (!this._staticTransformsApplied) {
      this._staticTransformsApplied = true;
      this.domTitle.style.transform = 'none';
      this.domTitleLeft.style.transform = 'none';
      this.domTitleRight.style.transform = 'none';
      this.domDescription.style.transform = 'translate3d(0, 0, 0)';
    }

    if (wordOpacity !== this._lastWordOpacity) {
      this._lastWordOpacity = wordOpacity;
      const opStr = wordOpacity === 1 ? '1' : '0';
      this.domTitleLeftChild.style.opacity = opStr;
      this.domTitleRightChild.style.opacity = opStr;
    }

    if (leftX !== this._lastLeftX) {
      this._lastLeftX = leftX;
      this.domTitleLeftChild.style.transform = `translate3d(${leftX}px, 0, 0)`;
    }

    if (rightX !== this._lastRightX) {
      this._lastRightX = rightX;
      this.domTitleRightChild.style.transform = `translate3d(${rightX}px, 0, 0)`;
    }

    this.drawCanvasLogo(ratio, this._needsUpdate);
    this._needsUpdate = false;
  }

  drawCanvasLogo(ratio, force = false) {
    if (this.canvasAnimationsRatio === ratio && !force) return;
    this.canvasAnimationsRatio = ratio;

    if (ratio < 0.09 || ratio > 0.97) {
      if (this.ctx && this.canvas && (!this._canvasCleared || force)) {
        this._canvasCleared = true;
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
      if (this.domLogoBg) {
        if (this._lastBgOpacity !== 0 || force) {
          this._lastBgOpacity = 0;
          this.domLogoBg.style.setProperty('--opacity', '0');
        }
        if (this._lastGlassOff !== true) {
          this._lastGlassOff = true;
          this.domLogoBg.classList.add('is-glass-off');
        }
      }
      return;
    }

    this._canvasCleared = false;

    let logoRatio = 0.55;
    if (ratio < 0.13) {
      logoRatio = math.fit(ratio, 0.09, 0.13, 0.0, 0.16);
    } else if (ratio < 0.23) {
      logoRatio = math.fit(ratio, 0.13, 0.23, 0.16, 0.44);
    } else if (ratio < 0.78) {
      logoRatio = math.fit(ratio, 0.23, 0.78, 0.44, 0.66);
    } else if (ratio < 0.855) {
      logoRatio = math.fit(ratio, 0.78, 0.855, 0.66, 0.84);
    } else if (ratio < 0.935) {
      logoRatio = math.fit(ratio, 0.855, 0.935, 0.84, 0.94);
    } else {
      logoRatio = math.fit(ratio, 0.935, 0.97, 0.94, 1.0);
    }

    if (this.ctx && this.canvasSize.x > 0 && this.canvasSize.y > 0) {
      drawEverbladeLogo(
        this.ctx,
        this.canvasSize.x,
        this.canvasSize.y,
        getCanvas2DDpr(),
        logoRatio,
        properties.isMobileLayout
      );
    }

    if (this.domLogoBg) {
      const bgOpacity =
        math.fit(ratio, 0.2, 0.24, 0, 1) *
        math.fit(ratio, 0.76, 0.795, 1, 0);
      const isGlassOff = bgOpacity <= 0.002;
      if (isGlassOff !== this._lastGlassOff) {
        this._lastGlassOff = isGlassOff;
        this.domLogoBg.classList.toggle('is-glass-off', isGlassOff);
      }
      if (bgOpacity !== this._lastBgOpacity || force) {
        this._lastBgOpacity = bgOpacity;
        this.domLogoBg.style.setProperty(
          '--opacity',
          bgOpacity <= 0.002 ? '0' : bgOpacity >= 0.998 ? '1' : String(bgOpacity)
        );
      }
    }
  }
}

const homeEverbladeSection = new HomeEverblade();

class HomeHero extends Section {
  constructor() {
    super();
    this.id = 'home-hero';
    this.hasResized = false;
    this._domTitle = null;
    this.domSubtitleCTA = null;
    this.domKicker = null;
    this.domScrollCue = null;
    this._scene1RangePair = [null, null];
    this._lastKickerY = NaN;
    this._lastCueAlpha = -1;
    this._lastCueShiftY = NaN;
    this._lastCueVisible = null;
    this._childrenSettledHidden = false;
  }

  preInit(domParent) {
    super.preInit(this.id, domParent);
    if (!this.domContainer) return;

    this.domSubtitleCTA = this.domContainer.querySelector('.subtitle');
    if (this.domSubtitleCTA) {
      this.domSubtitleCTA._animation = new TextBlurAnimation(this.domSubtitleCTA);
    }

    this.domKicker = this.domContainer.querySelector('.kicker');
    if (this.domKicker) {
      this.domKicker._animation = new TextBlurAnimation(this.domKicker);
    }

    this.domScrollCue = this.domContainer.querySelector('.scroll-cue');
    this._domTitle = this.domContainer.querySelector('.title');
  }

  init() {}

  resize() {
    this.hasResized = true;
  }

  update() {
    if (!this.domContainer || !this.domContent) return;

    const range = scrollManager.getDomRange(this.domContainer);
    const { screenY, showScreenOffset, viewSize } = range;

    const heroScrollRatio = math.fit(showScreenOffset, 1, viewSize, 0, 1);
    const fadeOutEnd = 1 - math.fit(showScreenOffset, viewSize - 0.5, viewSize, 0, 1);
    const isVisible = heroScrollRatio < 1;

    this._syncContentPin(isVisible, screenY);

    if (isVisible || !this._childrenSettledHidden) {
      if (this.domKicker && this.domKicker._animation) {
        const introKicker = math.fit(
          properties.startTime,
          1.75,
          2.75,
          0,
          1,
          ease.cubicOut
        );
        const kickerRatio = fadeOutEnd * introKicker;
        this.domKicker._animation.update(kickerRatio);
        const kickerY = math.mix(-100, 0, introKicker);
        if (kickerY !== this._lastKickerY) {
          this._lastKickerY = kickerY;
          this.domKicker.style.transform = `translate3d(-50%, ${kickerY}%, 0)`;
        }
      }

      if (this.domSubtitleCTA && this.domSubtitleCTA._animation) {
        const subtitleRatio =
          math.fit(heroScrollRatio, 0, 0.25, 1, 0) *
          math.fit(properties.startTime, 2.0, 2.5, 0, 1);
        this.domSubtitleCTA._animation.update(subtitleRatio);
      }

      if (this.domScrollCue) {
        const cueIntro = math.fit(properties.startTime, 2.0, 2.8, 0, 1, ease.cubicOut);
        const cueScrollFade = math.fit(heroScrollRatio, 0, 0.16, 1, 0);
        const rawAlpha = cueIntro * cueScrollFade;
        const cueAlpha = rawAlpha <= 0.002 ? 0 : rawAlpha >= 0.998 ? 1 : rawAlpha;
        const isCueVisible = cueAlpha > 0;
        if (isCueVisible !== this._lastCueVisible) {
          this._lastCueVisible = isCueVisible;
          this.domScrollCue.style.visibility = isCueVisible ? 'visible' : 'hidden';
        }
        if (cueAlpha !== this._lastCueAlpha) {
          this._lastCueAlpha = cueAlpha;
          this.domScrollCue.style.opacity =
            cueAlpha === 0 ? '0' : cueAlpha === 1 ? '1' : String(cueAlpha);
        }
        if (isCueVisible) {
          const cueShiftY = (1 - cueIntro) * 14 + (1 - cueScrollFade) * 10;
          if (Math.abs(cueShiftY - this._lastCueShiftY) > 0.01) {
            this._lastCueShiftY = cueShiftY;
            this.domScrollCue.style.transform = `translate3d(-50%, ${cueShiftY}px, 0)`;
          }
        }
      }

      this._childrenSettledHidden = !isVisible;
    }

    if (homeEverbladeSection.domContainer) {
      this._scene1RangePair[0] = this.domContainer;
      this._scene1RangePair[1] = homeEverbladeSection.domContainer;
      const scene1Range = scrollManager.getDomRange(this._scene1RangePair);
      const s1Ratio = math.fit(
        scene1Range.showScreenOffset,
        1,
        scene1Range.viewSize,
        0,
        1
      );
      scene1.activeRatio = s1Ratio;
      cameraControls.scene1AnimationRatio = s1Ratio;
    }

    properties.cameraLookStrength = 0.01;

    if (this.hasResized && this._domTitle) {
      this.hasResized = false;
      if (this._lastPinScreenY !== screenY) {
        this._lastPinScreenY = screenY;
        this.domContent.style.transform = `translateY(${-screenY}px)`;
      }
      const rect = this._domTitle.getBoundingClientRect();
      const vw = Math.max(1, properties.viewportWidth);
      const vh = Math.max(1, properties.viewportHeight);
      // Compensa `screenY` atual para que o calculo NDC seja invariante a posicao de scroll durante um resize
      const unshiftedTop = rect.top - screenY;
      scene1Title.x = ((rect.left + rect.width * 0.5) / vw) * 2 - 1;
      scene1Title.y = 1 - ((unshiftedTop + rect.height * 0.5) / vh) * 2;
      scene1Title.width = (rect.width / vw) * 2;
      scene1Title.height = (rect.height / vh) * 2;
    }
  }
}

const homeHero = new HomeHero();

class HomeEveryone extends Section {
  static id = 'home-everyone';

  constructor() {
    super();
    this.id = HomeEveryone.id;
    this.animationsRatio = -1;
    this._kickerBottom = 120;
    this._actRatios = [0, 0, 0];
  }

  preInit(domParent) {
    super.preInit(HomeEveryone.id, domParent);
    if (!this.domContainer) return;

    this.plsDomContainer = this.domContainer.querySelector('#home-everyone__lps');
    this.borrowersDomContainer = this.domContainer.querySelector(
      '#home-everyone__borrowers'
    );
    this.tradersDomContainer = this.domContainer.querySelector(
      '#home-everyone__traders'
    );

    this.items = [
      this.plsDomContainer,
      this.borrowersDomContainer,
      this.tradersDomContainer
    ].filter(Boolean);

    this.items.forEach((item) => {
      item._iconWrapper = item.querySelector('.icon-wrapper');
      item._titleWrapper = item.querySelector('.title-wrapper');
      item._title = item.querySelector('.title');
      item._subtitle = item.querySelector('.subtitle');
      item._lastVisible = null;
      item._lastOpacity = -1;
      item._lastTransformY = NaN;
      item._lastIconEased = -1;
      item._lastGlassOff = true;
      item._lastTitleVal = -1;
      item._lastSubVal = -1;
      item._settledHidden = false;
      if (item._iconWrapper) {
        item._iconWrapper.classList.add('is-glass-off');
      }
    });

    this.domKicker = this.domContainer.querySelector('.kicker');
    this.domKicker._splitted = Array.from(this.domKicker.querySelectorAll('span'));
    this.domKicker._splitted.forEach((span) => {
      span._animation = new TextBlurAnimation(span);
    });

    this.animationsRatio = -1;
    this._lastEnvelope = -1;
  }

  init() {}

  resize() {
    if (!this.domContainer) return;

    if (this.domKicker) {
      this._kickerBottom =
        this.domKicker.offsetTop + Math.max(20, this.domKicker.offsetHeight || 24);
    }

    this.items.forEach((item) => {
      item.style.removeProperty('transform');
      item.style.removeProperty('opacity');
      item._lastVisible = null;
      item._lastOpacity = -1;
      item._lastTransformY = NaN;
      item._lastIconEased = -1;
      item._lastTitleVal = -1;
      item._lastSubVal = -1;
      item._settledHidden = false;

      item._titleArray = new SplitType(item._title, {}).chars;

      // Embaralhamento Fisher-Yates para revelacao cintilante organica dos caracteres
      for (let c = item._titleArray.length - 1; c > 0; c--) {
        const swapIdx = Math.floor(Math.random() * (c + 1));
        const tmp = item._titleArray[c];
        item._titleArray[c] = item._titleArray[swapIdx];
        item._titleArray[swapIdx] = tmp;
      }

      const charOverlap = 0.95;
      const charCount = Math.max(1, item._titleArray.length);
      const charWin = 1 / (1 + (charCount - 1) * (1 - charOverlap));
      const charStep = charWin * (1 - charOverlap);

      for (let c = 0; c < item._titleArray.length; c++) {
        const ch = item._titleArray[c];
        ch._animation = new TextBlurAnimation(ch);
        ch._updateAnimation = (val) => {
          const r = math.fit(val, c * charStep, c * charStep + charWin, 0, 1);
          ch._animation.update(r);
        };
      }

      item._subtitleSplitted = new SplitType(item._subtitle, { types: 'lines' });
      const lines = item._subtitleSplitted.lines;
      const lineOverlap = 0.75;
      const lineCount = Math.max(1, lines.length);
      const lineWin = 1 / (1 + (lineCount - 1) * (1 - lineOverlap));
      const lineStep = lineWin * (1 - lineOverlap);

      lines.forEach((line, idx) => {
        line._animation = new TextBlurAnimation(line);
        line._updateAnimation = (val) => {
          const r = math.fit(val, idx * lineStep, idx * lineStep + lineWin, 0, 1);
          line._animation.update(r);
        };
      });

      item._height = Math.max(180, item.offsetHeight || 220);
    });

    this._lastPinScreenY = NaN;
    this._lastEnvelope = -1;
    this.update(0, true);
  }

  update(_dt, force = false) {
    if (!this.domContainer || !this.domContent) return;

    const range = scrollManager.getDomRange(this.domContainer);
    const { showScreenOffset, viewSize, screenY } = range;

    // Inicia apos HomeEvernet encerrar 100% (Evernet fecha em 1.25; -0.35 equivale a 1.40)
    const progress = math.fit(showScreenOffset, -0.35, viewSize, 0, 1);
    const enterEnvelope = math.fit(progress, 0, 0.1, 0, 1);
    const exitEnvelope = 1 - math.fit(progress, 0.9, 0.98, 0, 1);
    const envelope = enterEnvelope * exitEnvelope;
    const isVisible = envelope > 0;

    this._syncContentPin(isVisible, screenY);

    // Curvas continuas para os 3 trilhos luminosos 3D do canion (Cena 2)
    const trail0 = envelope * math.fit(progress, 0.2, 0.34, 1, 0);
    const trail1 =
      envelope *
      math.fit(progress, 0.32, 0.46, 0, 1) *
      math.fit(progress, 0.54, 0.68, 1, 0);
    const trail2 = envelope * math.fit(progress, 0.66, 0.8, 0, 1);

    if (scene2.trails && scene2.trails.length >= 3) {
      scene2.trails[0].activeRatio = trail0;
      scene2.trails[1].activeRatio = trail1;
      scene2.trails[2].activeRatio = trail2;
    }

    if (this.animationsRatio === progress && !force) return;
    this.animationsRatio = progress;

    // Janelas DOM estritamente disjuntas com deadbands limpas (0.31..0.35 e 0.63..0.67)
    const act0 =
      envelope *
      math.fit(progress, 0.02, 0.12, 0, 1) *
      math.fit(progress, 0.23, 0.31, 1, 0);
    const act1 =
      envelope *
      math.fit(progress, 0.35, 0.45, 0, 1) *
      math.fit(progress, 0.55, 0.63, 1, 0);
    const act2 =
      envelope *
      math.fit(progress, 0.67, 0.77, 0, 1) *
      math.fit(progress, 0.87, 0.96, 1, 0);

    this._actRatios[0] = act0;
    this._actRatios[1] = act1;
    this._actRatios[2] = act2;
    const vh = Math.max(360, properties.viewportHeight);

    for (let idx = 0; idx < this.items.length; idx++) {
      const item = this.items[idx];
      const act = this._actRatios[idx] || 0;
      const isActVisible = act > 0.001;

      if (!isActVisible && item._settledHidden && !force) {
        continue;
      }

      if (isActVisible !== item._lastVisible || force) {
        item._lastVisible = isActVisible;
        item.style.visibility = isActVisible ? 'visible' : 'hidden';
      }

      const cardOpacity = math.fit(act, 0, 0.22, 0, 1);
      if (cardOpacity !== item._lastOpacity || force) {
        item._lastOpacity = cardOpacity;
        item.style.opacity =
          cardOpacity <= 0 ? '0' : cardOpacity >= 1 ? '1' : String(cardOpacity);
      }

      if (isActVisible || force) {
        const naturalTop = vh * 0.5 - (item._height || 220) * 0.5;
        const kickerClearance = Math.max(12, this._kickerBottom + 24 - naturalTop);
        const floatY = (1 - ease.cubicOut(math.fit(act, 0, 0.45, 0, 1))) * 18;
        const offsetY = kickerClearance + floatY;
        if (Math.abs(offsetY - item._lastTransformY) > 0.02 || force) {
          item._lastTransformY = offsetY;
          item.style.transform = `translate(-50%, calc(-50% + ${offsetY}px))`;
        }
      }

      const iconEased = math.fit(act, 0.25, 0.65, 0, 1, ease.cubicInOut);
      if (item._iconWrapper && (iconEased !== item._lastIconEased || force)) {
        item._lastIconEased = iconEased;
        const isGlassOff = iconEased <= 0.002;
        if (isGlassOff !== item._lastGlassOff) {
          item._lastGlassOff = isGlassOff;
          item._iconWrapper.classList.toggle('is-glass-off', isGlassOff);
        }
        item._iconWrapper.style.setProperty(
          '--opacity',
          isGlassOff ? '0' : iconEased >= 0.998 ? '1' : String(iconEased)
        );
        item._iconWrapper.style.transform = `rotate(${(1 - iconEased) * -45}deg) scale(${0.55 + 0.45 * iconEased})`;
      }

      const titleVal = math.fit(act, 0.04, 0.52, 0, 1);
      if (item._titleArray && (titleVal !== item._lastTitleVal || force)) {
        item._lastTitleVal = titleVal;
        for (let c = 0; c < item._titleArray.length; c++) {
          item._titleArray[c]._updateAnimation(titleVal);
        }
      }

      const subVal = math.fit(act, 0.34, 0.95, 0, 1);
      if (
        item._subtitleSplitted &&
        item._subtitleSplitted.lines &&
        (subVal !== item._lastSubVal || force)
      ) {
        item._lastSubVal = subVal;
        const subLines = item._subtitleSplitted.lines;
        for (let l = 0; l < subLines.length; l++) {
          subLines[l]._updateAnimation(subVal);
        }
      }

      item._settledHidden = !isActVisible;
    }

    if (envelope !== this._lastEnvelope || force) {
      this._lastEnvelope = envelope;
      for (let idx = 0; idx < this.domKicker._splitted.length; idx++) {
        this.domKicker._splitted[idx]._animation.update(
          math.fit(envelope, idx * 0.05, 0.2 + idx * 0.05, 0, 1)
        );
      }
    }
  }
}

const homeEveryoneSection = new HomeEveryone();

class HomeEvernet extends Section {
  static id = 'home-evernet';

  constructor() {
    super();
    this.id = HomeEvernet.id;
    this.animationsRatio = -1;
    this.canvasAnimationsRatio = -1;
    this.canvasSize = new Vector2();
    this.canvasSizeDpr = new Vector2();
    this._titleHeight = 64;
    this._subtitleHeight = 54;
    this._descNaturalTop = 0;
    this._descHeight = 52;
    this._scene2RangePair = [null, null];
    this._lastTitleOverflow = null;
    this._lastSubOverflow = null;
    this._lastHTitle = NaN;
    this._lastHSub = NaN;
    this._lastLogoScale = NaN;
    this._lastUpShift = NaN;
    this._lastDownShift = NaN;
    this._lastLogoOpacity = -1;
    this._lastGlassOff = null;
  }

  preInit(domParent) {
    super.preInit(HomeEvernet.id, domParent);
    if (!this.domContainer) return;

    this.domLogo = this.domContainer.querySelector('#home-evernet__logo');
    if (this.domLogo) {
      this.domLogo.classList.add('is-glass-off');
      this._lastGlassOff = true;
    }
    this.domLogoSVG = this.domLogo ? this.domLogo.querySelector('svg') : null;
    this.domTitleWrapper = this.domContainer.querySelector('.title-wrapper');
    this.domTitle = this.domTitleWrapper
      ? this.domTitleWrapper.querySelector('.title')
      : null;
    this.domTitleSpan = this.domTitle ? this.domTitle.querySelector('span') : null;
    if (this.domTitleSpan) {
      this.domTitleSpan._animation = new TextBlurAnimation(this.domTitleSpan);
      this.domTitleSpan._animation.update(1, true);
    }

    this.domDescription = this.domContainer.querySelector('.description');
    this.domSubtitle = this.domContainer.querySelector('.subtitle');
    this.domSubtitleSpan = this.domSubtitle
      ? this.domSubtitle.querySelector('span')
      : null;
    if (this.domSubtitleSpan) {
      this.domSubtitleSpan._animation = new TextBlurAnimation(this.domSubtitleSpan);
      this.domSubtitleSpan._animation.update(1, true);
    } else if (this.domSubtitle) {
      this.domSubtitle._animation = new TextBlurAnimation(this.domSubtitle);
      this.domSubtitle._animation.update(1, true);
    }

    this.canvas = document.getElementById('home-evernet__logo-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;

    this.animationsRatio = -1;
    this.canvasAnimationsRatio = -1;
  }

  init() {}

  resize() {
    if (!this.domContainer) return;

    if (this.domLogo) this.domLogo.style.removeProperty('transform');
    if (this.domTitleWrapper) this.domTitleWrapper.style.removeProperty('transform');
    if (this.domTitle) this.domTitle.style.removeProperty('transform');
    if (this.domSubtitle) this.domSubtitle.style.removeProperty('transform');
    if (this.domDescription) this.domDescription.style.removeProperty('transform');

    if (this.domLogo) {
      const logoRect = this.domLogo.getBoundingClientRect();
      this.domLogo._width = Math.max(this.domLogo.offsetWidth || 0, logoRect.width);
      this.domLogo._height = Math.max(this.domLogo.offsetHeight || 0, logoRect.height);
    }

    if (this.canvas) {
      const dpr = getCanvas2DDpr();
      const canvasRect = this.canvas.getBoundingClientRect();
      this.canvasSize.set(canvasRect.width, canvasRect.height);
      this.canvasSizeDpr.copy(this.canvasSize).multiplyScalar(dpr);
      this.canvas.width = Math.max(1, Math.round(this.canvasSizeDpr.x));
      this.canvas.height = Math.max(1, Math.round(this.canvasSizeDpr.y));
    }

    this._titleHeight = this.domTitle
      ? Math.max(44, this.domTitle.offsetHeight || 64)
      : 64;
    this._subtitleHeight = this.domSubtitle
      ? Math.max(38, this.domSubtitle.offsetHeight || 54)
      : 54;

    this.domDescription._splitted = new SplitType(this.domDescription, {
      types: 'lines'
    });

    this._descNaturalTop = this.domDescription
      ? this.domDescription.offsetTop
      : properties.viewportHeight * 0.5 + 84;
    this._descHeight = this.domDescription
      ? Math.max(40, this.domDescription.offsetHeight || 52)
      : 52;

    const lines = this.domDescription._splitted.lines;
    const lineCount = Math.max(1, lines.length);

    const showStart = 0.22;
    const showEnd = 0.33;
    const showStep = (showEnd - showStart) / lineCount;

    const hideStart = 0.78;
    const hideEnd = 0.88;
    const hideStep = (hideEnd - hideStart) / lineCount;

    lines.forEach((line, idx) => {
      line._animation = new TextBlurAnimation(line);
      line._updateAnimation = (ratio) => {
        const showVal = math.fit(
          ratio,
          showStart + idx * showStep,
          showEnd + idx * showStep,
          0,
          1
        );
        const hideVal = math.fit(
          ratio,
          hideStart + idx * hideStep,
          hideEnd + idx * hideStep,
          0,
          1
        );
        line._animation.update(showVal * (1 - hideVal));
      };
    });

    this._lastTitleOverflow = null;
    this._lastSubOverflow = null;
    this._lastHTitle = NaN;
    this._lastHSub = NaN;
    this._lastLogoScale = NaN;
    this._lastUpShift = NaN;
    this._lastDownShift = NaN;
    this._lastLogoOpacity = -1;
    this._lastPinScreenY = NaN;
    this.update(0, true);
  }

  update(_dt, force = false) {
    if (!this.domContainer || !this.domContent) return;

    const range = scrollManager.getDomRange(this.domContainer);
    const { screenY, showScreenOffset, viewSize } = range;

    if (homeEveryoneSection.domContainer) {
      this._scene2RangePair[0] = this.domContainer;
      this._scene2RangePair[1] = homeEveryoneSection.domContainer;
      const scene2Range = scrollManager.getDomRange(this._scene2RangePair);
      const s2Ratio = math.fit(
        scene2Range.showScreenOffset,
        0,
        scene2Range.viewSize,
        0,
        0.9999
      );
      scene2.activeRatio = s2Ratio;
      cameraControls.scene2AnimationRatio = s2Ratio;
    }

    if (postprocessing.final) {
      postprocessing.final.evernetTransition =
        ease.sineInOut(math.fit(showScreenOffset, -0.82, -0.14, 0, 1)) *
        (1 - ease.sineInOut(math.fit(showScreenOffset, 0.04, 0.52, 0, 1)));
    }

    // Encerra em viewSize - 0.5 (1.25 em 175vh) garantindo 15vh livres antes de HomeEveryone
    const endOffset = Math.max(0.95, viewSize - 0.5);
    const ratio = math.fit(showScreenOffset, -0.45, endOffset, 0, 1);
    const isVisible = ratio > 0 && ratio < 1;

    this._syncContentPin(isVisible, screenY);

    if (this.animationsRatio === ratio && !force) return;
    this.animationsRatio = ratio;

    const outroFade = math.fit(ratio, 0.86, 0.97, 0, 1);

    // Emergencia nitida para cima a partir da linha horizontal central (y = 50%)
    const hTitle = ease.cubicOut(math.fit(ratio, 0.08, 0.26, 0, 1));
    if (this.domTitle) {
      const nextOverflow = hTitle < 0.999 ? 'hidden' : 'visible';
      if (nextOverflow !== this._lastTitleOverflow) {
        this._lastTitleOverflow = nextOverflow;
        this.domTitle.style.overflow = nextOverflow;
      }
    }
    if (this.domTitleSpan) {
      if (hTitle !== this._lastHTitle || force) {
        this._lastHTitle = hTitle;
        this.domTitleSpan.style.transform = `translate3d(0, ${(1 - hTitle) * 116}%, 0)`;
      }
      this.domTitleSpan._animation.update(1 - outroFade);
    }

    // Emergencia nitida para baixo a partir da linha horizontal central (y = 50%)
    const hSub = ease.cubicOut(math.fit(ratio, 0.11, 0.29, 0, 1));
    if (this.domSubtitle) {
      const nextSubOverflow = hSub < 0.999 ? 'hidden' : 'visible';
      if (nextSubOverflow !== this._lastSubOverflow) {
        this._lastSubOverflow = nextSubOverflow;
        this.domSubtitle.style.overflow = nextSubOverflow;
      }
    }
    if (this.domSubtitleSpan) {
      if (hSub !== this._lastHSub || force) {
        this._lastHSub = hSub;
        this.domSubtitleSpan.style.transform = `translate3d(0, ${-(1 - hSub) * 116}%, 0)`;
      }
      this.domSubtitleSpan._animation.update(1 - outroFade);
    } else if (this.domSubtitle && this.domSubtitle._animation) {
      this.domSubtitle._animation.update(hSub * (1 - outroFade));
    }

    if (this.domDescription._splitted && this.domDescription._splitted.lines) {
      const lines = this.domDescription._splitted.lines;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line._updateAnimation) line._updateAnimation(ratio);
      }
    }

    // Abertura vertical sincronizada para acomodar o losango triplo sem sobreposicao
    const vh = Math.max(360, properties.viewportHeight);
    const headerSafeY = properties.isMobileLayout ? 68 : 82;
    const bottomSafeY = vh - (properties.isMobileLayout ? 78 : 36);
    const totalTitleBlockH = this._titleHeight + this._subtitleHeight;
    const topHalfBudget = vh * 0.5 - headerSafeY - totalTitleBlockH - 18;
    const bottomHalfBudget = bottomSafeY - vh * 0.5 - this._descHeight - 20;
    const symmetricBudget = Math.min(topHalfBudget, bottomHalfBudget) * 2;
    const availableMiddle = Math.max(
      130,
      Math.min(
        bottomSafeY - headerSafeY - totalTitleBlockH - this._descHeight - 36,
        symmetricBudget
      )
    );
    const rawLogoH =
      (this.domLogo ? this.domLogo._height : this.canvasSize.y) || 280;
    const logoFitScale = math.clamp(
      availableMiddle / Math.max(1, rawLogoH * 0.96),
      0.62,
      1
    );

    if (this.domLogo && (logoFitScale !== this._lastLogoScale || force)) {
      this._lastLogoScale = logoFitScale;
      this.domLogo.style.transform = `translate(-50%, -50%) scale(${logoFitScale})`;
    }

    const diamondRadius = rawLogoH * logoFitScale * 0.48;
    const spread = ease.cubicInOut(math.fit(ratio, 0.42, 0.57, 0, 1));

    const neededUpShift = this._subtitleHeight + diamondRadius + 18;
    const maxUpShift = Math.max(0, vh * 0.5 - this._titleHeight - headerSafeY);
    const targetUpShift = Math.min(maxUpShift, Math.max(64, neededUpShift));
    const appliedUpShift = -targetUpShift * spread;

    if (this.domTitleWrapper && (appliedUpShift !== this._lastUpShift || force)) {
      this._lastUpShift = appliedUpShift;
      this.domTitleWrapper.style.transform = `translate3d(0, ${appliedUpShift}px, 0)`;
    }

    const desiredDescTop = vh * 0.5 + diamondRadius + 20;
    const maxDownShift = Math.max(
      0,
      bottomSafeY - (this._descNaturalTop + this._descHeight)
    );
    const targetDownShift = Math.min(
      maxDownShift,
      Math.max(0, desiredDescTop - this._descNaturalTop)
    );
    const appliedDownShift = targetDownShift * spread;

    if (this.domDescription && (appliedDownShift !== this._lastDownShift || force)) {
      this._lastDownShift = appliedDownShift;
      this.domDescription.style.transform = `translate3d(0, ${appliedDownShift}px, 0)`;
    }

    this.drawCanvasLogo(ratio, force);
  }

  drawCanvasLogo(ratio, force = false) {
    if (this.canvasAnimationsRatio === ratio && !force) return;
    this.canvasAnimationsRatio = ratio;

    if (this.ctx && this.canvasSize.x > 0 && this.canvasSize.y > 0) {
      drawEvernetLogo(
        this.ctx,
        this.canvasSize.x,
        this.canvasSize.y,
        getCanvas2DDpr(),
        ratio,
        null
      );
    }

    if (this.domLogo) {
      const logoOpacity =
        math.fit(ratio, 0.65, 0.7, 0, 1) * math.fit(ratio, 0.8, 0.9, 1, 0);
      const isGlassOff = logoOpacity <= 0.002;
      if (isGlassOff !== this._lastGlassOff) {
        this._lastGlassOff = isGlassOff;
        this.domLogo.classList.toggle('is-glass-off', isGlassOff);
      }
      if (logoOpacity !== this._lastLogoOpacity || force) {
        this._lastLogoOpacity = logoOpacity;
        this.domLogo.style.setProperty(
          '--opacity',
          isGlassOff ? '0' : logoOpacity >= 0.998 ? '1' : String(logoOpacity)
        );
      }
    }
  }
}

const homeEvernetSection = new HomeEvernet();

class HomeRelayers extends Section {
  static id = 'home-relayers';

  constructor() {
    super();
    this.id = HomeRelayers.id;
    this.canvasAnimationsRatio = -1;
    this.canvasSize = new Vector2();
    this.canvasSizeDpr = new Vector2();
    this._naturalTitleTop = 0;
    this._titleHeight = 56;
    this._naturalDescTop = 0;
    this._descHeight = 52;
    this._isCapturingPortal = false;
    this._lastLogoScale = NaN;
    this._lastGlassAlpha = -1;
    this._lastGlassOff = null;
    this._lastSvgAlpha = -1;
    this._lastCanvasOpacity = -1;
    this._lastTitleShiftY = NaN;
    this._lastDescShiftY = NaN;
    this._lastTitleRatio = -1;
    this._lastDescRatio = -1;
    this._lastDomSettledHidden = false;
  }

  preInit(domParent) {
    super.preInit(HomeRelayers.id, domParent);
    if (!this.domContainer) return;

    this.domTitleWrapper = this.domContainer.querySelector('.title-wrapper');
    this.domTitle = this.domTitleWrapper.querySelector('.title');
    this.domTitle._animation = new TextBlurAnimation(this.domTitle);

    this.domDescription = this.domContainer.querySelector('.description');
    this.domLogo = this.domContainer.querySelector('.logo');
    if (this.domLogo) {
      this.domLogo.classList.add('is-glass-off');
      this._lastGlassOff = true;
    }
    this.domLogoSvg = this.domLogo ? this.domLogo.querySelector('svg') : null;

    this.canvas = document.getElementById('home-relayers__logo-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.canvasAnimationsRatio = -1;
  }

  init() {}

  resize() {
    if (!this.domContainer) return;

    if (this.domLogo) this.domLogo.style.removeProperty('transform');
    if (this.domTitleWrapper) this.domTitleWrapper.style.removeProperty('transform');
    if (this.domDescription) this.domDescription.style.removeProperty('transform');

    if (this.canvas) {
      const dpr = getCanvas2DDpr();
      const canvasRect = this.canvas.getBoundingClientRect();
      const rawW = this.domLogo
        ? Math.max(this.domLogo.offsetWidth || 0, canvasRect.width)
        : canvasRect.width;
      const rawH = this.domLogo
        ? Math.max(this.domLogo.offsetHeight || 0, canvasRect.height)
        : canvasRect.height;
      this.canvasSize.set(rawW, rawH);
      this.canvasSizeDpr.copy(this.canvasSize).multiplyScalar(dpr);
      this.canvas.width = Math.max(1, Math.round(this.canvasSizeDpr.x));
      this.canvas.height = Math.max(1, Math.round(this.canvasSizeDpr.y));
    }

    if (this.domTitleWrapper) {
      this._naturalTitleTop = this.domTitleWrapper.offsetTop;
      this._titleHeight = Math.max(44, this.domTitleWrapper.offsetHeight || 56);
    }

    this.domDescription._splitted = new SplitType(this.domDescription, {
      types: 'lines'
    });

    if (this.domDescription) {
      this._naturalDescTop = this.domDescription.offsetTop;
      this._descHeight = Math.max(40, this.domDescription.offsetHeight || 52);
    }

    const lines = this.domDescription._splitted.lines;
    const overlap = 0.5;
    const lineCount = Math.max(1, lines.length);
    const win = 1 / (1 + (lineCount - 1) * (1 - overlap));
    const step = win * (1 - overlap);

    lines.forEach((line, idx) => {
      line._animation = new TextBlurAnimation(line);
      line._updateAnimation = (val) => {
        const r = math.fit(val, idx * step, idx * step + win, 0, 1);
        line._animation.update(r);
      };
    });

    this._lastLogoScale = NaN;
    this._lastGlassAlpha = -1;
    this._lastSvgAlpha = -1;
    this._lastCanvasOpacity = -1;
    this._lastTitleShiftY = NaN;
    this._lastDescShiftY = NaN;
    this._lastTitleRatio = -1;
    this._lastDescRatio = -1;
    this._lastPinScreenY = NaN;
    this._lastDomSettledHidden = false;
    this.update(0, true);
  }

  update(_dt, force = false) {
    if (!this.domContainer || !this.domContent) return;

    const range = scrollManager.getDomRange(this.domContainer);
    const { screenY, showScreenOffset } = range;

    const ratio = math.fit(showScreenOffset, 0.22, 1.92, 0, 1);
    const isVisible = ratio > 0 && ratio < 1;

    this._syncContentPin(isVisible, screenY);

    const rawPortal = math.fit(showScreenOffset, 1.42, 2.62, 0, 1);

    if (isVisible || !this._lastDomSettledHidden || force) {
      const vh = Math.max(360, properties.viewportHeight);
      const logoCenterY = vh * 0.5;
      const headerSafeY = properties.isMobileLayout ? 72 : 88;
      const bottomSafeY = vh - (properties.isMobileLayout ? 86 : 46);
      const titleGap = properties.isMobileLayout ? 18 : 28;
      const descGap = properties.isMobileLayout ? 18 : 30;

      const maxTopRadius = Math.max(
        64,
        logoCenterY - headerSafeY - this._titleHeight - titleGap
      );
      const maxBottomRadius = Math.max(
        64,
        bottomSafeY - logoCenterY - this._descHeight - descGap
      );
      const safeDiamondRadius = Math.min(maxTopRadius, maxBottomRadius);
      const rawLogoH = Math.max(180, this.canvasSize.y || 280);
      const baseLogoScale = properties.isMobileLayout ? 0.76 : 0.9;
      const logoScale = math.clamp(
        Math.min(baseLogoScale, safeDiamondRadius / (rawLogoH * 0.48)),
        0.5,
        1
      );
      const diamondRadius = rawLogoH * logoScale * 0.48;
      const portalFade = 1 - math.fit(rawPortal, 0.0, 0.24, 0, 1);

      if (this.domLogo) {
        if (logoScale !== this._lastLogoScale || force) {
          this._lastLogoScale = logoScale;
          this.domLogo.style.transform = `translate(-50%, -50%) scale(${logoScale})`;
        }
        const glassAlpha =
          math.fit(ratio, 0.14, 0.28, 0, 1) *
          math.fit(ratio, 0.68, 0.86, 1, 0) *
          portalFade;
        const isGlassOff = glassAlpha <= 0.002;
        if (isGlassOff !== this._lastGlassOff) {
          this._lastGlassOff = isGlassOff;
          this.domLogo.classList.toggle('is-glass-off', isGlassOff);
        }
        if (glassAlpha !== this._lastGlassAlpha || force) {
          this._lastGlassAlpha = glassAlpha;
          this.domLogo.style.setProperty(
            '--opacity',
            isGlassOff ? '0' : glassAlpha >= 0.998 ? '1' : String(glassAlpha)
          );
        }
      }

      if (this.domLogoSvg) {
        const svgAlpha =
          math.fit(ratio, 0.12, 0.24, 0, 1) *
          math.fit(ratio, 0.66, 0.84, 1, 0) *
          portalFade;
        if (svgAlpha !== this._lastSvgAlpha || force) {
          this._lastSvgAlpha = svgAlpha;
          this.domLogoSvg.style.opacity =
            svgAlpha <= 0.002 ? '0' : svgAlpha >= 0.998 ? '1' : String(svgAlpha);
        }
      }

      if (this.canvas && (portalFade !== this._lastCanvasOpacity || force)) {
        this._lastCanvasOpacity = portalFade;
        this.canvas.style.opacity =
          portalFade <= 0.002 ? '0' : portalFade >= 0.998 ? '1' : String(portalFade);
      }

      const desiredTitleTop = Math.max(
        headerSafeY,
        logoCenterY - diamondRadius - titleGap - this._titleHeight
      );
      const desiredDescTop = Math.min(
        bottomSafeY - this._descHeight,
        Math.max(
          logoCenterY + diamondRadius + descGap,
          bottomSafeY - this._descHeight - (properties.isMobileLayout ? 16 : 26)
        )
      );
      const titleShiftY = desiredTitleTop - this._naturalTitleTop;
      const descShiftY = desiredDescTop - this._naturalDescTop;

      const titleRatio =
        math.fit(ratio, 0.08, 0.2, 0, 1) *
        math.fit(ratio, 0.68, 0.86, 1, 0) *
        portalFade;
      if (titleRatio !== this._lastTitleRatio || force) {
        this._lastTitleRatio = titleRatio;
        this.domTitle._animation.update(titleRatio);
      }
      if (titleShiftY !== this._lastTitleShiftY || force) {
        this._lastTitleShiftY = titleShiftY;
        this.domTitleWrapper.style.transform = `translate3d(0, ${titleShiftY}px, 0)`;
      }

      const descRatio =
        math.fit(ratio, 0.14, 0.28, 0, 1) *
        math.fit(ratio, 0.64, 0.82, 1, 0) *
        portalFade;
      if (descShiftY !== this._lastDescShiftY || force) {
        this._lastDescShiftY = descShiftY;
        this.domDescription.style.transform = `translate3d(0, ${descShiftY}px, 0)`;
      }
      if (
        this.domDescription._splitted &&
        this.domDescription._splitted.lines &&
        (descRatio !== this._lastDescRatio || force)
      ) {
        this._lastDescRatio = descRatio;
        const lines = this.domDescription._splitted.lines;
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (line._updateAnimation) line._updateAnimation(descRatio);
        }
      }

      this._lastDomSettledHidden = !isVisible;
    }

    const hideRatio = ease.cubicInOut(rawPortal);
    const finalPass = postprocessing.final;
    if (postprocessing.waterPass) postprocessing.waterPass.amount = 0;

    if (rawPortal <= 0) {
      this._isCapturingPortal = false;
      if (finalPass) {
        finalPass.relayersHideRatio = 0;
        finalPass.hasPortalCache = false;
        finalPass.capturePortalCacheNextRender = false;
      }
      scene3.activeRatio = 0;
      cameraControls.scene3AnimationRatio = 0;
    } else if (rawPortal < 1 && finalPass && !finalPass.hasPortalCache) {
      // Frame exato de snapshot: mantem Scene 2 100% viva e solicita que Final.render copie fromTexture puro para cacheRenderTarget
      this._isCapturingPortal = true;
      finalPass.relayersHideRatio = 0;
      finalPass.capturePortalCacheNextRender = true;
      scene2.activeRatio = 0.99999;
      cameraControls.scene2AnimationRatio = 1;
      scene3.activeRatio = 0;
      cameraControls.scene3AnimationRatio = 0;
    } else if (rawPortal < 1) {
      this._isCapturingPortal = false;
      if (finalPass) {
        finalPass.relayersHideRatio = Math.max(1e-5, hideRatio);
      }
      scene2.activeRatio = 1;
      cameraControls.scene2AnimationRatio = 1;
      const portalS3 = Math.max(0.002, hideRatio * 0.14);
      scene3.activeRatio = portalS3;
      cameraControls.scene3AnimationRatio = portalS3;
    } else {
      this._isCapturingPortal = false;
      if (finalPass) {
        finalPass.relayersHideRatio = 1;
      }
      scene2.activeRatio = 1;
      cameraControls.scene2AnimationRatio = 1;
    }

    this.drawCanvasLogo(ratio, force);
  }

  drawCanvasLogo(ratio, force = false) {
    if (this.canvasAnimationsRatio === ratio && !force) return;
    this.canvasAnimationsRatio = ratio;

    if (this.ctx && this.canvasSize.x > 0 && this.canvasSize.y > 0) {
      drawRelayersLogo(
        this.ctx,
        this.canvasSize.x,
        this.canvasSize.y,
        getCanvas2DDpr(),
        ratio,
        null
      );
    }
  }
}

const homeRelayersSection = new HomeRelayers();

class HomePool extends Section {
  constructor() {
    super();
    this.id = 'home-pool';
    this.charArray = [];
    this.titleAnimation = null;
    this.animationsRatio = 0;
    this._lastOutroTilt = NaN;
    this._lastViewportH = NaN;
    this._lastTitleIn = -1;
    this._lastDescIn = -1;
    this._lastCtaOpacity = -1;
    this._lastCtaRise = NaN;
    this._lastCtaTilt = NaN;
    this._lastCtaPointerEvents = null;
    this._lastCtaVisible = null;
    this._lastDomSettledHidden = false;
  }

  preInit(domParent) {
    super.preInit(this.id, domParent);
    if (!this.domContainer) return;

    this.domTitle = this.domContainer.querySelector('.title');
    this.domTitleSpans = Array.from(this.domTitle.querySelectorAll('span'));
    this.domDescription = this.domContainer.querySelector('.description');

    this.domCta = this.domContainer.querySelector('#home-pool__cta');
    if (this.domCta) {
      this.domCta._isActive = false;
      this.domCta._activeRatio = 0;
      this.domCtaText = this.domCta.querySelector('span');
      this.domCtaIcon = this.domCta.querySelector('svg');
      bindInternalAnchorScroll(this.domCta);
    }

    this.animationsRatio = 0;
  }

  init() {}

  resize() {
    if (!this.domContainer) return;

    if (this.domTitle) {
      this.domTitle.style.removeProperty('transform');
      this.domTitle.style.removeProperty('opacity');
    }
    if (this.domDescription) {
      this.domDescription.style.removeProperty('transform');
      this.domDescription.style.removeProperty('opacity');
    }
    if (this.domCta) {
      this.domCta.style.removeProperty('transform');
      this.domCta.style.removeProperty('opacity');
    }

    this.charArray = [];
    this.domTitleSpans.forEach((span) => {
      span._splitted = new SplitType(span, {});
      this.charArray.push(...span._splitted.chars);
    });

    for (let c = this.charArray.length - 1; c > 0; c--) {
      const swapIdx = Math.floor(Math.random() * (c + 1));
      const tmp = this.charArray[c];
      this.charArray[c] = this.charArray[swapIdx];
      this.charArray[swapIdx] = tmp;
    }

    const charOverlap = 0.975;
    const charCount = Math.max(1, this.charArray.length);
    const charWin = 1 / (1 + (charCount - 1) * (1 - charOverlap));
    const charStep = charWin * (1 - charOverlap);

    for (let c = 0; c < this.charArray.length; c++) {
      const ch = this.charArray[c];
      ch._animation = new TextBlurAnimation(ch);
      ch._updateAnimation = (showVal, hideVal) => {
        const r = math.fit(showVal, c * charStep, c * charStep + charWin, 0, 1);
        ch._animation.update(r * (1 - hideVal));
      };
    }

    this.domDescription._splitted = new SplitType(this.domDescription, {
      types: 'lines'
    });

    const lines = this.domDescription._splitted.lines;
    const lineOverlap = 0.5;
    const lineCount = Math.max(1, lines.length);
    const lineWin = 1 / (1 + (lineCount - 1) * (1 - lineOverlap));
    const lineStep = lineWin * (1 - lineOverlap);

    lines.forEach((line, idx) => {
      line._animation = new TextBlurAnimation(line);
      line._updateAnimation = (val) => {
        const r = math.fit(val, idx * lineStep, idx * lineStep + lineWin, 0, 1);
        line._animation.update(r);
      };
    });

    if (this.domCta) {
      const ctaRect = this.domCta.getBoundingClientRect();
      this.domCta._width = ctaRect.width;
      this.domCta._height = ctaRect.height;
    }

    this._lastOutroTilt = NaN;
    this._lastViewportH = NaN;
    this._lastTitleIn = -1;
    this._lastDescIn = -1;
    this._lastCtaOpacity = -1;
    this._lastCtaRise = NaN;
    this._lastCtaTilt = NaN;
    this._lastCtaPointerEvents = null;
    this._lastCtaVisible = null;
    this._lastPinScreenY = NaN;
    this._lastDomSettledHidden = false;
  }

  update(dt) {
    if (!this.domContainer || !this.domContent) return;

    const range = scrollManager.getDomRange(this.domContainer);
    const { screenY, showScreenOffset, viewSize } = range;

    if (postprocessing.waterPass) {
      postprocessing.waterPass.amount = 0;
    }

    // Continuidade bidirecional C0/C1 exata com o portal de HomeRelayers:
    // HomeRelayers (200vh) encerra rawPortal em relayers.showScreenOffset = 2.62,
    // que equivale exatamente a pool.showScreenOffset = 0.62 (portalS3 = 0.14).
    if (!homeRelayersSection._isCapturingPortal && showScreenOffset >= 0.62) {
      const poolTravel = math.fit(
        showScreenOffset,
        0.62,
        viewSize + 0.75,
        0.14,
        1.0
      );
      cameraControls.scene3AnimationRatio = poolTravel;
      scene3.activeRatio = poolTravel;
    }

    const activeS3 =
      showScreenOffset >= 0.62 ? cameraControls.scene3AnimationRatio : 0;
    const outroTilt = math.fit(
      showScreenOffset,
      viewSize + 0.35,
      viewSize + 0.75,
      0,
      1
    );

    const titleIn = math.fit(activeS3, 0.52, 0.65, 0, 1);
    const descIn = math.fit(activeS3, 0.58, 0.67, 0, 1);
    const ctaActive = activeS3 >= 0.64 && outroTilt < 0.5;

    let ctaFinalOpacity = 0;
    let ctaRise = 1;
    if (this.domCta) {
      const nextCtaRatio = math.saturate(
        this.domCta._activeRatio + 4 * dt * (ctaActive ? 1 : -2)
      );
      this.domCta._activeRatio = nextCtaRatio;
      const ctaAlpha = ease.quadIn(nextCtaRatio);
      ctaRise = 1 - ease.sineIn(nextCtaRatio);
      ctaFinalOpacity = ctaAlpha * (1 - outroTilt);
    }

    const hasCtaResidual = Boolean(
      this.domCta && this.domCta._activeRatio > 0.001
    );
    const isVisible = (titleIn > 0 || hasCtaResidual) && outroTilt < 1;

    this._syncContentPin(isVisible, screenY);

    if (!isVisible && this._lastDomSettledHidden) return;

    const vh = properties.viewportHeight;
    const tiltY = (-outroTilt * vh) / 5;
    const tiltZ = -outroTilt * 300;
    const tiltDeg = outroTilt * -25;

    if (outroTilt !== this._lastOutroTilt || vh !== this._lastViewportH) {
      this._lastOutroTilt = outroTilt;
      this._lastViewportH = vh;
      const tiltTransform = `translate3d(0, ${tiltY}px, ${tiltZ}px) rotate3d(-1, 0, 0, ${tiltDeg}deg)`;
      const invOpacity = outroTilt <= 0 ? '1' : outroTilt >= 1 ? '0' : String(1 - outroTilt);
      this.domTitle.style.transform = tiltTransform;
      this.domTitle.style.opacity = invOpacity;
      this.domDescription.style.transform = tiltTransform;
      this.domDescription.style.opacity = invOpacity;
    }

    if (titleIn !== this._lastTitleIn) {
      this._lastTitleIn = titleIn;
      for (let i = 0; i < this.charArray.length; i++) {
        this.charArray[i]._updateAnimation(titleIn, 0);
      }
    }

    if (
      this.domDescription._splitted &&
      this.domDescription._splitted.lines &&
      descIn !== this._lastDescIn
    ) {
      this._lastDescIn = descIn;
      const lines = this.domDescription._splitted.lines;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line._updateAnimation) line._updateAnimation(descIn);
      }
    }

    if (this.domCta) {
      const isCtaVisible = ctaFinalOpacity > 0.002;
      if (isCtaVisible !== this._lastCtaVisible) {
        this._lastCtaVisible = isCtaVisible;
        this.domCta.style.visibility = isCtaVisible ? 'visible' : 'hidden';
      }
      if (
        isCtaVisible &&
        (ctaRise !== this._lastCtaRise || outroTilt !== this._lastCtaTilt)
      ) {
        this._lastCtaRise = ctaRise;
        this._lastCtaTilt = outroTilt;
        this.domCta.style.transform = `translateY(${tiltY}px) translate3d(0, ${ctaRise * 1.6}em, ${tiltZ}px) rotate3d(-1, 0, 0, ${ctaRise * 25 + tiltDeg}deg)`;
      }
      const normCtaOpacity =
        ctaFinalOpacity <= 0.002 ? 0 : ctaFinalOpacity >= 0.998 ? 1 : ctaFinalOpacity;
      if (normCtaOpacity !== this._lastCtaOpacity) {
        this._lastCtaOpacity = normCtaOpacity;
        this.domCta.style.opacity =
          normCtaOpacity === 0 ? '0' : normCtaOpacity === 1 ? '1' : String(normCtaOpacity);
      }
      const nextPointerEvents = ctaFinalOpacity > 0.2 ? 'auto' : 'none';
      if (nextPointerEvents !== this._lastCtaPointerEvents) {
        this._lastCtaPointerEvents = nextPointerEvents;
        this.domCta.style.pointerEvents = nextPointerEvents;
      }
    }

    this._lastDomSettledHidden = !isVisible;
  }
}

const homePoolSection = new HomePool();

class HomeJoin extends Section {
  static id = 'home-join';

  constructor() {
    super();
    this.id = HomeJoin.id;
    this.showRatio = 0;
    this.mainRatio = 0;
    this._lastMainRatio = -1;
    this._lastPointerEvents = null;
    this._lastButtonsVisible = null;
  }

  preInit(domParent) {
    super.preInit(HomeJoin.id, domParent);
    if (!this.domContainer) return;

    this.domTitle = this.domContainer.querySelector('.title');
    this.domTitleSpans = Array.from(this.domTitle.querySelectorAll('span'));

    const overlap = 0.5;
    const spanCount = Math.max(1, this.domTitleSpans.length);
    const win = 1 / (1 + (spanCount - 1) * (1 - overlap));
    const step = win * (1 - overlap);

    this.domTitleSpans.forEach((span, idx) => {
      span._animation = new TextBlurAnimation(span);
      span._updateAnimation = (val) => {
        const staggered = math.fit(val, idx * step, idx * step + win, 0, 1);
        span._animation.update(staggered);
      };
    });

    this.domSubtitle = this.domContainer.querySelector('.subtitle');
    this.domSubtitle._animation = new TextBlurAnimation(this.domSubtitle);

    this.domButtonsWrapper = this.domContainer.querySelector(
      '#home-join__buttons'
    );
    this.domButtons = this.domButtonsWrapper
      ? Array.from(this.domButtonsWrapper.querySelectorAll('a'))
      : [];

    this.domButtons.forEach((btn) => bindInternalAnchorScroll(btn));
  }

  init() {}

  resize() {
    this._lastPinScreenY = NaN;
  }

  update(dt) {
    if (!this.domContainer || !this.domContent) return;

    const range = scrollManager.getDomRange(this.domContainer);
    const { screenY, showScreenOffset } = range;

    // So revela apos HomePool ter concluido 100% seu outroTilt (em Join.showScreenOffset = 0.755)
    const isReached = showScreenOffset > 0.93;
    this.mainRatio = math.saturate(
      this.mainRatio + dt * (isReached ? 1 : -2)
    );

    const ratio = math.fit(this.mainRatio, 0, 1, 0, 1);
    const isVisible = showScreenOffset > 0 && ratio > 0.001;

    this._syncContentPin(isVisible, screenY);

    const joinHide = math.fit(showScreenOffset, 0, 0.95, 0, 1);
    scene3.joinRatio = joinHide;
    if (postprocessing.final) {
      postprocessing.final.joinHideRatio = joinHide;
    }

    if (ratio === this._lastMainRatio) return;
    this._lastMainRatio = ratio;

    const subRatio = math.fit(ratio, 0.15, 0.55, 0, 1);
    this.domSubtitle._animation.update(subRatio);

    const titleRatio = math.fit(ratio, 0.28, 0.82, 0, 1);
    for (let i = 0; i < this.domTitleSpans.length; i++) {
      this.domTitleSpans[i]._updateAnimation(titleRatio);
    }

    const buttonsRatio = math.fit(ratio, 0.58, 0.95, 0, 1);
    if (this.domButtonsWrapper) {
      const wrapperOpacity = math.fit(buttonsRatio, 0, 0.5, 0, 1);
      const isButtonsVisible = wrapperOpacity > 0.002;
      if (isButtonsVisible !== this._lastButtonsVisible) {
        this._lastButtonsVisible = isButtonsVisible;
        this.domButtonsWrapper.style.visibility = isButtonsVisible
          ? 'visible'
          : 'hidden';
      }
      this.domButtonsWrapper.style.opacity =
        wrapperOpacity <= 0.002 ? '0' : wrapperOpacity >= 0.998 ? '1' : String(wrapperOpacity);
      if (isButtonsVisible) {
        this.domButtonsWrapper.style.transform = `scale(${math.fit(buttonsRatio, 0, 0.5, 0.88, 1)})`;
      }
    }

    const btnStaggerBase = math.fit(buttonsRatio, 0.25, 1, 0, 1);
    for (let idx = 0; idx < this.domButtons.length; idx++) {
      const btn = this.domButtons[idx];
      const btnVal = math.fit(
        btnStaggerBase,
        idx * 0.2,
        idx * 0.2 + 0.6,
        0,
        1
      );
      btn.style.opacity =
        btnVal <= 0.002 ? '0' : btnVal >= 0.998 ? '1' : String(btnVal);
      btn.style.transform = `translate3d(0, ${(1 - btnVal) * 16}px, 0)`;
    }

    const nextPointerEvents = ratio > 0.25 ? 'auto' : 'none';
    if (nextPointerEvents !== this._lastPointerEvents) {
      this._lastPointerEvents = nextPointerEvents;
      this.domContainer.style.pointerEvents = nextPointerEvents;
    }
  }
}

const homeJoinSection = new HomeJoin();

class HomePage extends Page {
  constructor() {
    super();
    this.path = '';
    this.id = 'home';
    this.sections = [
      homeHero,
      homeEverbladeSection,
      homeEvernetSection,
      homeEveryoneSection,
      homeRelayersSection,
      homePoolSection,
      homeJoinSection
    ];
    this.transitionCanvas = null;
    this.transitionCtx = null;
    this.isCanvasVisible = false;
    this.transitionRatio = -1;
    this._lastRelayersHide = -1;
    this._lastJoinHide = -1;
  }

  preInit(domContainer) {
    this.domContainer =
      (domContainer && domContainer.nodeType === 1 ? domContainer : null) ||
      this.domContainer ||
      document.getElementById('home-page') ||
      document.querySelector('.page') ||
      document;

    for (let i = 0; i < this.sections.length; i++) {
      this.sections[i].preInit(this.domContainer);
    }

    this.transitionCanvas = document.getElementById('transition-canvas');
    this.transitionCtx = this.transitionCanvas
      ? this.transitionCanvas.getContext('2d')
      : null;

    if (this.transitionCanvas) {
      this.transitionCanvas.style.display = 'none';
    }
    this.isCanvasVisible = false;
  }

  init() {
    super.init();
    for (let i = 0; i < this.sections.length; i++) {
      this.sections[i].init();
    }
  }

  resize(width, height) {
    for (let i = 0; i < this.sections.length; i++) {
      this.sections[i].resize(width, height);
    }

    if (this.transitionCanvas) {
      const dpr = getCanvas2DDpr();
      this.transitionCanvas.width = Math.max(1, Math.round(width * dpr));
      this.transitionCanvas.height = Math.max(1, Math.round(height * dpr));
    }
    this.transitionRatio = -1;
    this._lastRelayersHide = -1;
    this._lastJoinHide = -1;
  }

  update(dt) {
    for (let i = 0; i < this.sections.length; i++) {
      this.sections[i].update(dt);
    }

    if (!this.transitionCanvas || !this.transitionCtx || !postprocessing.final) {
      return;
    }

    const relayersHideRatio = postprocessing.final.relayersHideRatio || 0;
    const joinHideRatio = postprocessing.final.joinHideRatio || 0;

    const isRelayersActive = relayersHideRatio > 0 && relayersHideRatio < 1;
    const isJoinActive = joinHideRatio > 0;
    const shouldShowCanvas = isRelayersActive || isJoinActive;

    if (shouldShowCanvas !== this.isCanvasVisible) {
      this.isCanvasVisible = shouldShowCanvas;
      this.transitionCanvas.style.display = shouldShowCanvas ? 'block' : 'none';
    }

    if (!this.isCanvasVisible) return;

    const activeRatio = isRelayersActive ? relayersHideRatio : 1 - joinHideRatio;
    if (
      relayersHideRatio === this._lastRelayersHide &&
      joinHideRatio === this._lastJoinHide
    ) {
      return;
    }
    this._lastRelayersHide = relayersHideRatio;
    this._lastJoinHide = joinHideRatio;
    this.transitionRatio = activeRatio;

    drawTransitionDiamond(
      this.transitionCtx,
      properties.viewportWidth,
      properties.viewportHeight,
      getCanvas2DDpr(),
      relayersHideRatio,
      joinHideRatio
    );
  }
}

const homePage = new HomePage();

export {
  Section,
  Page,
  homePage,
  homeHero,
  homeEverbladeSection,
  homeEvernetSection,
  homeEveryoneSection,
  homeRelayersSection,
  homePoolSection,
  homeJoinSection
};
