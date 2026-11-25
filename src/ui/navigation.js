// ============================================================================
// NOCTIS — Sistema de Navegação por Capítulos, Header Editorial & Orquestrador UI
// Sincronizado com Virtual Scroll (scrollManager) e ciclo de vida do Preloader.
// ============================================================================

import { properties } from '../core/properties.js';
import { browser, settings } from '../core/settings.js';
import { math, ease } from '../core/math.js';
import { scrollManager } from '../scroll/scrollManager.js';
import { injectSVGs } from './svgs.js';
import { preloader } from './preloader.js';

class Navbar {
  constructor() {
    this.domContainer = null;
    this.domWrapper = null;
    this.domItems = [];
    this.isActive = false;
    this.activeRatio = 0;
    this.activeItemIndex = -1;
    this.hoverIndex = -1;
    this.sections = [];
    this._lastActiveRatio = -1;
    this._lastIsMobile = null;
    this._lastContainerVisible = null;
  }

  preInit() {
    if (typeof document === 'undefined') return;

    this.domContainer = document.getElementById('navbar');
    if (!this.domContainer) return;

    this.domWrapper = this.domContainer.querySelector('ul');
    this.domItems = Array.from(this.domContainer.querySelectorAll('li'));
    this.sections = [];

    for (let i = 0; i < this.domItems.length; i++) {
      const item = this.domItems[i];
      item._opacity = 1;
      item._lastOpacity = -1;
      item._lastOffset = -1;
      item._anchor = item.querySelector('a');

      item.addEventListener('click', (event) => {
        event.preventDefault();
        this._onItemClick(i);
      });
      item.addEventListener('mouseenter', () => this._onItemMouseEnter(i));
      item.addEventListener('mouseleave', () => this._onItemMouseLeave());

      const rawSection = item.dataset.section || '';
      const parts = rawSection.split('|');
      const primaryId = parts[0] || '';
      const secondaryId = parts[1] || null;
      const offsetVal = parseFloat(item.dataset.offset || '0');

      this.sections.push({
        id: primaryId,
        secondaryId,
        domElement: primaryId ? document.getElementById(primaryId) : null,
        secondaryDomElement: secondaryId ? document.getElementById(secondaryId) : null,
        offset: Number.isFinite(offsetVal) ? offsetVal : 0,
      });
    }
  }

  _onItemMouseEnter(index) {
    this.hoverIndex = index;
  }

  _onItemMouseLeave() {
    this.hoverIndex = -1;
  }

  _onItemClick(index) {
    const entry = this.sections[index];
    if (!entry) return;

    const targetEl =
      entry.domElement || (entry.id ? document.getElementById(entry.id) : null);
    if (targetEl) {
      entry.domElement = targetEl;
      scrollManager.scrollTo(targetEl, entry.offset);
    }
  }

  _updateActiveItem(index) {
    this.activeItemIndex = index;
    for (let i = 0; i < this.domItems.length; i++) {
      const isCurrent = i === index;
      this.domItems[i].classList.toggle('is-active', isCurrent);
      const anchor = this.domItems[i]._anchor;
      if (anchor) {
        if (isCurrent) {
          anchor.setAttribute('aria-current', 'true');
        } else {
          anchor.removeAttribute('aria-current');
        }
      }
    }
  }

  show() {
    this.isActive = true;
  }

  hide() {
    this.isActive = false;
  }

  resize(_width, _height) {}

