// ============================================================================
// NOCTIS — Identidade Vetorial Noturna de Alta Precisão (SVGs)
// Estética geométrica astral/lunar inspirada em Lusion, nítida em Retina/4K.
// ============================================================================

export const NOCTIS_PALETTE = Object.freeze({
  obsidian: '#060B16',
  moonlight: '#ECEFF8',
  lunarCyan: '#9EE7FF',
  astralSilver: '#C4D9F8',
  nebulaViolet: '#A594FF',
});

/**
 * 1) #preloader-logo
 * Emblema geométrico estrelado/lunar em losango com exatamente:
 * - 11 <path> facetados (ordenados do centro estelar para a coroa externa)
 * - 6 <rect> rotacionados a 45° (2 molduras concêntricas + 4 satélites cardeais)
 * Nota: Nenhum <path> ou <rect> é usado dentro de <defs> para que
 * querySelectorAll('path') e querySelectorAll('rect') no Preloader animem
 * exclusivamente as peças visíveis com stagger cirúrgico de 0% a 100%.
 */
export const PRELOADER_LOGO_SVG = `
<svg class="noctis-svg noctis-preloader-svg" viewBox="0 0 120 120" width="120" height="120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="noctis-preload-star" x1="42" y1="42" x2="78" y2="78" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF" />
      <stop offset="55%" stop-color="#ECEFF8" />
      <stop offset="100%" stop-color="#9EE7FF" />
    </linearGradient>
    <linearGradient id="noctis-preload-crescent-a" x1="34" y1="34" x2="66" y2="66" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#9EE7FF" />
      <stop offset="100%" stop-color="#ECEFF8" stop-opacity="0.88" />
    </linearGradient>
    <linearGradient id="noctis-preload-crescent-b" x1="86" y1="86" x2="54" y2="54" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#A594FF" stop-opacity="0.85" />
      <stop offset="100%" stop-color="#9EE7FF" stop-opacity="0.9" />
    </linearGradient>
  </defs>

  <!-- Rects 0..1: Molduras concêntricas rotacionadas a 45° -->
  <rect x="41" y="41" width="38" height="38" transform="rotate(45 60 60)" stroke="#9EE7FF" stroke-opacity="0.48" stroke-width="0.95" />
  <rect x="30" y="30" width="60" height="60" transform="rotate(45 60 60)" stroke="#ECEFF8" stroke-opacity="0.28" stroke-width="0.85" />

  <!-- Path 0: Núcleo estelar polar de 4 pontas côncavas -->
  <path d="M60 43.5C60 55 65 60 76.5 60C65 60 60 65 60 76.5C60 65 55 60 43.5 60C55 60 60 55 60 43.5Z" fill="url(#noctis-preload-star)" />

  <!-- Paths 1..2: Duplo crescente lunar/astral espelhado -->
  <path d="M63.6 36.3A24 24 0 0 0 36.3 63.6A21.2 21.2 0 0 1 63.6 36.3Z" fill="url(#noctis-preload-crescent-a)" />
  <path d="M56.4 83.7A24 24 0 0 0 83.7 56.4A21.2 21.2 0 0 1 56.4 83.7Z" fill="url(#noctis-preload-crescent-b)" />

  <!-- Paths 3..6: 4 facetas prismáticas cardeais (N, E, S, W) -->
  <path d="M60 14L65.2 27.8L60 24.4L54.8 27.8L60 14Z" fill="#ECEFF8" />
  <path d="M106 60L92.2 65.2L95.6 60L92.2 54.8L106 60Z" fill="#9EE7FF" />
  <path d="M60 106L54.8 92.2L60 95.6L65.2 92.2L60 106Z" fill="#ECEFF8" />
  <path d="M14 60L27.8 54.8L24.4 60L27.8 65.2L14 60Z" fill="#9EE7FF" />

  <!-- Paths 7..10: 4 arestas chanfradas do octógono-losango externo -->
  <path d="M69.5 21.5L98.5 50.5" stroke="#ECEFF8" stroke-opacity="0.76" stroke-width="1.15" stroke-linecap="round" />
  <path d="M98.5 69.5L69.5 98.5" stroke="#9EE7FF" stroke-opacity="0.76" stroke-width="1.15" stroke-linecap="round" />
  <path d="M50.5 98.5L21.5 69.5" stroke="#ECEFF8" stroke-opacity="0.76" stroke-width="1.15" stroke-linecap="round" />
  <path d="M21.5 50.5L50.5 21.5" stroke="#9EE7FF" stroke-opacity="0.76" stroke-width="1.15" stroke-linecap="round" />

  <!-- Rects 2..5: 4 diamantes satélites nos polos zenital, leste, nadir e oeste -->
  <rect x="58.1" y="5.1" width="3.8" height="3.8" transform="rotate(45 60 7)" fill="#9EE7FF" />
  <rect x="111.1" y="58.1" width="3.8" height="3.8" transform="rotate(45 113 60)" fill="#ECEFF8" />
  <rect x="58.1" y="111.1" width="3.8" height="3.8" transform="rotate(45 60 113)" fill="#9EE7FF" />
  <rect x="5.1" y="58.1" width="3.8" height="3.8" transform="rotate(45 7 60)" fill="#ECEFF8" />
</svg>
`.trim();

