// ============================================================================
// NOCTIS — Desenhadores Geométricos Canvas 2D (Lusion-Grade Diamond Frames)
// Molduras em losango staggered, emblemas astrais 2D puros e transição 45°.
// ============================================================================

import { math, ease } from '../core/math.js';

const LUNAR_RGB = '215, 238, 255';
const IVORY_SILVER_RGB = '235, 244, 255';
const CYAN_RGB = '158, 231, 255';
const VIOLET_RGB = '165, 148, 255';

const MAX_2D_DPR = 1.5;
const CTX_CACHE = new WeakMap();
const _scaleOut = { scaleX: 1, scaleY: 1 };

function getCtxCache(ctx) {
  let cache = CTX_CACHE.get(ctx);
  if (!cache) {
    cache = {
      ebW: -1,
      ebH: -1,
      ebSX: -1,
      ebSY: -1,
      ebStaticKey: '',
      ebDiamondKey: '',
      ebDiamondGrad: null,
      enW: -1,
      enH: -1,
      enSX: -1,
      enSY: -1,
      enStaticKey: '',
      enEmblemRadius: -1,
      enEmblemGlow: null,
      enEmblemAxisV: null,
      enEmblemAxisH: null,
      relW: -1,
      relH: -1,
      relSX: -1,
      relSY: -1,
      relSq: -1,
      relEm: -1,
      relEmblemRadius: -1,
      relPortalGlow: null,
      relHorizonGrad: null,
      trW: -1,
      trH: -1,
      trSX: -1,
      trSY: -1,
      trCleared: false
    };
    CTX_CACHE.set(ctx, cache);
  }
  return cache;
}

/**
 * Cria um gradiente linear com extremidades transparentes e núcleo luminoso sutil.
 */
