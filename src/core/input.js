import { Vector2 } from 'three';
import { browser } from './settings.js';
import { properties, Signal } from './properties.js';
import { math, SecondOrderDynamics } from './math.js';

const PIXEL_STEP = 10;
const LINE_HEIGHT = 40;
const PAGE_HEIGHT = 800;

const _wheelOut = { spinX: 0, spinY: 0, pixelX: 0, pixelY: 0 };
const _syntheticTouch = {
  clientX: 0,
  clientY: 0,
  target: null,
  button: 0,
  originalEvent: null
};

function normalizeWheel(event) {
  let spinX = 0;
  let spinY = 0;
  let pixelX = 0;
  let pixelY = 0;

  if ('detail' in event) spinY = event.detail;
  if ('wheelDelta' in event) spinY = -event.wheelDelta / 120;
  if ('wheelDeltaY' in event) spinY = -event.wheelDeltaY / 120;
  if ('wheelDeltaX' in event) spinX = -event.wheelDeltaX / 120;
  if ('axis' in event && event.axis === event.HORIZONTAL_AXIS) {
    spinX = spinY;
    spinY = 0;
  }

  pixelX = spinX * PIXEL_STEP;
  pixelY = spinY * PIXEL_STEP;

  if ('deltaY' in event) pixelY = event.deltaY;
  if ('deltaX' in event) pixelX = event.deltaX;

  if ((pixelX || pixelY) && event.deltaMode) {
    if (event.deltaMode === 1) {
      pixelX *= LINE_HEIGHT;
      pixelY *= LINE_HEIGHT;
    } else {
      pixelX *= PAGE_HEIGHT;
      pixelY *= PAGE_HEIGHT;
    }
  }

  if (pixelX && !spinX) spinX = pixelX < 1 ? -1 : 1;
  if (pixelY && !spinY) spinY = pixelY < 1 ? -1 : 1;

  _wheelOut.spinX = spinX;
  _wheelOut.spinY = spinY;
  _wheelOut.pixelX = pixelX;
  _wheelOut.pixelY = pixelY;
  return _wheelOut;
}

class Input {
  constructor() {
    this.onDowned = new Signal();
    this.onMoved = new Signal();
    this.onUped = new Signal();
    this.onClicked = new Signal();
    this.onWheeled = new Signal();
    this.onXScrolled = new Signal();
    this.onYScrolled = new Signal();

    this.wasDown = false;
    this.isDown = false;
    this.downTime = 0;
    this.hasClicked = false;
    this.hasMoved = false;
    this.hadMoved = false;
    this.movedThisFrame = false;
    this.justClicked = false;
    this._hasInitializedPointer = false;

    this.mouseXY = new Vector2(0, 0);
    this._prevMouseXY = new Vector2(0, 0);
    this.prevMouseXY = new Vector2(0, 0);

    this.mousePixelXY = new Vector2(0, 0);
    this._prevMousePixelXY = new Vector2(0, 0);
    this.prevMousePixelXY = new Vector2(0, 0);

    // Aliases sincronizados para contratos pixelXY / mousePixelXY
    this.pixelXY = this.mousePixelXY;
    this.prevPixelXY = this.prevMousePixelXY;

    this.downXY = new Vector2(0, 0);
    this.downPixelXY = new Vector2(0, 0);
    this.deltaXY = new Vector2(0, 0);
    this.deltaPixelXY = new Vector2(0, 0);
    this.deltaDownXY = new Vector2(0, 0);
    this.deltaDownPixelXY = new Vector2(0, 0);
    this.deltaDownPixelDistance = 0;

    this.deltaWheel = 0;
    this.deltaDragScrollX = 0;
    this.deltaScrollX = 0;
    this.deltaDragScrollY = 0;
    this.deltaScrollY = 0;

    this.isDragScrollingX = false;
    this.isDragScrollingY = false;
    this.isWheelScrolling = false;

    this.dragScrollXMomentum = 0;
    this.dragScrollYMomentum = 0;
    this.dragScrollMomentumMultiplier = 10;
    this.canDesktopDragScroll = false;
    this.needsCheckDragScrollDirection = false;
    this.lastScrollXDirection = 0;
    this.lastScrollYDirection = 0;

    this.easedMouseDynamics = {};
    this.dragScrollDynamic = null;

    this.downThroughElems = [];
    this.currThroughElems = [];
    this.prevThroughElems = [];
    this.clickThroughElems = [];

    this._hasBoundEvents = false;
  }