/**
 * 2) #site-header__logo a & #site-header__mobile-logo a
 * Logotipo horizontal vetorial NOCTIS (100% monocromático marfim-branco Lusion):
 * Emblema losango-crescente lunar com estrela interna + wordmark N O C T I S em <path> puros.
 */
export const HEADER_LOGO_SVG = `
<svg class="noctis-svg noctis-brand-logo" viewBox="0 0 148 32" width="148" height="32" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="NOCTIS">
  <!-- Ícone Losango + Crescente Lunar + Estrela -->
  <path d="M16 2.2L29.8 16L16 29.8L2.2 16L16 2.2Z" stroke="currentColor" stroke-opacity="0.68" stroke-width="1.1" />
  <rect x="8.8" y="8.8" width="14.4" height="14.4" transform="rotate(45 16 16)" stroke="currentColor" stroke-opacity="0.32" stroke-width="0.8" />
  <path d="M18.4 7.5A8.8 8.8 0 1 0 24.5 18.4A7.2 7.2 0 1 1 18.4 7.5Z" fill="currentColor" />
  <path d="M19.6 8.8C19.6 11.3 20.8 12.5 23.3 12.5C20.8 12.5 19.6 13.7 19.6 16.2C19.6 13.7 18.4 12.5 15.9 12.5C18.4 12.5 19.6 11.3 19.6 8.8Z" fill="currentColor" />

  <!-- Wordmark Vetorial Customizada: N O C T I S -->
  <!-- N -->
  <path d="M43 22.4V9.6L52.8 22.4V9.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter" />
  <!-- O -->
  <path d="M67 9.4C70.65 9.4 73.3 12.18 73.3 16C73.3 19.82 70.65 22.6 67 22.6C63.35 22.6 60.7 19.82 60.7 16C60.7 12.18 63.35 9.4 67 9.4Z" stroke="currentColor" stroke-width="1.45" />
  <!-- C -->
  <path d="M92.2 12.1C91 10.35 89.1 9.4 86.8 9.4C83.2 9.4 80.7 12.18 80.7 16C80.7 19.82 83.2 22.6 86.8 22.6C89.1 22.6 91 21.65 92.2 19.9" stroke="currentColor" stroke-width="1.45" stroke-linecap="square" />
  <!-- T -->
  <path d="M99.2 9.6H110.2M104.7 9.6V22.4" stroke="currentColor" stroke-width="1.45" stroke-linecap="square" />
  <!-- I + Ponto Diamante Estelar -->
  <path d="M118.4 10.4V22.4" stroke="currentColor" stroke-width="1.45" stroke-linecap="square" />
  <rect x="117.3" y="5.5" width="2.2" height="2.2" transform="rotate(45 118.4 6.6)" fill="currentColor" />
  <!-- S -->
  <path d="M136.6 11.7C135.6 10.1 133.8 9.4 131.7 9.4C129 9.4 127.2 10.75 127.2 12.65C127.2 14.7 129.1 15.35 132 16.05C134.9 16.75 137 17.55 137 19.65C137 21.6 135.1 22.65 132.1 22.65C129.7 22.65 127.8 21.7 126.7 19.9" stroke="currentColor" stroke-width="1.45" stroke-linecap="square" />
</svg>
`.trim();