  update(dt) {
    if (!this.domContainer || this.domItems.length === 0) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016;
    let currentIndex = 0;

    for (let i = 0; i < this.sections.length; i++) {
      const entry = this.sections[i];
      if (!entry.domElement && entry.id) {
        entry.domElement = document.getElementById(entry.id);
      }
      if (!entry.secondaryDomElement && entry.secondaryId) {
        entry.secondaryDomElement = document.getElementById(entry.secondaryId);
      }

      if (entry.domElement) {
        const range = scrollManager.getDomRange(entry.domElement);
        if (range.isActive) {
          currentIndex = i;
        }
        if (i === this.sections.length - 1) {
          this.isActive = range.hideScreenOffset < -0.5;
        }
      }

      if (entry.secondaryDomElement) {
        const secondaryRange = scrollManager.getDomRange(entry.secondaryDomElement);
        if (secondaryRange.isActive) {
          currentIndex = i;
        }
      }
    }

    if (this.activeItemIndex !== currentIndex) {
      this._updateActiveItem(currentIndex);
    }

    if (properties.isMobileLayout) {
      this.isActive = this.isActive && this.activeItemIndex > 0;
    }

    this.isActive = this.isActive && properties.startTime > 2;
    this.activeRatio = math.saturate(
      this.activeRatio + safeDt * (this.isActive ? 1 : -1)
    );

    const isContainerVisible = this.activeRatio > 0.001;
    if (isContainerVisible !== this._lastContainerVisible) {
      this._lastContainerVisible = isContainerVisible;
      this.domContainer.style.visibility = isContainerVisible ? 'visible' : 'hidden';
    }

    const isMobileLayout = Boolean(properties.isMobileLayout);
    const transformDirty =
      this.activeRatio !== this._lastActiveRatio ||
      isMobileLayout !== this._lastIsMobile;
    if (transformDirty) {
      this._lastActiveRatio = this.activeRatio;
      this._lastIsMobile = isMobileLayout;
    }

    const itemCount = this.domItems.length;
    const centerIdx = (itemCount - 1) * 0.5;
    const windowSpan = 0.8;
    const staggerStep = itemCount > 1 ? (windowSpan / (itemCount - 1)) * 0.3 : 0;
    const isDesktop = !browser.isMobile;

    if (!transformDirty && (!isDesktop || !isContainerVisible)) {
      return;
    }

    for (let i = 0; i < itemCount; i++) {
      const item = this.domItems[i];

      if (transformDirty) {
        const distFromCenter = Math.abs(i - centerIdx);
        const delay = distFromCenter * staggerStep;
        const hiddenOffset = math.fit(
          this.activeRatio,
          delay,
          delay + windowSpan,
          1,
          0,
          ease.cubicOut
        );

        if (
          Math.abs(hiddenOffset - item._lastOffset) > 1e-4 ||
          (hiddenOffset === 0 && item._lastOffset !== 0) ||
          (hiddenOffset === 1 && item._lastOffset !== 1)
        ) {
          item._lastOffset = hiddenOffset;
          if (isMobileLayout) {
            item.style.transform =
              hiddenOffset === 0
                ? 'translate3d(0, 0, 0)'
                : `translate3d(0, calc(${4 * hiddenOffset} * var(--site-padding-y)), 0)`;
          } else {
            item.style.transform =
              hiddenOffset === 0
                ? 'translate3d(0, 0, 0)'
                : `translate3d(calc(${-2 * hiddenOffset} * var(--site-padding-x)), 0, 0)`;
          }
        }
      }

      // Atenuação suave de foco nos itens vizinhos durante hover em desktop
      if (isDesktop && isContainerVisible) {
        const prevOpacity = item._opacity ?? 1;
        let nextOpacity;
        if (this.hoverIndex < 0 || i === this.hoverIndex) {
          nextOpacity = Math.min(1, prevOpacity + 2.4 * safeDt);
        } else {
          const neighborDist = Math.abs(i - this.hoverIndex);
          const targetDim = neighborDist === 1 ? 0.55 : 0.42;
          nextOpacity =
            prevOpacity > targetDim
              ? Math.max(targetDim, prevOpacity - 2.4 * safeDt)
              : Math.min(targetDim, prevOpacity + 2.4 * safeDt);
        }
        item._opacity = nextOpacity;
        if (
          Math.abs(nextOpacity - item._lastOpacity) > 1e-3 ||
          (nextOpacity === 1 && item._lastOpacity !== 1)
        ) {
          item._lastOpacity = nextOpacity;
          item.style.opacity = nextOpacity === 1 ? '1' : String(nextOpacity);
        }
      }
    }
  }
}

class Header {
  constructor() {
    this.isActive = true;
    this.isDarkTheme = true;
    this.domContainer = null;
    this.domLogo = null;
    this.domLogoAnchor = null;
    this.domKicker = null;
    this.domMobileLogo = null;
    this.domMobileLogoAnchor = null;
    this.domCTA = null;
    this.domMobileCTA = null;
    this.domMobileWrapper = null;
    this._lastEnterRatio = -1;
    this._lastMobileBgRatio = -1;
    this._lastContainerVisible = null;
  }

  preInit() {
    if (typeof document === 'undefined') return;

    this.domContainer = document.getElementById('site-header');
    if (!this.domContainer) return;

    this.domLogo = this.domContainer.querySelector('#site-header__logo');
    this.domLogoAnchor = this.domLogo ? this.domLogo.querySelector('a') : null;
    this.domKicker = this.domContainer.querySelector('#site-header__kicker');

    this.domMobileLogo = this.domContainer.querySelector('#site-header__mobile-logo');
    this.domMobileLogoAnchor = this.domMobileLogo
      ? this.domMobileLogo.querySelector('a')
      : null;

    this.domCTA = this.domContainer.querySelector('#site-header__cta');
    this.domMobileCTA = this.domContainer.querySelector('#site-header__mobile-cta');
    this.domMobileWrapper = this.domContainer.querySelector('#site-header__mobile');

    const handleScrollTop = (event) => {
      event.preventDefault();
      scrollManager.scrollTo('home-hero', 0);
    };

    if (this.domLogoAnchor) {
      this.domLogoAnchor.addEventListener('click', handleScrollTop);
    }
    if (this.domMobileLogoAnchor) {
      this.domMobileLogoAnchor.addEventListener('click', handleScrollTop);
    }

    this._bindVirtualAnchor(this.domCTA);
    this._bindVirtualAnchor(this.domMobileCTA);
  }

