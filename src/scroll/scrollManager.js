import Lenis from 'lenis';
import { math } from '../core/math.js';
import { properties } from '../core/properties.js';
import { input } from '../core/input.js';

let uuidHash = 1;

class ScrollDomRange {
  constructor(elem, isVertical = true) {
    const isPair = Array.isArray(elem);
    this.refDomFrom = isPair ? elem[0] : elem;
    this.refDomTo = isPair ? elem[1] : elem;
    this.isVertical = isVertical;

    this.needsUpdate = true;
    this.forcedUpdate = true;

    this.screenX = 0;
    this.screenY = 0;
    this.ratio = 0;
    this.screenRatio = 0;
    this.isActive = false;

    this._left = 0;
    this._right = 0;
    this._top = 0;
    this._bottom = 0;

    this.left = 0;
    this.right = 0;
    this.top = 0;
    this.bottom = 0;
    this.width = 0;
    this.height = 0;

    this.showScreenOffset = 0;
    this.hideScreenOffset = 0;
    this.viewSize = 0;

    this._lastScrollPixel = NaN;
    this._lastViewSizePixel = NaN;
    this._lastOffset = NaN;
  }

  update(scrollPixel, viewSizePixel, offset = 0, force = false) {
    if (!this.refDomFrom || !this.refDomTo) return;

    const safeViewSize = viewSizePixel > 0 ? viewSizePixel : 1;
    const shouldMeasure = force || this.needsUpdate;

    if (
      !shouldMeasure &&
      this._lastScrollPixel === scrollPixel &&
      this._lastViewSizePixel === safeViewSize &&
      this._lastOffset === offset
    ) {
      return;
    }

    if (shouldMeasure) {
      const rectFrom = this.refDomFrom.getBoundingClientRect();
      const rectTo =
        this.refDomFrom === this.refDomTo
          ? rectFrom
          : this.refDomTo.getBoundingClientRect();

      this.needsUpdate = false;
      this.forcedUpdate = false;

      this._left = rectFrom.left;
      this._right = rectTo.right;
      this._top = rectFrom.top;
      this._bottom = rectTo.bottom;
      this.width = rectTo.right - rectFrom.left;
      this.height = rectTo.bottom - rectFrom.top;

      if (this.isVertical) {
        this._top += scrollPixel;
        this._bottom += scrollPixel;
      } else {
        this._left += scrollPixel;
        this._right += scrollPixel;
      }
    }

    this._lastScrollPixel = scrollPixel;
    this._lastViewSizePixel = safeViewSize;
    this._lastOffset = offset;

    this.left = this._left;
    this.right = this._right;
    this.top = this._top;
    this.bottom = this._bottom;

    if (this.isVertical) {
      this.top += offset;
      this.bottom += offset;
    } else {
      this.left += offset;
      this.right += offset;
    }

    this.screenX = this.left;
    this.screenY = this.top;

    let screenPos;
    if (this.isVertical) {
      this.screenY -= scrollPixel;
      screenPos = this.screenY;
    } else {
      this.screenX -= scrollPixel;
      screenPos = this.screenX;
    }

    const size = this.isVertical ? this.height : this.width;
    this.viewSize = size / safeViewSize;

    this.ratio = Math.min(
      0,
      math.unClampedFit(screenPos, safeViewSize, safeViewSize - size, -1, 0)
    );
    this.ratio += Math.max(
      0,
      math.unClampedFit(screenPos, 0, -size, 0, 1)
    );

    this.screenRatio = math.fit(screenPos, safeViewSize, -size, -1, 1);
    this.showScreenOffset = -(screenPos - safeViewSize) / safeViewSize;
    this.hideScreenOffset = -(screenPos + size) / safeViewSize;
    this.isActive = this.ratio >= -1 && this.ratio <= 1;
  }
}

