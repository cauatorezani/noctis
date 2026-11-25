const ELEMENT_STATE = new WeakMap();
const WORD_META = new WeakMap();

const DEFAULT_SETTINGS = {
  splitClass: '',
  lineClass: 'line',
  wordClass: 'word',
  charClass: 'char',
  types: 'lines, words, chars',
  tagName: 'div'
};

const graphemeSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('pt-BR', { granularity: 'grapheme' })
    : null;

function splitGraphemes(text) {
  if (!text) return [];
  if (graphemeSegmenter) {
    const out = [];
    for (const seg of graphemeSegmenter.segment(text)) {
      out.push(seg.segment);
    }
    return out;
  }
  return Array.from(text);
}

function parseTypes(typesInput) {
  if (typesInput === undefined || typesInput === null) {
    return { none: false, lines: true, words: true, chars: true };
  }
  const raw = Array.isArray(typesInput) ? typesInput.join(',') : String(typesInput);
  if (!raw.trim()) {
    return { none: true, lines: false, words: false, chars: false };
  }
  const hasLines = /line/i.test(raw);
  const hasWords = /word/i.test(raw);
  const hasChars = /char/i.test(raw);
  const none = !hasLines && !hasWords && !hasChars;
  return {
    none,
    lines: hasLines,
    words: hasWords,
    chars: hasChars
  };
}

function resolveTargetElements(target) {
  if (!target) return [];
  if (typeof target === 'string') {
    if (typeof document === 'undefined') return [];
    const trimmed = target.trim();
    if (/^#[a-zA-Z][\w-]*$/.test(trimmed)) {
      const byId = document.getElementById(trimmed.slice(1));
      return byId ? [byId] : [];
    }
    return Array.from(document.querySelectorAll(trimmed));
  }
  if (target.nodeType === 1) {
    return [target];
  }
  if (typeof target.length === 'number') {
    return Array.from(target).filter((node) => node && node.nodeType === 1);
  }
  return [];
}

function buildClassName(baseClass, extraClass) {
  if (baseClass && extraClass) return `${baseClass} ${extraClass}`.trim();
  return (baseClass || extraClass || '').trim();
}

function createSplitUnit(tagName, className, inlineStyle, textContent = null) {
  const el = document.createElement(tagName);
  if (className) el.className = className;
  if (inlineStyle) el.style.cssText = inlineStyle;
  if (textContent !== null) el.textContent = textContent;
  return el;
}

function splitTextNode(textNode, settings, typeFlags) {
  const rawText = textNode.nodeValue || '';
  if (!/\S/.test(rawText)) {
    return { words: [], chars: [], tempWords: [] };
  }

  const fragment = document.createDocumentFragment();
  const hasLeadingSpace = /^\s/.test(rawText);
  const hasTrailingSpace = /\s$/.test(rawText);
  const tokens = rawText.trim().replace(/\s+/g, ' ').split(' ');

  const words = [];
  const chars = [];
  const tempWords = [];

  const wordClass = buildClassName(settings.wordClass, settings.splitClass);
  const charClass = buildClassName(settings.splitClass, settings.charClass);
  const needWordWrappers = typeFlags.words || typeFlags.lines;

  if (hasLeadingSpace) {
    fragment.appendChild(document.createTextNode(' '));
  }

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    let charElements = null;

    if (typeFlags.chars) {
      const graphemes = splitGraphemes(token);
      charElements = new Array(graphemes.length);
      for (let c = 0; c < graphemes.length; c++) {
        const charEl = createSplitUnit(
          settings.tagName,
          charClass,
          'display: inline-block;',
          graphemes[c]
        );
        charElements[c] = charEl;
        chars.push(charEl);
      }
    }

    if (needWordWrappers) {
      const wordEl = createSplitUnit(
        settings.tagName,
        wordClass,
        'display: inline-block;'
      );
      if (charElements) {
        for (let c = 0; c < charElements.length; c++) {
          wordEl.appendChild(charElements[c]);
        }
      } else {
        wordEl.textContent = token;
      }

      WORD_META.set(wordEl, {
        isTempWord: !typeFlags.words,
        hasSpaceAfter: i < tokens.length - 1 || hasTrailingSpace
      });

      fragment.appendChild(wordEl);
      if (typeFlags.words) {
        words.push(wordEl);
      } else {
        tempWords.push(wordEl);
      }
    } else if (charElements) {
      for (let c = 0; c < charElements.length; c++) {
        fragment.appendChild(charElements[c]);
      }
    }

    if (i < tokens.length - 1) {
      fragment.appendChild(document.createTextNode(' '));
    }
  }

  if (hasTrailingSpace) {
    fragment.appendChild(document.createTextNode(' '));
  }

  if (textNode.parentNode) {
    textNode.parentNode.replaceChild(fragment, textNode);
  }

  return { words, chars, tempWords };
}