/**
 * Seta diagonal limpa centralizada para o disco circular .cta-badge dos CTAs
 */
export const CTA_ARROW_SVG = `
<svg class="noctis-svg noctis-cta-arrow" viewBox="0 0 16 16" width="14" height="14" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M4.5 11.5L11.5 4.5M6 4.5H11.5V10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
</svg>
`.trim();

/**
 * 3) #navbar li a
 * Indicador geométrico em losango/chevron (.path-up, <rect> central 45°, .path-down)
 * em #ECEFF8 com transição suave para branco luminoso #FFFFFF quando .is-active.
 */
export const NAVBAR_ITEM_SVG = `
<svg class="noctis-svg noctis-nav-indicator" viewBox="0 0 24 24" width="24" height="24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path class="path-up" d="M7.6 8.4L12 4L16.4 8.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />
  <rect class="nav-diamond-core" x="9.6" y="9.6" width="4.8" height="4.8" transform="rotate(45 12 12)" fill="currentColor" />
  <path class="path-down" d="M7.6 15.6L12 20L16.4 15.6" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />
</svg>
`.trim();

export function createNavbarItemSVG() {
  return NAVBAR_ITEM_SVG;
}

/**
 * 4.1) #home-everyone__lps .icon-wrapper — RAÍZES (raízes entrelaçadas em losango)
 */
export const EVERYONE_ROOTS_SVG = `
<svg class="noctis-svg noctis-everyone-icon" viewBox="0 0 64 64" width="64" height="64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M32 5L59 32L32 59L5 32L32 5Z" stroke="#ECEFF8" stroke-opacity="0.24" stroke-width="1" />
  <path d="M32 10L54 32L32 54L10 32L32 10Z" stroke="#9EE7FF" stroke-opacity="0.14" stroke-width="0.85" stroke-dasharray="2.5 3.5" />
  <path d="M32 13V21.5M32 25.5C24.8 29.5 20.8 35.2 23.8 41.8C26.2 47 32 48.4 32 52.5M32 25.5C39.2 29.5 43.2 35.2 40.2 41.8C37.8 47 32 48.4 32 52.5" stroke="#ECEFF8" stroke-width="1.25" stroke-linecap="round" />
  <path d="M32 29.5C27.5 33.4 17.6 34.4 15.4 40.2M32 29.5C36.5 33.4 46.4 34.4 48.6 40.2M26.8 44.2C24.2 46.8 21.8 49.4 20.6 52M37.2 44.2C39.8 46.8 42.2 49.4 43.4 52" stroke="#9EE7FF" stroke-opacity="0.86" stroke-width="1.1" stroke-linecap="round" />
  <rect x="29.3" y="20.3" width="5.4" height="5.4" transform="rotate(45 32 23)" fill="#060B16" stroke="#9EE7FF" stroke-width="1.2" />
  <circle cx="32" cy="13" r="1.6" fill="#9EE7FF" />
  <circle cx="15.4" cy="40.2" r="1.45" fill="#9EE7FF" />
  <circle cx="48.6" cy="40.2" r="1.45" fill="#9EE7FF" />
  <circle cx="23.2" cy="36.2" r="1.15" fill="#A594FF" />
  <circle cx="40.8" cy="36.2" r="1.15" fill="#A594FF" />
  <circle cx="32" cy="52.5" r="1.75" fill="#ECEFF8" />
</svg>
`.trim();

/**
 * 4.2) #home-everyone__borrowers .icon-wrapper — CORRENTES (ondas duplas fluidas em losango)
 */