  preInit() {
    if (this._hasBoundEvents || typeof document === 'undefined') return;
    this._hasBoundEvents = true;

    const docEl = document.documentElement;
    docEl.addEventListener('mousedown', this._onDown.bind(this), { passive: true });
    docEl.addEventListener('touchstart', this._getTouchBound(this, this._onDown), { passive: true });
    docEl.addEventListener('mouseenter', this._onEnter.bind(this), { passive: true });
    docEl.addEventListener('mousemove', this._onMove.bind(this), { passive: true });
    docEl.addEventListener('touchmove', this._getTouchBound(this, this._onMove, true), { passive: false });
    docEl.addEventListener('mouseup', this._onUp.bind(this), { passive: true });
    docEl.addEventListener('touchend', this._getTouchBound(this, this._onUp), { passive: true });
    docEl.addEventListener('touchcancel', this._getTouchBound(this, this._onUp), { passive: true });
    docEl.addEventListener('wheel', this._onWheel.bind(this), { passive: false });
    docEl.addEventListener('dragend', this._onUp.bind(this), { passive: true });

    this.addEasedInput('default', 1.35, 0.5, 1.25);
    this.dragScrollDynamic = this.addEasedInput('dragScroll', 2.0, 1.0, 1.0);

    this.onUped.addOnce(() => {
      properties.onFirstClicked.dispatch();
    });
  }

  init() {}

  resize() {
    for (const key in this.easedMouseDynamics) {
      this.easedMouseDynamics[key].reset();
    }
  }

  addEasedInput(name, f = 1.5, z = 0.8, r = 2) {
    const dyn = new SecondOrderDynamics(new Vector2(0, 0), f, z, r);
    this.easedMouseDynamics[name] = dyn;
    return dyn;
  }

  update(dt) {
    for (const key in this.easedMouseDynamics) {
      const dyn = this.easedMouseDynamics[key];
      dyn.target.copy(this.mouseXY);
      dyn.update(dt);
    }
  }

  postUpdate() {
    this.prevThroughElems.length = 0;
    for (let i = 0; i < this.currThroughElems.length; i++) {
      this.prevThroughElems.push(this.currThroughElems[i]);
    }

    this.deltaWheel = 0;
    this.deltaDragScrollX = 0;
    this.deltaDragScrollY = 0;
    this.deltaScrollX = 0;
    this.deltaScrollY = 0;
    this.dragScrollXMomentum = 0;
    this.dragScrollYMomentum = 0;
    this.deltaXY.set(0, 0);
    this.deltaPixelXY.set(0, 0);
    this.prevMouseXY.copy(this.mouseXY);
    this.prevMousePixelXY.copy(this.mousePixelXY);
    this.hadMoved = this.hasMoved;
    this.movedThisFrame = false;
    this.wasDown = this.isDown;
    this.justClicked = false;
    this.isWheelScrolling = false;
  }

  _syncPointerWithoutDelta(event) {
    this._getInputXY(event, this.mouseXY);
    this._getInputPixelXY(event, this.mousePixelXY);
    this._prevMouseXY.copy(this.mouseXY);
    this.prevMouseXY.copy(this.mouseXY);
    this._prevMousePixelXY.copy(this.mousePixelXY);
    this.prevMousePixelXY.copy(this.mousePixelXY);
    this.deltaXY.set(0, 0);
    this.deltaPixelXY.set(0, 0);
    this._hasInitializedPointer = true;
  }

  _onEnter(event) {
    if (!event) return;
    this._syncPointerWithoutDelta(event);
  }

  _onWheel(event) {
    if (event.cancelable) {
      event.preventDefault();
    }
    let dy = normalizeWheel(event).pixelY;
    dy = math.clamp(dy, -200, 200);
    this.deltaWheel += dy;
    this.deltaScrollX = this.deltaDragScrollX + this.deltaWheel;
    this.deltaScrollY = this.deltaDragScrollY + this.deltaWheel;
    this.lastScrollXDirection = this.deltaWheel > 0 ? 1 : -1;
    this.lastScrollYDirection = this.deltaWheel > 0 ? 1 : -1;
    this.isWheelScrolling = true;

    this.onWheeled.dispatch(event.target);
    this.onXScrolled.dispatch(event.target);
    this.onYScrolled.dispatch(event.target);
  }

  _onDown(event) {
    if (event.button === 2 || event.button === 1) return;
    this.isDown = true;
    this.downTime = Date.now();
    this.prevThroughElems.length = 0;
    this._setThroughElementsByEvent(event, this.downThroughElems);
    this._getInputXY(event, this.downXY);
    this._getInputPixelXY(event, this.downPixelXY);
    this._prevMouseXY.copy(this.downXY);
    this.prevMouseXY.copy(this.downXY);
    this._prevMousePixelXY.copy(this.downPixelXY);
    this.prevMousePixelXY.copy(this.downPixelXY);
    this._hasInitializedPointer = true;
    this.deltaXY.set(0, 0);
    this.deltaPixelXY.set(0, 0);
    this._getInputXY(event, this.mouseXY);
    if (this.dragScrollDynamic) {
      this.dragScrollDynamic.reset(this.mouseXY);
    }
    this.isDragScrollingX = false;
    this.isDragScrollingY = false;
    this.needsCheckDragScrollDirection = false;
    this._onMove(event);
    this.onDowned.dispatch(event);
    this.needsCheckDragScrollDirection = true;
  }