function splitNodeRecursive(node, settings, typeFlags, isRoot = false) {
  const collectedWords = [];
  const collectedChars = [];

  if (!node) return { words: collectedWords, chars: collectedChars };

  if (node.nodeType === 3) {
    const res = splitTextNode(node, settings, typeFlags);
    return { words: res.words, chars: res.chars };
  }

  if (node.nodeType !== 1 && node.nodeType !== 11) {
    return { words: collectedWords, chars: collectedChars };
  }

  if (!isRoot && node.nodeType === 1 && node.tagName.toLowerCase() !== 'br') {
    node.style.display = 'inline-block';
    node.style.position = 'relative';
  }

  const children = Array.from(node.childNodes);
  for (let i = 0; i < children.length; i++) {
    const childResult = splitNodeRecursive(children[i], settings, typeFlags, false);
    for (let w = 0; w < childResult.words.length; w++) {
      collectedWords.push(childResult.words[w]);
    }
    for (let c = 0; c < childResult.chars.length; c++) {
      collectedChars.push(childResult.chars[c]);
    }
  }

  return { words: collectedWords, chars: collectedChars };
}

function unwrapTemporaryWords(container) {
  const children = Array.from(container.children);
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const meta = WORD_META.get(child);
    if (meta && meta.isTempWord) {
      const frag = document.createDocumentFragment();
      while (child.firstChild) {
        frag.appendChild(child.firstChild);
      }
      WORD_META.delete(child);
      container.replaceChild(frag, child);
    } else if (child.children && child.children.length > 0) {
      unwrapTemporaryWords(child);
    }
  }
}

function groupElementLines(rootEl, settings, typeFlags) {
  const directItems = Array.from(rootEl.children);
  if (directItems.length === 0) return [];

  const computed =
    typeof window !== 'undefined' && window.getComputedStyle
      ? window.getComputedStyle(rootEl)
      : null;
  const textAlign = computed ? computed.textAlign || 'start' : 'start';
  const fontSize = computed ? parseFloat(computed.fontSize) || 16 : 16;
  const lineThreshold = Math.max(2, fontSize * 0.22);

  // Passe unico de leitura de layout (Batch Read — zero layout thrashing)
  const measurements = new Array(directItems.length);
  for (let i = 0; i < directItems.length; i++) {
    const el = directItems[i];
    const isBr = el.tagName.toLowerCase() === 'br';
    measurements[i] = {
      el,
      isBr,
      top: isBr ? null : el.offsetTop
    };
  }

  const lineBuckets = [];
  let currentBucket = [];
  let currentLineTop = null;
  let forceNewLine = false;

  for (let i = 0; i < measurements.length; i++) {
    const item = measurements[i];
    if (item.isBr) {
      if (currentBucket.length > 0) {
        lineBuckets.push(currentBucket);
        currentBucket = [];
      }
      forceNewLine = true;
      currentLineTop = null;
      continue;
    }

    if (
      forceNewLine ||
      currentLineTop === null ||
      Math.abs(item.top - currentLineTop) >= lineThreshold
    ) {
      if (currentBucket.length > 0) {
        lineBuckets.push(currentBucket);
      }
      currentBucket = [item.el];
      currentLineTop = item.top;
      forceNewLine = false;
    } else {
      currentBucket.push(item.el);
    }
  }

  if (currentBucket.length > 0) {
    lineBuckets.push(currentBucket);
  }

  // Passe unico de escrita no DOM (Batch Write via DocumentFragment)
  const lineClass = buildClassName(settings.splitClass, settings.lineClass);
  const lineStyle = `display: block; text-align: ${textAlign}; width: 100%;`;
  const fragment = document.createDocumentFragment();
  const createdLines = new Array(lineBuckets.length);

  for (let l = 0; l < lineBuckets.length; l++) {
    const bucket = lineBuckets[l];
    const lineEl = createSplitUnit(settings.tagName, lineClass, lineStyle);

    for (let w = 0; w < bucket.length; w++) {
      const unit = bucket[w];
      lineEl.appendChild(unit);
      if (w < bucket.length - 1) {
        lineEl.appendChild(document.createTextNode(' '));
      }
    }

    if (!typeFlags.words) {
      unwrapTemporaryWords(lineEl);
    }

    fragment.appendChild(lineEl);
    createdLines[l] = lineEl;
  }

  rootEl.textContent = '';
  rootEl.appendChild(fragment);

  return createdLines;
}

class SplitType {
  static create(target, options) {
    return new SplitType(target, options);
  }