export function makeLineGradient(ctx, x0, y0, x1, y1, alpha = 1, rgb = LUNAR_RGB) {
  const a = math.saturate(alpha);
  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  grad.addColorStop(0, `rgba(${rgb}, 0)`);
  grad.addColorStop(0.2, `rgba(${rgb}, ${a})`);
  grad.addColorStop(0.8, `rgba(${rgb}, ${a})`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  return grad;
}

/**
 * Traça um segmento 2D nítido entre (x0, y0) e (x1, y1) sem alocar arrays.
 */
function drawSegment(ctx, x0, y0, x1, y1, strokeStyle, lineWidth = 1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  if (dx * dx + dy * dy < 1e-6) return;

  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

/**
 * Traça um segmento 2D nítido entre start=[x,y] e end=[x,y].
 */
export function drawLine(ctx, start, end, strokeStyle, lineWidth = 1) {
  drawSegment(ctx, start[0], start[1], end[0], end[1], strokeStyle, lineWidth);
}

/**
 * Gera os intervalos staggered para as 4 arestas do quadrado/losango.
 * Com overlap = 0.2 -> t = 1 / (1 + 3 * 0.8) = 1 / 3.4, step = 0.8 / 3.4.
 */
function makeStaggerRatios(overlap = 0.2) {
  const win = 1 / (1 + 3 * (1 - overlap));
  const step = win * (1 - overlap);
  return Array.from({ length: 4 }, (_, index) => {
    const start = index * step;
    return [start, start + win];
  });
}

export const STAGGER_RATIOS = makeStaggerRatios(0.2);

/**
 * Desenha as 4 arestas cruzadas/staggered de uma moldura quadrada (ou losango sob rotação 45°),
 * reproduzindo fielmente o recuo de 5% nos cantos (overshoot arquitetônico Lusion).
 */
export function drawSquareLine(
  ctx,
  size = 1,
  ratio = 0,
  alpha = 1,
  lineWidth = 1,
  rgb = LUNAR_RGB
) {
  if (size <= 0.5 || ratio <= 0 || alpha <= 0) return;

  const inset = 0.05 * size;
  const half = size * 0.5;

  const r0 = math.fit(ratio, STAGGER_RATIOS[0][0], STAGGER_RATIOS[0][1], -1, 1);
  const r1 = math.fit(ratio, STAGGER_RATIOS[1][0], STAGGER_RATIOS[1][1], -1, 1);
  const r2 = math.fit(ratio, STAGGER_RATIOS[2][0], STAGGER_RATIOS[2][1], -1, 1);
  const r3 = math.fit(ratio, STAGGER_RATIOS[3][0], STAGGER_RATIOS[3][1], -1, 1);

  if (r0 > -1) {
    const x = -half + inset;
    const y0 = -half;
    const y1 = r0 * half;
    const gradLeft = makeLineGradient(ctx, 0, y0, 0, y1, alpha, rgb);
    drawSegment(ctx, x, y0, x, y1, gradLeft, lineWidth);
  }

  if (r1 > -1) {
    const x = half - inset;
    const y0 = half;
    const y1 = -r1 * half;
    const gradRight = makeLineGradient(ctx, 0, y0, 0, y1, alpha, rgb);
    drawSegment(ctx, x, y0, x, y1, gradRight, lineWidth);
  }

  if (r2 > -1) {
    const x0 = -half;
    const x1 = r2 * half;
    const y = half - inset;
    const gradBottom = makeLineGradient(ctx, x0, 0, x1, 0, alpha, rgb);
    drawSegment(ctx, x0, y, x1, y, gradBottom, lineWidth);
  }

  if (r3 > -1) {
    const x0 = half;
    const x1 = -r3 * half;
    const y = -half + inset;
    const gradTop = makeLineGradient(ctx, x0, 0, x1, 0, alpha, rgb);
    drawSegment(ctx, x0, y, x1, y, gradTop, lineWidth);
  }
}

/**
 * Resolve o fator de escala HiDPI real entre as dimensões físicas do canvas e o espaço CSS.
 */
function resolveCanvasScale(ctx, cssWidth, cssHeight, dpr = 1) {
  const safeDpr = Math.min(MAX_2D_DPR, dpr > 0 ? dpr : 1);
  const canvas = ctx.canvas;
  if (!canvas || cssWidth <= 0 || cssHeight <= 0) {
    _scaleOut.scaleX = safeDpr;
    _scaleOut.scaleY = safeDpr;
    return _scaleOut;
  }
  _scaleOut.scaleX = canvas.width > 0 ? canvas.width / cssWidth : safeDpr;
  _scaleOut.scaleY = canvas.height > 0 ? canvas.height / cssHeight : safeDpr;
  return _scaleOut;
}

/**
 * Desenha um pequeno diamante sólido ou vazado centrado em (cx, cy).
 */
function drawMicroDiamond(ctx, cx, cy, radius, fillStyle = null, strokeStyle = null, lineWidth = 1) {
  if (radius <= 0) return;
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx + radius, cy);
  ctx.lineTo(cx, cy + radius);
  ctx.lineTo(cx - radius, cy);
  ctx.closePath();
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/**
 * Desenha uma estrela côncava de 4 pontas (astrolábio lunar) centrada em (0, 0).
 */
function drawFourPointStarPath(ctx, outerRadius, innerControl = 0.22) {
  const c = outerRadius * innerControl;
  ctx.beginPath();
  ctx.moveTo(0, -outerRadius);
  ctx.quadraticCurveTo(0, -c, outerRadius, 0);
  ctx.quadraticCurveTo(0, c, 0, outerRadius);
  ctx.quadraticCurveTo(0, c, -outerRadius, 0);
  ctx.quadraticCurveTo(0, -c, 0, -outerRadius);
  ctx.closePath();
}

/**
 * Desenha a linha espelho vertical central '|' cravada exatamente em x = cx,
 * com pontas suaves rgba(244, 247, 255, 0.12), núcleo nítido rgba(248, 250, 255, 0.92)
 * e brilho especular central opcional rgba(220, 242, 255, 0.95) em (cx, cy).
 */
function drawEverbladeMirrorLine(ctx, cx, cy, halfLen, alpha = 1, specularAlpha = 0) {
  const a = math.saturate(alpha);
  if (halfLen <= 0.5 || a <= 0.002) return;

  const yTop = cy - halfLen;
  const yBot = cy + halfLen;

  const grad = ctx.createLinearGradient(cx, yTop, cx, yBot);
  grad.addColorStop(0, 'rgba(244, 247, 255, 0)');
  grad.addColorStop(0.08, `rgba(244, 247, 255, ${0.12 * a})`);
  grad.addColorStop(0.36, `rgba(248, 250, 255, ${0.92 * a})`);
  grad.addColorStop(0.5, `rgba(248, 250, 255, ${0.95 * a})`);
  grad.addColorStop(0.64, `rgba(248, 250, 255, ${0.92 * a})`);
  grad.addColorStop(0.92, `rgba(244, 247, 255, ${0.12 * a})`);
  grad.addColorStop(1, 'rgba(244, 247, 255, 0)');

  ctx.strokeStyle = grad;
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, yTop);
  ctx.lineTo(cx, yBot);
  ctx.stroke();

  const spec = math.saturate(specularAlpha) * a;
  if (spec > 0.005 && halfLen > 6) {
    // Halo elíptico vertical sutil no ponto de absorção espelhada (cx, cy)
    const glowR = Math.min(halfLen * 0.42, 46);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(0.28, 1);
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
    halo.addColorStop(0, `rgba(220, 242, 255, ${0.18 * spec})`);
    halo.addColorStop(0.55, `rgba(220, 242, 255, ${0.05 * spec})`);
    halo.addColorStop(1, 'rgba(220, 242, 255, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, glowR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Filamento especular central nítido rgba(220, 242, 255, 0.95)
    const coreHalf = halfLen * 0.36;
    const specGrad = ctx.createLinearGradient(cx, cy - coreHalf, cx, cy + coreHalf);
    specGrad.addColorStop(0, 'rgba(220, 242, 255, 0)');
    specGrad.addColorStop(0.5, `rgba(220, 242, 255, ${0.95 * spec})`);
    specGrad.addColorStop(1, 'rgba(220, 242, 255, 0)');

    ctx.strokeStyle = specGrad;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy - coreHalf);
    ctx.lineTo(cx, cy + coreHalf);
    ctx.stroke();
  }
}

/**
 * Desenha o losango cristalino principal ◇ abrindo/fechando horizontalmente a partir de x = cx
 * sem rotação de eixo, com bisel interno duplo (0.915) e micro-marcadores nos 4 vértices.
 */
function drawEverbladeCrystalDiamond(ctx, cx, cy, curRx, curRy, outlineAlpha, detailAlpha) {
  const a = math.saturate(outlineAlpha);
  if (a <= 0.002 || curRy <= 0.5 || curRx <= 0.25) return;

  let outlineGrad;
  if (a >= 0.999) {
    const cache = getCtxCache(ctx);
    const key = `${cx.toFixed(1)}_${cy.toFixed(1)}_${curRy.toFixed(1)}`;
    if (cache.ebDiamondKey === key && cache.ebDiamondGrad) {
      outlineGrad = cache.ebDiamondGrad;
    } else {
      outlineGrad = ctx.createLinearGradient(cx, cy - curRy, cx, cy + curRy);
      outlineGrad.addColorStop(0, 'rgba(248, 250, 255, 0.92)');
      outlineGrad.addColorStop(0.5, 'rgba(232, 243, 255, 0.82)');
      outlineGrad.addColorStop(1, 'rgba(248, 250, 255, 0.92)');
      cache.ebDiamondKey = key;
      cache.ebDiamondGrad = outlineGrad;
    }
  } else {
    outlineGrad = ctx.createLinearGradient(cx, cy - curRy, cx, cy + curRy);
    outlineGrad.addColorStop(0, `rgba(248, 250, 255, ${0.92 * a})`);
    outlineGrad.addColorStop(0.5, `rgba(232, 243, 255, ${0.82 * a})`);
    outlineGrad.addColorStop(1, `rgba(248, 250, 255, ${0.92 * a})`);
  }

  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 6;

  // Contorno especular cristalino principal (lineWidth = 1.25)
  ctx.strokeStyle = outlineGrad;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(cx, cy - curRy);
  ctx.lineTo(cx + curRx, cy);
  ctx.lineTo(cx, cy + curRy);
  ctx.lineTo(cx - curRx, cy);
  ctx.closePath();
  ctx.stroke();

  const dAlpha = math.saturate(detailAlpha) * a;
  if (dAlpha > 0.004) {
    // Bisel interno duplo (innerScale = 0.915, rgba(220, 238, 255, 0.24))
    const innerScale = 0.915;
    const inRx = curRx * innerScale;
    const inRy = curRy * innerScale;

    ctx.strokeStyle = `rgba(220, 238, 255, ${0.24 * dAlpha})`;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(cx, cy - inRy);
    ctx.lineTo(cx + inRx, cy);
    ctx.lineTo(cx, cy + inRy);
    ctx.lineTo(cx - inRx, cy);
    ctx.closePath();
    ctx.stroke();

    // Micro-ticks / micro-marcadores nos 4 vértices cardeais (1 único stroke batch)
    ctx.strokeStyle = `rgba(${LUNAR_RGB}, ${0.46 * dAlpha})`;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(cx, cy - curRy - 3.6);
    ctx.lineTo(cx, cy - curRy + 2.4);
    ctx.moveTo(cx, cy + curRy - 2.4);
    ctx.lineTo(cx, cy + curRy + 3.6);
    ctx.moveTo(cx - curRx - 3.6, cy);
    ctx.lineTo(cx - curRx + 2.4, cy);
    ctx.moveTo(cx + curRx - 2.4, cy);
    ctx.lineTo(cx + curRx + 3.6, cy);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Seção 2 — #home-everblade__logo-canvas
 * Coreografia espelhada de 6 fases (fiel ao original EverSwap 'One | Pool'):
 *   [0.00..0.16] Nascimento da linha espelho vertical '|' em x = width * 0.5
 *   [0.16..0.44] Abertura horizontal '|' -> '◇' sem rotação de eixo + bisel duplo
 *   [0.44..0.66] Losango cristalino '◇' totalmente aberto durante o voo pelos vales
 *   [0.66..0.84] Fechamento horizontal simétrico '◇' -> '|' virando a linha espelho central
 *   [0.84..0.94] Linha espelho vertical '|' firme em x = cx absorvendo 'Uma' e 'Raiz'
 *   [0.94..1.00] Retração vertical final simétrica da linha espelho '|'
 */
export function drawEverbladeLogo(
  ctx,
  width,
  height,
  dpr,
  progress,
  isMobile = false,
  domLogoBg = null
) {
  if (!ctx || width <= 0 || height <= 0) return;

  const { scaleX, scaleY } = resolveCanvasScale(ctx, width, height, dpr);
  const cache = getCtxCache(ctx);
  const staticKey =
    progress <= 0 || progress >= 1
      ? 'empty'
      : progress > 0.44 && progress <= 0.66
        ? 'C'
        : progress > 0.84 && progress <= 0.94
          ? 'E'
          : '';

  if (
    staticKey &&
    cache.ebStaticKey === staticKey &&
    cache.ebW === width &&
    cache.ebH === height &&
    cache.ebSX === scaleX &&
    cache.ebSY === scaleY
  ) {
    if (domLogoBg && domLogoBg.style) {
      domLogoBg.style.setProperty('--opacity', staticKey === 'C' ? '1' : '0');
    }
    return;
  }

  cache.ebW = width;
  cache.ebH = height;
  cache.ebSX = scaleX;
  cache.ebSY = scaleY;
  cache.ebStaticKey = staticKey;

  const cx = width * 0.5;
  const cy = height * 0.5;
  const rx = width * 0.475;
  const ry = height * 0.475;

  ctx.save();
  ctx.scale(scaleX, scaleY);
  ctx.clearRect(0, 0, width, height);

  if (progress <= 0 || progress >= 1) {
    ctx.restore();
    if (domLogoBg && domLogoBg.style) {
      domLogoBg.style.setProperty('--opacity', '0');
    }
    return;
  }

  let bgOpacity = 0;

  if (progress <= 0.16) {
    // Fase A — [0.00, 0.16]: Nascimento da Linha Espelho Vertical '|'
    const lineGrow = ease.cubicOut(math.fit(progress, 0.0, 0.16, 0, 1));
    const lineAlpha = math.fit(lineGrow, 0.0, 0.14, 0, 1);
    drawEverbladeMirrorLine(ctx, cx, cy, ry * 1.08 * lineGrow, lineAlpha, 0);
  } else if (progress <= 0.44) {
    // Fase B — [0.16, 0.44]: Abertura Horizontal da Linha '|' em Losango Crystal '◇'
    const openT = ease.cubicInOut(math.fit(progress, 0.16, 0.44, 0, 1));
    const curRy = ry * math.mix(1.08, 1.0, openT);
    const curRx = rx * openT;
    const axisAlpha = 1.0 - math.fit(progress, 0.18, 0.34, 0, 1);
    const detailAlpha = math.fit(openT, 0.55, 1.0, 0, 1);

    if (axisAlpha > 0.002) {
      drawEverbladeMirrorLine(ctx, cx, cy, curRy, axisAlpha, 0);
    }

    if (openT >= 0.008) {
      const outlineAlpha = math.fit(openT, 0.008, 0.07, 0, 1);
      drawEverbladeCrystalDiamond(ctx, cx, cy, curRx, curRy, outlineAlpha, detailAlpha);
    }

    bgOpacity = detailAlpha;
  } else if (progress <= 0.66) {
    // Fase C — [0.44, 0.66]: Losango '◇' Totalmente Aberto Durante a Viagem pelos Vales
    drawEverbladeCrystalDiamond(ctx, cx, cy, rx, ry, 1, 1);
    bgOpacity = 1;
  } else if (progress <= 0.84) {
    // Fase D — [0.66, 0.84]: Fechamento Horizontal '◇ -> |' Formando a Linha Espelho Central
    const foldT = ease.cubicInOut(math.fit(progress, 0.66, 0.84, 1, 0));
    const detailAlpha = math.fit(progress, 0.66, 0.72, 1, 0);
    const curRy = ry * math.mix(1.12, 1.0, foldT);
    const mirrorAlpha = math.fit(progress, 0.72, 0.84, 0, 1);
    const specularWarmup = math.fit(progress, 0.8, 0.84, 0, 1);

    if (foldT < 0.008) {
      drawEverbladeMirrorLine(ctx, cx, cy, curRy, 1, specularWarmup);
    } else {
      if (mirrorAlpha > 0.002) {
        drawEverbladeMirrorLine(ctx, cx, cy, curRy, mirrorAlpha, specularWarmup);
      }
      const outlineAlpha = math.fit(foldT, 0.008, 0.07, 0, 1);
      drawEverbladeCrystalDiamond(ctx, cx, cy, rx * foldT, curRy, outlineAlpha, detailAlpha);
    }

    bgOpacity = detailAlpha;
  } else if (progress <= 0.94) {
    // Fase E — [0.84, 0.94]: Linha Espelho Vertical '|' Firme no Centro Enquanto 'Uma' e 'Raiz' Entram no Espelho
    drawEverbladeMirrorLine(ctx, cx, cy, ry * 1.12, 1, 1);
  } else {
    // Fase F — [0.94, 1.00]: Retração Final da Linha Espelho '|'
    const retractT = ease.cubicIn(math.fit(progress, 0.94, 1.0, 0, 1));
    const curRy = ry * 1.12 * (1 - retractT);
    const alpha = 1 - retractT;
    drawEverbladeMirrorLine(ctx, cx, cy, curRy, alpha, alpha);
  }

  ctx.restore();

  if (domLogoBg && domLogoBg.style) {
    domLogoBg.style.setProperty('--opacity', String(bgOpacity));
  }
}

/**
 * Desenha o emblema vetorial lunar/rede em Canvas 2D puro para #home-evernet
 * (substituindo com precisão geométrica qualquer dependência de evernet.png externo).
 */
function drawEvernetAstralEmblem(ctx, radius, alpha) {
  if (alpha <= 0.002 || radius <= 2) return;

  const cache = getCtxCache(ctx);
  if (cache.enEmblemRadius !== radius || !cache.enEmblemGlow) {
    const glow = ctx.createRadialGradient(0, 0, radius * 0.06, 0, 0, radius * 1.05);
    glow.addColorStop(0, `rgba(${CYAN_RGB}, 0.22)`);
    glow.addColorStop(0.5, `rgba(${VIOLET_RGB}, 0.09)`);
    glow.addColorStop(1, `rgba(${LUNAR_RGB}, 0)`);
    cache.enEmblemGlow = glow;
    cache.enEmblemAxisV = makeLineGradient(ctx, 0, -radius, 0, radius, 0.45);
    cache.enEmblemAxisH = makeLineGradient(ctx, -radius, 0, radius, 0, 0.45);
    cache.enEmblemRadius = radius;
  }

  ctx.save();
  ctx.globalAlpha = math.saturate(alpha);

  // Halo radial bioluminescente sutil no centro (gradiente cacheado por radius)
  ctx.fillStyle = cache.enEmblemGlow;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.05, 0, Math.PI * 2);
  ctx.fill();

  // Anel orbital tracejado fino
  ctx.save();
  ctx.strokeStyle = `rgba(${LUNAR_RGB}, 0.42)`;
  ctx.lineWidth = 0.9;
  ctx.setLineDash([2.5, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Anel interno contínuo + crescente lunar em arco
  ctx.strokeStyle = `rgba(${CYAN_RGB}, 0.55)`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.52, -Math.PI * 0.78, Math.PI * 0.42);
  ctx.stroke();

  ctx.strokeStyle = `rgba(${VIOLET_RGB}, 0.48)`;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.52, Math.PI * 0.54, Math.PI * 1.1);
  ctx.stroke();

  // Losango de rede micelial/astral conectando 4 nós cardeais
  const nodeR = radius * 0.78;
  ctx.strokeStyle = `rgba(${LUNAR_RGB}, 0.52)`;
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(0, -nodeR);
  ctx.lineTo(nodeR * 0.62, 0);
  ctx.lineTo(0, nodeR);
  ctx.lineTo(-nodeR * 0.62, 0);
  ctx.closePath();
  ctx.stroke();

  ctx.strokeStyle = `rgba(${CYAN_RGB}, 0.38)`;
  ctx.beginPath();
  ctx.moveTo(-nodeR, 0);
  ctx.lineTo(0, -nodeR * 0.62);
  ctx.lineTo(nodeR, 0);
  ctx.lineTo(0, nodeR * 0.62);
  ctx.closePath();
  ctx.stroke();

  // Eixos finos de astrolábio com gradiente cacheado
  drawSegment(ctx, 0, -radius, 0, radius, cache.enEmblemAxisV, 0.85);
  drawSegment(ctx, -radius, 0, radius, 0, cache.enEmblemAxisH, 0.85);

  // Estrela polar central
  drawFourPointStarPath(ctx, radius * 0.28, 0.2);
  ctx.fillStyle = `rgba(${CYAN_RGB}, 0.78)`;
  ctx.fill();

  // 4 nós luminosos nos polos do anel orbital
  drawMicroDiamond(ctx, 0, -nodeR, 2.3, `rgba(${CYAN_RGB}, 0.95)`);
  drawMicroDiamond(ctx, nodeR, 0, 2.0, `rgba(${LUNAR_RGB}, 0.9)`);
  drawMicroDiamond(ctx, 0, nodeR, 2.3, `rgba(${CYAN_RGB}, 0.95)`);
  drawMicroDiamond(ctx, -nodeR, 0, 2.0, `rgba(${LUNAR_RGB}, 0.9)`);

  ctx.restore();
}

/**
 * Seção 3 — #home-evernet__logo-canvas
 * Linha horizontal + 3 molduras concêntricas de losangos (0.52, 0.752, 1.0)
 * + emblema vetorial lunar/rede central em Canvas 2D + --opacity no domLogo.
 */
export function drawEvernetLogo(ctx, width, height, dpr, ratio, domLogo) {
  if (!ctx || width <= 0 || height <= 0) return;

  const { scaleX, scaleY } = resolveCanvasScale(ctx, width, height, dpr);
  const cache = getCtxCache(ctx);
  const staticKey =
    ratio <= 0 || ratio >= 1
      ? 'empty'
      : ratio >= 0.7 && ratio <= 0.85
        ? 'full'
        : '';

  if (
    staticKey &&
    cache.enStaticKey === staticKey &&
    cache.enW === width &&
    cache.enH === height &&
    cache.enSX === scaleX &&
    cache.enSY === scaleY
  ) {
    if (domLogo && domLogo.style) {
      const logoOpacity =
        math.fit(ratio, 0.65, 0.7, 0, 1) * math.fit(ratio, 0.8, 0.9, 1, 0);
      domLogo.style.setProperty('--opacity', String(logoOpacity));
    }
    return;
  }

  cache.enW = width;
  cache.enH = height;
  cache.enSX = scaleX;
  cache.enSY = scaleY;
  cache.enStaticKey = staticKey;

  const cx = width * 0.5;
  const cy = height * 0.5;
  const half = width * 0.5;
  const diag = width * Math.SQRT2;

  ctx.save();
  ctx.scale(scaleX, scaleY);
  ctx.clearRect(0, 0, width, height);

  if (ratio > 0 && ratio < 1) {
    // 1) Linha guia horizontal inicial
    ctx.save();
    ctx.translate(cx, cy);
    const lineStart = math.fit(ratio, 0.27, 0.37, -half, half);
    const lineEnd = math.fit(ratio, 0, 0.1, lineStart, half);
    if (Math.abs(lineEnd - lineStart) > 0.5) {
      const grad = makeLineGradient(ctx, lineStart, 0, lineEnd, 0, 1);
      drawSegment(ctx, lineStart, 0, lineEnd, 0, grad, 1);
    }
    ctx.restore();

    // 2) 3 molduras concêntricas de losangos (0.52, 0.752, 1.0)
    const exitProgress = math.fit(ratio, 0.85, 1.0, 0, 1);
    const frameAlpha = 1 - exitProgress;

    if (frameAlpha > 0) {
      const baseSquare = 0.5 * diag;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-Math.PI * 0.25);

      drawSquareLine(
        ctx,
        baseSquare * 0.52 * math.fit(exitProgress, 0, 0.5, 1, 0),
        math.fit(ratio, 0.5, 0.65, 0, 1),
        frameAlpha
      );

      drawSquareLine(
        ctx,
        baseSquare * 0.752 * math.fit(exitProgress, 0.25, 0.75, 1, 0),
        math.fit(ratio, 0.525, 0.675, 0, 1),
        frameAlpha
      );

      drawSquareLine(
        ctx,
        baseSquare * 1.0 * math.fit(exitProgress, 0.5, 1.0, 1, 0),
        math.fit(ratio, 0.55, 0.7, 0, 1),
        frameAlpha
      );

      ctx.restore();
    }

    // 3) Emblema lunar/rede central em Canvas 2D puro (sem depender de evernet.png)
    const emblemAlpha = math.fit(ratio, 0.55, 0.65, 0, 1) * math.fit(ratio, 0.85, 0.88, 1, 0);
    if (emblemAlpha > 0.002) {
      ctx.save();
      ctx.translate(cx, cy);
      drawEvernetAstralEmblem(ctx, width * 0.2, emblemAlpha);
      ctx.restore();
    }
  }

  ctx.restore();

  if (domLogo && domLogo.style) {
    const logoOpacity = math.fit(ratio, 0.65, 0.7, 0, 1) * math.fit(ratio, 0.8, 0.9, 1, 0);
    domLogo.style.setProperty('--opacity', String(logoOpacity));
  }
}

/**
 * Desenha o emblema geométrico de portal cristalino em Canvas 2D puro para #home-relayers
 * (substituindo com precisão geométrica qualquer dependência de relayers.png externo).
 */
function drawRelayersPortalEmblem(ctx, radius, alpha) {
  if (alpha <= 0.002 || radius <= 2) return;

  const cache = getCtxCache(ctx);
  if (cache.relEmblemRadius !== radius || !cache.relPortalGlow) {
    const portalGlow = ctx.createRadialGradient(0, 0, radius * 0.04, 0, 0, radius * 1.15);
    portalGlow.addColorStop(0, `rgba(${CYAN_RGB}, 0.24)`);
    portalGlow.addColorStop(0.45, `rgba(${VIOLET_RGB}, 0.08)`);
    portalGlow.addColorStop(1, `rgba(${LUNAR_RGB}, 0)`);
    cache.relPortalGlow = portalGlow;
    cache.relHorizonGrad = makeLineGradient(ctx, -radius * 0.85, 0, radius * 0.85, 0, 0.65);
    cache.relEmblemRadius = radius;
  }

  ctx.save();
  ctx.globalAlpha = math.saturate(alpha);

  // Brilho interno de refração cristalina (gradiente cacheado por radius)
  ctx.fillStyle = cache.relPortalGlow;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Prisma vertical externo alongado (portal espelhado)
  const vTop = radius * 0.96;
  const hSide = radius * 0.56;
  ctx.strokeStyle = `rgba(${LUNAR_RGB}, 0.68)`;
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(0, -vTop);
  ctx.lineTo(hSide, 0);
  ctx.lineTo(0, vTop);
  ctx.lineTo(-hSide, 0);
  ctx.closePath();
  ctx.stroke();

  // Prisma interno facetado
  const vInner = radius * 0.66;
  const hInner = radius * 0.36;
  ctx.strokeStyle = `rgba(${CYAN_RGB}, 0.76)`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -vInner);
  ctx.lineTo(hInner, 0);
  ctx.lineTo(0, vInner);
  ctx.lineTo(-hInner, 0);
  ctx.closePath();
  ctx.stroke();

  // Linhas de facetação ligando os vértices equivalentes (efeito lapidação 3D)
  ctx.strokeStyle = `rgba(${LUNAR_RGB}, 0.34)`;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(0, -vTop);
  ctx.lineTo(0, -vInner);
  ctx.moveTo(0, vTop);
  ctx.lineTo(0, vInner);
  ctx.moveTo(-hSide, 0);
  ctx.lineTo(-hInner, 0);
  ctx.moveTo(hSide, 0);
  ctx.lineTo(hInner, 0);
  ctx.stroke();

  // Moldura quadrada fina inscrita
  const sq = radius * 0.44;
  ctx.strokeStyle = `rgba(${VIOLET_RGB}, 0.38)`;
  ctx.lineWidth = 0.85;
  ctx.strokeRect(-sq, -sq, sq * 2, sq * 2);

  // Linha de horizonte espelhada (gradiente cacheado por radius)
  drawSegment(ctx, -radius * 0.85, 0, radius * 0.85, 0, cache.relHorizonGrad, 0.95);

  // Núcleo estelar central de 4 pontas + vértices zenital/nadir
  drawFourPointStarPath(ctx, radius * 0.25, 0.2);
  ctx.fillStyle = `rgba(${LUNAR_RGB}, 0.9)`;
  ctx.fill();

  drawMicroDiamond(ctx, 0, 0, 2.4, `rgba(${CYAN_RGB}, 1)`);
  drawMicroDiamond(ctx, 0, -vTop - 4, 2.1, `rgba(${CYAN_RGB}, 0.92)`);
  drawMicroDiamond(ctx, 0, vTop + 4, 2.1, `rgba(${CYAN_RGB}, 0.92)`);

  ctx.restore();
}