export const EVERYONE_CURRENTS_SVG = `
<svg class="noctis-svg noctis-everyone-icon" viewBox="0 0 64 64" width="64" height="64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M32 5L59 32L32 59L5 32L32 5Z" stroke="#ECEFF8" stroke-opacity="0.24" stroke-width="1" />
  <path d="M11.5 32C17.8 21.5 25.8 21.5 32 32C38.2 42.5 46.2 42.5 52.5 32" stroke="#ECEFF8" stroke-width="1.3" stroke-linecap="round" />
  <path d="M11.5 32C17.8 42.5 25.8 42.5 32 32C38.2 21.5 46.2 21.5 52.5 32" stroke="#9EE7FF" stroke-opacity="0.9" stroke-width="1.2" stroke-linecap="round" />
  <path d="M19.5 20.8C25.5 15.8 38.5 15.8 44.5 20.8M19.5 43.2C25.5 48.2 38.5 48.2 44.5 43.2" stroke="#C4D9F8" stroke-opacity="0.46" stroke-width="1" stroke-linecap="round" />
  <rect x="29.8" y="29.8" width="4.4" height="4.4" transform="rotate(45 32 32)" fill="#9EE7FF" />
  <circle cx="21.8" cy="24.2" r="1.5" fill="#ECEFF8" />
  <circle cx="42.2" cy="39.8" r="1.5" fill="#ECEFF8" />
  <circle cx="21.8" cy="39.8" r="1.35" fill="#9EE7FF" />
  <circle cx="42.2" cy="24.2" r="1.35" fill="#9EE7FF" />
  <circle cx="32" cy="17.2" r="1.15" fill="#A594FF" />
  <circle cx="32" cy="46.8" r="1.15" fill="#A594FF" />
</svg>
`.trim();

/**
 * 4.3) #home-everyone__traders .icon-wrapper — VAGALUMES (constelação radiante de 4 pontas)
 */
export const EVERYONE_FIREFLIES_SVG = `
<svg class="noctis-svg noctis-everyone-icon" viewBox="0 0 64 64" width="64" height="64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M32 5L59 32L32 59L5 32L32 5Z" stroke="#ECEFF8" stroke-opacity="0.24" stroke-width="1" />
  <circle cx="32" cy="32" r="13.5" stroke="#C4D9F8" stroke-opacity="0.32" stroke-width="0.9" stroke-dasharray="2 3" />
  <path d="M32 13.5C32 27.4 36.6 32 50.5 32C36.6 32 32 36.6 32 50.5C32 36.6 27.4 32 13.5 32C27.4 32 32 27.4 32 13.5Z" fill="#9EE7FF" fill-opacity="0.13" stroke="#ECEFF8" stroke-width="1.25" stroke-linejoin="round" />
  <path d="M20.8 20.8L26.8 26.8M43.2 20.8L37.2 26.8M20.8 43.2L26.8 37.2M43.2 43.2L37.2 37.2" stroke="#9EE7FF" stroke-opacity="0.72" stroke-width="1" stroke-linecap="round" />
  <rect x="30.2" y="30.2" width="3.6" height="3.6" transform="rotate(45 32 32)" fill="#9EE7FF" />
  <circle cx="19.2" cy="19.2" r="1.65" fill="#9EE7FF" />
  <circle cx="44.8" cy="19.2" r="1.3" fill="#ECEFF8" />
  <circle cx="44.8" cy="44.8" r="1.65" fill="#9EE7FF" />
  <circle cx="19.2" cy="44.8" r="1.3" fill="#ECEFF8" />
  <circle cx="32" cy="10.5" r="1.15" fill="#A594FF" />
  <circle cx="32" cy="53.5" r="1.15" fill="#A594FF" />
</svg>
`.trim();

/**
 * 5.1) #home-evernet__logo > svg
 * Emblema vetorial central de cristal editorial / astrolábio lunar em marfim-gelo (#DCEEFF / #ECEFF8).
 * Sincroniza sua opacidade via CSS custom property --opacity aplicada no container.
 */