class ScrollPane {
  constructor() {
    this.id = 0;
    this.lockOnDirection = true;
    this.isActive = false;
    this.canOvershoot = false;

    this.x = 0;
    this.y = 0;

    this.viewDom = null;
    this.contentDom = null;
    this.isVertical = true;

    this.targetScrollPixel = 0;
    this.scrollPixel = 0;
    this.velocityPixel = 0;
    this.scrollViewDelta = 0;

    this.viewWidthPixel = 0;
    this.viewHeightPixel = 0;
    this.contentSize = 0;
    this.contentSizePixel = 0;
    this.scrollView = 0;
    this.progress = 0;

    this.minScrollPixel = 0.1;
    this.viewSizePixel = 1;
    this.scrollMultiplier = 1;

    this.domRanges = new Map();
    this.useResizeObserver = true;

    this.tick = -1;
    this.lastResizeTick = -1;
    this.resizeObserveTick = -1;
    this.hasResizeObserved = false;

    this.dragHistory = [];
    this.dragHistoryMaxTime = 0.1;

    this.isWheelScrolling = false;
    this.isScrolling = false;

    this.frictionCoeffFrom = 2.1;
    this.frictionCoeffTo = 1.9;
    this.frictionCoeffWeightDivisor = 5;
    this.minVelocity = 0.05;
    this.wheelEaseCoeff = 12;

    this._resizeObserver = null;
    this._onKeyDownBound = null;
    this._lastDomX = NaN;
    this._lastDomY = NaN;
  }

  init(opts = {}) {
    Object.assign(this, opts);

    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }

    if (
      this.contentDom &&
      this.useResizeObserver &&
      typeof window !== 'undefined' &&
      window.ResizeObserver
    ) {
      this._resizeObserver = new ResizeObserver(this._onResizeObserve.bind(this));
      this._resizeObserver.observe(this.contentDom);
    }