/**
 * Seção 5 — #home-relayers__logo-canvas
 * Moldura losango drawSquareLine + emblema geométrico portal cristalino em Canvas 2D puro.
 */
export function drawRelayersLogo(ctx, width, height, dpr, ratio, domLogo = null) {
  if (!ctx || width <= 0 || height <= 0) return;

  const { scaleX, scaleY } = resolveCanvasScale(ctx, width, height, dpr);
  const squareProgress = math.fit(ratio, 0.035, 0.2, 0, 1) * math.fit(ratio, 0.8, 1.0, 1, 0);
  const emblemAlpha = math.fit(ratio, 0.1, 0.2, 0, 1) * math.fit(ratio, 0.8, 0.95, 1, 0);

  const cache = getCtxCache(ctx);
  if (
    cache.relW === width &&
    cache.relH === height &&
    cache.relSX === scaleX &&
    cache.relSY === scaleY &&
    cache.relSq === squareProgress &&
    cache.relEm === emblemAlpha
  ) {
    return;
  }

  cache.relW = width;
  cache.relH = height;
  cache.relSX = scaleX;
  cache.relSY = scaleY;
  cache.relSq = squareProgress;
  cache.relEm = emblemAlpha;

  const cx = width * 0.5;
  const cy = height * 0.5;
  const diag = width * Math.SQRT2;

  ctx.save();
  ctx.scale(scaleX, scaleY);
  ctx.clearRect(0, 0, width, height);

  // 1) Moldura losango principal
  if (squareProgress > 0) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-Math.PI * 0.25);
    drawSquareLine(ctx, 0.5 * diag, squareProgress, 1);
    ctx.restore();
  }

  // 2) Emblema portal cristalino central em Canvas 2D puro (sem depender de relayers.png)
  if (emblemAlpha > 0.002) {
    ctx.save();
    ctx.translate(cx, cy);
    drawRelayersPortalEmblem(ctx, width * 0.21, emblemAlpha);
    ctx.restore();
  }

  ctx.restore();

  if (domLogo && domLogo.style) {
    domLogo.style.setProperty('--opacity', String(emblemAlpha));
  }
}