export const EVERNET_LOGO_SVG = `
<svg class="noctis-svg noctis-evernet-emblem" viewBox="0 0 120 120" width="120" height="120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <circle cx="60" cy="60" r="26" stroke="#DCEEFF" stroke-opacity="0.24" stroke-width="0.85" stroke-dasharray="2.5 3.5" />
  <rect x="41" y="41" width="38" height="38" transform="rotate(45 60 60)" stroke="#ECEFF8" stroke-opacity="0.42" stroke-width="0.95" />
  <path d="M60 26L82 60L60 94L38 60L60 26Z" stroke="#DCEEFF" stroke-opacity="0.58" stroke-width="1" />
  <path d="M26 60L60 38L94 60L60 82L26 60Z" stroke="#ECEFF8" stroke-opacity="0.48" stroke-width="0.95" />
  <path d="M63.4 42.2A18.2 18.2 0 1 0 77.8 63.4A14.8 14.8 0 1 1 63.4 42.2Z" fill="#ECEFF8" fill-opacity="0.88" />
  <path d="M60 47C60 56.2 63.8 60 73 60C63.8 60 60 63.8 60 73C60 63.8 56.2 60 47 60C56.2 60 60 56.2 60 47Z" fill="#DCEEFF" />
  <circle cx="60" cy="26" r="1.8" fill="#DCEEFF" />
  <circle cx="94" cy="60" r="1.8" fill="#ECEFF8" />
  <circle cx="60" cy="94" r="1.8" fill="#DCEEFF" />
  <circle cx="26" cy="60" r="1.8" fill="#ECEFF8" />
</svg>
`.trim();

/**
 * 5.2) #home-relayers .logo > svg
 * Emblema vetorial central de portal cristalino espelhado em marfim-gelo (#DCEEFF / #ECEFF8).
 * Sincroniza sua opacidade via CSS custom property --opacity aplicada no container.
 */
export const RELAYERS_LOGO_SVG = `
<svg class="noctis-svg noctis-relayers-emblem" viewBox="0 0 140 140" width="140" height="140" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M70 18L104 70L70 122L36 70L70 18Z" fill="#DCEEFF" fill-opacity="0.04" stroke="#ECEFF8" stroke-opacity="0.68" stroke-width="1.05" />
  <path d="M70 30L94 70L70 110L46 70L70 30Z" stroke="#DCEEFF" stroke-opacity="0.72" stroke-width="1" />
  <rect x="49" y="49" width="42" height="42" transform="rotate(45 70 70)" stroke="#ECEFF8" stroke-opacity="0.34" stroke-width="0.9" />
  <path d="M44 70H96M70 26V114" stroke="#DCEEFF" stroke-opacity="0.3" stroke-width="0.85" />
  <path d="M70 51C70 64.2 75.8 70 89 70C75.8 70 70 75.8 70 89C70 75.8 64.2 70 51 70C64.2 70 70 64.2 70 51Z" fill="#ECEFF8" />
  <rect x="67.5" y="67.5" width="5" height="5" transform="rotate(45 70 70)" fill="#DCEEFF" />
  <rect x="68.2" y="14.2" width="3.4" height="3.4" transform="rotate(45 70 16)" fill="#DCEEFF" />
  <rect x="68.2" y="122.2" width="3.4" height="3.4" transform="rotate(45 70 124)" fill="#DCEEFF" />
</svg>
`.trim();