  static revert(target) {
    const elements = resolveTargetElements(target);
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      const state = ELEMENT_STATE.get(el);
      if (state && state.isSplit) {
        el.innerHTML = state.originalHTML;
        el.style.width = state.cssWidth || '';
        el.style.height = state.cssHeight || '';
        ELEMENT_STATE.delete(el);
      }
    }
  }

  constructor(target, options = {}) {
    this.isSplit = false;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(options || {})
    };
    if (options && options.split !== undefined && options.types === undefined) {
      this.settings.types = options.split;
    }

    this.elements = resolveTargetElements(target);
    this.lines = [];
    this.words = [];
    this.chars = [];

    this.split();
  }

  split(overrideOptions) {
    if (overrideOptions) {
      this.settings = {
        ...this.settings,
        ...overrideOptions
      };
    }

    // Garante reversao limpa de qualquer split anterior no mesmo elemento (seguro no resize)
    SplitType.revert(this.elements);

    this.lines = [];
    this.words = [];
    this.chars = [];

    const typeFlags = parseTypes(this.settings.types);
    if (typeFlags.none || this.elements.length === 0) {
      return this;
    }

    for (let i = 0; i < this.elements.length; i++) {
      const el = this.elements[i];
      ELEMENT_STATE.set(el, {
        originalHTML: el.innerHTML,
        cssWidth: el.style.width,
        cssHeight: el.style.height,
        isSplit: true
      });

      const { words, chars } = splitNodeRecursive(
        el,
        this.settings,
        typeFlags,
        true
      );

      for (let w = 0; w < words.length; w++) {
        this.words.push(words[w]);
      }
      for (let c = 0; c < chars.length; c++) {
        this.chars.push(chars[c]);
      }
    }

    if (typeFlags.lines) {
      for (let i = 0; i < this.elements.length; i++) {
        const lines = groupElementLines(
          this.elements[i],
          this.settings,
          typeFlags
        );
        for (let l = 0; l < lines.length; l++) {
          this.lines.push(lines[l]);
        }
      }
    }

    this.isSplit = true;
    return this;
  }

  revert() {
    if (this.isSplit) {
      this.lines = [];
      this.words = [];
      this.chars = [];
      this.isSplit = false;
    }
    SplitType.revert(this.elements);
  }
}

const BLUR_STEPS = 50;
const BLUR_MAX_EM = 0.25;
const BLUR_STRINGS = new Array(BLUR_STEPS + 1);
BLUR_STRINGS[0] = 'none';
for (let i = 1; i <= BLUR_STEPS; i++) {
  BLUR_STRINGS[i] = `blur(${((i / BLUR_STEPS) * BLUR_MAX_EM).toFixed(3)}em)`;
}

const OPACITY_STEPS = 200;
const OPACITY_STRINGS = new Array(OPACITY_STEPS + 1);
for (let i = 0; i <= OPACITY_STEPS; i++) {
  OPACITY_STRINGS[i] = i === 0 ? '0' : i === OPACITY_STEPS ? '1' : String(i / OPACITY_STEPS);
}

class TextBlurAnimation {
  constructor(domElement) {
    this.domElement = domElement;
    this.prevRatio = -1;
    this._lastVisibility = null;
    this._lastOpacityStep = -1;
    this._lastBlurStep = -1;
    this.update(0, true);
  }

  update(ratio, force = false) {
    if (!this.domElement) return;
    if (this.prevRatio === ratio && !force) return;

    this.prevRatio = ratio;
    const style = this.domElement.style;

    if (ratio <= 0.002) {
      if (force || this._lastVisibility !== 'hidden') {
        this._lastVisibility = 'hidden';
        style.visibility = 'hidden';
      }
      if (force || this._lastOpacityStep !== 0) {
        this._lastOpacityStep = 0;
        style.opacity = '0';
      }
      if (force || this._lastBlurStep !== 0) {
        this._lastBlurStep = 0;
        style.filter = 'none';
      }
      return;
    }

    if (force || this._lastVisibility !== 'visible') {
      this._lastVisibility = 'visible';
      style.visibility = 'visible';
    }

    if (ratio >= 0.995) {
      if (force || this._lastOpacityStep !== OPACITY_STEPS) {
        this._lastOpacityStep = OPACITY_STEPS;
        style.opacity = '1';
      }
      if (force || this._lastBlurStep !== 0) {
        this._lastBlurStep = 0;
        style.filter = 'none';
      }
      return;
    }

    const opacityStep = Math.round(ratio * OPACITY_STEPS);
    if (force || this._lastOpacityStep !== opacityStep) {
      this._lastOpacityStep = opacityStep;
      style.opacity = OPACITY_STRINGS[opacityStep];
    }

    const blurStep = Math.round((1 - ratio) * BLUR_STEPS);
    if (force || this._lastBlurStep !== blurStep) {
      this._lastBlurStep = blurStep;
      style.filter = BLUR_STRINGS[blurStep];
    }
  }
}

export { SplitType, TextBlurAnimation };