  _onMove(event) {
    if (event.button === 2 || event.button === 1) return;

    if (!this._hasInitializedPointer) {
      this._syncPointerWithoutDelta(event);
      for (const key in this.easedMouseDynamics) {
        this.easedMouseDynamics[key].reset(this.mouseXY);
      }
      this._setThroughElementsByEvent(event, this.currThroughElems);
      this.onMoved.dispatch(event);
      return;
    }

    this._getInputXY(event, this.mouseXY);
    this._getInputPixelXY(event, this.mousePixelXY);

    this.deltaXY.copy(this.mouseXY).sub(this._prevMouseXY);
    this.deltaPixelXY.copy(this.mousePixelXY).sub(this._prevMousePixelXY);
    this._prevMouseXY.copy(this.mouseXY);
    this._prevMousePixelXY.copy(this.mousePixelXY);

    if (this.deltaXY.lengthSq() > 0) {
      this.hasMoved = true;
      this.movedThisFrame = true;
    }

    if (this.isDown) {
      this.deltaDownXY.copy(this.mouseXY).sub(this.downXY);
      this.deltaDownPixelXY.copy(this.mousePixelXY).sub(this.downPixelXY);
      this.deltaDownPixelDistance = this.deltaDownPixelXY.length();

      if (browser.isMobile || this.canDesktopDragScroll) {
        if (this.needsCheckDragScrollDirection && this.deltaPixelXY.lengthSq() > 0) {
          this.isDragScrollingX = Math.abs(this.deltaPixelXY.x) > Math.abs(this.deltaPixelXY.y);
          this.isDragScrollingY = !this.isDragScrollingX;
          this.needsCheckDragScrollDirection = false;
        }
        if (this.isDragScrollingX) {
          this.deltaDragScrollX += -this.deltaPixelXY.x;
          this.deltaScrollX += -this.deltaPixelXY.x + this.deltaWheel;
          this.lastScrollXDirection = this.deltaDragScrollX > 0 ? 1 : -1;
          this.onXScrolled.dispatch(event.target);
        }
        if (this.isDragScrollingY) {
          this.deltaDragScrollY += -this.deltaPixelXY.y;
          this.deltaScrollY += -this.deltaPixelXY.y + this.deltaWheel;
          this.lastScrollYDirection = this.deltaDragScrollY > 0 ? 1 : -1;
          this.onYScrolled.dispatch(event.target);
        }
      }
    }

    this._setThroughElementsByEvent(event, this.currThroughElems);
    this.onMoved.dispatch(event);
  }

  _onUp(event) {
    if (event.button === 2 || event.button === 1 || !this.isDown) return;
    const dx = event.clientX - this.downPixelXY.x;
    const dy = event.clientY - this.downPixelXY.y;

    if (Math.sqrt(dx * dx + dy * dy) < 40 && Date.now() - this.downTime < 300) {
      this._setThroughElementsByEvent(event, this.clickThroughElems);
      this._getInputXY(event, this.mouseXY);
      this.hasClicked = true;
      this.justClicked = true;
      this.onClicked.dispatch(event);
    }

    this.deltaDownXY.set(0, 0);
    this.deltaDownPixelXY.set(0, 0);
    this.deltaDownPixelDistance = 0;

    if (this.dragScrollDynamic) {
      this.dragScrollXMomentum =
        this.dragScrollDynamic.valueVel.y *
        properties.viewportWidth *
        this.dragScrollMomentumMultiplier *
        properties.deltaTime;
      this.dragScrollYMomentum =
        this.dragScrollDynamic.valueVel.y *
        properties.viewportHeight *
        this.dragScrollMomentumMultiplier *
        properties.deltaTime;
    }

    this.isDown = false;
    this.needsCheckDragScrollDirection = false;
    this.onUped.dispatch(event);
  }

  _getTouchBound(ctx, handler, preventDefault = false) {
    return function onTouchEvent(event) {
      if (preventDefault && event.cancelable && event.preventDefault) {
        event.preventDefault();
      }
      const touch = (event.changedTouches && event.changedTouches[0]) || (event.touches && event.touches[0]);
      if (!touch) return;
      _syntheticTouch.clientX = touch.clientX;
      _syntheticTouch.clientY = touch.clientY;
      _syntheticTouch.target = event.target;
      _syntheticTouch.button = 0;
      _syntheticTouch.originalEvent = event;
      handler.call(ctx, _syntheticTouch);
    };
  }

  _getInputXY(event, out) {
    const vw = Math.max(1, properties.viewportWidth);
    const vh = Math.max(1, properties.viewportHeight);
    return out.set((event.clientX / vw) * 2 - 1, 1 - (event.clientY / vh) * 2);
  }

  _getInputPixelXY(event, out) {
    return out.set(event.clientX, event.clientY);
  }

  _setThroughElementsByEvent(event, list) {
    list.length = 0;
    let node = event && event.target;
    while (node && node.parentNode) {
      list.push(node);
      node = node.parentNode;
    }
  }

  hasThroughElem(elem, type = 'curr') {
    const list = this[`${type}ThroughElems`] || this.currThroughElems;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i] === elem) return true;
    }
    return false;
  }

  hasThroughElemWithClass(className, type = 'curr') {
    const list = this[`${type}ThroughElems`] || this.currThroughElems;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].classList && list[i].classList.contains(className)) {
        return list[i];
      }
    }
    return null;
  }
}

export const input = new Input();