const SVG_TRANSITION_STYLES = `
.noctis-svg {
  display: block;
  overflow: visible;
  shape-rendering: geometricPrecision;
}
#site-header__logo a,
#site-header__mobile-logo a {
  color: #ECEFF8;
  transition: color 0.35s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.35s ease;
}
#site-header__logo a:hover,
#site-header__mobile-logo a:hover {
  color: #FFFFFF;
}
#site-header__cta .noctis-cta-arrow,
#site-header__mobile-cta .noctis-cta-arrow,
#home-pool__cta .noctis-cta-arrow,
#home-join__buttons .button--primary .noctis-cta-arrow {
  margin: 0;
  transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
}
#site-header__cta:hover .noctis-cta-arrow,
#site-header__mobile-cta:hover .noctis-cta-arrow,
#home-pool__cta:hover .noctis-cta-arrow,
#home-join__buttons .button--primary:hover .noctis-cta-arrow {
  transform: translate(1.5px, -1.5px);
}
#navbar li a {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  color: #ECEFF8;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: color 0.45s cubic-bezier(0.22, 1, 0.36, 1), filter 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}
#navbar li .navbar__icon {
  width: 1.25rem;
  height: 1.25rem;
}
#navbar li .noctis-nav-indicator .path-up,
#navbar li .noctis-nav-indicator .path-down {
  opacity: 0.38;
  transition:
    transform 0.45s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.45s cubic-bezier(0.22, 1, 0.36, 1),
    stroke 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}
#navbar li .noctis-nav-indicator .nav-diamond-core {
  opacity: 0.76;
  transition:
    fill 0.45s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}
#navbar li:hover .noctis-nav-indicator .path-up {
  opacity: 0.82;
  transform: translateY(-1.2px);
}
#navbar li:hover .noctis-nav-indicator .path-down {
  opacity: 0.82;
  transform: translateY(1.2px);
}
#navbar li:hover .noctis-nav-indicator .nav-diamond-core {
  opacity: 1;
}
#navbar li.is-active a {
  color: #FFFFFF;
  filter: drop-shadow(0 0 6px rgba(255, 255, 255, 0.35));
}
#navbar li.is-active .noctis-nav-indicator .path-up {
  opacity: 1;
  stroke: #FFFFFF;
  transform: translateY(-2.2px);
}
#navbar li.is-active .noctis-nav-indicator .path-down {
  opacity: 1;
  stroke: #FFFFFF;
  transform: translateY(2.2px);
}
#navbar li.is-active .noctis-nav-indicator .nav-diamond-core {
  opacity: 1;
  fill: #FFFFFF;
}
#home-evernet__logo .noctis-evernet-emblem,
#home-relayers .logo .noctis-relayers-emblem {
  opacity: var(--opacity, 0);
  pointer-events: none;
  will-change: opacity;
}
`.trim();

function ensureSVGStyleSheet() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('noctis-svg-styles')) return;
  const styleEl = document.createElement('style');
  styleEl.id = 'noctis-svg-styles';
  styleEl.textContent = SVG_TRANSITION_STYLES;
  document.head.appendChild(styleEl);
}

function parseSVGMarkup(svgMarkup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = svgMarkup.trim();
  return tpl.content.firstElementChild;
}

/**
 * Atualiza um <svg> existente in-place (preservando referências DOM já capturadas
 * por outros módulos em preInit) ou insere um novo <svg> sem destruir irmãos
 * críticos (como <canvas> ou <span> de texto).
 */
function morphExistingSVG(targetSvg, sourceSvg) {
  Array.from(targetSvg.attributes).forEach((attr) => {
    targetSvg.removeAttribute(attr.name);
  });
  Array.from(sourceSvg.attributes).forEach((attr) => {
    targetSvg.setAttribute(attr.name, attr.value);
  });
  targetSvg.replaceChildren(...Array.from(sourceSvg.childNodes));
}

function upsertSVGInContainer(container, svgMarkup, insertPosition = 'beforeend', replaceAll = false) {
  if (!container || container.dataset.noctisSvg === 'ready') return;

  const newSvg = parseSVGMarkup(svgMarkup);
  if (!newSvg) return;

  const existingSvg = container.querySelector(':scope > svg') || container.querySelector('svg');

  if (existingSvg) {
    morphExistingSVG(existingSvg, newSvg);
    if (replaceAll) {
      Array.from(container.childNodes).forEach((node) => {
        if (node !== existingSvg) {
          node.remove();
        }
      });
    }
    container.dataset.noctisSvg = 'ready';
    return;
  }

  if (replaceAll) {
    container.replaceChildren(newSvg);
  } else {
    container.insertAdjacentElement(insertPosition, newSvg);
  }
  container.dataset.noctisSvg = 'ready';
}

const NAVBAR_LABELS = [
  'Início — Noctis',
  'Uma Raiz',
  'Onde a Noite Fluoresce',
  'Transcendência',
  'Santuário Espelhado',
];

/**
 * Injeta com segurança toda a identidade vetorial NOCTIS nos containers DOM.
 * Idempotente e seguro para containers que também abrigam <canvas> ou <span>.
 */