    if (typeof document !== 'undefined') {
      if (this._onKeyDownBound) {
        document.documentElement.removeEventListener('keydown', this._onKeyDownBound);
      }
      this._onKeyDownBound = (event) => {
        if (!this.isMoveable) return;
        const target = event.target;
        if (target && target.tagName) {
          const tag = target.tagName.toLowerCase();
          if (
            tag === 'input' ||
            tag === 'textarea' ||
            tag === 'select' ||
            target.isContentEditable
          ) {
            return;
          }
        }

        if (event.key === 'ArrowUp') {
          event.preventDefault();
          this.scrollToPixel(this.scrollPixel - 100);
        } else if (event.key === 'ArrowDown') {
          event.preventDefault();
          this.scrollToPixel(this.scrollPixel + 100);
        } else if (event.key === 'PageUp') {
          event.preventDefault();
          this.scrollToPixel(this.scrollPixel - this.viewSizePixel);
        } else if (event.key === 'PageDown') {
          event.preventDefault();
          this.scrollToPixel(this.scrollPixel + this.viewSizePixel);
        } else if (event.key === 'Home') {
          event.preventDefault();
          this.scrollToPixel(0);
        } else if (event.key === 'End') {
          event.preventDefault();
          this.scrollToPixel(this.contentSizePixel);
        }
      };
      document.documentElement.addEventListener('keydown', this._onKeyDownBound);
    }
  }

  destroy() {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._onKeyDownBound && typeof document !== 'undefined') {
      document.documentElement.removeEventListener('keydown', this._onKeyDownBound);
      this._onKeyDownBound = null;
    }
    this.domRanges.clear();
    this.dragHistory.length = 0;
  }

  _onResizeObserve() {
    this.hasResizeObserved = true;
    this.resizeObserveTick = this.tick;
  }

  getDomRange(elem, offset = 0, force = false) {
    const isPair = Array.isArray(elem);
    if (!elem || (isPair && (!elem[0] || !elem[1]))) {
      return new ScrollDomRange(elem, this.isVertical);
    }

    let key;
    if (isPair) {
      const u0 = (elem[0].__uuid = elem[0].__uuid || uuidHash++);
      const u1 = (elem[1].__uuid = elem[1].__uuid || uuidHash++);
      key = u0 * 65536 + u1;
    } else {
      key = elem.__uuid = elem.__uuid || uuidHash++;
    }

    let range = this.domRanges.get(key);
    if (!range) {
      range = new ScrollDomRange(elem, this.isVertical);
      this.domRanges.set(key, range);
    }

    range.update(this.scrollPixel, this.viewSizePixel, offset, force);
    return range;
  }

  scrollTo(elOrId, offset = 0, immediate = false) {
    const elem =
      typeof elOrId === 'string'
        ? document.getElementById(elOrId)
        : elOrId;

    if (elem) {
      const range = this.getDomRange(elem);
      this.scrollToPixel(range.top + offset * this.viewSizePixel, immediate);
    }
  }

  scrollToPixel(pixel = 0, immediate = false) {
    const clamped = this._clampScrollPixel(pixel);
    if (immediate) {
      this.resetScroll(clamped);
      this.progress = this.contentSize > 0 ? clamped / this.contentSizePixel : 0;
    } else {
      this.resetScroll(this.scrollPixel);
      this.targetScrollPixel = clamped;
      this.isWheelScrolling = true;
    }
    this.syncDom();
  }

  getEaseInOutOffset(scrollOffset, size, hold = 0, easeAmount = 0.5) {
    const r = 1.5 + easeAmount;
    const totalSpan = (r - 1) * 2 + hold;
    const s = 0;
    const l = r;
    const u = l + hold;
    const h = u + r;
    const d = (size * h) / totalSpan;
    const c = scrollOffset + d * 0.5 - size * 0.5;
    const m = Math.min(1, c / d);

    if (m > 0) {
      const f = m * h;
      let mapped = f;
      if (f > s && f <= l) {
        const p = (f - s) / (l - s);
        mapped = math.cubicBezier(s, (l - s) / 3 + s, 1, 1, p);
      } else if (f > l && f <= u) {
        mapped = 1;
      } else if (f > u && f <= h) {
        const p = (f - u) / (h - u);
        mapped = math.cubicBezier(1, 1, -(h - u) / 3 + 2, 2, p);
      } else if (f > h) {
        mapped = f - totalSpan;
      }
      return ((f - mapped) / totalSpan) * size;
    }
    return 0;
  }

  resize(width, height) {
    this.domRanges.forEach((range) => {
      range.needsUpdate = true;
    });

    if (this.viewDom) {
      const viewRect = this.viewDom.getBoundingClientRect();
      width = viewRect.width;
      height = viewRect.height;
    }

    this.viewWidthPixel = width;
    this.viewHeightPixel = height;

    const viewAxisSize = Math.max(1, this.isVertical ? height : width);

    if (this.contentDom) {
      const contentRect = this.contentDom.getBoundingClientRect();
      const rawContentAxis = this.isVertical ? contentRect.height : contentRect.width;
      this.contentSize = Math.max(0, rawContentAxis / viewAxisSize - 1);
    }

    this.contentSizePixel = Math.floor(this.contentSize * viewAxisSize);
    this.targetScrollPixel = this.contentSizePixel * this.progress;
    this.resetScroll(this.targetScrollPixel);
    this.viewSizePixel = viewAxisSize;
    this.lastResizeTick = this.tick;
    this.syncDom();
  }

  _clampScrollPixel(pixel) {
    return math.clamp(pixel, 0, this.contentSizePixel);
  }

  resetScroll(pixel) {
    this.targetScrollPixel = pixel;
    this.scrollPixel = pixel;
    this.velocityPixel = 0;
    this.dragHistory.length = 0;
  }

  update(dt) {
    if (this.hasResizeObserved) {
      this.hasResizeObserved = false;
      if (this.resizeObserveTick !== this.lastResizeTick) {
        this.resize(this.viewWidthPixel, this.viewHeightPixel);
      }
    }

    const prevScrollView = this.scrollView;
    const isDragging =
      input.isDown &&
      ((!this.lockOnDirection &&
        (input.isDragScrollingY || input.isDragScrollingX)) ||
        (this.isVertical && input.isDragScrollingY) ||
        (!this.isVertical && input.isDragScrollingX));

    let stepDeltaPixel = 0;

    if (input.isDown && !input.wasDown) {
      this.dragHistory.length = 0;
    }

    if (this.isMoveable) {
      let rawInputDelta = 0;
      if (this.isVertical) {
        if (input.isWheelScrolling || input.isDragScrollingY) {
          rawInputDelta = input.deltaScrollY;
        } else if (!this.lockOnDirection && input.isDragScrollingX) {
          rawInputDelta = -input.deltaPixelXY.y + input.deltaWheel;
        }
      } else if (input.isWheelScrolling || input.isDragScrollingX) {
        rawInputDelta = input.deltaScrollX;
      } else if (!this.lockOnDirection && input.isDragScrollingY) {
        rawInputDelta = -input.deltaPixelXY.x + input.deltaWheel;
      }

      rawInputDelta *= this.scrollMultiplier;

      if (input.isWheelScrolling) {
        this.isWheelScrolling = true;
      }

      const now = properties.time;

      if (isDragging) {
        this.dragHistory.push({
          time: now,
          deltaTime: dt,
          deltaPixel: rawInputDelta
        });
        while (
          this.dragHistory.length > 0 &&
          now - this.dragHistory[0].time > this.dragHistoryMaxTime
        ) {
          this.dragHistory.shift();
        }
        this.targetScrollPixel = this.scrollPixel;
        this.isWheelScrolling = false;
        stepDeltaPixel = rawInputDelta;
      } else {
        if (input.isDown) {
          this.resetScroll(this.scrollPixel);
        }

        if (this.isWheelScrolling) {
          this.dragHistory.length = 0;
          this.velocityPixel = 0;
          this.targetScrollPixel = this._clampScrollPixel(
            this.targetScrollPixel + rawInputDelta
          );
          const remaining = this.targetScrollPixel - this.scrollPixel;
          stepDeltaPixel = remaining * (1 - Math.exp(-this.wheelEaseCoeff * dt));
          if (Math.abs(remaining) < this.minScrollPixel) {
            stepDeltaPixel = remaining;
            this.isWheelScrolling = false;
          }
        } else {
          if (this.dragHistory.length > 0) {
            let weightSum = 0;
            let weightedVelSum = 0;
            const firstTime = this.dragHistory[0].time;
            const count = this.dragHistory.length;

            for (let i = 0; i < count; i++) {
              const sample = this.dragHistory[i];
              if (sample.deltaTime > 0) {
                const sampleVel = sample.deltaPixel / sample.deltaTime;
                const recencyFactor =
                  count === 1
                    ? 1
                    : Math.max(0.05, (sample.time - firstTime) / this.dragHistoryMaxTime);
                const weight = sample.deltaTime * recencyFactor;
                weightedVelSum += sampleVel * weight;
                weightSum += weight;
              }
            }

            this.velocityPixel = weightSum > 0 ? weightedVelSum / weightSum : 0;
            this.dragHistory.length = 0;
          }

          const speedNorm = math.clamp(
            Math.abs(
              this.velocityPixel /
                this.viewSizePixel /
                this.frictionCoeffWeightDivisor
            ),
            0,
            1
          );
          const friction = -math.mix(
            this.frictionCoeffFrom,
            this.frictionCoeffTo,
            speedNorm
          );
          this.velocityPixel += friction * this.velocityPixel * dt;
          stepDeltaPixel = this.velocityPixel * dt;
        }
      }
    }

    this.scrollPixel = this._clampScrollPixel(this.scrollPixel + stepDeltaPixel);
    this.scrollView = this.scrollPixel / this.viewSizePixel;
    this.scrollViewDelta = this.scrollView - prevScrollView;
    this.progress =
      this.contentSizePixel > 0 ? this.scrollPixel / this.contentSizePixel : 0;

    if (Math.abs(this.targetScrollPixel - this.scrollPixel) < this.minScrollPixel) {
      this.scrollPixel = this.targetScrollPixel;
    }

    if (Math.abs(this.velocityPixel) <= this.minVelocity) {
      this.velocityPixel = 0;
    }

    this.isScrolling =
      this.targetScrollPixel !== this.scrollPixel ||
      Math.abs(this.velocityPixel) > 0;

    this.syncDom();
    this.tick++;
  }

  syncDom() {
    if (!this.contentDom) return;
    let nextX = 0;
    let nextY = 0;
    if (this.isVertical) {
      nextY = -this.scrollPixel;
    } else {
      nextX = -this.scrollPixel;
    }
    this.x = nextX;
    this.y = nextY;
    if (nextX === this._lastDomX && nextY === this._lastDomY) return;
    this._lastDomX = nextX;
    this._lastDomY = nextY;
    this.contentDom.style.transform = `translate3d(${nextX}px, ${nextY}px, 0px)`;
  }

  get isMoveable() {
    return (
      this.isActive &&
      this.contentSize > 0 &&
      (!this.viewDom || input.hasThroughElem(this.viewDom, 'down'))
    );
  }
}