/**
 * Overlay Global — #transition-canvas
 * Desenha as 4 linhas guias arquitetônicas ultra-finas (0.9px marfim-prateado) a 45°
 * exatamente centralizadas na tela, alinhadas ao sdRhombus centralizado de FINAL_FRAG
 * para a abertura do portal (Relayers -> Pool) e o fechamento (Join).
 */
export function drawTransitionDiamond(
  ctx,
  viewportW,
  viewportH,
  dpr,
  relayersHideRatio = 0,
  joinHideRatio = 0
) {
  if (!ctx || viewportW <= 0 || viewportH <= 0) return;

  const isRelayers = relayersHideRatio > 0 && relayersHideRatio < 1;
  const isJoin = joinHideRatio > 0;
  const { scaleX, scaleY } = resolveCanvasScale(ctx, viewportW, viewportH, dpr);
  const cache = getCtxCache(ctx);

  const dimsMatch =
    cache.trW === viewportW &&
    cache.trH === viewportH &&
    cache.trSX === scaleX &&
    cache.trSY === scaleY;

  if (!isRelayers && !isJoin) {
    if (dimsMatch && cache.trCleared) return;
    ctx.save();
    ctx.scale(scaleX, scaleY);
    ctx.clearRect(0, 0, viewportW, viewportH);
    ctx.restore();
    cache.trW = viewportW;
    cache.trH = viewportH;
    cache.trSX = scaleX;
    cache.trSY = scaleY;
    cache.trCleared = true;
    return;
  }

  const r = isRelayers ? relayersHideRatio : 1 - joinHideRatio;
  const aspect = viewportW / Math.max(1, viewportH);
  const portalRadius = (isRelayers ? r : 1 - joinHideRatio) * (aspect + 1.45);
  const halfSide = portalRadius * viewportH * Math.SQRT1_2;
  const side = halfSide * 2;

  const alpha = math.saturate(
    isRelayers
      ? math.fit(r, 0.02, 0.18, 0, 0.55) * math.fit(r, 0.55, 0.88, 1, 0)
      : math.fit(r, 0.04, 0.28, 0.32, 0)
  );

  if (alpha <= 0.001 || side <= 0.5) {
    if (dimsMatch && cache.trCleared) return;
    ctx.save();
    ctx.scale(scaleX, scaleY);
    ctx.clearRect(0, 0, viewportW, viewportH);
    ctx.restore();
    cache.trW = viewportW;
    cache.trH = viewportH;
    cache.trSX = scaleX;
    cache.trSY = scaleY;
    cache.trCleared = true;
    return;
  }

  cache.trW = viewportW;
  cache.trH = viewportH;
  cache.trSX = scaleX;
  cache.trSY = scaleY;
  cache.trCleared = false;

  ctx.save();
  ctx.scale(scaleX, scaleY);
  ctx.clearRect(0, 0, viewportW, viewportH);

  ctx.translate(viewportW * 0.5, viewportH * 0.5);
  ctx.rotate(Math.PI * 0.25);

  const tail = Math.max(32, halfSide * 0.34);
  const span = halfSide + tail;

  // Par de linhas guias paralelas verticais em 1 único stroke batch
  const gradV = ctx.createLinearGradient(0, -span, 0, span);
  gradV.addColorStop(0, `rgba(${IVORY_SILVER_RGB}, 0)`);
  gradV.addColorStop(0.22, `rgba(${IVORY_SILVER_RGB}, ${alpha})`);
  gradV.addColorStop(0.78, `rgba(${IVORY_SILVER_RGB}, ${alpha})`);
  gradV.addColorStop(1, `rgba(${IVORY_SILVER_RGB}, 0)`);

  ctx.strokeStyle = gradV;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-halfSide, -span);
  ctx.lineTo(-halfSide, span);
  ctx.moveTo(halfSide, -span);
  ctx.lineTo(halfSide, span);
  ctx.stroke();

  // Par de linhas guias paralelas horizontais em 1 único stroke batch
  const gradH = ctx.createLinearGradient(-span, 0, span, 0);
  gradH.addColorStop(0, `rgba(${IVORY_SILVER_RGB}, 0)`);
  gradH.addColorStop(0.22, `rgba(${IVORY_SILVER_RGB}, ${alpha})`);
  gradH.addColorStop(0.78, `rgba(${IVORY_SILVER_RGB}, ${alpha})`);
  gradH.addColorStop(1, `rgba(${IVORY_SILVER_RGB}, 0)`);

  ctx.strokeStyle = gradH;
  ctx.beginPath();
  ctx.moveTo(-span, -halfSide);
  ctx.lineTo(span, -halfSide);
  ctx.moveTo(-span, halfSide);
  ctx.lineTo(span, halfSide);
  ctx.stroke();

  ctx.restore();
}