export function injectSVGs() {
  if (typeof document === 'undefined') return;

  ensureSVGStyleSheet();

  // 1) Preloader Logo (#preloader-logo)
  const preloaderLogo = document.getElementById('preloader-logo');
  if (preloaderLogo) {
    upsertSVGInContainer(preloaderLogo, PRELOADER_LOGO_SVG, 'afterbegin', true);
  }

  // 2) Site Header Logos (#site-header__logo a & #site-header__mobile-logo a)
  const headerLogoAnchors = document.querySelectorAll(
    '#site-header__logo a, #site-header__mobile-logo a'
  );
  headerLogoAnchors.forEach((anchor) => {
    anchor.setAttribute('aria-label', 'NOCTIS');
    upsertSVGInContainer(anchor, HEADER_LOGO_SVG, 'afterbegin', true);
  });

  // Setas diagonais nos discos .cta-badge dos CTAs (#site-header__cta, #site-header__mobile-cta, #home-pool__cta, #home-join__buttons .button--primary)
  const ctaButtons = document.querySelectorAll(
    '#site-header__cta, #site-header__mobile-cta, #home-pool__cta, #home-join__buttons .button--primary'
  );
  ctaButtons.forEach((cta) => {
    const badgeTarget = cta.querySelector('.cta-badge') || cta;
    upsertSVGInContainer(badgeTarget, CTA_ARROW_SVG, 'beforeend', false);
  });

  // 3) Navbar 5 indicadores geométricos (#navbar li a)
  const navItems = document.querySelectorAll('#navbar li');
  navItems.forEach((li, index) => {
    let anchor = li.querySelector(':scope > a') || li.querySelector('a');
    let iconSpan = li.querySelector('.navbar__icon');

    if (!anchor) {
      const sectionRaw = li.dataset.section || '';
      const primaryId = sectionRaw.split('|')[0] || 'home-hero';
      anchor = document.createElement('a');
      anchor.href = `#${primaryId}`;
      if (iconSpan) {
        li.insertBefore(anchor, iconSpan);
        anchor.appendChild(iconSpan);
      } else {
        li.insertAdjacentElement('afterbegin', anchor);
      }
    } else if (iconSpan && !anchor.contains(iconSpan)) {
      anchor.insertAdjacentElement('afterbegin', iconSpan);
    }

    if (!anchor.getAttribute('aria-label')) {
      const labelEl = li.querySelector('.navbar__label');
      const labelText = labelEl ? labelEl.textContent.trim() : '';
      anchor.setAttribute('aria-label', labelText || NAVBAR_LABELS[index] || `Seção ${index + 1}`);
    }

    const svgTarget = iconSpan || anchor;
    upsertSVGInContainer(svgTarget, createNavbarItemSVG(index), 'afterbegin', true);
    anchor.dataset.noctisSvg = 'ready';
  });

  // 4) Ícones autorais da seção #home-everyone (Raízes, Correntes, Vagalumes)
  const lpsIcon = document.querySelector('#home-everyone__lps .icon-wrapper');
  if (lpsIcon) {
    upsertSVGInContainer(lpsIcon, EVERYONE_ROOTS_SVG, 'afterbegin', true);
  }

  const borrowersIcon = document.querySelector('#home-everyone__borrowers .icon-wrapper');
  if (borrowersIcon) {
    upsertSVGInContainer(borrowersIcon, EVERYONE_CURRENTS_SVG, 'afterbegin', true);
  }

  const tradersIcon = document.querySelector('#home-everyone__traders .icon-wrapper');
  if (tradersIcon) {
    upsertSVGInContainer(tradersIcon, EVERYONE_FIREFLIES_SVG, 'afterbegin', true);
  }

  // 5) Emblemas centrais (#home-evernet__logo e #home-relayers .logo)
  // IMPORTANTE: replaceAll = false para JAMAIS remover o <canvas> irmão!
  const evernetLogo = document.getElementById('home-evernet__logo');
  if (evernetLogo) {
    upsertSVGInContainer(evernetLogo, EVERNET_LOGO_SVG, 'afterbegin', false);
  }

  const relayersLogo = document.querySelector('#home-relayers .logo');
  if (relayersLogo) {
    upsertSVGInContainer(relayersLogo, RELAYERS_LOGO_SVG, 'afterbegin', false);
  }
}