class ScrollManager extends ScrollPane {
  constructor() {
    super();
    this.domScrollIndicator = null;
    this.domScrollIndicatorHeight = 1;
    this.domScrollIndicatorBar = null;
    this.scrollIndicatorActiveRatio = 0;
    this.lastMouseInteractiveTime = -Infinity;
    this.isIndicatorActive = false;
    this.frameIdx = -1;
    this.MIN_BAR_SCALE_Y = 0.1;

    this.lenis = null;
    this._lenisWrapper = null;
    this._lenisContent = null;
    this._lenisTimeMs = 16;

    this._lastIndicatorOpacity = -1;
    this._lastIndicatorVisible = null;
    this._lastBarHeight = -1;
    this._lastBarOffsetY = NaN;
  }

  init(opts = {}) {
    const contentDom =
      opts.contentDom ||
      (typeof document !== 'undefined'
        ? document.getElementById('pages-container')
        : null);
    const domScrollIndicator =
      opts.domScrollIndicator ||
      (typeof document !== 'undefined'
        ? document.getElementById('scroll-indicator')
        : null);
    const domScrollIndicatorBar =
      opts.domScrollIndicatorBar ||
      (typeof document !== 'undefined'
        ? document.getElementById('scroll-indicator__bar')
        : null);

    super.init({
      ...opts,
      contentDom,
      domScrollIndicator,
      domScrollIndicatorBar,
      canOvershoot: false
    });

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      if (!document.getElementById('noctis-lenis-style') && document.head) {
        const styleEl = document.createElement('style');
        styleEl.id = 'noctis-lenis-style';
        styleEl.textContent =
          '#lenis-wrapper::-webkit-scrollbar{display:none;width:0;height:0;}';
        document.head.appendChild(styleEl);
      }

      let wrapper = document.getElementById('lenis-wrapper');
      if (!wrapper) {
        wrapper = document.createElement('div');
        wrapper.id = 'lenis-wrapper';
        wrapper.setAttribute('aria-hidden', 'true');
        if (document.body) {
          document.body.appendChild(wrapper);
        }
      }
      wrapper.style.cssText =
        'position:fixed;top:0;left:0;width:100%;height:100%;overflow-y:scroll;overflow-x:hidden;opacity:0;pointer-events:none;z-index:-1;scrollbar-width:none;';
      this._lenisWrapper = wrapper;

      let content = document.getElementById('lenis-content');
      if (!content) {
        content = document.createElement('div');
        content.id = 'lenis-content';
        wrapper.appendChild(content);
      } else if (content.parentNode !== wrapper) {
        wrapper.appendChild(content);
      }
      content.style.cssText = 'width:100%;height:100%;pointer-events:none;';
      this._lenisContent = content;

      if (this.lenis) {
        this.lenis.destroy();
        this.lenis = null;
      }

      this.lenis = new Lenis({
        wrapper: this._lenisWrapper,
        content: this._lenisContent,
        eventsTarget: window,
        autoRaf: false,
        autoResize: false,
        smoothWheel: true,
        lerp: 0.075,
        wheelMultiplier: 0.95,
        syncTouch: true,
        syncTouchLerp: 0.075,
        touchMultiplier: 1.2,
        overscroll: false,
        respectReducedMotion: false
      });

      this._lenisTimeMs = 16;
      this.lenis.raf(this._lenisTimeMs);
      this.lenis.stop();
    }
  }

  destroy() {
    if (this.lenis) {
      this.lenis.destroy();
      this.lenis = null;
    }
    if (this._lenisWrapper && this._lenisWrapper.parentNode) {
      this._lenisWrapper.parentNode.removeChild(this._lenisWrapper);
    }
    this._lenisWrapper = null;
    this._lenisContent = null;
    super.destroy();
  }

  resize(width, height) {
    super.resize(width, height);
    if (this.domScrollIndicator) {
      const rect = this.domScrollIndicator.getBoundingClientRect();
      this.domScrollIndicatorHeight = rect.height > 0 ? rect.height : height;
    } else {
      this.domScrollIndicatorHeight = height;
    }

    if (this.lenis && this._lenisWrapper && this._lenisContent) {
      this._lenisWrapper.style.width = `${this.viewWidthPixel}px`;
      this._lenisWrapper.style.height = `${this.viewHeightPixel}px`;
      this._lenisContent.style.height = `${this.contentSizePixel + this.viewSizePixel}px`;
      this.lenis.resize();
      this.lenis.scrollTo(this.targetScrollPixel, { immediate: true, force: true });
      if (Math.abs(this.lenis.scroll - this.targetScrollPixel) > 1e-3) {
        this.lenis.setScroll(this.targetScrollPixel);
        this.lenis.reset();
      }
    }
  }

  scrollToPixel(pixel = 0, immediate = false) {
    const clamped = this._clampScrollPixel(pixel);
    if (this.lenis) {
      this.lenis.scrollTo(clamped, {
        immediate,
        force: true,
        lerp: immediate ? undefined : 0.082
      });
      if (immediate) {
        if (Math.abs(this.lenis.scroll - clamped) > 1e-3) {
          this.lenis.setScroll(clamped);
          this.lenis.reset();
        }
        this.resetScroll(clamped);
        this.scrollView = clamped / this.viewSizePixel;
        this.progress =
          this.contentSizePixel > 0 ? clamped / this.contentSizePixel : 0;
        this.syncDom();
        return;
      }
      this.targetScrollPixel = clamped;
      return;
    }
    super.scrollToPixel(pixel, immediate);
  }

  update(dt) {
    if (this.lenis) {
      if (this.hasResizeObserved) {
        this.hasResizeObserved = false;
        if (this.resizeObserveTick !== this.lastResizeTick) {
          this.resize(this.viewWidthPixel, this.viewHeightPixel);
        }
      }

      if (this.isMoveable) {
        if (this.lenis.isStopped) this.lenis.start();
      } else if (!this.lenis.isStopped) {
        this.lenis.stop();
      }

      const prevScrollView = this.scrollView;
      const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0.016;
      this._lenisTimeMs += safeDt * 1000;
      this.lenis.raf(this._lenisTimeMs);

      this.scrollPixel = this._clampScrollPixel(this.lenis.scroll);
      this.targetScrollPixel = this._clampScrollPixel(this.lenis.targetScroll);
      this.velocityPixel = safeDt > 0 ? this.lenis.velocity / safeDt : 0;
      this.scrollView = this.scrollPixel / this.viewSizePixel;
      this.scrollViewDelta = this.scrollView - prevScrollView;
      this.progress =
        this.contentSizePixel > 0 ? this.scrollPixel / this.contentSizePixel : 0;
      this.isScrolling =
        Boolean(this.lenis.isScrolling) ||
        Math.abs(this.targetScrollPixel - this.scrollPixel) >= this.minScrollPixel;

      this.syncDom();
      this.tick++;
    } else {
      super.update(dt);
    }

    if (Math.abs(this.scrollViewDelta) > 0) {
      this.lastMouseInteractiveTime = properties.time;
      this.isIndicatorActive = true;
    } else if (properties.time > this.lastMouseInteractiveTime + 0.5) {
      this.isIndicatorActive = false;
    }

    this.scrollIndicatorActiveRatio = math.clamp(
      this.scrollIndicatorActiveRatio + (this.isIndicatorActive ? 2 : -2) * dt,
      0,
      1
    );

    const indicatorOpacity =
      this.scrollIndicatorActiveRatio <= 0.002
        ? 0
        : this.scrollIndicatorActiveRatio >= 0.998
          ? 1
          : Math.round(this.scrollIndicatorActiveRatio * 200) / 200;
    const isIndicatorVisible = indicatorOpacity > 0;

    if (this.domScrollIndicator) {
      if (isIndicatorVisible !== this._lastIndicatorVisible) {
        this._lastIndicatorVisible = isIndicatorVisible;
        this.domScrollIndicator.style.visibility = isIndicatorVisible
          ? 'visible'
          : 'hidden';
      }
      if (indicatorOpacity !== this._lastIndicatorOpacity) {
        this._lastIndicatorOpacity = indicatorOpacity;
        this.domScrollIndicator.style.opacity = String(indicatorOpacity);
      }
    }

    if (this.domScrollIndicatorBar && isIndicatorVisible) {
      let barScale = 1;
      let barOffset = 0;
      if (this.contentSize > 0) {
        barScale = Math.max(this.MIN_BAR_SCALE_Y, 1 / (1 + this.contentSize));
        barOffset = (this.scrollView / this.contentSize) * (1 - barScale);
      }
      const barHeight = this.domScrollIndicatorHeight * barScale;
      if (Math.abs(barHeight - this._lastBarHeight) > 0.05) {
        this._lastBarHeight = barHeight;
        this.domScrollIndicatorBar.style.height = `${barHeight}px`;
      }
      const barOffsetY = this.domScrollIndicatorHeight * barOffset;
      if (Math.abs(barOffsetY - this._lastBarOffsetY) > 0.05) {
        this._lastBarOffsetY = barOffsetY;
        this.domScrollIndicatorBar.style.transform = `translate3d(0, ${barOffsetY}px, 0)`;
      }
    }

    this.frameIdx++;
  }

  get isMoveable() {
    return super.isMoveable && properties.startTime > 1.5;
  }
}

const scrollManager = new ScrollManager();

export { ScrollDomRange, ScrollPane, scrollManager };
