// Single source of truth for the NHESS'S logo artwork (512x512 grid).
// Used by the <Logo> component and by scripts/make-icons.mjs.
export const defs = `
<linearGradient id="nhBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14304F"/><stop offset="1" stop-color="#071426"/></linearGradient>
<radialGradient id="nhGlow" cx=".5" cy=".28" r=".75"><stop offset="0" stop-color="#2563EB" stop-opacity=".55"/><stop offset="1" stop-color="#2563EB" stop-opacity="0"/></radialGradient>
<linearGradient id="nhRim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#93C5FD" stop-opacity=".55"/><stop offset=".5" stop-color="#93C5FD" stop-opacity=".06"/><stop offset="1" stop-color="#60A5FA" stop-opacity=".25"/></linearGradient>
<linearGradient id="nhPageL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#DCE6F2"/></linearGradient>
<linearGradient id="nhPageR" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C3D2E4"/><stop offset="1" stop-color="#E6EEF8"/></linearGradient>
<linearGradient id="nhRibbon" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#93C5FD"/><stop offset=".45" stop-color="#3B82F6"/><stop offset="1" stop-color="#1D4ED8"/></linearGradient>`;
export const art = `
<g transform="translate(0 24)">
  <g class="nh-stack">
    <path d="M256 392c-36-28-96-38-150-16V198c54-22 114-12 150 18z" fill="#60A5FA" opacity=".38" transform="translate(0 13)"/>
    <path d="M256 392c36-28 96-38 150-16V198c-54-22-114-12-150 18z" fill="#60A5FA" opacity=".26" transform="translate(0 13)"/>
  </g>
  <g class="nh-pages">
    <path d="M256 376c-36-28-96-38-150-16V182c54-22 114-12 150 18z" fill="url(#nhPageL)"/>
    <path d="M256 376c36-28 96-38 150-16V182c-54-22-114-12-150 18z" fill="url(#nhPageR)"/>
    <path d="M256 200c-36-28-96-38-150-16M256 200c36-28 96-38 150-16" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="3" stroke-linecap="round" transform="translate(0 -2)"/>
    <path d="M256 200v176" stroke="#9FB3CC" stroke-opacity=".55" stroke-width="3"/>
  </g>
  <g class="nh-lines">
    <rect x="132" y="270" width="92" height="9" rx="4.5" fill="#2563EB" opacity=".4" transform="rotate(-5 178 274)"/>
    <rect x="136" y="296" width="76" height="9" rx="4.5" fill="#2563EB" opacity=".3" transform="rotate(-5 174 300)"/>
    <rect x="290" y="226" width="92" height="9" rx="4.5" fill="#2563EB" opacity=".35" transform="rotate(5 336 230)"/>
    <rect x="290" y="252" width="80" height="9" rx="4.5" fill="#2563EB" opacity=".3" transform="rotate(5 330 256)"/>
    <rect x="290" y="278" width="88" height="9" rx="4.5" fill="#2563EB" opacity=".3" transform="rotate(5 334 282)"/>
  </g>
  <g transform="rotate(-5 179 238)"><rect class="nh-marker" x="128" y="226" width="102" height="24" rx="12" fill="#60A5FA" opacity=".9"/></g>
  <g class="nh-ribbon">
    <path d="M232 112h48v168l-24-22-24 22z" fill="url(#nhRibbon)"/>
    <path d="M232 112h48v168l-24-22-24 22z" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>
  </g>
  <path class="nh-arc nh-arc1" d="M319 114A34 34 0 0 1 319 166" fill="none" stroke="#BFDBFE" stroke-width="13" stroke-linecap="round"/>
  <path class="nh-arc nh-arc2" d="M343 94A62 62 0 0 1 343 186" fill="none" stroke="#60A5FA" stroke-opacity=".8" stroke-width="13" stroke-linecap="round"/>
</g>`;
export const tile = (rx=112)=>`<rect width="512" height="512" rx="${rx}" fill="url(#nhBg)"/><rect class="nh-glow" width="512" height="512" rx="${rx}" fill="url(#nhGlow)"/><rect x="3" y="3" width="506" height="506" rx="${rx-3}" fill="none" stroke="url(#nhRim)" stroke-width="3"/>`;

/** Tile + artwork with gradient ids made unique per instance (several logos can share one page). */
export const renderInner = (prefix) => `<defs>${defs}</defs>${tile(112)}${art}`.replace(/nh([A-Z][A-Za-z]*)/g, `nh${prefix}$1`);