  _bindVirtualAnchor(anchorEl) {
    if (!anchorEl) return;
    anchorEl.addEventListener('click', (event) => {
      const href = anchorEl.getAttribute('href') || '';
      if (href.startsWith('#') && href.length > 1) {
        const targetId = href.slice(1);
        const targetEl = document.getElementById(targetId);
        if (targetEl) {
          event.preventDefault();
          scrollManager.scrollTo(targetEl, 0);
        }
      }
    });
  }

  show() {
    this.isActive = true;
  }

  hide() {
    this.isActive = false;
  }

  resize(_width, _height) {}

  update(_dt) {
    if (!this.domContainer) return;

    const enterRatio = math.fit(properties.startTime, 2, 3, 0, 1, ease.cubicOut);
    const mobileBgRatio = math.fit(properties.startTime, 3, 4, 0, 1, ease.cubicOut);

    const isHeaderVisible = enterRatio > 0.001;
    if (isHeaderVisible !== this._lastContainerVisible) {
      this._lastContainerVisible = isHeaderVisible;
      this.domContainer.style.visibility = isHeaderVisible ? 'visible' : 'hidden';
    }

    if (enterRatio !== this._lastEnterRatio) {
      this._lastEnterRatio = enterRatio;
      const yPercent = math.mix(-100, 0, enterRatio);
      const translateStr =
        enterRatio >= 1 ? 'translateY(0%)' : `translateY(${yPercent}%)`;
      const opacityStr =
        enterRatio >= 1 ? '1' : enterRatio <= 0 ? '0' : String(enterRatio);

      if (this.domLogo) {
        this.domLogo.style.transform = translateStr;
        this.domLogo.style.opacity = opacityStr;
      }

      if (this.domMobileLogo) {
        this.domMobileLogo.style.transform = translateStr;
        this.domMobileLogo.style.opacity = opacityStr;
      }

      if (this.domCTA) {
        this.domCTA.style.transform = translateStr;
        this.domCTA.style.opacity = opacityStr;
      }

      if (this.domMobileCTA) {
        this.domMobileCTA.style.transform = translateStr;
        this.domMobileCTA.style.opacity = opacityStr;
      }

      if (this.domKicker) {
        this.domKicker.style.transform = translateStr;
        this.domKicker.style.opacity = opacityStr;
      }
    }

    if (this.domMobileWrapper && mobileBgRatio !== this._lastMobileBgRatio) {
      this._lastMobileBgRatio = mobileBgRatio;
      this.domMobileWrapper.style.setProperty('--bg-opacity', String(mobileBgRatio));
    }
  }
}

class UI {
  _syncViewportHeight(height) {
    if (typeof document === 'undefined') return;
    const rawH =
      (Number.isFinite(height) && height > 0 ? height : 0) ||
      properties.viewportHeight ||
      (typeof window !== 'undefined' ? window.innerHeight : 1080);
    document.documentElement.style.setProperty('--vh', `${rawH * 0.01}px`);
  }

  preInit() {
    if (typeof document === 'undefined') return;

    document.documentElement.classList.remove('no-js');
    document.documentElement.classList.add('is-ready');

    injectSVGs();
    this._syncViewportHeight(properties.viewportHeight);

    preloader.preInit();
    navbar.preInit();
    header.preInit();

    if (settings.HIDE_UI) {
      const uiRoot = document.getElementById('ui');
      if (uiRoot) {
        uiRoot.classList.add('is-hidden');
        uiRoot.style.opacity = '0';
        uiRoot.style.visibility = 'hidden';
      }
    }
  }

  preload(initCallback, startCallback) {
    preloader.show(initCallback, startCallback);
  }

  init() {
    injectSVGs();
  }

  start() {
    preloader.hide();
  }

  resize(width, height) {
    this._syncViewportHeight(height);
    preloader.resize(width, height);
    navbar.resize(width, height);
    header.resize(width, height);
  }

  update(dt) {
    preloader.update(dt);
    navbar.update(dt);
    header.update(dt);
  }
}

const navbar = new Navbar();
const header = new Header();
const ui = new UI();

export { Navbar, Header, UI, navbar, header, ui };
